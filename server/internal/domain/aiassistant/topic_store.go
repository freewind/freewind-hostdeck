package aiassistant

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"

	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const topicSchema = `
CREATE TABLE IF NOT EXISTS ai_topic (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'idle',
	settings_snapshot TEXT NOT NULL DEFAULT '{}',
	entries TEXT NOT NULL DEFAULT '',
	request_id TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_topic_thread (
	id TEXT PRIMARY KEY,
	topic_id TEXT NOT NULL,
	title TEXT NOT NULL,
	archived_at INTEGER,
	created_by TEXT NOT NULL,
	last_read_seq INTEGER NOT NULL DEFAULT 0,
	position INTEGER NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_topic_message (
	id TEXT PRIMARY KEY,
	topic_id TEXT NOT NULL,
	thread_id TEXT NOT NULL,
	role TEXT NOT NULL,
	body TEXT NOT NULL,
	seq INTEGER NOT NULL,
	request_id TEXT,
	created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_topic_thread_topic
	ON ai_topic_thread (topic_id, position, id);
CREATE INDEX IF NOT EXISTS idx_ai_topic_message_thread
	ON ai_topic_message (thread_id, seq);
CREATE INDEX IF NOT EXISTS idx_ai_topic_message_topic
	ON ai_topic_message (topic_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_topic_message_request
	ON ai_topic_message (request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_topic_request
	ON ai_topic (request_id) WHERE request_id IS NOT NULL;
`

const defaultThreadTitle = "默认线程"

const threadSelectSQL = `
SELECT t.id, t.topic_id, t.title, t.archived_at, t.created_by, t.last_read_seq, t.position, t.created_at, t.updated_at,
  (SELECT COUNT(*) FROM ai_topic_message m WHERE m.thread_id = t.id) AS message_count,
  (SELECT COUNT(*) FROM ai_topic_message m WHERE m.thread_id = t.id AND m.seq > t.last_read_seq AND m.role = 'agent') AS unread_count
FROM ai_topic_thread t
`

func initTopicTables(conn *sql.DB) error {
	if _, err := conn.Exec(topicSchema); err != nil {
		return err
	}
	_, err := conn.Exec(`UPDATE ai_topic SET status='unknown', updated_at=? WHERE status='running'`, time.Now().UnixMilli())
	return err
}

type topicRow struct {
	id               string
	title            string
	status           string
	settingsSnapshot string
	entries          string
	createdAt        int64
	updatedAt        int64
}

func scanThreadRow(scanner interface{ Scan(dest ...any) error }) (TopicThread, error) {
	var t TopicThread
	var archivedAt sql.NullInt64
	var lastReadSeq int
	if err := scanner.Scan(
		&t.ID, &t.TopicID, &t.Title, &archivedAt, &t.CreatedBy,
		&lastReadSeq, &t.Position, &t.CreatedAt, &t.UpdatedAt,
		&t.MessageCount, &t.UnreadCount,
	); err != nil {
		return TopicThread{}, err
	}
	if archivedAt.Valid {
		v := archivedAt.Int64
		t.ArchivedAt = &v
	}
	if t.CreatedBy != "agent" {
		t.CreatedBy = "user"
	}
	return t, nil
}

func (s *Service) readTopicRow(topicID string) (topicRow, error) {
	var r topicRow
	err := s.db.QueryRow(
		`SELECT id, title, status, settings_snapshot, entries, created_at, updated_at FROM ai_topic WHERE id = ?`,
		topicID,
	).Scan(&r.id, &r.title, &r.status, &r.settingsSnapshot, &r.entries, &r.createdAt, &r.updatedAt)
	if err == sql.ErrNoRows {
		return topicRow{}, httpx.NotFound("话题不存在")
	}
	return r, err
}

func (s *Service) topicToDTO(r topicRow) (Topic, error) {
	if !isValidSessionStatus(r.status) {
		return Topic{}, httpx.Internal("话题记录状态非法")
	}
	var threadCount, unreadCount int
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM ai_topic_thread WHERE topic_id = ? AND archived_at IS NULL`,
		r.id,
	).Scan(&threadCount)
	_ = s.db.QueryRow(
		`SELECT COUNT(*) FROM ai_topic_message m JOIN ai_topic_thread t ON t.id = m.thread_id
		 WHERE m.topic_id = ? AND m.role = 'agent' AND m.seq > t.last_read_seq`,
		r.id,
	).Scan(&unreadCount)
	return Topic{
		ID:          r.id,
		Title:       r.title,
		Status:      r.status,
		CreatedAt:   r.createdAt,
		UpdatedAt:   r.updatedAt,
		ThreadCount: threadCount,
		UnreadCount: unreadCount,
	}, nil
}

func (s *Service) ListTopics() ([]Topic, error) {
	rows, err := s.db.Query(`SELECT id, title, status, settings_snapshot, entries, created_at, updated_at FROM ai_topic ORDER BY updated_at DESC LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Topic, 0)
	for rows.Next() {
		var r topicRow
		if err := rows.Scan(&r.id, &r.title, &r.status, &r.settingsSnapshot, &r.entries, &r.createdAt, &r.updatedAt); err != nil {
			return nil, err
		}
		dto, err := s.topicToDTO(r)
		if err != nil {
			return nil, err
		}
		out = append(out, dto)
	}
	return out, rows.Err()
}

