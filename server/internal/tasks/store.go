package tasks

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"syscall"

	"hostdeck/server/internal/db"
)

type Status string

const (
	StatusRunning   Status = "running"
	StatusDone      Status = "done"
	StatusPartial   Status = "partial"
	StatusFailed    Status = "failed"
	StatusCancelled Status = "cancelled"
	StatusUnknown   Status = "unknown"
)

type StoredRow struct {
	ID                 string
	RequestID          *string
	RequestFingerprint *string
	Kind               string
	Target             string
	LockTarget         string
	OwnerPID           *int
	ErrorStatus        *int
	Status             Status
	Progress           *string
	Message            *string
	Error              *string
	Result             *string
	StartedAt          float64
	FinishedAt         *float64
	UpdatedAt          float64
}

type FinishInput struct {
	Status      Status
	Result      any
	Message     *string
	Error       *string
	FinishedAt  float64
	ErrorStatus *int
}

type ListFilter struct {
	Statuses  []Status
	Kinds     []string
	RequestID string
	Limit     int
	Offset    int
}

const taskSchema = `
CREATE TABLE IF NOT EXISTS task_record (
  id TEXT PRIMARY KEY,
  request_id TEXT,
  request_fingerprint TEXT,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  lock_target TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  progress TEXT,
  message TEXT,
  error TEXT,
  result TEXT,
  started_at REAL NOT NULL,
  finished_at REAL,
  updated_at REAL NOT NULL,
  error_status INTEGER,
  owner_pid INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_task_record_request ON task_record (request_id);
CREATE INDEX IF NOT EXISTS idx_task_record_status ON task_record (status, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_task_record_lock_target ON task_record (lock_target) WHERE status = 'running';
`

