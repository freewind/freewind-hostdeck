package caddy

import (
	"database/sql"
	"encoding/json"
	"fmt"

	"hostdeck/server/internal/db"
)

const (
	ApplyStatusSuccess = "success"
	ApplyStatusFailed  = "failed"
	ApplyStatusUnknown = "unknown"
)

type ApplyRecord struct {
	ID                 string
	AppliedAt          int64
	Status             string
	Message            string
	Rules              []Rule
	GeneratedText      string
	ConfigFingerprint  string
	RunningFingerprint *string
}

const caddySchema = `
CREATE TABLE IF NOT EXISTS caddy_apply (
  id TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  generated_text TEXT NOT NULL,
  config_fingerprint TEXT NOT NULL,
  running_fingerprint TEXT
);
CREATE INDEX IF NOT EXISTS idx_caddy_apply_applied_at ON caddy_apply (applied_at);
`

type Store struct {
	conn *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(caddySchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init caddy_apply schema: %w", err)
	}
	return &Store{conn: conn}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func (s *Store) InsertApplyRecord(rec ApplyRecord) error {
	rules := rec.Rules
	if rules == nil {
		rules = make([]Rule, 0)
	}
	rulesJSON, err := json.Marshal(rules)
	if err != nil {
		return err
	}
	_, err = s.conn.Exec(
		`INSERT INTO caddy_apply
		 (id, applied_at, status, message, rules_json, generated_text, config_fingerprint, running_fingerprint)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		rec.ID, rec.AppliedAt, rec.Status, rec.Message, string(rulesJSON),
		rec.GeneratedText, rec.ConfigFingerprint, rec.RunningFingerprint,
	)
	return err
}
