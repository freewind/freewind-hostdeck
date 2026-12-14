package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const (
	TaskKindBackupCreate   = "database_backup_create"
	TaskTargetBackupCreate = "database:backup"
	taskRequestIDHeader    = "x-task-request-id"
	originalFileNameHeader = "x-file-name"

	queryTimeout    = 10 * time.Second
	mutationTimeout = 10 * time.Second
)

type Service struct {
	cfg       *config.Config
	runner    *tasks.Runner
	validator *validationGate
	backups   *BackupService
}

func New(cfg *config.Config, runner *tasks.Runner) *Service {
	validator := newValidationGate()
	backups := NewBackupService(cfg, validator)
	s := &Service{
		cfg:       cfg,
		runner:    runner,
		validator: validator,
		backups:   backups,
	}
	if runner != nil {
		runner.Register(TaskKindBackupCreate, s.executeBackupCreateTask)
	}
	return s
}

func (s *Service) Close() error {
	if s != nil && s.validator != nil {
		s.validator.Close()
	}
	return nil
}

func (s *Service) executeBackupCreateTask(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	source := "manual"
	if m, ok := payload.(map[string]any); ok {
		if v, ok := m["source"].(string); ok && (v == "manual" || v == "pre_restore") {
			source = v
		}
	}
	created, err := s.backups.Create(ctx, source, report)
	if err != nil {
		status, _ := mapBackupError(err)
		return tasks.Outcome{}, &tasks.HostError{
			Status:     tasks.StatusFailed,
			HTTPStatus: status,
			Message:    err.Error(),
		}
	}
	msg := created.Message
	return tasks.Outcome{
		Status:  tasks.StatusDone,
		Result:  created,
		Message: &msg,
	}, nil
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	// Database browser & editor routes
	mux.HandleFunc("GET /api/database/tables", s.handleListTables)
	mux.HandleFunc("GET /api/database/tables/{table}", s.handleGetTable)
	mux.HandleFunc("GET /api/database/tables/{table}/records", s.handleListRecords)
	mux.HandleFunc("GET /api/database/tables/{table}/record", s.handleGetRecord)
	mux.HandleFunc("POST /api/database/tables/{table}/records", s.handleCreateRecord)
	mux.HandleFunc("PATCH /api/database/tables/{table}/records", s.handleUpdateRecord)
	mux.HandleFunc("POST /api/database/tables/{table}/records/delete", s.handleDeleteRecords)

	// Database backup & restore routes
	mux.HandleFunc("GET /api/database/backups", s.handleListBackups)
	mux.HandleFunc("POST /api/database/backups", s.handleCreateBackup)
	mux.HandleFunc("POST /api/database/backups/delete", s.handleDeleteBackups)
	mux.HandleFunc("GET /api/database/backups/restore", s.handleGetRestoreState)
	mux.HandleFunc("POST /api/database/backups/restore", s.handlePlanRestore)
	mux.HandleFunc("DELETE /api/database/backups/restore", s.handleCancelRestore)
	mux.HandleFunc("POST /api/database/backups/upload", s.handleUploadBackup)
	mux.HandleFunc("GET /api/database/backups/{backupId}", s.handleGetBackup)
	mux.HandleFunc("GET /api/database/backups/{backupId}/download", s.handleDownloadBackup)
}

func (s *Service) dbFileFor(scope string) string {
	if scope == "cache" {
		return s.cfg.CacheDatabaseFile
	}
	return s.cfg.SettingsDatabaseFile
}

func (s *Service) checkRestoreBarrier() error {
	if err := db.AssertRestoreBarrierOpen(db.MaintenanceContext{StateDir: s.cfg.DatabaseBackupStateDir}); err != nil {
		return &QueryError{HTTPStatus: 409, Message: err.Error()}
	}
	return nil
}

func (s *Service) openReadOnly(scope string) (*sql.DB, error) {
	if err := s.checkRestoreBarrier(); err != nil {
		return nil, err
	}
	file := s.dbFileFor(scope)
	if !fileExists(file) {
		return nil, &QueryError{HTTPStatus: 404, Message: "数据库文件不存在：" + file}
	}
	conn, err := db.OpenReadOnly(file)
	if err != nil {
		return nil, &QueryError{HTTPStatus: 500, Message: err.Error()}
	}
	_, _ = conn.Exec("PRAGMA query_only = ON")
	return conn, nil
}

func (s *Service) openReadWrite(scope string) (*sql.DB, error) {
	if err := db.AssertRestoreBarrierOpen(db.MaintenanceContext{StateDir: s.cfg.DatabaseBackupStateDir}); err != nil {
		return nil, newMutationError(409, err.Error(), "not_started")
	}
	conn, err := db.Open(s.dbFileFor(scope))
	if err != nil {
		return nil, newMutationError(500, err.Error(), "not_started")
	}
	return conn, nil
}

