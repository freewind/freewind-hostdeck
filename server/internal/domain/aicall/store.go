package aicall

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const callSchema = `
CREATE TABLE IF NOT EXISTS ai_call_persona (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	system_prompt TEXT NOT NULL DEFAULT '',
	provider_id TEXT,
	model_id TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_call_session (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'idle',
	entries TEXT NOT NULL DEFAULT '',
	request_id TEXT,
	interrupted_at INTEGER,
	persona_id TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	finished_at INTEGER
);
CREATE TABLE IF NOT EXISTS ai_call_message (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	role TEXT NOT NULL,
	body TEXT NOT NULL,
	seq INTEGER NOT NULL,
	interrupted INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_call_message_session
	ON ai_call_message (session_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_call_request
	ON ai_call_session (request_id) WHERE request_id IS NOT NULL;
`

const sessionSelectSQL = `
SELECT s.id, s.title, s.status, s.entries, s.request_id, s.interrupted_at, s.persona_id, s.created_at, s.updated_at, s.finished_at,
  (SELECT COUNT(*) FROM ai_call_message m WHERE m.session_id = s.id) AS message_count
FROM ai_call_session s
`

func initCallTables(conn *sql.DB) error {
	if _, err := conn.Exec(callSchema); err != nil {
		return err
	}
	hasPersona, err := db.HasColumn(conn, "ai_call_session", "persona_id")
	if err != nil {
		return err
	}
	if !hasPersona {
		if _, err := conn.Exec(`ALTER TABLE ai_call_session ADD COLUMN persona_id TEXT`); err != nil {
			return err
		}
	}
	_, err = conn.Exec(`UPDATE ai_call_session SET status='unknown', updated_at=? WHERE status='running'`, time.Now().UnixMilli())
	return err
}

func isValidStatus(s string) bool {
	return s == "idle" || s == "running" || s == "done" || s == "unknown"
}

// --- Persona store ---

func scanPersona(scanner interface{ Scan(dest ...any) error }) (Persona, error) {
	var p Persona
	var prov, model sql.NullString
	if err := scanner.Scan(&p.ID, &p.Name, &p.SystemPrompt, &prov, &model, &p.CreatedAt, &p.UpdatedAt); err != nil {
		return Persona{}, err
	}
	if prov.Valid {
		v := prov.String
		p.ProviderID = &v
	}
	if model.Valid {
		v := model.String
		p.ModelID = &v
	}
	return p, nil
}

