package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"syscall"
	"time"

	sqlite3 "github.com/mattn/go-sqlite3"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/tasks"
)

const (
	backupPageBatch      = 100
	inProgressMarkerFile = "in-progress.json"
)

type BackupReconcileReport struct {
	RemovedTemporaryFiles []string `json:"removedTemporaryFiles"`
	DroppedEntries        []string `json:"droppedEntries"`
	PublishedPending      []string `json:"publishedPending"`
	AdoptedFiles          []string `json:"adoptedFiles"`
	UnindexedFiles        []string `json:"unindexedFiles"`
	SymbolicLinks         []string `json:"symbolicLinks"`
	StaleMarker           bool     `json:"staleMarker"`
}

type inProgressMarker struct {
	BackupID  string `json:"backupId"`
	FileName  string `json:"fileName"`
	StartedAt int64  `json:"startedAt"`
	PID       int    `json:"pid"`
}

func markerFilePath(stateDir string) string {
	return filepath.Join(stateDir, inProgressMarkerFile)
}

func readMarker(stateDir string) *inProgressMarker {
	text, ok := readTextFileIfExists(markerFilePath(stateDir))
	if !ok {
		return nil
	}
	var m inProgressMarker
	if err := json.Unmarshal([]byte(text), &m); err != nil || m.BackupID == "" || m.FileName == "" || m.PID <= 0 {
		return nil
	}
	return &m
}

func writeMarker(stateDir string, m inProgressMarker) error {
	b, _ := json.Marshal(m)
	return writeFileAtomic(markerFilePath(stateDir), append(b, '\n'), backupFileMode)
}

func clearMarker(stateDir, backupID string) {
	m := readMarker(stateDir)
	if m != nil && m.BackupID != backupID {
		return
	}
	removeFileIfExists(markerFilePath(stateDir))
}

func readSourceSize(file string) (pageSize, pageCount, totalBytes int64, err error) {
	conn, err := db.OpenReadOnly(file)
	if err != nil {
		return 0, 0, 0, err
	}
	defer conn.Close()
	pageSize = 4096
	_ = conn.QueryRow("PRAGMA page_size").Scan(&pageSize)
	_ = conn.QueryRow("PRAGMA page_count").Scan(&pageCount)
	return pageSize, pageCount, pageSize * pageCount, nil
}

func makeSelfContained(file string) error {
	conn, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?_busy_timeout=5000", file))
	if err != nil {
		return err
	}
	var mode string
	err = conn.QueryRow("PRAGMA journal_mode = DELETE").Scan(&mode)
	_ = conn.Close()
	if err != nil || mode != "delete" {
		return newBackupError("backup_invalid", "无法把备份整理成自包含文件")
	}
	removeFileIfExists(file + "-wal")
	removeFileIfExists(file + "-shm")
	return nil
}

// runNativeBackup performs a SQLite online backup from srcFile to dstFile using
// go-sqlite3's SQLiteConn.Backup API, reporting progress page by page.
func runNativeBackup(
	ctx context.Context,
	srcFile, dstFile string,
	stage string,
	report func(tasks.Progress),
) error {
	srcDB, err := db.OpenReadOnly(srcFile)
	if err != nil {
		return err
	}
	defer srcDB.Close()

	dstDB, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?_busy_timeout=5000", dstFile))
	if err != nil {
		return err
	}
	defer dstDB.Close()

	srcConn, err := srcDB.Conn(ctx)
	if err != nil {
		return err
	}
	defer srcConn.Close()

	dstConn, err := dstDB.Conn(ctx)
	if err != nil {
		return err
	}
	defer dstConn.Close()

	return srcConn.Raw(func(srcRaw any) error {
		sConn, ok := srcRaw.(*sqlite3.SQLiteConn)
		if !ok {
			return fmt.Errorf("unexpected sqlite3 src driver connection type")
		}
		return dstConn.Raw(func(dstRaw any) error {
			dConn, ok := dstRaw.(*sqlite3.SQLiteConn)
			if !ok {
				return fmt.Errorf("unexpected sqlite3 dst driver connection type")
			}
			bk, err := dConn.Backup("main", sConn, "main")
			if err != nil {
				return err
			}
			defer func() { _ = bk.Close() }()

			for {
				if err := ctx.Err(); err != nil {
					return err
				}
				done, err := bk.Step(backupPageBatch)
				if err != nil {
					return err
				}
				total := int64(bk.PageCount())
				rem := int64(bk.Remaining())
				copied := total - rem
				if copied < 0 {
					copied = 0
				}
				if report != nil {
					report(tasks.Progress{
						Stage:   stage,
						Current: &copied,
						Total:   &total,
					})
				}
				if done {
					break
				}
			}
			return bk.Finish()
		})
	})
}

