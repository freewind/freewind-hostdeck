package gemini

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const (
	maxConfigFiles = 200
	maxConfigDepth = 4
	maxReadBytes   = 512 * 1024
)

var skippedTopDirs = map[string]bool{
	"antigravity":     true,
	"antigravity-cli": true,
	"tmp":             true,
	"history":         true,
	"sandbox":         true,
	"node_modules":    true,
	".git":            true,
}

var skippedSubDirs = map[string]bool{
	"node_modules":          true,
	".git":                  true,
	"skills.bak-202612051256": true,
}

type sourceMeta struct {
	id      string
	title   string
	dirName string
}

var orderedSources = []sourceMeta{
	{id: "antigravity", title: "Antigravity (IDE)", dirName: "antigravity"},
	{id: "antigravity-cli", title: "Antigravity CLI", dirName: "antigravity-cli"},
}

var sourceMetaMap = map[string]sourceMeta{
	"antigravity":     orderedSources[0],
	"antigravity-cli": orderedSources[1],
}

type ConfigFileEntry struct {
	RelativePath string  `json:"relativePath"`
	Name         string  `json:"name"`
	Size         int64   `json:"size"`
	MtimeMs      float64 `json:"mtimeMs"`
	Editable     bool    `json:"editable"`
	Sensitive    bool    `json:"sensitive"`
}

type SessionSourceSummary struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	DBPath       string `json:"dbPath"`
	Exists       bool   `json:"exists"`
	SessionCount int    `json:"sessionCount"`
}

type OverviewResponse struct {
	ConfigDir string                 `json:"configDir"`
	Exists    bool                   `json:"exists"`
	Files     []ConfigFileEntry      `json:"files"`
	Sources   []SessionSourceSummary `json:"sources"`
}

type FileContentResponse struct {
	RelativePath string  `json:"relativePath"`
	FullPath     string  `json:"fullPath"`
	Content      string  `json:"content"`
	Size         int64   `json:"size"`
	MtimeMs      float64 `json:"mtimeMs"`
	Editable     bool    `json:"editable"`
	Sensitive    bool    `json:"sensitive"`
	Truncated    bool    `json:"truncated"`
}

type SaveFileBody struct {
	RelativePath string `json:"relativePath"`
	Content      string `json:"content"`
}

type SessionSummary struct {
	ConversationID    string   `json:"conversationId"`
	Title             string   `json:"title"`
	Preview           string   `json:"preview"`
	StepCount         int      `json:"stepCount"`
	LastModifiedTime  string   `json:"lastModifiedTime"`
	LastUserInputTime string   `json:"lastUserInputTime"`
	WorkspaceUris     []string `json:"workspaceUris"`
	Status            string   `json:"status"`
	HasDetailDB       bool     `json:"hasDetailDb"`
}

type SessionsResponse struct {
	Source   string           `json:"source"`
	Title    string           `json:"title"`
	DBPath   string           `json:"dbPath"`
	Exists   bool             `json:"exists"`
	Sessions []SessionSummary `json:"sessions"`
}

type SessionExportResponse struct {
	Filename string  `json:"filename"`
	MimeType string  `json:"mimeType"`
	Content  string  `json:"content"`
	Note     *string `json:"note"`
}

type Service struct {
	configDir string
}

func NewService(configDir string) *Service {
	if configDir == "" {
		home, _ := os.UserHomeDir()
		configDir = filepath.Join(home, ".gemini")
	}
	return &Service{configDir: configDir}
}

func (s *Service) Close() error {
	return nil
}

func isSensitiveFile(relativePath string) bool {
	base := strings.ToLower(filepath.Base(relativePath))
	return base == "oauth_creds.json" ||
		strings.Contains(base, "oauth-token") ||
		strings.Contains(base, "oauth_token")
}

func isLikelyTextEditable(relativePath string) bool {
	if isSensitiveFile(relativePath) {
		return false
	}
	base := strings.ToLower(filepath.Base(relativePath))
	if base == "installation_id" || strings.HasPrefix(base, ".") {
		return false
	}
	switch filepath.Ext(base) {
	case "", ".md", ".json", ".txt", ".yaml", ".yml", ".toml", ".bak", ".ts", ".js":
		return true
	default:
		return false
	}
}