func (s *Service) ListPersonas() ([]Persona, error) {
	rows, err := s.db.Query(`SELECT id, name, system_prompt, provider_id, model_id, created_at, updated_at FROM ai_call_persona ORDER BY created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Persona, 0)
	for rows.Next() {
		p, err := scanPersona(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Service) RequirePersona(id string) (Persona, error) {
	row := s.db.QueryRow(`SELECT id, name, system_prompt, provider_id, model_id, created_at, updated_at FROM ai_call_persona WHERE id = ?`, id)
	p, err := scanPersona(row)
	if err == sql.ErrNoRows {
		return Persona{}, httpx.NotFound("这次通话的角色已被删除，请新建通话")
	}
	return p, err
}

func validatePersonaInput(in PersonaInput) error {
	trimmed := strings.TrimSpace(in.Name)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > 60 {
		return httpx.BadRequest("角色名称必填且不超过 60 字符")
	}
	if utf8.RuneCountInString(in.SystemPrompt) > 8000 {
		return httpx.BadRequest("提示词不能超过 8000 字符")
	}
	if in.ProviderID != nil && len(*in.ProviderID) > 256 {
		return httpx.BadRequest("providerId 过长")
	}
	if in.ModelID != nil && len(*in.ModelID) > 256 {
		return httpx.BadRequest("modelId 过长")
	}
	return nil
}

func nullableString(p *string) any {
	if p == nil {
		return nil
	}
	return *p
}

func (s *Service) CreatePersona(in PersonaInput) (Persona, error) {
	if err := validatePersonaInput(in); err != nil {
		return Persona{}, err
	}
	id := uuid.NewString()
	now := time.Now().UnixMilli()
	_, err := s.db.Exec(
		`INSERT INTO ai_call_persona (id, name, system_prompt, provider_id, model_id, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, strings.TrimSpace(in.Name), in.SystemPrompt, nullableString(in.ProviderID), nullableString(in.ModelID), now, now,
	)
	if err != nil {
		return Persona{}, err
	}
	return s.RequirePersona(id)
}

func (s *Service) UpdatePersona(id string, in PersonaInput) (Persona, error) {
	if err := validatePersonaInput(in); err != nil {
		return Persona{}, err
	}
	if _, err := s.RequirePersona(id); err != nil {
		return Persona{}, err
	}
	_, err := s.db.Exec(
		`UPDATE ai_call_persona SET name=?, system_prompt=?, provider_id=?, model_id=?, updated_at=? WHERE id=?`,
		strings.TrimSpace(in.Name), in.SystemPrompt, nullableString(in.ProviderID), nullableString(in.ModelID), time.Now().UnixMilli(), id,
	)
	if err != nil {
		return Persona{}, err
	}
	return s.RequirePersona(id)
}

func (s *Service) DeletePersona(id string) error {
	if _, err := s.RequirePersona(id); err != nil {
		return err
	}
	_, err := s.db.Exec(`DELETE FROM ai_call_persona WHERE id=?`, id)
	return err
}

// --- Call Session & Message store ---

type sessionRow struct {
	session CallSession
	entries string
}

func scanSessionRow(scanner interface{ Scan(dest ...any) error }) (sessionRow, error) {
	var cs CallSession
	var entries string
	var reqID, personaID sql.NullString
	var interruptedAt, finishedAt sql.NullInt64
	if err := scanner.Scan(
		&cs.ID, &cs.Title, &cs.Status, &entries, &reqID, &interruptedAt,
		&personaID, &cs.CreatedAt, &cs.UpdatedAt, &finishedAt, &cs.MessageCount,
	); err != nil {
		return sessionRow{}, err
	}
	if !isValidStatus(cs.Status) {
		return sessionRow{}, httpx.Internal("通话记录状态非法")
	}
	if interruptedAt.Valid {
		v := interruptedAt.Int64
		cs.InterruptedAt = &v
	}
	if finishedAt.Valid {
		v := finishedAt.Int64
		cs.FinishedAt = &v
	}
	if personaID.Valid {
		v := personaID.String
		cs.PersonaID = &v
	}
	return sessionRow{session: cs, entries: entries}, nil
}

func (s *Service) readSessionRow(sessionID string) (sessionRow, error) {
	row := s.db.QueryRow(sessionSelectSQL+` WHERE s.id = ?`, sessionID)
	sr, err := scanSessionRow(row)
	if err == sql.ErrNoRows {
		return sessionRow{}, httpx.NotFound("通话记录不存在")
	}
	return sr, err
}

func defaultCallTitle(now time.Time) string {
	return fmt.Sprintf("通话 %d月%d日 %02d:%02d", int(now.Month()), now.Day(), now.Hour(), now.Minute())
}

func (s *Service) ListSessions() ([]CallSession, error) {
	rows, err := s.db.Query(sessionSelectSQL + ` ORDER BY s.updated_at DESC LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]CallSession, 0)
	for rows.Next() {
		sr, err := scanSessionRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sr.session)
	}
	return out, rows.Err()
}

func (s *Service) GetSession(sessionID string) (CallSession, error) {
	sr, err := s.readSessionRow(sessionID)
	if err != nil {
		return CallSession{}, err
	}
	return sr.session, nil
}

func (s *Service) CreateSession(title *string, personaID string) (CallSession, error) {
	now := time.Now()
	nowMs := now.UnixMilli()
	trimmed := ""
	if title != nil {
		trimmed = strings.TrimSpace(*title)
	}
	if utf8.RuneCountInString(trimmed) > TitleMax {
		return CallSession{}, httpx.BadRequest("通话标题过长")
	}
	if trimmed == "" {
		trimmed = defaultCallTitle(now)
	}
	id := uuid.NewString()
	_, err := s.db.Exec(
		`INSERT INTO ai_call_session(
		   id, title, status, entries, request_id, interrupted_at,
		   persona_id, created_at, updated_at, finished_at
		 ) VALUES (?, ?, 'idle', '', NULL, NULL, ?, ?, ?, NULL)`,
		id, trimmed, personaID, nowMs, nowMs,
	)
	if err != nil {
		return CallSession{}, err
	}
	return s.GetSession(id)
}

func (s *Service) RenameSession(sessionID, title string) (CallSession, error) {
	trimmed := strings.TrimSpace(title)
	if trimmed == "" {
		return CallSession{}, httpx.BadRequest("通话标题不能为空")
	}
	if utf8.RuneCountInString(trimmed) > TitleMax {
		return CallSession{}, httpx.BadRequest("通话标题过长")
	}
	if _, err := s.readSessionRow(sessionID); err != nil {
		return CallSession{}, err
	}
	_, err := s.db.Exec(`UPDATE ai_call_session SET title = ?, updated_at = ? WHERE id = ?`, trimmed, time.Now().UnixMilli(), sessionID)
	if err != nil {
		return CallSession{}, err
	}
	return s.GetSession(sessionID)
}

func (s *Service) FinishSession(sessionID string) (CallSession, error) {
	if _, err := s.readSessionRow(sessionID); err != nil {
		return CallSession{}, err
	}
	now := time.Now().UnixMilli()
	_, err := s.db.Exec(`UPDATE ai_call_session SET finished_at = ?, updated_at = ? WHERE id = ?`, now, now, sessionID)
	if err != nil {
		return CallSession{}, err
	}
	return s.GetSession(sessionID)
}

func (s *Service) DeleteSession(sessionID string) error {
	sr, err := s.readSessionRow(sessionID)
	if err != nil {
		return err
	}
	if sr.session.Status == "running" {
		return httpx.Conflict("通话正在进行，请先停止再删除")
	}
	err = db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM ai_call_message WHERE session_id = ?`, sessionID); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM ai_call_session WHERE id = ?`, sessionID)
		return err
	})
	if err == nil {
		s.disposeCallSession(sessionID)
	}
	return err
}

func (s *Service) ListMessages(sessionID string, limit int) ([]CallMessage, error) {
	if _, err := s.readSessionRow(sessionID); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > MessageLimit {
		limit = MessageLimit
	}
	rows, err := s.db.Query(
		`SELECT id, role, body, interrupted, created_at FROM ai_call_message WHERE session_id = ? ORDER BY seq DESC LIMIT ?`,
		sessionID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]CallMessage, 0)
	for rows.Next() {
		var m CallMessage
		var interrupted int
		if err := rows.Scan(&m.ID, &m.Role, &m.Body, &interrupted, &m.CreatedAt); err != nil {
			return nil, err
		}
		if m.Role != "agent" {
			m.Role = "user"
		}
		m.Interrupted = interrupted == 1
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, nil
}

type lastMsgRow struct {
	id   string
	role string
}

func (s *Service) lastMessageRow(sessionID string) *lastMsgRow {
	var r lastMsgRow
	err := s.db.QueryRow(
		`SELECT id, role FROM ai_call_message WHERE session_id = ? ORDER BY seq DESC LIMIT 1`,
		sessionID,
	).Scan(&r.id, &r.role)
	if err != nil {
		return nil
	}
	return &r
}

func (s *Service) appendCallMessage(sessionID, role, body string) (CallMessage, error) {
	if strings.TrimSpace(body) == "" {
		return CallMessage{}, httpx.BadRequest("消息内容不能为空")
	}
	if utf8.RuneCountInString(body) > BodyMax {
		return CallMessage{}, httpx.BadRequest("消息内容过长")
	}
	if _, err := s.readSessionRow(sessionID); err != nil {
		return CallMessage{}, err
	}
	if role != "agent" {
		role = "user"
	}
	now := time.Now().UnixMilli()
	var msg CallMessage
	err := db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		var nextSeq int
		_ = tx.QueryRow(`SELECT COALESCE(MAX(seq), 0) + 1 FROM ai_call_message WHERE session_id = ?`, sessionID).Scan(&nextSeq)
		if nextSeq <= 0 {
			nextSeq = 1
		}
		id := uuid.NewString()
		if _, err := tx.Exec(
			`INSERT INTO ai_call_message(id, session_id, role, body, seq, interrupted, created_at)
			 VALUES (?, ?, ?, ?, ?, 0, ?)`,
			id, sessionID, role, body, nextSeq, now,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE ai_call_session SET updated_at = ? WHERE id = ?`, now, sessionID); err != nil {
			return err
		}
		msg = CallMessage{
			ID:          id,
			Role:        role,
			Body:        body,
			Interrupted: false,
			CreatedAt:   now,
		}
		return nil
	})
	return msg, err
}

