package mcpservers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/db"
)

const serverColumns = `id, name, description, transport, command, args_json, cwd,
  env_json, url, headers_json, enabled, tags_json, timeout_seconds,
  capabilities_json, capabilities_fetched_at, created_at, updated_at`

const callColumns = `id, server_id, server_name, kind, name, status, started_at,
  duration_ms, request_json, content_json, error`

const mcpSchema = `
CREATE TABLE IF NOT EXISTS mcp_server (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  transport TEXT NOT NULL,
  command TEXT NOT NULL,
  args_json TEXT NOT NULL,
  cwd TEXT,
  env_json TEXT NOT NULL,
  url TEXT NOT NULL,
  headers_json TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  tags_json TEXT NOT NULL,
  timeout_seconds INTEGER,
  capabilities_json TEXT,
  capabilities_fetched_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_call (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  server_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  request_json TEXT NOT NULL,
  content_json TEXT NOT NULL,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_mcp_call_server ON mcp_call (server_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_mcp_call_started ON mcp_call (started_at DESC);
`

type Store struct {
	conn *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(mcpSchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("init mcp_server schema: %w", err)
	}
	hasTimeout, err := db.HasColumn(conn, "mcp_server", "timeout_seconds")
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	if !hasTimeout {
		if _, err := conn.Exec("ALTER TABLE mcp_server ADD COLUMN timeout_seconds INTEGER"); err != nil {
			_ = conn.Close()
			return nil, err
		}
	}
	return &Store{conn: conn}, nil
}

func (s *Store) Close() error {
	if s == nil || s.conn == nil {
		return nil
	}
	return s.conn.Close()
}

