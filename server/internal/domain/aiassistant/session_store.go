package aiassistant

import (
	"database/sql"
	"encoding/json"
	"time"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const (
	sessionRetentionMs = 30 * 24 * 60 * 60 * 1000
	sessionListLimit   = 50
)

const sessionTableSchema = `
CREATE TABLE IF NOT EXISTS ai_assistant_session (
	id TEXT PRIMARY KEY,
	settings_snapshot TEXT NOT NULL,
	messages TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL DEFAULT 'idle',
	request_id TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
`

func initSessionTable(conn *sql.DB) error {
	if _, err := conn.Exec(sessionTableSchema); err != nil {
		return err
	}
	hasReqID, err := db.HasColumn(conn, "ai_assistant_session", "request_id")
	if err != nil {
		return err
	}
	if !hasReqID {
		if _, err := conn.Exec(`ALTER TABLE ai_assistant_session ADD COLUMN request_id TEXT`); err != nil {
			return err
		}
	}
	if _, err := conn.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_assistant_session_request ON ai_assistant_session (request_id) WHERE request_id IS NOT NULL`); err != nil {
		return err
	}
	// Mark orphan running sessions from previous process as unknown.
	_, err = conn.Exec(`UPDATE ai_assistant_session SET status='unknown', updated_at=? WHERE status='running'`, time.Now().UnixMilli())
	return err
}

type storedSessionSnapshot struct {
	ID               string
	SettingsSnapshot any
	Messages         []any
	Status           string
	RequestID        *string
	CreatedAt        int64
	UpdatedAt        int64
}

func scanSessionRow(scanner interface {
	Scan(dest ...any) error
}) (storedSessionSnapshot, error) {
	var id, settingsRaw, messagesRaw, status string
	var reqID sql.NullString
	var createdAt, updatedAt int64
	if err := scanner.Scan(&id, &settingsRaw, &messagesRaw, &status, &reqID, &createdAt, &updatedAt); err != nil {
		return storedSessionSnapshot{}, err
	}
	if !isValidSessionStatus(status) {
		return storedSessionSnapshot{}, httpx.Internal("会话记录状态非法")
	}
	var settingsSnap any
	_ = json.Unmarshal([]byte(settingsRaw), &settingsSnap)
	var messages []any
	_ = json.Unmarshal([]byte(messagesRaw), &messages)
	if messages == nil {
		messages = []any{}
	}
	var reqPtr *string
	if reqID.Valid {
		v := reqID.String
		reqPtr = &v
	}
	return storedSessionSnapshot{
		ID:               id,
		SettingsSnapshot: settingsSnap,
		Messages:         messages,
		Status:           status,
		RequestID:        reqPtr,
		CreatedAt:        createdAt,
		UpdatedAt:        updatedAt,
	}, nil
}

func (s *Service) applySessionRetention() {
	cutoff := time.Now().UnixMilli() - sessionRetentionMs
	_, _ = s.db.Exec(`DELETE FROM ai_assistant_session WHERE updated_at < ? AND status <> 'running'`, cutoff)
}

func (s *Service) saveSessionRecord(id string, settingsSnap any, status string, createdAt, updatedAt int64) error {
	s.applySessionRetention()
	if status == "" {
		status = "idle"
	}
	snapJSON, err := json.Marshal(settingsSnap)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		`INSERT INTO ai_assistant_session(id, settings_snapshot, messages, status, created_at, updated_at)
		 VALUES(?, ?, '[]', ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   settings_snapshot=excluded.settings_snapshot,
		   messages=excluded.messages,
		   status=excluded.status,
		   updated_at=excluded.updated_at`,
		id, string(snapJSON), status, createdAt, updatedAt,
	)
	return err
}

func (s *Service) findSessionByRequestID(requestID string) (*storedSessionSnapshot, error) {
	row := s.db.QueryRow(`SELECT id, settings_snapshot, messages, status, request_id, created_at, updated_at FROM ai_assistant_session WHERE request_id=?`, requestID)
	snap, err := scanSessionRow(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &snap, nil
}

func (s *Service) readSessionRecord(id string) (storedSessionSnapshot, error) {
	row := s.db.QueryRow(`SELECT id, settings_snapshot, messages, status, request_id, created_at, updated_at FROM ai_assistant_session WHERE id=?`, id)
	snap, err := scanSessionRow(row)
	if err == sql.ErrNoRows {
		return storedSessionSnapshot{}, httpx.NotFound("会话不存在")
	}
	return snap, err
}

func (s *Service) ListSessions() ([]SessionSummary, error) {
	rows, err := s.db.Query(`SELECT id, settings_snapshot, messages, status, request_id, created_at, updated_at FROM ai_assistant_session ORDER BY updated_at DESC LIMIT ?`, sessionListLimit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]SessionSummary, 0)
	for rows.Next() {
		snap, err := scanSessionRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, SessionSummary{
			ID:           snap.ID,
			CreatedAt:    snap.CreatedAt,
			UpdatedAt:    snap.UpdatedAt,
			Status:       snap.Status,
			MessageCount: len(snap.Messages),
		})
	}
	return out, rows.Err()
}

func (s *Service) ClearSessionRecord(id string) error {
	var status string
	err := s.db.QueryRow(`SELECT status FROM ai_assistant_session WHERE id=?`, id).Scan(&status)
	if err == sql.ErrNoRows {
		return httpx.NotFound("会话不存在")
	}
	if err != nil {
		return err
	}
	if status == "running" {
		return httpx.Conflict("会话正在执行，请先中止再清空")
	}
	res, err := s.db.Exec(`DELETE FROM ai_assistant_session WHERE id=?`, id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return httpx.NotFound("会话不存在")
	}
	return nil
}

func withAnswer(messages []any, answer string) []any {
	next := map[string]any{"role": "assistant", "text": answer}
	if len(messages) > 0 {
		if last, ok := messages[len(messages)-1].(map[string]any); ok {
			if role, ok := last["role"].(string); ok && role == "assistant" {
				out := make([]any, len(messages))
				copy(out, messages)
				out[len(out)-1] = next
				return out
			}
		}
	}
	out := make([]any, len(messages)+1)
	copy(out, messages)
	out[len(messages)] = next
	return out
}

func (s *Service) startSessionRunRecord(id string, userMsg HistoryMessage, requestID *string) error {
	snap, err := s.readSessionRecord(id)
	if err != nil {
		return err
	}
	nextMsgs := append(snap.Messages, map[string]any{"role": userMsg.Role, "text": userMsg.Text})
	rawMsgs, err := json.Marshal(nextMsgs)
	if err != nil {
		return err
	}
	var reqArg any
	if requestID != nil {
		reqArg = *requestID
	}
	res, err := s.db.Exec(
		`UPDATE ai_assistant_session SET messages=?, status='running', request_id=?, updated_at=? WHERE id=?`,
		string(rawMsgs), reqArg, time.Now().UnixMilli(), id,
	)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return httpx.NotFound("会话不存在")
	}
	return nil
}

func (s *Service) saveSessionAnswerRecord(id string, answer string) error {
	snap, err := s.readSessionRecord(id)
	if err != nil {
		return err
	}
	if snap.Status != "running" {
		return nil
	}
	rawMsgs, err := json.Marshal(withAnswer(snap.Messages, answer))
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		`UPDATE ai_assistant_session SET messages=?, updated_at=? WHERE id=? AND status='running'`,
		string(rawMsgs), time.Now().UnixMilli(), id,
	)
	return err
}

func (s *Service) finishSessionRunRecord(id, status string, answer *string) error {
	snap, err := s.readSessionRecord(id)
	if err != nil {
		return err
	}
	if snap.Status != "running" {
		return nil
	}
	msgs := snap.Messages
	if answer != nil && *answer != "" {
		msgs = withAnswer(msgs, *answer)
	}
	rawMsgs, err := json.Marshal(msgs)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(
		`UPDATE ai_assistant_session SET messages=?, status=?, updated_at=? WHERE id=? AND status='running'`,
		string(rawMsgs), status, time.Now().UnixMilli(), id,
	)
	return err
}

func (s *Service) historyMessages(sessionID string) []HistoryMessage {
	snap, err := s.readSessionRecord(sessionID)
	if err != nil {
		return []HistoryMessage{}
	}
	out := make([]HistoryMessage, 0, len(snap.Messages))
	for _, raw := range snap.Messages {
		m, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		role, _ := m["role"].(string)
		text, okText := m["text"].(string)
		if (role == "user" || role == "assistant") && okText {
			out = append(out, HistoryMessage{Role: role, Text: text})
		}
	}
	return out
}