func assertPathInsideRoot(rootDir, relativePath string) (string, error) {
	cleaned := strings.TrimSpace(relativePath)
	if cleaned == "" || filepath.IsAbs(cleaned) {
		return "", httpx.BadRequest("文件路径必须为非空相对路径")
	}
	resolvedRoot, err := filepath.Abs(rootDir)
	if err != nil {
		return "", err
	}
	target := filepath.Clean(filepath.Join(resolvedRoot, cleaned))
	rel, err := filepath.Rel(resolvedRoot, target)
	if err != nil || rel == "" || rel == "." || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", httpx.Forbidden("不允许访问配置目录之外的路径")
	}
	return target, nil
}

func collectConfigFiles(rootDir string) []ConfigFileEntry {
	entries := make([]ConfigFileEntry, 0)
	var walk func(currentDir string, depth int)
	walk = func(currentDir string, depth int) {
		if depth > maxConfigDepth || len(entries) >= maxConfigFiles {
			return
		}
		dirents, err := os.ReadDir(currentDir)
		if err != nil {
			return
		}
		sort.Slice(dirents, func(i, j int) bool {
			return dirents[i].Name() < dirents[j].Name()
		})
		for _, item := range dirents {
			if len(entries) >= maxConfigFiles {
				break
			}
			name := item.Name()
			if item.IsDir() {
				if depth == 0 && skippedTopDirs[name] {
					continue
				}
				if skippedSubDirs[name] || strings.HasPrefix(name, "skills.bak-") {
					continue
				}
				walk(filepath.Join(currentDir, name), depth+1)
				continue
			}
			if !item.Type().IsRegular() {
				continue
			}
			fullPath := filepath.Join(currentDir, name)
			info, err := os.Stat(fullPath)
			if err != nil || info.IsDir() {
				continue
			}
			rel, err := filepath.Rel(rootDir, fullPath)
			if err != nil {
				continue
			}
			relSlash := filepath.ToSlash(rel)
			entries = append(entries, ConfigFileEntry{
				RelativePath: relSlash,
				Name:         name,
				Size:         info.Size(),
				MtimeMs:      float64(info.ModTime().UnixMilli()),
				Editable:     isLikelyTextEditable(relSlash),
				Sensitive:    isSensitiveFile(relSlash),
			})
		}
	}
	walk(rootDir, 0)
	sort.Slice(entries, func(i, j int) bool {
		aNested := strings.Contains(entries[i].RelativePath, "/")
		bNested := strings.Contains(entries[j].RelativePath, "/")
		if aNested != bNested {
			return !aNested
		}
		return entries[i].RelativePath < entries[j].RelativePath
	})
	return entries
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func countSessionsInDB(dbPath string) int {
	if !fileExists(dbPath) {
		return 0
	}
	conn, err := db.OpenReadOnly(dbPath)
	if err != nil {
		return 0
	}
	defer conn.Close()
	var cnt int
	if err := conn.QueryRow("SELECT COUNT(*) FROM conversation_summaries").Scan(&cnt); err != nil {
		return 0
	}
	return cnt
}

func (s *Service) GetOverview() OverviewResponse {
	exists := fileExists(s.configDir)
	files := []ConfigFileEntry{}
	if exists {
		files = collectConfigFiles(s.configDir)
	}
	sources := make([]SessionSourceSummary, 0, len(orderedSources))
	for _, meta := range orderedSources {
		dbPath := filepath.Join(s.configDir, meta.dirName, "conversation_summaries.db")
		dbExists := fileExists(dbPath)
		cnt := 0
		if dbExists {
			cnt = countSessionsInDB(dbPath)
		}
		sources = append(sources, SessionSourceSummary{
			ID:           meta.id,
			Title:        meta.title,
			DBPath:       dbPath,
			Exists:       dbExists,
			SessionCount: cnt,
		})
	}
	return OverviewResponse{
		ConfigDir: s.configDir,
		Exists:    exists,
		Files:     files,
		Sources:   sources,
	}
}

func maskSensitiveContent(relativePath string) string {
	return fmt.Sprintf("# 该文件 (%s) 包含认证凭据，出于安全策略已脱敏，不支持在线查看或编辑。", relativePath)
}

func (s *Service) ReadConfigFile(relativePath string) (FileContentResponse, error) {
	target, err := assertPathInsideRoot(s.configDir, relativePath)
	if err != nil {
		return FileContentResponse{}, err
	}
	info, err := os.Stat(target)
	if err != nil {
		return FileContentResponse{}, err
	}
	if info.IsDir() {
		return FileContentResponse{}, httpx.BadRequest("目标不是文件")
	}
	rel, err := filepath.Rel(s.configDir, target)
	if err != nil {
		return FileContentResponse{}, err
	}
	normalizedRel := filepath.ToSlash(rel)
	sensitive := isSensitiveFile(normalizedRel)
	editable := isLikelyTextEditable(normalizedRel)

	if sensitive {
		return FileContentResponse{
			RelativePath: normalizedRel,
			FullPath:     target,
			Content:      maskSensitiveContent(normalizedRel),
			Size:         info.Size(),
			MtimeMs:      float64(info.ModTime().UnixMilli()),
			Editable:     false,
			Sensitive:    true,
			Truncated:    false,
		}, nil
	}

	truncated := info.Size() > maxReadBytes
	data, err := os.ReadFile(target)
	if err != nil {
		return FileContentResponse{}, err
	}
	if truncated && len(data) > maxReadBytes {
		data = data[:maxReadBytes]
	}
	return FileContentResponse{
		RelativePath: normalizedRel,
		FullPath:     target,
		Content:      string(data),
		Size:         info.Size(),
		MtimeMs:      float64(info.ModTime().UnixMilli()),
		Editable:     editable && !truncated,
		Sensitive:    false,
		Truncated:    truncated,
	}, nil
}

func (s *Service) SaveConfigFile(relativePath, content string) (FileContentResponse, error) {
	if len(content) > 2_000_000 {
		return FileContentResponse{}, httpx.BadRequest("文件内容超过 2MB 上限")
	}
	target, err := assertPathInsideRoot(s.configDir, relativePath)
	if err != nil {
		return FileContentResponse{}, err
	}
	rel, err := filepath.Rel(s.configDir, target)
	if err != nil {
		return FileContentResponse{}, err
	}
	normalizedRel := filepath.ToSlash(rel)
	if isSensitiveFile(normalizedRel) {
		return FileContentResponse{}, httpx.Forbidden("凭据文件禁止在线修改")
	}
	if !isLikelyTextEditable(normalizedRel) {
		return FileContentResponse{}, httpx.Forbidden("该文件类型为只读，不支持编辑")
	}
	if strings.EqualFold(filepath.Ext(normalizedRel), ".json") {
		var tmp any
		if err := json.Unmarshal([]byte(content), &tmp); err != nil {
			return FileContentResponse{}, httpx.BadRequest("JSON 格式不合法，请检查后再保存")
		}
	}
	info, err := os.Stat(target)
	if err != nil {
		return FileContentResponse{}, err
	}
	if info.IsDir() {
		return FileContentResponse{}, httpx.BadRequest("目标不是文件")
	}
	if err := os.WriteFile(target, []byte(content), info.Mode().Perm()); err != nil {
		return FileContentResponse{}, err
	}
	return s.ReadConfigFile(normalizedRel)
}

func parseWorkspaceUris(raw string) []string {
	var parsed []any
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return []string{}
	}
	out := make([]string, 0, len(parsed))
	for _, item := range parsed {
		if sv, ok := item.(string); ok {
			out = append(out, sv)
		}
	}
	return out
}

