package hosts

import (
	"database/sql"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"

	"hostdeck/server/internal/db"
)

const hostsSchemaSQL = `
CREATE TABLE IF NOT EXISTS host_local_settings (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS host_remote (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  source TEXT NOT NULL,
  instance_id TEXT,
  enabled INTEGER NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_host_remote_position
  ON host_remote (position, created_at, id);
`

const remoteColumns = `id, name, host, port, source, instance_id, enabled, position, created_at, updated_at`

type HostLocalSettingsRecord struct {
	ID          string
	InstanceID  string
	DisplayName string
	UpdatedAt   int64
}

type HostRemoteRecord struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Host       string  `json:"host"`
	Port       int     `json:"port"`
	Source     string  `json:"source"`
	InstanceID *string `json:"instanceId"`
	Enabled    bool    `json:"enabled"`
	Position   int     `json:"position"`
	CreatedAt  int64   `json:"createdAt"`
	UpdatedAt  int64   `json:"updatedAt"`
}

type Store struct {
	db *sql.DB
}

func NewStore(dbFile string) (*Store, error) {
	conn, err := db.Open(dbFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(hostsSchemaSQL); err != nil {
		_ = conn.Close()
		return nil, err
	}
	s := &Store{db: conn}
	if err := s.migrateLegacySchema(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Store) migrateLegacySchema() error {
	hasMdnsEnabled, _ := db.HasColumn(s.db, "host_local_settings", "mdns_enabled")
	hasMdnsPreferred, _ := db.HasColumn(s.db, "host_local_settings", "mdns_preferred_ip")
	if hasMdnsEnabled || hasMdnsPreferred {
		_, err := s.db.Exec(`
			BEGIN;
			CREATE TABLE host_local_settings_migrated (
			  id TEXT PRIMARY KEY,
			  instance_id TEXT NOT NULL,
			  display_name TEXT NOT NULL,
			  updated_at INTEGER NOT NULL
			);
			INSERT INTO host_local_settings_migrated (id, instance_id, display_name, updated_at)
			  SELECT id, instance_id, display_name, updated_at FROM host_local_settings;
			DROP TABLE host_local_settings;
			ALTER TABLE host_local_settings_migrated RENAME TO host_local_settings;
			COMMIT;
		`)
		if err != nil {
			return err
		}
	}

	hasMdnsID, _ := db.HasColumn(s.db, "host_remote", "mdns_id")
	hasInstanceID, _ := db.HasColumn(s.db, "host_remote", "instance_id")
	if hasMdnsID && !hasInstanceID {
		_, err := s.db.Exec(`
			BEGIN;
			ALTER TABLE host_remote RENAME COLUMN mdns_id TO instance_id;
			UPDATE host_remote SET source = 'lan' WHERE source = 'mdns';
			COMMIT;
		`)
		if err != nil {
			return err
		}
	} else {
		_, _ = s.db.Exec("UPDATE host_remote SET source = 'lan' WHERE source = 'mdns';")
	}

	if hasPwd, _ := db.HasColumn(s.db, "host_remote", "password"); hasPwd {
		_, _ = s.db.Exec("ALTER TABLE host_remote DROP COLUMN password;")
	}
	return nil
}

func normalizeHostSource(v string) string {
	if v == "lan" || v == "mdns" {
		return "lan"
	}
	return "manual"
}

func scanRemoteRow(scanner interface{ Scan(dest ...any) error }) (HostRemoteRecord, error) {
	var rec HostRemoteRecord
	var source string
	var instanceID sql.NullString
	var enabled int
	err := scanner.Scan(
		&rec.ID,
		&rec.Name,
		&rec.Host,
		&rec.Port,
		&source,
		&instanceID,
		&enabled,
		&rec.Position,
		&rec.CreatedAt,
		&rec.UpdatedAt,
	)
	if err != nil {
		return HostRemoteRecord{}, err
	}
	rec.Source = normalizeHostSource(source)
	if instanceID.Valid {
		v := instanceID.String
		rec.InstanceID = &v
	}
	rec.Enabled = enabled != 0
	return rec, nil
}

func (s *Store) GetLocalSettings() (HostLocalSettingsRecord, error) {
	var rec HostLocalSettingsRecord
	err := s.db.QueryRow(
		"SELECT id, instance_id, display_name, updated_at FROM host_local_settings WHERE id = ?",
		LocalHostID,
	).Scan(&rec.ID, &rec.InstanceID, &rec.DisplayName, &rec.UpdatedAt)
	if err == nil {
		rec.ID = LocalHostID
		return rec, nil
	}
	if err != sql.ErrNoRows {
		return HostLocalSettingsRecord{}, err
	}

	hostname, _ := os.Hostname()
	if hostname == "" {
		hostname = "本机"
	}
	now := time.Now().UnixMilli()
	created := HostLocalSettingsRecord{
		ID:          LocalHostID,
		InstanceID:  uuid.NewString(),
		DisplayName: hostname,
		UpdatedAt:   now,
	}
	_, err = s.db.Exec(
		"INSERT INTO host_local_settings (id, instance_id, display_name, updated_at) VALUES (?, ?, ?, ?)",
		created.ID, created.InstanceID, created.DisplayName, created.UpdatedAt,
	)
	if err != nil {
		return HostLocalSettingsRecord{}, err
	}
	return created, nil
}

func (s *Store) UpdateLocalSettings(displayName string) (HostLocalSettingsRecord, error) {
	cur, err := s.GetLocalSettings()
	if err != nil {
		return HostLocalSettingsRecord{}, err
	}
	cur.DisplayName = strings.TrimSpace(displayName)
	cur.UpdatedAt = time.Now().UnixMilli()
	_, err = s.db.Exec(
		"UPDATE host_local_settings SET display_name = ?, updated_at = ? WHERE id = ?",
		cur.DisplayName, cur.UpdatedAt, LocalHostID,
	)
	if err != nil {
		return HostLocalSettingsRecord{}, err
	}
	return cur, nil
}

func (s *Store) ListRemoteHosts() ([]HostRemoteRecord, error) {
	rows, err := s.db.Query(
		"SELECT " + remoteColumns + " FROM host_remote ORDER BY position ASC, created_at ASC, id ASC",
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []HostRemoteRecord{}
	for rows.Next() {
		rec, err := scanRemoteRow(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, rec)
	}
	return list, rows.Err()
}

func (s *Store) GetRemoteHostByID(id string) (*HostRemoteRecord, error) {
	row := s.db.QueryRow("SELECT "+remoteColumns+" FROM host_remote WHERE id = ?", id)
	rec, err := scanRemoteRow(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Store) FindDuplicateRemoteHost(host string, port int, excludeID string) (*HostRemoteRecord, error) {
	var row *sql.Row
	if excludeID != "" {
		row = s.db.QueryRow(
			"SELECT "+remoteColumns+" FROM host_remote WHERE host = ? AND port = ? AND id != ?",
			host, port, excludeID,
		)
	} else {
		row = s.db.QueryRow(
			"SELECT "+remoteColumns+" FROM host_remote WHERE host = ? AND port = ?",
			host, port,
		)
	}
	rec, err := scanRemoteRow(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &rec, nil
}

func (s *Store) CountRemoteHosts() (int, error) {
	var total int
	err := s.db.QueryRow("SELECT COUNT(*) FROM host_remote").Scan(&total)
	return total, err
}

type CreateRemoteHostInput struct {
	Name       string
	Host       string
	Port       int
	Source     string
	InstanceID *string
	Enabled    bool
}

func (s *Store) CreateRemoteHost(in CreateRemoteHostInput) (HostRemoteRecord, error) {
	count, err := s.CountRemoteHosts()
	if err != nil {
		return HostRemoteRecord{}, err
	}
	if count >= MaxRemoteHosts {
		return HostRemoteRecord{}, fmt.Errorf("最多只能配置 %d 台远程主机", MaxRemoteHosts)
	}
	var maxPos int
	if err := s.db.QueryRow("SELECT COALESCE(MAX(position), -1) FROM host_remote").Scan(&maxPos); err != nil {
		return HostRemoteRecord{}, err
	}
	now := time.Now().UnixMilli()
	rec := HostRemoteRecord{
		ID:         uuid.NewString(),
		Name:       in.Name,
		Host:       in.Host,
		Port:       in.Port,
		Source:     normalizeHostSource(in.Source),
		InstanceID: in.InstanceID,
		Enabled:    in.Enabled,
		Position:   maxPos + 1,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	enabledInt := 0
	if rec.Enabled {
		enabledInt = 1
	}
	_, err = s.db.Exec(
		`INSERT INTO host_remote (id, name, host, port, source, instance_id, enabled, position, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		rec.ID, rec.Name, rec.Host, rec.Port, rec.Source, rec.InstanceID, enabledInt, rec.Position, rec.CreatedAt, rec.UpdatedAt,
	)
	if err != nil {
		return HostRemoteRecord{}, err
	}
	return rec, nil
}

type UpdateRemoteHostPatch struct {
	Name     *string
	Host     string
	Port     int
	Enabled  *bool
	Position *int
}

func (s *Store) UpdateRemoteHost(id string, patch UpdateRemoteHostPatch) (*HostRemoteRecord, error) {
	cur, err := s.GetRemoteHostByID(id)
	if err != nil || cur == nil {
		return nil, err
	}
	next := *cur
	if patch.Name != nil {
		next.Name = *patch.Name
	}
	next.Host = patch.Host
	next.Port = patch.Port
	if patch.Enabled != nil {
		next.Enabled = *patch.Enabled
	}
	if patch.Position != nil {
		next.Position = *patch.Position
	}
	next.UpdatedAt = time.Now().UnixMilli()
	enabledInt := 0
	if next.Enabled {
		enabledInt = 1
	}
	_, err = s.db.Exec(
		`UPDATE host_remote SET name = ?, host = ?, port = ?, enabled = ?, position = ?, updated_at = ? WHERE id = ?`,
		next.Name, next.Host, next.Port, enabledInt, next.Position, next.UpdatedAt, id,
	)
	if err != nil {
		return nil, err
	}
	return &next, nil
}

func (s *Store) DeleteRemoteHost(id string) (bool, error) {
	res, err := s.db.Exec("DELETE FROM host_remote WHERE id = ?", id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}
