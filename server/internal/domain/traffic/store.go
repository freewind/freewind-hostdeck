package traffic

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"hostdeck/server/internal/db"
)

const trafficSchema = `
CREATE TABLE IF NOT EXISTS traffic_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  parent TEXT NOT NULL,
  command TEXT NOT NULL,
  pid INTEGER NOT NULL,
  bytes_in INTEGER NOT NULL,
  bytes_out INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_samples_ts ON traffic_samples (ts);

CREATE TABLE IF NOT EXISTS traffic_snapshots (
  id TEXT PRIMARY KEY,
  saved_at INTEGER NOT NULL,
  from_at INTEGER NOT NULL,
  to_at INTEGER NOT NULL,
  saved_by TEXT NOT NULL,
  bytes_in INTEGER NOT NULL,
  bytes_out INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_snapshots_saved_at ON traffic_snapshots (saved_at);

CREATE TABLE IF NOT EXISTS traffic_snapshot_entries (
  snapshot_id TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  parent TEXT NOT NULL,
  command TEXT NOT NULL,
  ports TEXT NOT NULL,
  pids TEXT NOT NULL,
  bytes_in INTEGER NOT NULL,
  bytes_out INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_entries_snapshot ON traffic_snapshot_entries (snapshot_id);
`

const legacyMigrationName = "traffic.sqlite3-to-main"