func nullStr(ns sql.NullString) string {
	if ns.Valid {
		return ns.String
	}
	return ""
}

func nullInt(ni sql.NullInt64) int {
	if ni.Valid {
		return int(ni.Int64)
	}
	return 0
}

func (s *Service) ListSessions(source, query string) (SessionsResponse, error) {
	meta, ok := sourceMetaMap[source]
	if !ok {
		return SessionsResponse{}, httpx.BadRequest("不支持的会话来源：" + source)
	}
	sourceDir := filepath.Join(s.configDir, meta.dirName)
	dbPath := filepath.Join(sourceDir, "conversation_summaries.db")
	if !fileExists(dbPath) {
		return SessionsResponse{
			Source:   source,
			Title:    meta.title,
			DBPath:   dbPath,
			Exists:   false,
			Sessions: []SessionSummary{},
		}, nil
	}

	conn, err := db.OpenReadOnly(dbPath)
	if err != nil {
		return SessionsResponse{}, err
	}
	defer conn.Close()

	trimmed := strings.TrimSpace(query)
	var rows *sql.Rows
	if trimmed != "" {
		like := "%" + trimmed + "%"
		rows, err = conn.Query(
			`SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status
			 FROM conversation_summaries
			 WHERE title LIKE ? OR preview LIKE ? OR workspace_uris LIKE ?
			 ORDER BY last_modified_time DESC
			 LIMIT 200`,
			like, like, like,
		)
	} else {
		rows, err = conn.Query(
			`SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status
			 FROM conversation_summaries
			 ORDER BY last_modified_time DESC
			 LIMIT 200`,
		)
	}
	if err != nil {
		return SessionsResponse{}, err
	}
	defer rows.Close()

	sessions := make([]SessionSummary, 0)
	for rows.Next() {
		var convID, title, preview, lastMod, lastInput, wsUris, status sql.NullString
		var stepCount sql.NullInt64
		if err := rows.Scan(&convID, &title, &preview, &stepCount, &lastMod, &lastInput, &wsUris, &status); err != nil {
			return SessionsResponse{}, err
		}
		cid := nullStr(convID)
		detailPath := filepath.Join(sourceDir, "conversations", cid+".db")
		sessions = append(sessions, SessionSummary{
			ConversationID:    cid,
			Title:             nullStr(title),
			Preview:           nullStr(preview),
			StepCount:         nullInt(stepCount),
			LastModifiedTime:  nullStr(lastMod),
			LastUserInputTime: nullStr(lastInput),
			WorkspaceUris:     parseWorkspaceUris(nullStr(wsUris)),
			Status:            nullStr(status),
			HasDetailDB:       fileExists(detailPath),
		})
	}
	if err := rows.Err(); err != nil {
		return SessionsResponse{}, err
	}

	return SessionsResponse{
		Source:   source,
		Title:    meta.title,
		DBPath:   dbPath,
		Exists:   true,
		Sessions: sessions,
	}, nil
}