func (s *Service) saveCallAnswer(sessionID, answer string) error {
	if strings.TrimSpace(answer) == "" || utf8.RuneCountInString(answer) > BodyMax {
		return nil
	}
	last := s.lastMessageRow(sessionID)
	if last != nil && last.role == "agent" {
		_, err := s.db.Exec(`UPDATE ai_call_message SET body = ? WHERE id = ?`, answer, last.id)
		return err
	}
	if _, err := s.appendCallMessage(sessionID, "agent", answer); err != nil {
		return err
	}
	_, err := s.db.Exec(`UPDATE ai_call_session SET updated_at = ? WHERE id = ?`, time.Now().UnixMilli(), sessionID)
	return err
}

func (s *Service) startCallRun(sessionID string, requestID *string) error {
	if _, err := s.readSessionRow(sessionID); err != nil {
		return err
	}
	var reqArg any
	if requestID != nil {
		reqArg = *requestID
	}
	_, err := s.db.Exec(
		`UPDATE ai_call_session
		 SET status = 'running', request_id = ?, interrupted_at = NULL, finished_at = NULL, updated_at = ?
		 WHERE id = ?`,
		reqArg, time.Now().UnixMilli(), sessionID,
	)
	return err
}

func (s *Service) finishCallRun(sessionID, status string, answer *string) error {
	now := time.Now().UnixMilli()
	if answer != nil && strings.TrimSpace(*answer) != "" {
		if err := s.saveCallAnswer(sessionID, *answer); err != nil {
			return err
		}
	}
	sr, err := s.readSessionRow(sessionID)
	if err != nil {
		return err
	}
	if status == "unknown" && sr.session.InterruptedAt != nil {
		if last := s.lastMessageRow(sessionID); last != nil && last.role == "agent" {
			_, _ = s.db.Exec(`UPDATE ai_call_message SET interrupted = 1 WHERE id = ?`, last.id)
		}
	}
	_, err = s.db.Exec(
		`UPDATE ai_call_session SET status = ?, request_id = NULL, updated_at = ? WHERE id = ? AND status = 'running'`,
		status, now, sessionID,
	)
	return err
}

func (s *Service) markCallInterrupted(sessionID string) {
	_, _ = s.db.Exec(`UPDATE ai_call_session SET interrupted_at = ? WHERE id = ?`, time.Now().UnixMilli(), sessionID)
}

func (s *Service) findCallSessionByRequestID(requestID string) (bool, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM ai_call_session WHERE request_id = ?`, requestID).Scan(&id)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}

func (s *Service) readCallEntries(sessionID string) (string, error) {
	sr, err := s.readSessionRow(sessionID)
	if err != nil {
		return "", err
	}
	return sr.entries, nil
}

func (s *Service) saveCallEntries(sessionID, entries string) error {
	if len(entries) > EntriesMaxLen {
		return httpx.Conflict("通话历史过大，无法继续保存上下文；请开始新的通话")
	}
	_, err := s.db.Exec(`UPDATE ai_call_session SET entries = ?, updated_at = ? WHERE id = ?`, entries, time.Now().UnixMilli(), sessionID)
	return err
}