func toCreateError(err error, prefix string) error {
	var berr *BackupError
	if errors.As(err, &berr) {
		return berr
	}
	if errors.Is(err, syscall.ENOSPC) {
		return newBackupError("too_large", prefix+"过程中磁盘空间不足，已放弃并清理临时文件")
	}
	if errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM) {
		return newBackupError("backup_invalid", "没有权限写入备份目录，已放弃这次操作")
	}
	return newBackupError("backup_invalid", prefix+"失败："+err.Error())
}

type BackupService struct {
	backupDir  string
	stateDir   string
	sourceFile string
	validator  *validationGate
}

func NewBackupService(cfg *config.Config, validator *validationGate) *BackupService {
	if validator == nil {
		validator = newValidationGate()
	}
	return &BackupService{
		backupDir:  cfg.DatabaseBackupDir,
		stateDir:   cfg.DatabaseBackupStateDir,
		sourceFile: cfg.SettingsDatabaseFile,
		validator:  validator,
	}
}

func (bs *BackupService) adoptFile(name string) *BackupManifestEntry {
	file := filepath.Join(bs.backupDir, name)
	identity, err := assertBackupFileInDirectory(bs.backupDir, file)
	if err != nil {
		return nil
	}
	content := inspectBackupContent(file)
	if !content.Integrity.OK || content.StructureSignature == nil {
		return nil
	}
	sig, err := computeContentSignature(file, nil)
	if err != nil {
		return nil
	}
	createdAt, id, ok := parseBackupFileName(name)
	if !ok {
		return nil
	}
	idCopy := identity
	return &BackupManifestEntry{
		ID:                   id,
		FileName:             name,
		CreatedAt:            createdAt,
		SizeBytes:            identity.Size,
		Source:               "import",
		ContentSignature:     sig,
		StructureSignature:   *content.StructureSignature,
		TableCount:           content.TableCount,
		RowCount:             nil,
		OriginalFileName:     nil,
		RestoreBlockedReason: content.RestoreBlockedReason,
		Status:               "published",
		Identity:             &idCopy,
	}
}

func (bs *BackupService) Reconcile() (*BackupReconcileReport, error) {
	if err := ensurePrivateDirectory(bs.backupDir); err != nil {
		return nil, err
	}
	if err := ensurePrivateDirectory(bs.stateDir); err != nil {
		return nil, err
	}
	report := &BackupReconcileReport{
		RemovedTemporaryFiles: make([]string, 0),
		DroppedEntries:        make([]string, 0),
		PublishedPending:      make([]string, 0),
		AdoptedFiles:          make([]string, 0),
		UnindexedFiles:        make([]string, 0),
		SymbolicLinks:         make([]string, 0),
	}
	scan, err := scanBackupDirectory(bs.backupDir)
	if err != nil {
		return nil, err
	}
	report.SymbolicLinks = scan.SymbolicLinks

	for _, name := range scan.TemporaryFiles {
		removeFileIfExists(filepath.Join(bs.backupDir, name))
		report.RemovedTemporaryFiles = append(report.RemovedTemporaryFiles, name)
	}

	manifest := loadManifest(bs.backupDir)
	existing := append([]BackupManifestEntry(nil), manifest.Entries...)
	for _, entry := range existing {
		file := filepath.Join(bs.backupDir, entry.FileName)
		current := currentFileIdentity(file)
		if current == nil {
			manifest = dropEntry(manifest, entry.ID)
			report.DroppedEntries = append(report.DroppedEntries, entry.ID)
			continue
		}
		if entry.Status == "pending" {
			entry.Status = "published"
			entry.SizeBytes = current.Size
			entry.Identity = current
			manifest = upsertEntry(manifest, entry)
			report.PublishedPending = append(report.PublishedPending, entry.ID)
		}
	}

	known := make(map[string]struct{}, len(manifest.Entries))
	for _, e := range manifest.Entries {
		known[e.FileName] = struct{}{}
	}
	for _, item := range scan.Files {
		if _, ok := known[item.Name]; ok {
			continue
		}
		adopted := bs.adoptFile(item.Name)
		if adopted == nil {
			report.UnindexedFiles = append(report.UnindexedFiles, item.Name)
			continue
		}
		manifest = upsertEntry(manifest, *adopted)
		report.AdoptedFiles = append(report.AdoptedFiles, adopted.ID)
	}

	if m := readMarker(bs.stateDir); m != nil && !processIsAlive(m.PID) {
		removeFileIfExists(markerFilePath(bs.stateDir))
		report.StaleMarker = true
	}

	if err := saveManifest(bs.backupDir, manifest); err != nil {
		return nil, err
	}
	return report, nil
}