func writeDatabaseError(w http.ResponseWriter, err error) {
	var merr *MutationError
	if errors.As(err, &merr) {
		httpx.WriteJSON(w, merr.HTTPStatus, map[string]any{
			"message":         merr.Message,
			"executionStatus": merr.ExecutionStatus,
		})
		return
	}
	var qerr *QueryError
	if errors.As(err, &qerr) {
		httpx.WriteJSON(w, qerr.HTTPStatus, map[string]any{
			"message": qerr.Message,
		})
		return
	}
	httpx.WriteError(w, err)
}

func mapBackupError(err error) (int, map[string]any) {
	var berr *BackupError
	if errors.As(err, &berr) {
		body := map[string]any{"message": berr.Message, "code": berr.Code}
		switch berr.Code {
		case "backup_not_found":
			return http.StatusNotFound, body
		case "signature_mismatch", "restore_plan_pending", "restore_not_cancellable":
			return http.StatusConflict, body
		default:
			return http.StatusBadRequest, body
		}
	}
	status, eb := httpx.MapSystemError(err)
	if status == http.StatusInternalServerError {
		return status, map[string]any{"message": eb.Message}
	}
	code := "backup_invalid"
	if status == http.StatusNotFound {
		code = "backup_not_found"
	}
	return status, map[string]any{"message": eb.Message, "code": code}
}

func writeBackupError(w http.ResponseWriter, err error) {
	status, body := mapBackupError(err)
	httpx.WriteJSON(w, status, body)
}

func writeTransferError(w http.ResponseWriter, err error) {
	var berr *BackupError
	if errors.As(err, &berr) && berr.Code == "too_large" {
		httpx.WriteJSON(w, http.StatusRequestEntityTooLarge, map[string]any{
			"message": berr.Message,
			"code":    berr.Code,
		})
		return
	}
	writeBackupError(w, err)
}

// --- Database browser & editor handlers ---

