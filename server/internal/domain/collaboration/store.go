package collaboration

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"hostdeck/server/internal/db"
)

const schemaDDL = `
CREATE TABLE IF NOT EXISTS collaboration_topic (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  created_by_agent TEXT,
  agent_notify_url TEXT,
  agent_notify_enabled INTEGER,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collaboration_thread (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  created_by_agent TEXT,
  user_last_read_comment_id TEXT,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collaboration_comment (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  read_by_agent INTEGER,
  author_agent TEXT,
  position INTEGER NOT NULL,
  request_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_collaboration_thread_topic
  ON collaboration_thread (topic_id, position, id);
CREATE INDEX IF NOT EXISTS idx_collaboration_comment_thread
  ON collaboration_comment (thread_id, position, id);
`

type Comment struct {
	ID          string  `json:"id"`
	ThreadID    string  `json:"threadId"`
	Role        string  `json:"role"`
	Body        string  `json:"body"`
	CreatedAt   string  `json:"createdAt"`
	UpdatedAt   *string `json:"updatedAt"`
	ReadByAgent *bool   `json:"readByAgent"`
	AuthorAgent *string `json:"authorAgent"`
	Position    int     `json:"position"`
}

type SearchComment struct {
	Comment
	TopicID string `json:"topicId"`
}

type ThreadRecord struct {
	ID                    string  `json:"id"`
	TopicID               string  `json:"topicId"`
	Title                 string  `json:"title"`
	CreatedAt             string  `json:"createdAt"`
	CompletedAt           *string `json:"completedAt"`
	CreatedByAgent        *string `json:"createdByAgent"`
	UserLastReadCommentID *string `json:"userLastReadCommentId"`
	Position              int     `json:"position"`
}

type Thread struct {
	ThreadRecord
	UserUnreadCount int    `json:"userUnreadCount"`
	Link            string `json:"link"`
}

type TopicRecord struct {
	ID                 string  `json:"id"`
	Title              string  `json:"title"`
	CreatedAt          string  `json:"createdAt"`
	CompletedAt        *string `json:"completedAt"`
	CreatedByAgent     *string `json:"createdByAgent"`
	AgentNotifyURL     *string `json:"agentNotifyUrl"`
	AgentNotifyEnabled *bool   `json:"agentNotifyEnabled"`
	Position           int     `json:"position"`
}

type Topic struct {
	TopicRecord
	ThreadCount     int `json:"threadCount"`
	UserUnreadCount int `json:"userUnreadCount"`
}

type SearchResult struct {
	Topics   []Topic         `json:"topics"`
	Threads  []Thread        `json:"threads"`
	Comments []SearchComment `json:"comments"`
}