func (bs *BackupService) List(page, pageSize int, source string) BackupsResponse {
	manifest := loadManifest(bs.backupDir)
	sorted := sortEntries(manifest.Entries)
	filtered := make([]Backup, 0, len(sorted))
	var totalBytes int64
	for _, entry := range sorted {
		if entry.Status != "published" {
			continue
		}
		if currentFileIdentity(filepath.Join(bs.backupDir, entry.FileName)) == nil {
			continue
		}
		if source != "" && entry.Source != source {
			continue
		}
		bk := toDatabaseBackup(bs.backupDir, entry)
		totalBytes += bk.SizeBytes
		filtered = append(filtered, bk)
	}
	start := (page - 1) * pageSize
	end := start + pageSize
	var pageItems []Backup
	if start >= len(filtered) {
		pageItems = make([]Backup, 0)
	} else {
		if end > len(filtered) {
			end = len(filtered)
		}
		pageItems = filtered[start:end]
	}
	return BackupsResponse{
		Backups:    pageItems,
		Page:       page,
		PageSize:   pageSize,
		Total:      len(filtered),
		Directory:  bs.backupDir,
		TotalBytes: totalBytes,
	}
}

func (bs *BackupService) Get(id string) *Backup {
	entry := findEntry(loadManifest(bs.backupDir), id)
	if entry == nil || entry.Status != "published" {
		return nil
	}
	if currentFileIdentity(filepath.Join(bs.backupDir, entry.FileName)) == nil {
		return nil
	}
	bk := toDatabaseBackup(bs.backupDir, *entry)
	return &bk
}

func (bs *BackupService) publishEntry(entry BackupManifestEntry, temp, target string, report func(tasks.Progress)) (*BackupManifestEntry, error) {
	if err := saveManifest(bs.backupDir, upsertEntry(loadManifest(bs.backupDir), entry)); err != nil {
		return nil, err
	}
	if report != nil {
		report(tasks.Progress{Stage: "发布备份"})
	}
	if err := os.Chmod(temp, backupFileMode); err != nil {
		return nil, err
	}
	if err := os.Rename(temp, target); err != nil {
		return nil, err
	}
	identity := currentFileIdentity(target)
	if identity == nil {
		return nil, newBackupError("backup_invalid", "备份文件发布后读不到，请重新核实")
	}
	published := entry
	published.Status = "published"
	published.SizeBytes = identity.Size
	published.Identity = identity
	if err := saveManifest(bs.backupDir, upsertEntry(loadManifest(bs.backupDir), published)); err != nil {
		log.Printf("[hostdeck] 备份已发布但清单更新失败，将在下次核实时接管：%v", err)
	}
	return &published, nil
}