func (s *Service) handleListTables(w http.ResponseWriter, r *http.Request) {
	scope, err := normalizeScope(r.URL.Query().Get("database"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	conn, err := s.openReadOnly(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	tables, err := listTables(ctx, conn)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, TablesResponse{Tables: tables})
}

func (s *Service) handleGetTable(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	scope, err := normalizeScope(r.URL.Query().Get("database"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	conn, err := s.openReadOnly(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	tbl, err := getTable(ctx, conn, table)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	if tbl == nil {
		writeDatabaseError(w, &QueryError{HTTPStatus: 404, Message: "表或视图「" + table + "」不存在"})
		return
	}
	httpx.WriteJSON(w, http.StatusOK, tbl)
}

func parseJSONArrayQuery[T any](raw string) ([]T, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return make([]T, 0), nil
	}
	var out []T
	if err := json.Unmarshal([]byte(trimmed), &out); err != nil {
		return nil, &QueryError{HTTPStatus: 400, Message: "查询参数 JSON 格式无效：" + err.Error()}
	}
	if out == nil {
		out = make([]T, 0)
	}
	return out, nil
}

func (s *Service) handleListRecords(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	q := r.URL.Query()
	scope, err := normalizeScope(q.Get("database"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	page := httpx.QueryInt(r, "page", 1)
	pageSize := httpx.QueryInt(r, "pageSize", 50)
	filters, err := parseJSONArrayQuery[Filter](q.Get("filters"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	sorts, err := parseJSONArrayQuery[Sort](q.Get("sorts"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	conn, err := s.openReadOnly(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	resp, err := listRecords(ctx, conn, listRecordsInput{
		Table:    table,
		Page:     page,
		PageSize: pageSize,
		Filters:  filters,
		Sorts:    sorts,
	})
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

func (s *Service) handleGetRecord(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	q := r.URL.Query()
	scope, err := normalizeScope(q.Get("database"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	key, err := parseJSONArrayQuery[RecordKeyPart](q.Get("key"))
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	if len(key) == 0 || len(key) > 16 {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: "必须提供 1-16 个主键字段"})
		return
	}
	conn, err := s.openReadOnly(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), queryTimeout)
	defer cancel()
	resp, err := getRecord(ctx, conn, getRecordInput{Table: table, Key: key})
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

func (s *Service) handleCreateRecord(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	var body struct {
		Database string                 `json:"database"`
		Values   map[string]SqliteValue `json:"values"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		writeDatabaseError(w, err)
		return
	}
	scope, err := normalizeScope(body.Database)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	if body.Values == nil {
		body.Values = make(map[string]SqliteValue)
	}
	if len(body.Values) > ColumnMax {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("一次最多写 %d 列", ColumnMax)})
		return
	}
	conn, err := s.openReadWrite(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), mutationTimeout)
	defer cancel()
	resp, err := insertRecord(ctx, conn, insertRecordInput{Table: table, Values: body.Values})
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, resp)
}

func (s *Service) handleUpdateRecord(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	var body struct {
		Database          string                 `json:"database"`
		Key               []RecordKeyPart        `json:"key"`
		ExpectedSignature string                 `json:"expectedSignature"`
		Values            map[string]SqliteValue `json:"values"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		writeDatabaseError(w, err)
		return
	}
	scope, err := normalizeScope(body.Database)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	if len(body.Key) == 0 || len(body.Key) > 16 {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: "必须提供 1-16 个主键字段"})
		return
	}
	if body.ExpectedSignature == "" || len(body.ExpectedSignature) > 128 {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: "缺少合法的 expectedSignature"})
		return
	}
	if len(body.Values) == 0 || len(body.Values) > ColumnMax {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("修改列数必须在 1 到 %d 之间", ColumnMax)})
		return
	}
	conn, err := s.openReadWrite(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), mutationTimeout)
	defer cancel()
	resp, err := updateRecord(ctx, conn, updateRecordInput{
		Table:             table,
		Key:               body.Key,
		ExpectedSignature: body.ExpectedSignature,
		Values:            body.Values,
	})
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

func (s *Service) handleDeleteRecords(w http.ResponseWriter, r *http.Request) {
	table := r.PathValue("table")
	if err := validateIdentifier(table); err != nil {
		writeDatabaseError(w, err)
		return
	}
	var body struct {
		Database string       `json:"database"`
		Items    []DeleteItem `json:"items"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		writeDatabaseError(w, err)
		return
	}
	scope, err := normalizeScope(body.Database)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	if len(body.Items) == 0 || len(body.Items) > DeleteMax {
		writeDatabaseError(w, &QueryError{HTTPStatus: 400, Message: fmt.Sprintf("删除数量必须在 1 到 %d 之间", DeleteMax)})
		return
	}
	conn, err := s.openReadWrite(scope)
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(r.Context(), mutationTimeout)
	defer cancel()
	resp, err := deleteRecords(ctx, conn, deleteRecordsInput{Table: table, Items: body.Items})
	if err != nil {
		writeDatabaseError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// --- Database backup & restore handlers ---

func (s *Service) handleListBackups(w http.ResponseWriter, r *http.Request) {
	page := httpx.QueryInt(r, "page", 1)
	if page < 1 {
		page = 1
	}
	pageSize := httpx.QueryInt(r, "pageSize", 50)
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > BackupPageSizeMax {
		pageSize = BackupPageSizeMax
	}
	source := strings.TrimSpace(r.URL.Query().Get("source"))
	if source != "" && source != "manual" && source != "import" && source != "pre_restore" {
		writeBackupError(w, newBackupError("backup_invalid", "不支持的备份来源筛选"))
		return
	}
	httpx.WriteJSON(w, http.StatusOK, s.backups.List(page, pageSize, source))
}

func (s *Service) handleGetBackup(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("backupId")
	if !backupIDPattern.MatchString(id) {
		writeBackupError(w, newBackupError("backup_invalid", "备份 ID 不合法"))
		return
	}
	bk := s.backups.Get(id)
	if bk == nil {
		writeBackupError(w, newBackupError("backup_not_found", "备份不存在"))
		return
	}
	httpx.WriteJSON(w, http.StatusOK, bk)
}

func (s *Service) handleCreateBackup(w http.ResponseWriter, r *http.Request) {
	requestID := strings.TrimSpace(r.Header.Get(taskRequestIDHeader))
	res := s.runner.Submit(tasks.SubmitRequest{
		Kind:       TaskKindBackupCreate,
		Target:     TaskTargetBackupCreate,
		LockTarget: TaskTargetBackupCreate,
		Payload:    map[string]any{"source": "manual"},
		RequestID:  requestID,
	})
	tasks.RespondOutcome(w, res, http.StatusCreated, nil)
}

func (s *Service) handleDeleteBackups(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Items []BackupDeleteItem `json:"items"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		writeBackupError(w, err)
		return
	}
	if len(body.Items) == 0 || len(body.Items) > BackupDeleteMax {
		writeBackupError(w, newBackupError("backup_invalid", fmt.Sprintf("删除数量必须在 1 到 %d 之间", BackupDeleteMax)))
		return
	}
	for _, item := range body.Items {
		if !backupIDPattern.MatchString(item.ID) {
			writeBackupError(w, newBackupError("backup_invalid", "备份 ID 不合法"))
			return
		}
		if len(item.ExpectedSignature) < 16 || len(item.ExpectedSignature) > BackupSignatureMaxLength {
			writeBackupError(w, newBackupError("backup_invalid", "expectedSignature 长度非法"))
			return
		}
	}
	protected := referencedBackupIDs(s.cfg.DatabaseBackupStateDir)
	res, err := s.backups.Remove(body.Items, protected)
	if err != nil {
		writeBackupError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleGetRestoreState(w http.ResponseWriter, r *http.Request) {
	read := readRestorePlan(s.cfg.DatabaseBackupStateDir)
	if read.Corrupt {
		httpx.WriteError(w, httpx.Internal("恢复计划文件损坏，无法读取状态"))
		return
	}
	var planPtr *RestorePlan
	verified := false
	if read.Plan != nil {
		p := toContractRestorePlan(read.Plan)
		planPtr = &p
		verified = read.Plan.Status == "applied"
	}
	httpx.WriteJSON(w, http.StatusOK, RestoreState{
		Plan:     planPtr,
		Verified: verified,
	})
}

func (s *Service) handlePlanRestore(w http.ResponseWriter, r *http.Request) {
	var body struct {
		BackupID          string `json:"backupId"`
		ExpectedSignature string `json:"expectedSignature"`
		BackupCurrent     *bool  `json:"backupCurrent"`
	}
	if err := httpx.DecodeJSON(r, &body); err != nil {
		writeBackupError(w, err)
		return
	}
	if !backupIDPattern.MatchString(body.BackupID) {
		writeBackupError(w, newBackupError("backup_invalid", "备份 ID 不合法"))
		return
	}
	if len(body.ExpectedSignature) < 16 || len(body.ExpectedSignature) > BackupSignatureMaxLength {
		writeBackupError(w, newBackupError("backup_invalid", "expectedSignature 长度非法"))
		return
	}
	backupCurrent := true
	if body.BackupCurrent != nil {
		backupCurrent = *body.BackupCurrent
	}
	plan, err := submitRestorePlan(s.cfg, body.BackupID, body.ExpectedSignature, backupCurrent, nil)
	if err != nil {
		writeBackupError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, toContractRestorePlan(plan))
}

func (s *Service) handleCancelRestore(w http.ResponseWriter, r *http.Request) {
	plan, err := cancelRestorePlan(s.cfg.DatabaseBackupStateDir)
	if err != nil {
		writeBackupError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, toContractRestorePlan(plan))
}

func (s *Service) handleUploadBackup(w http.ResponseWriter, r *http.Request) {
	var declared int64
	if raw := strings.TrimSpace(r.Header.Get("Content-Length")); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			declared = n
		}
	}
	if declared > BackupUploadMaxBytes {
		writeTransferError(w, newBackupError("too_large", fmt.Sprintf("上传文件超过 %s 上限", formatBytes(BackupUploadMaxBytes))))
		return
	}

	origName := ""
	if rawName := r.Header.Get(originalFileNameHeader); rawName != "" {
		if decoded, err := url.PathUnescape(rawName); err == nil {
			origName = decoded
		}
	}

	var src io.Reader = r.Body
	// Also support streaming multipart/form-data if sent by a form client.
	if strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "multipart/form-data") {
		mr, err := r.MultipartReader()
		if err != nil {
			writeTransferError(w, newBackupError("backup_invalid", "无法解析 multipart 上传："+err.Error()))
			return
		}
		part, err := mr.NextPart()
		if err != nil {
			writeTransferError(w, newBackupError("backup_invalid", "上传内容为空，已拒绝"))
			return
		}
		defer part.Close()
		if origName == "" && part.FileName() != "" {
			origName = part.FileName()
		}
		src = part
		declared = 0
	}

	created, err := s.backups.ImportUpload(r.Context(), src, declared, origName, nil)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, created)
}

func (s *Service) handleDownloadBackup(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("backupId")
	if !backupIDPattern.MatchString(id) {
		writeTransferError(w, newBackupError("backup_invalid", "备份 ID 不合法"))
		return
	}
	handle, err := openBackupDownload(s.cfg.DatabaseBackupDir, id)
	if err != nil {
		writeTransferError(w, err)
		return
	}
	defer handle.File.Close()

	w.Header().Set("Content-Type", handle.ContentType)
	w.Header().Set("Content-Length", handle.ContentLen)
	w.Header().Set("Content-Disposition", handle.Disposition)
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, handle.File)
}