func (s *Service) GetTopic(topicID string) (Topic, error) {
	r, err := s.readTopicRow(topicID)
	if err != nil {
		return Topic{}, err
	}
	return s.topicToDTO(r)
}

func (s *Service) ListThreads(topicID string) ([]TopicThread, error) {
	if _, err := s.readTopicRow(topicID); err != nil {
		return nil, err
	}
	rows, err := s.db.Query(threadSelectSQL+` WHERE t.topic_id = ? ORDER BY t.position, t.id`, topicID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]TopicThread, 0)
	for rows.Next() {
		th, err := scanThreadRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, th)
	}
	return out, rows.Err()
}

func (s *Service) GetThread(topicID, threadID string) (TopicThread, error) {
	row := s.db.QueryRow(threadSelectSQL+` WHERE t.topic_id = ? AND t.id = ?`, topicID, threadID)
	th, err := scanThreadRow(row)
	if err == sql.ErrNoRows {
		return TopicThread{}, httpx.NotFound("线程不存在")
	}
	return th, err
}

func insertThreadTx(execer interface {
	QueryRow(query string, args ...any) *sql.Row
	Exec(query string, args ...any) (sql.Result, error)
}, topicID, title, createdBy string, now int64) (string, error) {
	var count int
	_ = execer.QueryRow(`SELECT COUNT(*) FROM ai_topic_thread WHERE topic_id = ?`, topicID).Scan(&count)
	if count >= AITopicThreadLimit {
		return "", httpx.Conflict(fmt.Sprintf("话题线程数已达上限（%d），请归档或删除一些线程", AITopicThreadLimit))
	}
	var nextPos int
	_ = execer.QueryRow(`SELECT COALESCE(MAX(position), -1) + 1 FROM ai_topic_thread WHERE topic_id = ?`, topicID).Scan(&nextPos)
	id := uuid.NewString()
	_, err := execer.Exec(
		`INSERT INTO ai_topic_thread(id, topic_id, title, archived_at, created_by, last_read_seq, position, created_at, updated_at)
		 VALUES (?, ?, ?, NULL, ?, 0, ?, ?, ?)`,
		id, topicID, title, createdBy, nextPos, now, now,
	)
	return id, err
}

func (s *Service) CreateTopic(title string) (Topic, error) {
	trimmed := strings.TrimSpace(title)
	if trimmed == "" {
		return Topic{}, httpx.BadRequest("话题标题不能为空")
	}
	if utf8.RuneCountInString(trimmed) > AITopicTitleMax {
		return Topic{}, httpx.BadRequest("话题标题过长")
	}
	now := time.Now().UnixMilli()
	id := uuid.NewString()
	err := db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(
			`INSERT INTO ai_topic(id, title, status, settings_snapshot, entries, created_at, updated_at)
			 VALUES (?, ?, 'idle', '{}', '', ?, ?)`,
			id, trimmed, now, now,
		); err != nil {
			return err
		}
		_, err := insertThreadTx(tx, id, defaultThreadTitle, "user", now)
		return err
	})
	if err != nil {
		return Topic{}, err
	}
	return s.GetTopic(id)
}

func (s *Service) RenameTopic(topicID, title string) (Topic, error) {
	trimmed := strings.TrimSpace(title)
	if trimmed == "" {
		return Topic{}, httpx.BadRequest("话题标题不能为空")
	}
	if utf8.RuneCountInString(trimmed) > AITopicTitleMax {
		return Topic{}, httpx.BadRequest("话题标题过长")
	}
	if _, err := s.readTopicRow(topicID); err != nil {
		return Topic{}, err
	}
	_, err := s.db.Exec(`UPDATE ai_topic SET title = ?, updated_at = ? WHERE id = ?`, trimmed, time.Now().UnixMilli(), topicID)
	if err != nil {
		return Topic{}, err
	}
	return s.GetTopic(topicID)
}