func (bs *BackupService) Create(ctx context.Context, source string, report func(tasks.Progress)) (*BackupCreated, error) {
	if err := ensurePrivateDirectory(bs.backupDir); err != nil {
		return nil, toCreateError(err, "备份")
	}
	if err := ensurePrivateDirectory(bs.stateDir); err != nil {
		return nil, toCreateError(err, "备份")
	}
	if _, err := bs.Reconcile(); err != nil {
		return nil, toCreateError(err, "备份")
	}
	if m := readMarker(bs.stateDir); m != nil && processIsAlive(m.PID) {
		return nil, newBackupError("backup_invalid", "已有备份正在进行，请等它结束")
	}
	if report != nil {
		report(tasks.Progress{Stage: "准备备份"})
	}

	var temp, backupID string
	defer func() {
		if backupID != "" {
			clearMarker(bs.stateDir, backupID)
		}
	}()

	_, _, sourceBytes, err := readSourceSize(bs.sourceFile)
	if err != nil {
		return nil, toCreateError(err, "备份")
	}
	required := requiredBytesFor(sourceBytes)
	avail, err := freeBytesAt(bs.backupDir)
	if err != nil {
		return nil, toCreateError(err, "备份")
	}
	if avail < required {
		return nil, newBackupError("too_large", fmt.Sprintf("备份空间不足：需要约 %s，备份目录可用 %s", formatBytes(required), formatBytes(avail)))
	}

	manifest := loadManifest(bs.backupDir)
	taken := make(map[string]struct{}, len(manifest.Entries))
	for _, e := range manifest.Entries {
		taken[e.ID] = struct{}{}
	}
	createdAt := time.Now().UnixMilli()
	id, fileName, err := allocateBackupFileName(bs.backupDir, createdAt, taken)
	if err != nil {
		return nil, err
	}
	backupID = id
	temp = tempFilePathFor(bs.backupDir, fileName)
	target, err := backupFilePathOf(bs.backupDir, fileName)
	if err != nil {
		return nil, err
	}
	if err := writeMarker(bs.stateDir, inProgressMarker{
		BackupID:  backupID,
		FileName:  fileName,
		StartedAt: createdAt,
		PID:       os.Getpid(),
	}); err != nil {
		return nil, toCreateError(err, "备份")
	}

	cleanupTemp := func(e error) (*BackupCreated, error) {
		if temp != "" {
			removeFileIfExists(temp)
		}
		return nil, toCreateError(e, "备份")
	}

	if err := runNativeBackup(ctx, bs.sourceFile, temp, "备份数据库", report); err != nil {
		return cleanupTemp(err)
	}
	if report != nil {
		report(tasks.Progress{Stage: "整理为自包含文件"})
	}
	if err := makeSelfContained(temp); err != nil {
		return cleanupTemp(err)
	}
	if report != nil {
		report(tasks.Progress{Stage: "校验备份完整性"})
	}
	content := inspectBackupContent(temp)
	if !content.Integrity.OK {
		return cleanupTemp(newBackupError("backup_invalid", "备份完整性校验未通过："+content.Integrity.Reason))
	}
	if content.StructureSignature == nil {
		return cleanupTemp(newBackupError("backup_invalid", "备份完整性校验未通过：读不到结构签名"))
	}
	sizeBytes, _ := backupFileSize(temp)
	if report != nil {
		report(tasks.Progress{Stage: "计算内容签名"})
	}
	contentSig, err := computeContentSignature(temp, func(done int64) {
		if report != nil {
			d, t := done, sizeBytes
			report(tasks.Progress{Stage: "计算内容签名", Current: &d, Total: &t})
		}
	})
	if err != nil {
		return cleanupTemp(err)
	}

	entry := BackupManifestEntry{
		ID:                   backupID,
		FileName:             fileName,
		CreatedAt:            createdAt,
		SizeBytes:            sizeBytes,
		Source:               source,
		ContentSignature:     contentSig,
		StructureSignature:   *content.StructureSignature,
		TableCount:           content.TableCount,
		RowCount:             nil,
		OriginalFileName:     nil,
		RestoreBlockedReason: content.RestoreBlockedReason,
		Status:               "pending",
		Identity:             nil,
	}
	published, err := bs.publishEntry(entry, temp, target, report)
	if err != nil {
		return cleanupTemp(err)
	}
	temp = ""

	if report != nil {
		one := int64(1)
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
	}
	return &BackupCreated{
		Backup:  toDatabaseBackup(bs.backupDir, *published),
		Message: "已创建备份 " + fileName,
	}, nil
}