type Store struct {
	conn *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(schemaDDL); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init collaboration schema: %w", err)
	}
	has, err := db.HasColumn(conn, "collaboration_comment", "request_id")
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	if !has {
		if _, err := conn.Exec("ALTER TABLE collaboration_comment ADD COLUMN request_id TEXT"); err != nil {
			_ = conn.Close()
			return nil, err
		}
	}
	if _, err := conn.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_collaboration_comment_request ON collaboration_comment (request_id) WHERE request_id IS NOT NULL`); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return &Store{conn: conn}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func nullStrPtr(ns sql.NullString) *string {
	if !ns.Valid {
		return nil
	}
	v := ns.String
	return &v
}

func nullBoolPtr(ni sql.NullInt64) *bool {
	if !ni.Valid {
		return nil
	}
	v := ni.Int64 == 1
	return &v
}

func boolToNullInt(b *bool) any {
	if b == nil {
		return nil
	}
	if *b {
		return 1
	}
	return 0
}

func computeUserUnreadCount(comments []Comment, marker *string) int {
	if marker == nil {
		n := 0
		for _, c := range comments {
			if c.Role == "agent" {
				n++
			}
		}
		return n
	}
	idx := -1
	for i, c := range comments {
		if c.ID == *marker {
			idx = i
			break
		}
	}
	if idx < 0 {
		return 0
	}
	n := 0
	for _, c := range comments[idx+1:] {
		if c.Role == "agent" {
			n++
		}
	}
	return n
}

func formatThreadLink(title, threadID string) string {
	return fmt.Sprintf("[%s](#thread:%s)", title, threadID)
}

func orderIDs(current, orderedIDs []string) []string {
	known := make(map[string]struct{}, len(current))
	for _, id := range current {
		known[id] = struct{}{}
	}
	seen := make(map[string]struct{}, len(current))
	next := make([]string, 0, len(current))
	for _, id := range orderedIDs {
		if _, ok := known[id]; !ok {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		next = append(next, id)
	}
	for _, id := range current {
		if _, ok := seen[id]; !ok {
			next = append(next, id)
		}
	}
	return next
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanTopic(sc rowScanner) (*TopicRecord, error) {
	var r TopicRecord
	var completedAt, createdBy, notifyURL sql.NullString
	var notifyEnabled sql.NullInt64
	if err := sc.Scan(&r.ID, &r.Title, &r.CreatedAt, &completedAt, &createdBy, &notifyURL, &notifyEnabled, &r.Position); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	r.CompletedAt = nullStrPtr(completedAt)
	r.CreatedByAgent = nullStrPtr(createdBy)
	r.AgentNotifyURL = nullStrPtr(notifyURL)
	r.AgentNotifyEnabled = nullBoolPtr(notifyEnabled)
	return &r, nil
}

func scanThread(sc rowScanner) (*ThreadRecord, error) {
	var r ThreadRecord
	var completedAt, createdBy, lastRead sql.NullString
	if err := sc.Scan(&r.ID, &r.TopicID, &r.Title, &r.CreatedAt, &completedAt, &createdBy, &lastRead, &r.Position); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	r.CompletedAt = nullStrPtr(completedAt)
	r.CreatedByAgent = nullStrPtr(createdBy)
	r.UserLastReadCommentID = nullStrPtr(lastRead)
	return &r, nil
}

func scanComment(sc rowScanner) (*Comment, error) {
	var r Comment
	var role string
	var updatedAt, authorAgent sql.NullString
	var readByAgent sql.NullInt64
	if err := sc.Scan(&r.ID, &r.ThreadID, &role, &r.Body, &r.CreatedAt, &updatedAt, &readByAgent, &authorAgent, &r.Position); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	if role == "agent" {
		r.Role = "agent"
	} else {
		r.Role = "user"
	}
	r.UpdatedAt = nullStrPtr(updatedAt)
	r.ReadByAgent = nullBoolPtr(readByAgent)
	r.AuthorAgent = nullStrPtr(authorAgent)
	return &r, nil
}

const (
	topicCols   = `id, title, created_at, completed_at, created_by_agent, agent_notify_url, agent_notify_enabled, position`
	threadCols  = `id, topic_id, title, created_at, completed_at, created_by_agent, user_last_read_comment_id, position`
	commentCols = `id, thread_id, role, body, created_at, updated_at, read_by_agent, author_agent, position`
)

func (s *Store) FindTopic(id string) (*TopicRecord, error) {
	return scanTopic(s.conn.QueryRow("SELECT "+topicCols+" FROM collaboration_topic WHERE id = ?", id))
}

func (s *Store) FindThread(id string) (*ThreadRecord, error) {
	return scanThread(s.conn.QueryRow("SELECT "+threadCols+" FROM collaboration_thread WHERE id = ?", id))
}

func (s *Store) FindComment(id string) (*Comment, error) {
	return scanComment(s.conn.QueryRow("SELECT "+commentCols+" FROM collaboration_comment WHERE id = ?", id))
}

func (s *Store) FindCommentByRequestID(requestID string) (*Comment, error) {
	return scanComment(s.conn.QueryRow("SELECT "+commentCols+" FROM collaboration_comment WHERE request_id = ?", requestID))
}

func (s *Store) ListComments(threadID string) ([]Comment, error) {
	rows, err := s.conn.Query("SELECT "+commentCols+" FROM collaboration_comment WHERE thread_id = ? ORDER BY position, id", threadID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Comment, 0)
	for rows.Next() {
		c, err := scanComment(rows)
		if err != nil {
			return nil, err
		}
		if c != nil {
			out = append(out, *c)
		}
	}
	return out, rows.Err()
}

func (s *Store) ListThreads(topicID string) ([]Thread, error) {
	rows, err := s.conn.Query("SELECT "+threadCols+" FROM collaboration_thread WHERE topic_id = ? ORDER BY position, id", topicID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var recs []ThreadRecord
	for rows.Next() {
		r, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		if r != nil {
			recs = append(recs, *r)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]Thread, 0, len(recs))
	for _, rec := range recs {
		comments, err := s.ListComments(rec.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, Thread{
			ThreadRecord:    rec,
			UserUnreadCount: computeUserUnreadCount(comments, rec.UserLastReadCommentID),
			Link:            formatThreadLink(rec.Title, rec.ID),
		})
	}
	return out, nil
}

func (s *Store) ListTopics() ([]Topic, error) {
	rows, err := s.conn.Query("SELECT " + topicCols + " FROM collaboration_topic ORDER BY position, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var recs []TopicRecord
	for rows.Next() {
		r, err := scanTopic(rows)
		if err != nil {
			return nil, err
		}
		if r != nil {
			recs = append(recs, *r)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]Topic, 0, len(recs))
	for _, rec := range recs {
		threads, err := s.ListThreads(rec.ID)
		if err != nil {
			return nil, err
		}
		unread := 0
		for _, t := range threads {
			unread += t.UserUnreadCount
		}
		out = append(out, Topic{
			TopicRecord:     rec,
			ThreadCount:     len(threads),
			UserUnreadCount: unread,
		})
	}
	return out, nil
}

func (s *Store) GetTopic(id string) (*Topic, error) {
	rec, err := s.FindTopic(id)
	if err != nil || rec == nil {
		return nil, err
	}
	threads, err := s.ListThreads(id)
	if err != nil {
		return nil, err
	}
	unread := 0
	for _, t := range threads {
		unread += t.UserUnreadCount
	}
	return &Topic{
		TopicRecord:     *rec,
		ThreadCount:     len(threads),
		UserUnreadCount: unread,
	}, nil
}

func (s *Store) GetThread(topicID, id string) (*Thread, error) {
	threads, err := s.ListThreads(topicID)
	if err != nil {
		return nil, err
	}
	for i := range threads {
		if threads[i].ID == id {
			return &threads[i], nil
		}
	}
	return nil, nil
}

func (s *Store) CreateTopic(id, title string, createdByAgent *string, createdAt string) (*TopicRecord, error) {
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE collaboration_topic SET position = position + 1"); err != nil {
			return err
		}
		_, err := tx.Exec(
			`INSERT INTO collaboration_topic (id, title, created_at, completed_at, created_by_agent, agent_notify_url, agent_notify_enabled, position)
			 VALUES (?, ?, ?, NULL, ?, NULL, NULL, 0)`,
			id, title, createdAt, createdByAgent,
		)
		return err
	})
	if err != nil {
		return nil, err
	}
	rec, err := s.FindTopic(id)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, errors.New("Topic 创建后无法读回")
	}
	return rec, nil
}

func (s *Store) UpdateTopicTitle(id, title string) (*TopicRecord, error) {
	res, err := s.conn.Exec("UPDATE collaboration_topic SET title = ? WHERE id = ?", title, id)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindTopic(id)
}

func (s *Store) SetTopicCompleted(id string, completedAt *string) (*TopicRecord, error) {
	res, err := s.conn.Exec("UPDATE collaboration_topic SET completed_at = ? WHERE id = ?", completedAt, id)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindTopic(id)
}

func (s *Store) DeleteTopic(id string) (bool, error) {
	deleted := false
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		var exists string
		if err := tx.QueryRow("SELECT id FROM collaboration_topic WHERE id = ?", id).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			return err
		}
		if _, err := tx.Exec(`DELETE FROM collaboration_comment WHERE thread_id IN (SELECT id FROM collaboration_thread WHERE topic_id = ?)`, id); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM collaboration_thread WHERE topic_id = ?", id); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM collaboration_topic WHERE id = ?", id); err != nil {
			return err
		}
		deleted = true
		return nil
	})
	return deleted, err
}

func (s *Store) ReorderTopics(orderedIDs []string) error {
	return db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		rows, err := tx.Query("SELECT id FROM collaboration_topic ORDER BY position, id")
		if err != nil {
			return err
		}
		var current []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				_ = rows.Close()
				return err
			}
			current = append(current, id)
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		next := orderIDs(current, orderedIDs)
		stmt, err := tx.Prepare("UPDATE collaboration_topic SET position = ? WHERE id = ?")
		if err != nil {
			return err
		}
		defer stmt.Close()
		for i, id := range next {
			if _, err := stmt.Exec(i, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) CreateThread(id, topicID, title string, createdByAgent *string, createdAt string) (*ThreadRecord, error) {
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE collaboration_thread SET position = position + 1 WHERE topic_id = ?", topicID); err != nil {
			return err
		}
		_, err := tx.Exec(
			`INSERT INTO collaboration_thread (id, topic_id, title, created_at, completed_at, created_by_agent, user_last_read_comment_id, position)
			 VALUES (?, ?, ?, ?, NULL, ?, NULL, 0)`,
			id, topicID, title, createdAt, createdByAgent,
		)
		return err
	})
	if err != nil {
		return nil, err
	}
	rec, err := s.FindThread(id)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, errors.New("Thread 创建后无法读回")
	}
	return rec, nil
}

func (s *Store) UpdateThreadTitle(topicID, id, title string) (*ThreadRecord, error) {
	res, err := s.conn.Exec("UPDATE collaboration_thread SET title = ? WHERE id = ? AND topic_id = ?", title, id, topicID)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindThread(id)
}

func (s *Store) SetThreadCompleted(topicID, id string, completedAt *string) (*ThreadRecord, error) {
	res, err := s.conn.Exec("UPDATE collaboration_thread SET completed_at = ? WHERE id = ? AND topic_id = ?", completedAt, id, topicID)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindThread(id)
}

func (s *Store) SetThreadReadPosition(topicID, id string, commentID *string) (*ThreadRecord, error) {
	res, err := s.conn.Exec("UPDATE collaboration_thread SET user_last_read_comment_id = ? WHERE id = ? AND topic_id = ?", commentID, id, topicID)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindThread(id)
}

func (s *Store) DeleteThread(topicID, id string) (bool, error) {
	deleted := false
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		var tid string
		if err := tx.QueryRow("SELECT topic_id FROM collaboration_thread WHERE id = ?", id).Scan(&tid); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			return err
		}
		if tid != topicID {
			return nil
		}
		if _, err := tx.Exec("DELETE FROM collaboration_comment WHERE thread_id = ?", id); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM collaboration_thread WHERE id = ? AND topic_id = ?", id, topicID); err != nil {
			return err
		}
		deleted = true
		return nil
	})
	return deleted, err
}

func (s *Store) ReorderThreads(topicID string, orderedIDs []string) error {
	return db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		rows, err := tx.Query("SELECT id FROM collaboration_thread WHERE topic_id = ? ORDER BY position, id", topicID)
		if err != nil {
			return err
		}
		var current []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				_ = rows.Close()
				return err
			}
			current = append(current, id)
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		next := orderIDs(current, orderedIDs)
		stmt, err := tx.Prepare("UPDATE collaboration_thread SET position = ? WHERE id = ?")
		if err != nil {
			return err
		}
		defer stmt.Close()
		for i, id := range next {
			if _, err := stmt.Exec(i, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) AppendComment(id, threadID, role, body, createdAt string, authorAgent *string, readByAgent *bool, requestID *string) (*Comment, error) {
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		var maxPos int
		if err := tx.QueryRow("SELECT COALESCE(MAX(position), -1) FROM collaboration_comment WHERE thread_id = ?", threadID).Scan(&maxPos); err != nil {
			return err
		}
		_, err := tx.Exec(
			`INSERT INTO collaboration_comment (id, thread_id, role, body, created_at, updated_at, read_by_agent, author_agent, position, request_id)
			 VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
			id, threadID, role, body, createdAt, boolToNullInt(readByAgent), authorAgent, maxPos+1, requestID,
		)
		return err
	})
	if err != nil {
		return nil, err
	}
	c, err := s.FindComment(id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, errors.New("消息保存后无法读回")
	}
	return c, nil
}