type Store struct {
	conn *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(taskSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init task_record schema: %w", err)
	}
	// Backwards-compatible column migrations for existing databases.
	for _, col := range []struct {
		name string
		ddl  string
	}{
		{"lock_target", "ALTER TABLE task_record ADD COLUMN lock_target TEXT NOT NULL DEFAULT ''"},
		{"error_status", "ALTER TABLE task_record ADD COLUMN error_status INTEGER"},
		{"owner_pid", "ALTER TABLE task_record ADD COLUMN owner_pid INTEGER"},
	} {
		has, err := db.HasColumn(conn, "task_record", col.name)
		if err != nil {
			_ = conn.Close()
			return nil, err
		}
		if !has {
			if _, err := conn.Exec(col.ddl); err != nil {
				_ = conn.Close()
				return nil, err
			}
		}
	}
	_, _ = conn.Exec("UPDATE task_record SET lock_target = target WHERE lock_target = ''")
	_, _ = conn.Exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_task_record_lock_target ON task_record (lock_target) WHERE status = 'running'")
	return &Store{conn: conn}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func (s *Store) Insert(row StoredRow) error {
	lockTarget := row.LockTarget
	if lockTarget == "" {
		lockTarget = row.Target
	}
	ownerPID := os.Getpid()
	if row.OwnerPID != nil {
		ownerPID = *row.OwnerPID
	}
	_, err := s.conn.Exec(
		`INSERT INTO task_record (id, request_id, request_fingerprint, kind, target, lock_target, status, started_at, updated_at, owner_pid)
		 VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
		row.ID, row.RequestID, row.RequestFingerprint, row.Kind, row.Target, lockTarget, row.StartedAt, row.StartedAt, ownerPID,
	)
	return err
}

func scanRow(scanner interface{ Scan(dest ...any) error }) (*StoredRow, error) {
	var r StoredRow
	var reqID, reqFP, progress, msg, errStr, resStr sql.NullString
	var ownerPID, errStatus sql.NullInt64
	var finishedAt sql.NullFloat64
	var status string
	err := scanner.Scan(
		&r.ID, &reqID, &reqFP, &r.Kind, &r.Target, &r.LockTarget,
		&status, &progress, &msg, &errStr, &resStr,
		&r.StartedAt, &finishedAt, &r.UpdatedAt, &errStatus, &ownerPID,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	r.Status = Status(status)
	if r.LockTarget == "" {
		r.LockTarget = r.Target
	}
	if reqID.Valid {
		r.RequestID = &reqID.String
	}
	if reqFP.Valid {
		r.RequestFingerprint = &reqFP.String
	}
	if progress.Valid {
		r.Progress = &progress.String
	}
	if msg.Valid {
		r.Message = &msg.String
	}
	if errStr.Valid {
		r.Error = &errStr.String
	}
	if resStr.Valid {
		r.Result = &resStr.String
	}
	if finishedAt.Valid {
		r.FinishedAt = &finishedAt.Float64
	}
	if errStatus.Valid {
		v := int(errStatus.Int64)
		r.ErrorStatus = &v
	}
	if ownerPID.Valid {
		v := int(ownerPID.Int64)
		r.OwnerPID = &v
	}
	return &r, nil
}

const selectCols = `id, request_id, request_fingerprint, kind, target, lock_target, status, progress, message, error, result, started_at, finished_at, updated_at, error_status, owner_pid`

func (s *Store) Get(id string) (*StoredRow, error) {
	return scanRow(s.conn.QueryRow("SELECT "+selectCols+" FROM task_record WHERE id = ?", id))
}

func (s *Store) FindByRequestID(requestID string) (*StoredRow, error) {
	return scanRow(s.conn.QueryRow("SELECT "+selectCols+" FROM task_record WHERE request_id = ?", requestID))
}

func (s *Store) FindActive(lockTarget string) (*StoredRow, error) {
	return scanRow(s.conn.QueryRow("SELECT "+selectCols+" FROM task_record WHERE lock_target = ? AND status = 'running' LIMIT 1", lockTarget))
}

func (s *Store) List(filter ListFilter) ([]StoredRow, int, error) {
	var clauses []string
	var args []any
	if len(filter.Statuses) > 0 {
		ph := make([]string, len(filter.Statuses))
		for i, st := range filter.Statuses {
			ph[i] = "?"
			args = append(args, string(st))
		}
		clauses = append(clauses, "status IN ("+strings.Join(ph, ", ")+")")
	}
	if len(filter.Kinds) > 0 {
		ph := make([]string, len(filter.Kinds))
		for i, k := range filter.Kinds {
			ph[i] = "?"
			args = append(args, k)
		}
		clauses = append(clauses, "kind IN ("+strings.Join(ph, ", ")+")")
	}
	if filter.RequestID != "" {
		clauses = append(clauses, "request_id = ?")
		args = append(args, filter.RequestID)
	}
	where := ""
	if len(clauses) > 0 {
		where = "WHERE " + strings.Join(clauses, " AND ")
	}
	var total int
	if err := s.conn.QueryRow("SELECT COUNT(*) FROM task_record "+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	qArgs := append(append([]any{}, args...), filter.Limit, filter.Offset)
	rows, err := s.conn.Query("SELECT "+selectCols+" FROM task_record "+where+" ORDER BY started_at DESC, id LIMIT ? OFFSET ?", qArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var out []StoredRow
	for rows.Next() {
		r, err := scanRow(rows)
		if err != nil {
			return nil, 0, err
		}
		if r != nil {
			out = append(out, *r)
		}
	}
	return out, total, rows.Err()
}

func (s *Store) ListActive() ([]StoredRow, error) {
	rows, err := s.conn.Query("SELECT " + selectCols + " FROM task_record WHERE status = 'running'")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []StoredRow
	for rows.Next() {
		r, err := scanRow(rows)
		if err != nil {
			return nil, err
		}
		if r != nil {
			out = append(out, *r)
		}
	}
	return out, rows.Err()
}

func (s *Store) UpdateProgress(id, progressJSON string, updatedAt float64) bool {
	res, err := s.conn.Exec(
		"UPDATE task_record SET progress = ?, updated_at = ? WHERE id = ? AND status = 'running'",
		progressJSON, updatedAt, id,
	)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

func (s *Store) Finish(id string, in FinishInput) bool {
	var resJSON *string
	if in.Result != nil {
		if b, err := json.Marshal(in.Result); err == nil {
			str := string(b)
			resJSON = &str
		}
	}
	res, err := s.conn.Exec(
		`UPDATE task_record
		 SET status = ?, result = ?, message = ?, error = ?, finished_at = ?, updated_at = ?, error_status = ?
		 WHERE id = ? AND status = 'running'`,
		string(in.Status), resJSON, in.Message, in.Error, in.FinishedAt, in.FinishedAt, in.ErrorStatus, id,
	)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n > 0
}

func processIsAlive(pid int) bool {
	err := syscall.Kill(pid, 0)
	if err == nil {
		return true
	}
	return !errors.Is(err, syscall.ESRCH)
}

func (s *Store) MarkInterrupted(updatedAt float64) int {
	active, err := s.ListActive()
	if err != nil {
		return 0
	}
	msg := "任务所属进程已退出，结果未知，请重新读取目标确认"
	count := 0
	for _, row := range active {
		if row.OwnerPID == nil || processIsAlive(*row.OwnerPID) {
			continue
		}
		if s.Finish(row.ID, FinishInput{
			Status:     StatusUnknown,
			Error:      &msg,
			FinishedAt: updatedAt,
		}) {
			count++
		}
	}
	return count
}

func (s *Store) PruneFinished(keep int) {
	_, _ = s.conn.Exec(
		`DELETE FROM task_record
		 WHERE status <> 'running' AND id NOT IN (
		   SELECT id FROM task_record WHERE status <> 'running'
		   ORDER BY finished_at DESC, id DESC LIMIT ?
		 )`,
		keep,
	)
}

// PayloadFingerprint computes a canonical SHA-256 hex digest of any JSON-serializable payload.
func PayloadFingerprint(payload any) string {
	b, _ := json.Marshal(payload)
	var normalized any
	_ = json.Unmarshal(b, &normalized)
	canonical := stableJSON(normalized)
	sum := sha256.Sum256([]byte(canonical))
	return hex.EncodeToString(sum[:])
}

func stableJSON(v any) string {
	switch val := v.(type) {
	case nil:
		return "null"
	case map[string]any:
		keys := make([]string, 0, len(val))
		for k := range val {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		parts := make([]string, 0, len(keys))
		for _, k := range keys {
			kb, _ := json.Marshal(k)
			parts = append(parts, string(kb)+":"+stableJSON(val[k]))
		}
		return "{" + strings.Join(parts, ",") + "}"
	case []any:
		parts := make([]string, 0, len(val))
		for _, item := range val {
			parts = append(parts, stableJSON(item))
		}
		return "[" + strings.Join(parts, ",") + "]"
	default:
		b, _ := json.Marshal(val)
		return string(b)
	}
}