func (bs *BackupService) ImportUpload(
	ctx context.Context,
	source io.Reader,
	declaredLength int64,
	originalFileName string,
	report func(tasks.Progress),
) (*BackupCreated, error) {
	if err := ensurePrivateDirectory(bs.backupDir); err != nil {
		return nil, toCreateError(err, "导入")
	}
	if err := ensurePrivateDirectory(bs.stateDir); err != nil {
		return nil, toCreateError(err, "导入")
	}
	if _, err := bs.Reconcile(); err != nil {
		return nil, toCreateError(err, "导入")
	}
	if m := readMarker(bs.stateDir); m != nil && processIsAlive(m.PID) {
		return nil, newBackupError("backup_invalid", "已有备份任务正在进行，请等它结束")
	}
	if report != nil {
		report(tasks.Progress{Stage: "准备导入"})
	}

	var uploadTemp, normalizedTemp, backupID string
	defer func() {
		if uploadTemp != "" {
			removeFileIfExists(uploadTemp)
		}
		if normalizedTemp != "" {
			removeFileIfExists(normalizedTemp)
		}
		if backupID != "" {
			clearMarker(bs.stateDir, backupID)
		}
	}()

	received, err := receiveBackupUpload(ctx, bs.backupDir, source, declaredLength, originalFileName, report)
	if err != nil {
		return nil, err
	}
	uploadTemp = received.TempFile

	if report != nil {
		report(tasks.Progress{Stage: "校验上传文件"})
	}
	valRes, err := bs.validator.Validate(ctx, bs.stateDir, uploadTemp)
	if err != nil {
		return nil, toCreateError(err, "导入")
	}
	if !valRes.OK {
		reason := valRes.Reason
		if reason == "" {
			reason = "上传文件校验未通过"
		}
		return nil, newBackupError("unsupported_format", reason)
	}

	required := requiredBytesFor(received.SizeBytes)
	avail, err := freeBytesAt(bs.backupDir)
	if err != nil {
		return nil, toCreateError(err, "导入")
	}
	if avail < required {
		return nil, newBackupError("too_large", fmt.Sprintf("导入空间不足：需要约 %s，备份目录可用 %s", formatBytes(required), formatBytes(avail)))
	}

	manifest := loadManifest(bs.backupDir)
	taken := make(map[string]struct{}, len(manifest.Entries))
	for _, e := range manifest.Entries {
		taken[e.ID] = struct{}{}
	}
	createdAt := time.Now().UnixMilli()
	id, fileName, err := allocateBackupFileName(bs.backupDir, createdAt, taken)
	if err != nil {
		return nil, err
	}
	backupID = id
	target, err := backupFilePathOf(bs.backupDir, fileName)
	if err != nil {
		return nil, err
	}
	normalizedTemp = tempFilePathFor(bs.backupDir, fileName)
	if err := writeMarker(bs.stateDir, inProgressMarker{
		BackupID:  backupID,
		FileName:  fileName,
		StartedAt: createdAt,
		PID:       os.Getpid(),
	}); err != nil {
		return nil, toCreateError(err, "导入")
	}

	if err := runNativeBackup(ctx, uploadTemp, normalizedTemp, "规范化上传文件", report); err != nil {
		return nil, toCreateError(err, "导入")
	}
	if err := makeSelfContained(normalizedTemp); err != nil {
		return nil, toCreateError(err, "导入")
	}
	content := inspectBackupContent(normalizedTemp)
	if !content.Integrity.OK {
		return nil, newBackupError("backup_invalid", "导入文件完整性校验未通过："+content.Integrity.Reason)
	}
	if content.StructureSignature == nil {
		return nil, newBackupError("backup_invalid", "导入文件完整性校验未通过：读不到结构签名")
	}
	sizeBytes, _ := backupFileSize(normalizedTemp)
	contentSig, err := computeContentSignature(normalizedTemp, nil)
	if err != nil {
		return nil, toCreateError(err, "导入")
	}

	entry := BackupManifestEntry{
		ID:                   backupID,
		FileName:             fileName,
		CreatedAt:            createdAt,
		SizeBytes:            sizeBytes,
		Source:               "import",
		ContentSignature:     contentSig,
		StructureSignature:   *content.StructureSignature,
		TableCount:           content.TableCount,
		RowCount:             nil,
		OriginalFileName:     received.OriginalFileName,
		RestoreBlockedReason: content.RestoreBlockedReason,
		Status:               "pending",
		Identity:             nil,
	}
	published, err := bs.publishEntry(entry, normalizedTemp, target, report)
	if err != nil {
		return nil, toCreateError(err, "导入")
	}
	normalizedTemp = ""

	return &BackupCreated{
		Backup:  toDatabaseBackup(bs.backupDir, *published),
		Message: "已导入备份 " + fileName,
	}, nil
}