func (s *Service) DeleteTopic(topicID string) error {
	row, err := s.readTopicRow(topicID)
	if err != nil {
		return err
	}
	if row.status == "running" {
		return httpx.Conflict("话题正在执行，请先停止再删除")
	}
	err = db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM ai_topic_message WHERE topic_id = ?`, topicID); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM ai_topic_thread WHERE topic_id = ?`, topicID); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM ai_topic WHERE id = ?`, topicID)
		return err
	})
	if err == nil {
		s.DisposeSession(topicID)
	}
	return err
}

func (s *Service) CreateThread(topicID, title, createdBy string) (TopicThread, error) {
	if _, err := s.readTopicRow(topicID); err != nil {
		return TopicThread{}, err
	}
	trimmed := strings.TrimSpace(title)
	if trimmed == "" {
		return TopicThread{}, httpx.BadRequest("线程标题不能为空")
	}
	if utf8.RuneCountInString(trimmed) > AITopicTitleMax {
		return TopicThread{}, httpx.BadRequest("线程标题过长")
	}
	if createdBy != "agent" {
		createdBy = "user"
	}
	id, err := insertThreadTx(s.db, topicID, trimmed, createdBy, time.Now().UnixMilli())
	if err != nil {
		return TopicThread{}, err
	}
	return s.GetThread(topicID, id)
}

type ThreadPatch struct {
	Title    *string `json:"title,omitempty"`
	Archived *bool   `json:"archived,omitempty"`
	Read     *bool   `json:"read,omitempty"`
}

func (s *Service) UpdateThread(topicID, threadID string, patch ThreadPatch) (TopicThread, error) {
	if _, err := s.GetThread(topicID, threadID); err != nil {
		return TopicThread{}, err
	}
	var sets []string
	var vals []any
	now := time.Now().UnixMilli()
	if patch.Title != nil {
		trimmed := strings.TrimSpace(*patch.Title)
		if trimmed == "" {
			return TopicThread{}, httpx.BadRequest("线程标题不能为空")
		}
		if utf8.RuneCountInString(trimmed) > AITopicTitleMax {
			return TopicThread{}, httpx.BadRequest("线程标题过长")
		}
		sets = append(sets, "title = ?")
		vals = append(vals, trimmed)
	}
	if patch.Archived != nil {
		sets = append(sets, "archived_at = ?")
		if *patch.Archived {
			vals = append(vals, now)
			sets = append(sets, "last_read_seq = (SELECT COALESCE(MAX(seq), 0) FROM ai_topic_message WHERE thread_id = ?)")
			vals = append(vals, threadID)
		} else {
			vals = append(vals, nil)
		}
	}
	if patch.Read != nil && *patch.Read {
		sets = append(sets, "last_read_seq = (SELECT COALESCE(MAX(seq), 0) FROM ai_topic_message WHERE thread_id = ?)")
		vals = append(vals, threadID)
	}
	if len(sets) == 0 {
		return TopicThread{}, httpx.BadRequest("没有需要修改的字段")
	}
	sets = append(sets, "updated_at = ?")
	vals = append(vals, now, threadID, topicID)
	_, err := s.db.Exec(
		fmt.Sprintf("UPDATE ai_topic_thread SET %s WHERE id = ? AND topic_id = ?", strings.Join(sets, ", ")),
		vals...,
	)
	if err != nil {
		return TopicThread{}, err
	}
	return s.GetThread(topicID, threadID)
}

func (s *Service) DeleteThread(topicID, threadID string) error {
	th, err := s.GetThread(topicID, threadID)
	if err != nil {
		return err
	}
	if th.ArchivedAt == nil {
		var active int
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM ai_topic_thread WHERE topic_id = ? AND archived_at IS NULL`, topicID).Scan(&active)
		if active <= 1 {
			return httpx.Conflict("这是话题里最后一个可用线程，不能删除；可以新建线程后再删")
		}
	}
	return db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM ai_topic_message WHERE topic_id = ? AND thread_id = ?`, topicID, threadID); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM ai_topic_thread WHERE id = ? AND topic_id = ?`, threadID, topicID)
		return err
	})
}