func (s *Store) UpdateCommentBody(threadID, id, body, updatedAt string, readByAgent *bool) (*Comment, error) {
	res, err := s.conn.Exec(
		`UPDATE collaboration_comment SET body = ?, updated_at = ?, read_by_agent = ? WHERE id = ? AND thread_id = ?`,
		body, updatedAt, boolToNullInt(readByAgent), id, threadID,
	)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.FindComment(id)
}

func (s *Store) DeleteComment(threadID, id string) (bool, error) {
	res, err := s.conn.Exec("DELETE FROM collaboration_comment WHERE id = ? AND thread_id = ?", id, threadID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func escapeLike(q string) string {
	var b strings.Builder
	b.Grow(len(q) + 2)
	b.WriteByte('%')
	for i := 0; i < len(q); i++ {
		ch := q[i]
		if ch == '\\' || ch == '%' || ch == '_' {
			b.WriteByte('\\')
		}
		b.WriteByte(ch)
	}
	b.WriteByte('%')
	return b.String()
}

func (s *Store) Search(query string) (*SearchResult, error) {
	pattern := escapeLike(query)

	topicIDs := make([]string, 0)
	tRows, err := s.conn.Query(`SELECT id FROM collaboration_topic WHERE title LIKE ? ESCAPE '\' ORDER BY position, id`, pattern)
	if err != nil {
		return nil, err
	}
	for tRows.Next() {
		var id string
		if err := tRows.Scan(&id); err != nil {
			_ = tRows.Close()
			return nil, err
		}
		topicIDs = append(topicIDs, id)
	}
	_ = tRows.Close()
	if err := tRows.Err(); err != nil {
		return nil, err
	}

	type threadPair struct{ topicID, id string }
	threadPairs := make([]threadPair, 0)
	thRows, err := s.conn.Query(`SELECT topic_id, id FROM collaboration_thread WHERE title LIKE ? ESCAPE '\' ORDER BY topic_id, position, id`, pattern)
	if err != nil {
		return nil, err
	}
	for thRows.Next() {
		var p threadPair
		if err := thRows.Scan(&p.topicID, &p.id); err != nil {
			_ = thRows.Close()
			return nil, err
		}
		threadPairs = append(threadPairs, p)
	}
	_ = thRows.Close()
	if err := thRows.Err(); err != nil {
		return nil, err
	}

	commentList := make([]Comment, 0)
	cRows, err := s.conn.Query(`SELECT `+commentCols+` FROM collaboration_comment WHERE body LIKE ? ESCAPE '\' ORDER BY thread_id, position, id`, pattern)
	if err != nil {
		return nil, err
	}
	for cRows.Next() {
		c, err := scanComment(cRows)
		if err != nil {
			_ = cRows.Close()
			return nil, err
		}
		if c != nil {
			commentList = append(commentList, *c)
		}
	}
	_ = cRows.Close()
	if err := cRows.Err(); err != nil {
		return nil, err
	}

	topics := make([]Topic, 0, len(topicIDs))
	for _, id := range topicIDs {
		t, err := s.GetTopic(id)
		if err != nil {
			return nil, err
		}
		if t != nil {
			topics = append(topics, *t)
		}
	}

	threads := make([]Thread, 0, len(threadPairs))
	for _, p := range threadPairs {
		th, err := s.GetThread(p.topicID, p.id)
		if err != nil {
			return nil, err
		}
		if th != nil {
			threads = append(threads, *th)
		}
	}

	comments := make([]SearchComment, 0, len(commentList))
	for _, c := range commentList {
		th, err := s.FindThread(c.ThreadID)
		if err != nil {
			return nil, err
		}
		if th != nil {
			comments = append(comments, SearchComment{
				Comment: c,
				TopicID: th.TopicID,
			})
		}
	}

	return &SearchResult{
		Topics:   topics,
		Threads:  threads,
		Comments: comments,
	}, nil
}