func (bs *BackupService) Remove(items []BackupDeleteItem, protectedIDs map[string]struct{}) (*BackupDeleteResult, error) {
	if len(items) > BackupDeleteMax {
		return nil, newBackupError("backup_invalid", fmt.Sprintf("一次最多删除 %d 份备份", BackupDeleteMax))
	}
	if err := ensurePrivateDirectory(bs.backupDir); err != nil {
		return nil, err
	}
	if err := ensurePrivateDirectory(bs.stateDir); err != nil {
		return nil, err
	}
	manifest := loadManifest(bs.backupDir)
	marker := readMarker(bs.stateDir)
	deleted := make([]string, 0)
	failed := make([]BackupDeleteFailure, 0)
	handled := make(map[string]struct{}, len(items))
	next := manifest
	absSource, _ := filepath.Abs(bs.sourceFile)

	for _, item := range items {
		if _, dup := handled[item.ID]; dup {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "同一个备份 ID 重复出现"})
			continue
		}
		handled[item.ID] = struct{}{}
		entry := findEntry(manifest, item.ID)
		if entry == nil {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份不存在"})
			continue
		}
		if _, prot := protectedIDs[item.ID]; prot {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "该备份被恢复计划引用，不能删除"})
			continue
		}
		if marker != nil && marker.BackupID == item.ID {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "该备份正在创建中，不能删除"})
			continue
		}
		if entry.ContentSignature != item.ExpectedSignature {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份内容与预期签名不一致，已拒绝删除"})
			continue
		}
		file := filepath.Join(bs.backupDir, entry.FileName)
		absFile, _ := filepath.Abs(file)
		if absFile == absSource {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "目标不是备份文件，已拒绝删除"})
			continue
		}
		current := currentFileIdentity(file)
		if current == nil {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份文件不存在"})
			next = dropEntry(next, item.ID)
			continue
		}
		if entry.Identity != nil && !sameFileIdentity(*entry.Identity, *current) {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份文件在发布后被改动，已拒绝删除"})
			continue
		}
		if entry.Identity == nil {
			content := inspectBackupContent(file)
			if !content.Integrity.OK {
				failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份内容无法核实，已拒绝删除：" + content.Integrity.Reason})
				continue
			}
			sig, err := computeContentSignature(file, nil)
			if err != nil || sig != entry.ContentSignature {
				failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: "备份内容与清单记录不一致，已拒绝删除"})
				continue
			}
		}
		if err := removeBackupFile(bs.backupDir, file, *current); err != nil {
			failed = append(failed, BackupDeleteFailure{ID: item.ID, Message: err.Error()})
			continue
		}
		next = dropEntry(next, item.ID)
		deleted = append(deleted, item.ID)
	}
	if err := saveManifest(bs.backupDir, next); err != nil {
		return nil, err
	}
	return &BackupDeleteResult{Deleted: deleted, Failed: failed}, nil
}

// ReconcileBackupsAtStartup runs a conservative background reconciliation of the
// backup directory if it already exists.
func ReconcileBackupsAtStartup(cfg *config.Config) {
	if !fileExists(cfg.DatabaseBackupDir) {
		return
	}
	go func() {
		report, err := NewBackupService(cfg, nil).Reconcile()
		if err != nil {
			log.Printf("[hostdeck] 启动核实备份目录失败：%v", err)
			return
		}
		changed := len(report.RemovedTemporaryFiles) > 0 ||
			len(report.DroppedEntries) > 0 ||
			len(report.PublishedPending) > 0 ||
			len(report.AdoptedFiles) > 0 ||
			len(report.UnindexedFiles) > 0 ||
			len(report.SymbolicLinks) > 0 ||
			report.StaleMarker
		if changed {
			b, _ := json.Marshal(report)
			log.Printf("[hostdeck] 启动核实备份目录：%s", string(b))
		}
	}()
}