type Store struct {
	conn *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(trafficSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init traffic schema: %w", err)
	}
	return &Store{conn: conn}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func (s *Store) MigrateLegacy(databaseFile, legacyFile string) error {
	if _, err := os.Stat(legacyFile); err != nil {
		return nil
	}
	absMain, _ := filepath.Abs(databaseFile)
	absLegacy, _ := filepath.Abs(legacyFile)
	if absMain == absLegacy {
		return nil
	}
	if _, err := s.conn.Exec(`
		CREATE TABLE IF NOT EXISTS hostdeck_migrations (
			name TEXT PRIMARY KEY,
			applied_at INTEGER NOT NULL
		)`); err != nil {
		return err
	}
	var applied int
	if err := s.conn.QueryRow("SELECT 1 FROM hostdeck_migrations WHERE name = ?", legacyMigrationName).Scan(&applied); err == nil {
		return nil
	}
	ctx := context.Background()
	conn, err := s.conn.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "ATTACH DATABASE ? AS legacy", legacyFile); err != nil {
		return err
	}
	defer func() {
		_, _ = conn.ExecContext(ctx, "DETACH DATABASE legacy")
	}()

	var cnt int
	if err := conn.QueryRowContext(ctx,
		"SELECT COUNT(*) FROM legacy.sqlite_master WHERE type = 'table' AND name IN ('traffic_samples','traffic_snapshots','traffic_snapshot_entries')",
	).Scan(&cnt); err != nil || cnt != 3 {
		return nil
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	stmts := []string{
		`INSERT INTO traffic_samples (ts, name, label, parent, command, pid, bytes_in, bytes_out)
		 SELECT ts, name, label, parent, command, pid, bytes_in, bytes_out FROM legacy.traffic_samples`,
		`INSERT OR IGNORE INTO traffic_snapshots (id, saved_at, from_at, to_at, saved_by, bytes_in, bytes_out)
		 SELECT id, saved_at, from_at, to_at, saved_by, bytes_in, bytes_out FROM legacy.traffic_snapshots`,
		`INSERT INTO traffic_snapshot_entries (snapshot_id, name, label, parent, command, ports, pids, bytes_in, bytes_out)
		 SELECT snapshot_id, name, label, parent, command, ports, pids, bytes_in, bytes_out FROM legacy.traffic_snapshot_entries`,
		`INSERT INTO hostdeck_migrations (name, applied_at) VALUES ('` + legacyMigrationName + `', unixepoch())`,
	}
	for _, stmt := range stmts {
		if _, err := tx.ExecContext(ctx, stmt); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) InsertSamples(rows []SampleRow) error {
	if len(rows) == 0 {
		return nil
	}
	return db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		stmt, err := tx.Prepare(`INSERT INTO traffic_samples (ts, name, label, parent, command, pid, bytes_in, bytes_out) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
		if err != nil {
			return err
		}
		defer stmt.Close()
		for _, r := range rows {
			if _, err := stmt.Exec(r.TS, r.Name, r.Label, r.Parent, r.Command, r.PID, r.BytesIn, r.BytesOut); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) LatestSampleTimestamp() *int64 {
	var ts sql.NullInt64
	if err := s.conn.QueryRow("SELECT MAX(ts) FROM traffic_samples").Scan(&ts); err != nil || !ts.Valid {
		return nil
	}
	v := ts.Int64
	return &v
}

func (s *Store) LatestSampleDelta() (bytesIn, bytesOut int64) {
	ts := s.LatestSampleTimestamp()
	if ts == nil {
		return 0, 0
	}
	_ = s.conn.QueryRow(
		"SELECT COALESCE(SUM(bytes_in), 0), COALESCE(SUM(bytes_out), 0) FROM traffic_samples WHERE ts = ?",
		*ts,
	).Scan(&bytesIn, &bytesOut)
	return bytesIn, bytesOut
}

func (s *Store) ListSamples(from, to int64) ([]SampleRow, error) {
	rows, err := s.conn.Query(
		`SELECT ts, name, label, parent, command, pid, bytes_in, bytes_out
		 FROM traffic_samples WHERE ts >= ? AND ts < ? ORDER BY ts`,
		from, to,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SampleRow
	for rows.Next() {
		var r SampleRow
		if err := rows.Scan(&r.TS, &r.Name, &r.Label, &r.Parent, &r.Command, &r.PID, &r.BytesIn, &r.BytesOut); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

type queryExecer interface {
	Query(query string, args ...any) (*sql.Rows, error)
	Exec(query string, args ...any) (sql.Result, error)
	Prepare(query string) (*sql.Stmt, error)
}

func listSnapshotRowsQ(q queryExecer) ([]SnapshotRow, error) {
	rows, err := q.Query(
		"SELECT id, saved_at, from_at, to_at, saved_by, bytes_in, bytes_out FROM traffic_snapshots ORDER BY saved_at DESC",
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SnapshotRow
	for rows.Next() {
		var r SnapshotRow
		if err := rows.Scan(&r.ID, &r.SavedAt, &r.FromAt, &r.ToAt, &r.SavedBy, &r.BytesIn, &r.BytesOut); err != nil {
			return nil, err
		}
		if r.SavedBy != "manual" {
			r.SavedBy = "scheduled"
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func listEntriesQ(q queryExecer, snapshotIDs []string) ([]SnapshotEntryRow, error) {
	if len(snapshotIDs) == 0 {
		return nil, nil
	}
	ph := make([]string, len(snapshotIDs))
	args := make([]any, len(snapshotIDs))
	for i, id := range snapshotIDs {
		ph[i] = "?"
		args[i] = id
	}
	rows, err := q.Query(
		`SELECT snapshot_id, name, label, parent, command, ports, pids, bytes_in, bytes_out
		 FROM traffic_snapshot_entries WHERE snapshot_id IN (`+strings.Join(ph, ", ")+`)`,
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SnapshotEntryRow
	for rows.Next() {
		var r SnapshotEntryRow
		var portsJSON, pidsJSON string
		if err := rows.Scan(&r.SnapshotID, &r.Name, &r.Label, &r.Parent, &r.Command, &portsJSON, &pidsJSON, &r.BytesIn, &r.BytesOut); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(portsJSON), &r.Ports)
		_ = json.Unmarshal([]byte(pidsJSON), &r.PIDs)
		if r.Ports == nil {
			r.Ports = []int{}
		}
		if r.PIDs == nil {
			r.PIDs = []int{}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func writeEntriesQ(q queryExecer, snapshotID string, entries []SnapshotEntryRow) error {
	if len(entries) == 0 {
		return nil
	}
	stmt, err := q.Prepare(
		`INSERT INTO traffic_snapshot_entries
		 (snapshot_id, name, label, parent, command, ports, pids, bytes_in, bytes_out)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, e := range entries {
		ports := e.Ports
		if ports == nil {
			ports = []int{}
		}
		pids := e.PIDs
		if pids == nil {
			pids = []int{}
		}
		portsB, _ := json.Marshal(ports)
		pidsB, _ := json.Marshal(pids)
		if _, err := stmt.Exec(snapshotID, e.Name, e.Label, e.Parent, e.Command, string(portsB), string(pidsB), e.BytesIn, e.BytesOut); err != nil {
			return err
		}
	}
	return nil
}

func insertSnapshotQ(q queryExecer, row SnapshotRow, entries []SnapshotEntryRow) error {
	if _, err := q.Exec(
		`INSERT INTO traffic_snapshots (id, saved_at, from_at, to_at, saved_by, bytes_in, bytes_out)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		row.ID, row.SavedAt, row.FromAt, row.ToAt, row.SavedBy, row.BytesIn, row.BytesOut,
	); err != nil {
		return err
	}
	return writeEntriesQ(q, row.ID, entries)
}

func replaceSnapshotQ(q queryExecer, row SnapshotRow, entries []SnapshotEntryRow) error {
	if _, err := q.Exec(
		`UPDATE traffic_snapshots SET saved_at = ?, from_at = ?, to_at = ?, saved_by = ?, bytes_in = ?, bytes_out = ?
		 WHERE id = ?`,
		row.SavedAt, row.FromAt, row.ToAt, row.SavedBy, row.BytesIn, row.BytesOut, row.ID,
	); err != nil {
		return err
	}
	if _, err := q.Exec("DELETE FROM traffic_snapshot_entries WHERE snapshot_id = ?", row.ID); err != nil {
		return err
	}
	return writeEntriesQ(q, row.ID, entries)
}

func deleteSnapshotQ(q queryExecer, id string) error {
	if _, err := q.Exec("DELETE FROM traffic_snapshot_entries WHERE snapshot_id = ?", id); err != nil {
		return err
	}
	_, err := q.Exec("DELETE FROM traffic_snapshots WHERE id = ?", id)
	return err
}

func (s *Store) ListSnapshotRows() ([]SnapshotRow, error) {
	return listSnapshotRowsQ(s.conn)
}

func (s *Store) ListEntries(snapshotIDs []string) ([]SnapshotEntryRow, error) {
	return listEntriesQ(s.conn, snapshotIDs)
}

func (s *Store) InsertSnapshot(row SnapshotRow, entries []SnapshotEntryRow) error {
	return db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		return insertSnapshotQ(tx, row, entries)
	})
}

func (s *Store) WithTx(fn func(tx *sql.Tx) error) error {
	return db.WithTx(context.Background(), s.conn, fn)
}