func scanServerConfig(scanner interface{ Scan(dest ...any) error }) (*ServerConfig, error) {
	var cfg ServerConfig
	var argsJSON, envJSON, headersJSON, tagsJSON string
	var cwd, capsJSON sql.NullString
	var timeoutSec, capsFetchedAt sql.NullInt64
	var enabled int
	err := scanner.Scan(
		&cfg.ID, &cfg.Name, &cfg.Description, &cfg.Transport, &cfg.Command,
		&argsJSON, &cwd, &envJSON, &cfg.URL, &headersJSON, &enabled,
		&tagsJSON, &timeoutSec, &capsJSON, &capsFetchedAt, &cfg.CreatedAt, &cfg.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	if cfg.Transport != "stdio" && cfg.Transport != "http" {
		cfg.Transport = "stdio"
	}
	cfg.Enabled = enabled != 0
	if cwd.Valid {
		v := cwd.String
		cfg.Cwd = &v
	}
	if timeoutSec.Valid {
		v := int(timeoutSec.Int64)
		cfg.TimeoutSeconds = &v
	}
	cfg.Args = []string{}
	_ = json.Unmarshal([]byte(argsJSON), &cfg.Args)
	if cfg.Args == nil {
		cfg.Args = []string{}
	}
	cfg.Env = []KeyValue{}
	_ = json.Unmarshal([]byte(envJSON), &cfg.Env)
	if cfg.Env == nil {
		cfg.Env = []KeyValue{}
	}
	cfg.Headers = []KeyValue{}
	_ = json.Unmarshal([]byte(headersJSON), &cfg.Headers)
	if cfg.Headers == nil {
		cfg.Headers = []KeyValue{}
	}
	cfg.Tags = []string{}
	_ = json.Unmarshal([]byte(tagsJSON), &cfg.Tags)
	if cfg.Tags == nil {
		cfg.Tags = []string{}
	}
	return &cfg, nil
}

func scanCallRecord(scanner interface{ Scan(dest ...any) error }) (*CallRecord, error) {
	var rec CallRecord
	var reqJSON, contentJSON string
	var errStr sql.NullString
	err := scanner.Scan(
		&rec.ID, &rec.ServerID, &rec.ServerName, &rec.Kind, &rec.Name,
		&rec.Status, &rec.StartedAt, &rec.DurationMs, &reqJSON, &contentJSON, &errStr,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	if rec.Kind != "tool" && rec.Kind != "resource" && rec.Kind != "prompt" {
		rec.Kind = "tool"
	}
	if rec.Status != "ok" && rec.Status != "tool-error" && rec.Status != "protocol-error" && rec.Status != "timeout-unknown" {
		rec.Status = "protocol-error"
	}
	_ = json.Unmarshal([]byte(reqJSON), &rec.Request)
	rec.Content = []ContentBlock{}
	_ = json.Unmarshal([]byte(contentJSON), &rec.Content)
	if rec.Content == nil {
		rec.Content = []ContentBlock{}
	}
	if errStr.Valid {
		v := errStr.String
		rec.Error = &v
	}
	return &rec, nil
}

func (s *Store) ListConfigs() ([]ServerConfig, error) {
	rows, err := s.conn.Query("SELECT " + serverColumns + " FROM mcp_server ORDER BY name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ServerConfig, 0)
	for rows.Next() {
		cfg, err := scanServerConfig(rows)
		if err != nil {
			return nil, err
		}
		if cfg != nil {
			out = append(out, *cfg)
		}
	}
	return out, rows.Err()
}

func (s *Store) FindConfig(id string) (*ServerConfig, error) {
	return scanServerConfig(s.conn.QueryRow("SELECT "+serverColumns+" FROM mcp_server WHERE id = ?", id))
}

func (s *Store) FindConfigByName(name, excludeID string) (*ServerConfig, error) {
	return scanServerConfig(s.conn.QueryRow("SELECT "+serverColumns+" FROM mcp_server WHERE name = ? AND id <> ?", name, excludeID))
}

func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "null"
	}
	return string(b)
}

func (s *Store) CreateConfig(in ServerInput) (ServerConfig, error) {
	now := time.Now().UnixMilli()
	cfg := ServerConfig{
		ID:             uuid.NewString(),
		Name:           in.Name,
		Description:    in.Description,
		Transport:      in.Transport,
		Command:        in.Command,
		Args:           in.Args,
		Cwd:            in.Cwd,
		Env:            in.Env,
		URL:            in.URL,
		Headers:        in.Headers,
		Enabled:        in.Enabled,
		Tags:           in.Tags,
		TimeoutSeconds: in.TimeoutSeconds,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	enabledInt := 0
	if cfg.Enabled {
		enabledInt = 1
	}
	_, err := s.conn.Exec(
		`INSERT INTO mcp_server (
			id, name, description, transport, command, args_json, cwd, env_json, url,
			headers_json, enabled, tags_json, timeout_seconds, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		cfg.ID, cfg.Name, cfg.Description, cfg.Transport, cfg.Command,
		mustJSON(cfg.Args), cfg.Cwd, mustJSON(cfg.Env), cfg.URL,
		mustJSON(cfg.Headers), enabledInt, mustJSON(cfg.Tags), cfg.TimeoutSeconds,
		cfg.CreatedAt, cfg.UpdatedAt,
	)
	return cfg, err
}

func (s *Store) UpdateConfig(id string, in ServerInput) (*ServerConfig, error) {
	existing, err := s.FindConfig(id)
	if err != nil || existing == nil {
		return nil, err
	}
	updated := ServerConfig{
		ID:             id,
		Name:           in.Name,
		Description:    in.Description,
		Transport:      in.Transport,
		Command:        in.Command,
		Args:           in.Args,
		Cwd:            in.Cwd,
		Env:            in.Env,
		URL:            in.URL,
		Headers:        in.Headers,
		Enabled:        in.Enabled,
		Tags:           in.Tags,
		TimeoutSeconds: in.TimeoutSeconds,
		CreatedAt:      existing.CreatedAt,
		UpdatedAt:      time.Now().UnixMilli(),
	}
	enabledInt := 0
	if updated.Enabled {
		enabledInt = 1
	}
	_, err = s.conn.Exec(
		`UPDATE mcp_server SET name = ?, description = ?, transport = ?,
		 command = ?, args_json = ?, cwd = ?, env_json = ?, url = ?,
		 headers_json = ?, enabled = ?, tags_json = ?, timeout_seconds = ?,
		 updated_at = ?
		 WHERE id = ?`,
		updated.Name, updated.Description, updated.Transport,
		updated.Command, mustJSON(updated.Args), updated.Cwd, mustJSON(updated.Env), updated.URL,
		mustJSON(updated.Headers), enabledInt, mustJSON(updated.Tags), updated.TimeoutSeconds,
		updated.UpdatedAt, id,
	)
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

func (s *Store) DeleteConfig(id string) (bool, error) {
	deleted := false
	err := db.WithTx(context.Background(), s.conn, func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM mcp_call WHERE server_id = ?", id); err != nil {
			return err
		}
		res, err := tx.Exec("DELETE FROM mcp_server WHERE id = ?", id)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		deleted = n > 0
		return nil
	})
	return deleted, err
}

func (s *Store) ReadCapabilities(id string) *Capabilities {
	var raw sql.NullString
	if err := s.conn.QueryRow("SELECT capabilities_json FROM mcp_server WHERE id = ?", id).Scan(&raw); err != nil {
		return nil
	}
	if !raw.Valid || raw.String == "" {
		return nil
	}
	var caps Capabilities
	if err := json.Unmarshal([]byte(raw.String), &caps); err != nil {
		return nil
	}
	if caps.Tools == nil {
		caps.Tools = []Tool{}
	}
	if caps.Resources == nil {
		caps.Resources = []Resource{}
	}
	if caps.ResourceTemplates == nil {
		caps.ResourceTemplates = []ResourceTemplate{}
	}
	if caps.Prompts == nil {
		caps.Prompts = []Prompt{}
	}
	return &caps
}

func (s *Store) SaveCapabilities(id string, caps Capabilities) {
	_, _ = s.conn.Exec(
		"UPDATE mcp_server SET capabilities_json = ?, capabilities_fetched_at = ? WHERE id = ?",
		mustJSON(caps), caps.FetchedAt, id,
	)
}

func (s *Store) ClearCapabilities(id string) {
	_, _ = s.conn.Exec("UPDATE mcp_server SET capabilities_json = NULL, capabilities_fetched_at = NULL WHERE id = ?", id)
}

func (s *Store) InsertCall(rec CallRecord) error {
	_, err := s.conn.Exec(
		"INSERT INTO mcp_call ("+callColumns+") VALUES (?,?,?,?,?,?,?,?,?,?,?)",
		rec.ID, rec.ServerID, rec.ServerName, rec.Kind, rec.Name, rec.Status,
		rec.StartedAt, rec.DurationMs, mustJSON(rec.Request), mustJSON(rec.Content), rec.Error,
	)
	return err
}

func (s *Store) ListCalls(serverID string, limit int) ([]CallRecord, error) {
	var rows *sql.Rows
	var err error
	if serverID == "" {
		rows, err = s.conn.Query("SELECT "+callColumns+" FROM mcp_call ORDER BY started_at DESC, rowid DESC LIMIT ?", limit)
	} else {
		rows, err = s.conn.Query("SELECT "+callColumns+" FROM mcp_call WHERE server_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?", serverID, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]CallRecord, 0)
	for rows.Next() {
		rec, err := scanCallRecord(rows)
		if err != nil {
			return nil, err
		}
		if rec != nil {
			out = append(out, *rec)
		}
	}
	return out, rows.Err()
}

func (s *Store) PruneCalls(serverID string) {
	_, _ = s.conn.Exec(
		`DELETE FROM mcp_call WHERE server_id = ? AND id NOT IN (
		   SELECT id FROM mcp_call WHERE server_id = ?
		   ORDER BY started_at DESC, rowid DESC LIMIT ?
		 )`,
		serverID, serverID, CallsKeep,
	)
}