func (s *Service) ListTopicMessages(topicID, threadID string, limit int) ([]TopicMessage, error) {
	if _, err := s.GetThread(topicID, threadID); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > AITopicMessageLimit {
		limit = AITopicMessageLimit
	}
	rows, err := s.db.Query(
		`SELECT id, thread_id, role, body, seq, created_at FROM ai_topic_message
		 WHERE topic_id = ? AND thread_id = ? ORDER BY seq DESC LIMIT ?`,
		topicID, threadID, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]TopicMessage, 0)
	for rows.Next() {
		var m TopicMessage
		if err := rows.Scan(&m.ID, &m.ThreadID, &m.Role, &m.Body, &m.Seq, &m.CreatedAt); err != nil {
			return nil, err
		}
		if m.Role != "agent" {
			m.Role = "user"
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Reverse to chronological order.
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, nil
}

func (s *Service) AppendTopicMessage(topicID, threadID, role, body string, requestID *string) (TopicMessage, error) {
	if strings.TrimSpace(body) == "" {
		return TopicMessage{}, httpx.BadRequest("消息内容不能为空")
	}
	if utf8.RuneCountInString(body) > AITopicBodyMax {
		return TopicMessage{}, httpx.BadRequest("消息内容过长")
	}
	if _, err := s.GetThread(topicID, threadID); err != nil {
		return TopicMessage{}, err
	}
	if role != "agent" {
		role = "user"
	}
	now := time.Now().UnixMilli()
	var result TopicMessage
	err := db.WithTx(context.Background(), s.db, func(tx *sql.Tx) error {
		if requestID != nil && *requestID != "" {
			var m TopicMessage
			err := tx.QueryRow(
				`SELECT id, thread_id, role, body, seq, created_at FROM ai_topic_message WHERE request_id = ?`,
				*requestID,
			).Scan(&m.ID, &m.ThreadID, &m.Role, &m.Body, &m.Seq, &m.CreatedAt)
			if err == nil {
				if m.Role != "agent" {
					m.Role = "user"
				}
				result = m
				return nil
			}
		}
		var nextSeq int
		_ = tx.QueryRow(`SELECT COALESCE(MAX(seq), 0) + 1 FROM ai_topic_message WHERE topic_id = ?`, topicID).Scan(&nextSeq)
		if nextSeq <= 0 {
			nextSeq = 1
		}
		id := uuid.NewString()
		var reqArg any
		if requestID != nil && *requestID != "" {
			reqArg = *requestID
		}
		if _, err := tx.Exec(
			`INSERT INTO ai_topic_message(id, topic_id, thread_id, role, body, seq, request_id, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			id, topicID, threadID, role, body, nextSeq, reqArg, now,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE ai_topic_thread SET updated_at = ? WHERE id = ?`, now, threadID); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE ai_topic SET updated_at = ? WHERE id = ?`, now, topicID); err != nil {
			return err
		}
		result = TopicMessage{
			ID:        id,
			ThreadID:  threadID,
			Role:      role,
			Body:      body,
			Seq:       nextSeq,
			CreatedAt: now,
		}
		return nil
	})
	return result, err
}

func (s *Service) startTopicRunRecord(topicID, status string, requestID *string) error {
	if _, err := s.readTopicRow(topicID); err != nil {
		return err
	}
	var reqArg any
	if requestID != nil {
		reqArg = *requestID
	}
	_, err := s.db.Exec(
		`UPDATE ai_topic SET status = ?, request_id = ?, updated_at = ? WHERE id = ?`,
		status, reqArg, time.Now().UnixMilli(), topicID,
	)
	return err
}

func (s *Service) finishTopicRunRecord(topicID, status string) error {
	_, err := s.db.Exec(
		`UPDATE ai_topic SET status = ?, request_id = NULL, updated_at = ? WHERE id = ? AND status = 'running'`,
		status, time.Now().UnixMilli(), topicID,
	)
	return err
}

func (s *Service) findTopicByRequestID(requestID string) (bool, error) {
	var id string
	err := s.db.QueryRow(`SELECT id FROM ai_topic WHERE request_id = ?`, requestID).Scan(&id)
	if err == sql.ErrNoRows {
		return false, nil
	}
	return err == nil, err
}

func (s *Service) readTopicEntries(topicID string) (string, error) {
	r, err := s.readTopicRow(topicID)
	if err != nil {
		return "", err
	}
	return r.entries, nil
}

func (s *Service) saveTopicEntries(topicID, entries string) error {
	if len(entries) > AITopicEntriesMaxLen {
		return httpx.Conflict("话题历史过大，无法继续保存上下文；请新建话题继续")
	}
	_, err := s.db.Exec(`UPDATE ai_topic SET entries = ?, updated_at = ? WHERE id = ?`, entries, time.Now().UnixMilli(), topicID)
	return err
}

func (s *Service) saveTopicSettingsSnapshot(topicID string, snap any) {
	raw, err := json.Marshal(snap)
	if err != nil {
		return
	}
	_, _ = s.db.Exec(`UPDATE ai_topic SET settings_snapshot = ? WHERE id = ?`, string(raw), topicID)
}