var reNonFileChars = regexp.MustCompile(`[^a-zA-Z0-9\p{Han}_-]+`)

func sanitizeFilePart(value string) string {
	s := reNonFileChars.ReplaceAllString(value, "-")
	s = strings.Trim(s, "-")
	runes := []rune(s)
	if len(runes) > 48 {
		runes = runes[:48]
	}
	if len(runes) == 0 {
		return "session"
	}
	return string(runes)
}

func (s *Service) ExportSession(source, conversationID, format string) (SessionExportResponse, error) {
	meta, ok := sourceMetaMap[source]
	if !ok {
		return SessionExportResponse{}, httpx.BadRequest("不支持的会话来源：" + source)
	}
	if format != "json" && format != "markdown" {
		return SessionExportResponse{}, httpx.BadRequest("不支持的导出格式：" + format)
	}
	if conversationID == "" ||
		strings.Contains(conversationID, "/") ||
		strings.Contains(conversationID, "\\") ||
		strings.Contains(conversationID, "..") {
		return SessionExportResponse{}, httpx.BadRequest("会话 ID 格式无效")
	}

	sourceDir := filepath.Join(s.configDir, meta.dirName)
	summaryDBPath := filepath.Join(sourceDir, "conversation_summaries.db")
	if !fileExists(summaryDBPath) {
		return SessionExportResponse{}, httpx.NotFound("会话索引数据库不存在")
	}

	conn, err := db.OpenReadOnly(summaryDBPath)
	if err != nil {
		return SessionExportResponse{}, err
	}
	defer conn.Close()

	var convID, titleNS, previewNS, lastModNS, lastInputNS, wsUrisNS, statusNS sql.NullString
	var stepCountNI sql.NullInt64
	err = conn.QueryRow(
		`SELECT conversation_id, title, preview, step_count, last_modified_time, last_user_input_time, workspace_uris, status
		 FROM conversation_summaries
		 WHERE conversation_id = ?`,
		conversationID,
	).Scan(&convID, &titleNS, &previewNS, &stepCountNI, &lastModNS, &lastInputNS, &wsUrisNS, &statusNS)
	if err != nil {
		if err == sql.ErrNoRows {
			return SessionExportResponse{}, httpx.NotFound("未找到指定会话")
		}
		return SessionExportResponse{}, err
	}

	type ftsChunk struct {
		ChunkIndex        int    `json:"chunkIndex"`
		Workspace         string `json:"workspace"`
		UserBody          string `json:"userBody"`
		AgentBody         string `json:"agentBody"`
		LastStepCreatedAt string `json:"lastStepCreatedAt"`
	}
	chunks := make([]ftsChunk, 0)
	if ftsRows, ftsErr := conn.Query(
		`SELECT chunk_index, workspace, user_body, agent_body, last_step_created_at
		 FROM conversations_fts
		 WHERE conversation_id = ?
		 ORDER BY CAST(chunk_index AS INTEGER) ASC`,
		conversationID,
	); ftsErr == nil {
		defer ftsRows.Close()
		for ftsRows.Next() {
			var idx sql.NullInt64
			var ws, ub, ab, lastAt sql.NullString
			if scanErr := ftsRows.Scan(&idx, &ws, &ub, &ab, &lastAt); scanErr == nil {
				chunks = append(chunks, ftsChunk{
					ChunkIndex:        nullInt(idx),
					Workspace:         nullStr(ws),
					UserBody:          nullStr(ub),
					AgentBody:         nullStr(ab),
					LastStepCreatedAt: nullStr(lastAt),
				})
			}
		}
	}

	detailDBPath := filepath.Join(sourceDir, "conversations", conversationID+".db")
	detailExists := fileExists(detailDBPath)
	detailSteps := make([]map[string]any, 0)
	if detailExists {
		if detailConn, dErr := db.OpenReadOnly(detailDBPath); dErr == nil {
			defer detailConn.Close()
			if sRows, sErr := detailConn.Query(
				"SELECT idx, step_type, status, step_format, length(metadata) AS metadata_bytes, length(step_payload) AS payload_bytes FROM steps ORDER BY idx ASC",
			); sErr == nil {
				defer sRows.Close()
				for sRows.Next() {
					var idx, metaBytes, payloadBytes sql.NullInt64
					var stepType, st, stepFormat sql.NullString
					if scanErr := sRows.Scan(&idx, &stepType, &st, &stepFormat, &metaBytes, &payloadBytes); scanErr == nil {
						detailSteps = append(detailSteps, map[string]any{
							"idx":            nullInt(idx),
							"step_type":      nullStr(stepType),
							"status":         nullStr(st),
							"step_format":    nullStr(stepFormat),
							"metadata_bytes": nullInt(metaBytes),
							"payload_bytes":  nullInt(payloadBytes),
						})
					}
				}
			}
		}
	}

	title := nullStr(titleNS)
	if title == "" {
		title = conversationID
	}
	workspaceUris := parseWorkspaceUris(nullStr(wsUrisNS))
	idPrefix := conversationID
	if len(idPrefix) > 8 {
		idPrefix = idPrefix[:8]
	}
	baseName := fmt.Sprintf("%s-%s-%s", source, sanitizeFilePart(title), idPrefix)
	noteStr := "当前版本基于 conversation_summaries 与全文索引文本导出；单会话 DB 中的 Protobuf 二进制步骤解码将在后续完善。"

	if format == "json" {
		payload := map[string]any{
			"source":            source,
			"sourceTitle":       meta.title,
			"exportedAt":        time.Now().UTC().Format(time.RFC3339Nano),
			"conversationId":    conversationID,
			"title":             title,
			"preview":           nullStr(previewNS),
			"stepCount":         nullInt(stepCountNI),
			"lastModifiedTime":  nullStr(lastModNS),
			"lastUserInputTime": nullStr(lastInputNS),
			"workspaceUris":     workspaceUris,
			"status":            nullStr(statusNS),
			"chunks":            chunks,
			"detailDb": map[string]any{
				"exists":      detailExists,
				"path":        detailDBPath,
				"stepSummary": detailSteps,
			},
		}
		encoded, err := json.MarshalIndent(payload, "", "  ")
		if err != nil {
			return SessionExportResponse{}, err
		}
		return SessionExportResponse{
			Filename: baseName + ".json",
			MimeType: "application/json;charset=utf-8",
			Content:  string(encoded),
			Note:     &noteStr,
		}, nil
	}

	mdLines := []string{
		"# " + title,
		"",
		fmt.Sprintf("- **来源**: %s (`%s`)", meta.title, source),
		fmt.Sprintf("- **会话 ID**: `%s`", conversationID),
		fmt.Sprintf("- **最后更新**: %s", nullStr(lastModNS)),
		fmt.Sprintf("- **步数**: %d", nullInt(stepCountNI)),
	}
	if len(workspaceUris) > 0 {
		mdLines = append(mdLines, "- **工作区**: "+strings.Join(workspaceUris, ", "))
	}
	mdLines = append(mdLines, "")

	if len(chunks) > 0 {
		for _, chunk := range chunks {
			ub := strings.TrimSpace(chunk.UserBody)
			ab := strings.TrimSpace(chunk.AgentBody)
			if ub != "" {
				mdLines = append(mdLines, "## User", "", ub, "")
			}
			if ab != "" {
				mdLines = append(mdLines, "## Assistant", "", ab, "")
			}
		}
	} else {
		preview := strings.TrimSpace(nullStr(previewNS))
		if preview != "" {
			mdLines = append(mdLines, "## 摘要预览", "", preview, "")
		} else {
			mdLines = append(mdLines, "_暂无可用文本内容_", "")
		}
	}

	return SessionExportResponse{
		Filename: baseName + ".md",
		MimeType: "text/markdown;charset=utf-8",
		Content:  strings.Join(mdLines, "\n"),
		Note:     &noteStr,
	}, nil
}
