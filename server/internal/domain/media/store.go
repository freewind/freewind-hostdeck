package media

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/db"
)

const unifiedFolderKind = "all"

const settingsSchema = `
CREATE TABLE IF NOT EXISTS media_folder (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(kind, path)
);
CREATE INDEX IF NOT EXISTS idx_media_folder_kind
  ON media_folder (kind, created_at, id);
CREATE TABLE IF NOT EXISTS media_favorite (
  path TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
`

const cacheSchema = `
DROP TABLE IF EXISTS media_item;
CREATE TABLE IF NOT EXISTS media_meta (
  path TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  mtime_ms INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_sec INTEGER,
  detail_probed INTEGER NOT NULL DEFAULT 0,
  video_codec TEXT,
  audio_codec TEXT,
  container TEXT,
  bitrate INTEGER,
  fps REAL,
  has_audio INTEGER,
  updated_at INTEGER NOT NULL
);
`

type MediaMetaRecord struct {
	Path         string
	Size         int64
	MtimeMs      int64
	Width        *int
	Height       *int
	DurationSec  *int
	DetailProbed bool
	Probe        *MediaProbeInfo
}

type MediaMetaUpsertInput struct {
	Path         string
	Size         int64
	MtimeMs      int64
	Width        *int
	Height       *int
	DurationSec  *int
	DetailProbed bool
	Probe        *MediaProbeInfo
}

// Store persists configured media folders in settings.sqlite3 and derived
// media metadata in cache.sqlite3 (media_meta).
type Store struct {
	settingsDB *sql.DB
	cacheDB    *sql.DB
}

// NewStore opens both SQLite databases, initializes schemas, and migrates legacy folders.
func NewStore(settingsDBFile, cacheDBFile string) (*Store, error) {
	settingsDB, err := db.Open(settingsDBFile)
	if err != nil {
		return nil, fmt.Errorf("open media settings db: %w", err)
	}
	if _, err := settingsDB.Exec(settingsSchema); err != nil {
		_ = settingsDB.Close()
		return nil, fmt.Errorf("init media settings schema: %w", err)
	}

	cacheDB, err := db.Open(cacheDBFile)
	if err != nil {
		_ = settingsDB.Close()
		return nil, fmt.Errorf("open media cache db: %w", err)
	}
	if _, err := cacheDB.Exec(cacheSchema); err != nil {
		_ = settingsDB.Close()
		_ = cacheDB.Close()
		return nil, fmt.Errorf("init media cache schema: %w", err)
	}

	s := &Store{
		settingsDB: settingsDB,
		cacheDB:    cacheDB,
	}
	if err := s.migrateLegacyFolders(); err != nil {
		_ = s.Close()
		return nil, fmt.Errorf("migrate legacy media folders: %w", err)
	}
	return s, nil
}

// Close closes both SQLite connections.
func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	var err1, err2 error
	if s.settingsDB != nil {
		err1 = s.settingsDB.Close()
	}
	if s.cacheDB != nil {
		err2 = s.cacheDB.Close()
	}
	return errors.Join(err1, err2)
}

func (s *Store) migrateLegacyFolders() error {
	type legacyRow struct {
		id   string
		path string
	}
	rows, err := s.settingsDB.Query(
		"SELECT id, path FROM media_folder WHERE kind != ? ORDER BY created_at ASC, id ASC",
		unifiedFolderKind,
	)
	if err != nil {
		return err
	}
	var legacy []legacyRow
	for rows.Next() {
		var r legacyRow
		if err := rows.Scan(&r.id, &r.path); err != nil {
			_ = rows.Close()
			return err
		}
		legacy = append(legacy, r)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return err
	}
	_ = rows.Close()
	if len(legacy) == 0 {
		return nil
	}

	canonicalByPath := make(map[string]string)
	existingRows, err := s.settingsDB.Query(
		"SELECT id, path FROM media_folder WHERE kind = ?",
		unifiedFolderKind,
	)
	if err != nil {
		return err
	}
	for existingRows.Next() {
		var id, p string
		if err := existingRows.Scan(&id, &p); err != nil {
			_ = existingRows.Close()
			return err
		}
		canonicalByPath[p] = id
	}
	if err := existingRows.Err(); err != nil {
		_ = existingRows.Close()
		return err
	}
	_ = existingRows.Close()

	return db.WithTx(context.Background(), s.settingsDB, func(tx *sql.Tx) error {
		delStmt, err := tx.Prepare("DELETE FROM media_folder WHERE id = ?")
		if err != nil {
			return err
		}
		defer delStmt.Close()
		promoteStmt, err := tx.Prepare("UPDATE media_folder SET kind = ? WHERE id = ?")
		if err != nil {
			return err
		}
		defer promoteStmt.Close()

		for _, r := range legacy {
			if _, exists := canonicalByPath[r.path]; exists {
				if _, err := delStmt.Exec(r.id); err != nil {
					return err
				}
			} else {
				canonicalByPath[r.path] = r.id
				if _, err := promoteStmt.Exec(unifiedFolderKind, r.id); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (s *Store) ListFolders() ([]MediaFolder, error) {
	rows, err := s.settingsDB.Query(
		"SELECT id, path, label, created_at FROM media_folder WHERE kind = ? ORDER BY created_at ASC, id ASC",
		unifiedFolderKind,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]MediaFolder, 0)
	for rows.Next() {
		var f MediaFolder
		if err := rows.Scan(&f.ID, &f.Path, &f.Label, &f.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) GetFolder(folderID string) (*MediaFolder, error) {
	var f MediaFolder
	err := s.settingsDB.QueryRow(
		"SELECT id, path, label, created_at FROM media_folder WHERE kind = ? AND id = ?",
		unifiedFolderKind, folderID,
	).Scan(&f.ID, &f.Path, &f.Label, &f.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &f, nil
}

func (s *Store) FindFolderByPath(resolvedPath string) (*MediaFolder, error) {
	var f MediaFolder
	err := s.settingsDB.QueryRow(
		"SELECT id, path, label, created_at FROM media_folder WHERE kind = ? AND path = ?",
		unifiedFolderKind, resolvedPath,
	).Scan(&f.ID, &f.Path, &f.Label, &f.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &f, nil
}

func (s *Store) AddFolder(resolvedPath, label string) (MediaFolder, error) {
	folder := MediaFolder{
		ID:        uuid.NewString(),
		Path:      resolvedPath,
		Label:     label,
		CreatedAt: time.Now().UnixMilli(),
	}
	_, err := s.settingsDB.Exec(
		"INSERT INTO media_folder (id, kind, path, label, created_at) VALUES (?, ?, ?, ?, ?)",
		folder.ID, unifiedFolderKind, folder.Path, folder.Label, folder.CreatedAt,
	)
	if err != nil {
		return MediaFolder{}, err
	}
	return folder, nil
}

func (s *Store) DeleteFolder(folderID string) (bool, error) {
	res, err := s.settingsDB.Exec(
		"DELETE FROM media_folder WHERE kind = ? AND id = ?",
		unifiedFolderKind, folderID,
	)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// GetMeta returns fresh cached metadata for filePath matching exact size and mtimeMs.
func (s *Store) GetMeta(filePath string, size, mtimeMs int64) *MediaMetaRecord {
	var (
		recPath      string
		recSize      int64
		recMtime     int64
		width        sql.NullInt64
		height       sql.NullInt64
		durationSec  sql.NullInt64
		detailProbed int
		videoCodec   sql.NullString
		audioCodec   sql.NullString
		container    sql.NullString
		bitrate      sql.NullInt64
		fps          sql.NullFloat64
		hasAudio     sql.NullInt64
	)
	err := s.cacheDB.QueryRow(
		`SELECT path, size, mtime_ms, width, height, duration_sec, detail_probed,
		        video_codec, audio_codec, container, bitrate, fps, has_audio
		 FROM media_meta
		 WHERE path = ?`,
		filePath,
	).Scan(
		&recPath, &recSize, &recMtime, &width, &height, &durationSec, &detailProbed,
		&videoCodec, &audioCodec, &container, &bitrate, &fps, &hasAudio,
	)
	if err != nil {
		return nil
	}
	if recSize != size || recMtime != mtimeMs {
		return nil
	}

	rec := &MediaMetaRecord{
		Path:         recPath,
		Size:         recSize,
		MtimeMs:      recMtime,
		DetailProbed: detailProbed == 1,
	}
	if width.Valid {
		v := int(width.Int64)
		rec.Width = &v
	}
	if height.Valid {
		v := int(height.Int64)
		rec.Height = &v
	}
	if durationSec.Valid {
		v := int(durationSec.Int64)
		rec.DurationSec = &v
	}
	if detailProbed == 1 {
		probe := &MediaProbeInfo{
			HasAudio: hasAudio.Valid && hasAudio.Int64 == 1,
		}
		if videoCodec.Valid {
			v := videoCodec.String
			probe.VideoCodec = &v
		}
		if audioCodec.Valid {
			v := audioCodec.String
			probe.AudioCodec = &v
		}
		if container.Valid {
			v := container.String
			probe.Container = &v
		}
		if bitrate.Valid {
			v := bitrate.Int64
			probe.Bitrate = &v
		}
		if fps.Valid {
			v := fps.Float64
			probe.FPS = &v
		}
		rec.Probe = probe
	}
	return rec
}

// UpsertMetaBatch writes a batch of media_meta records in a single transaction,
// preserving existing detailed probe columns when the file fingerprint is unchanged
// and only basic metadata is being written.
func (s *Store) UpsertMetaBatch(items []MediaMetaUpsertInput) error {
	if len(items) == 0 {
		return nil
	}
	now := time.Now().UnixMilli()
	return db.WithTx(context.Background(), s.cacheDB, func(tx *sql.Tx) error {
		stmt, err := tx.Prepare(`
			INSERT INTO media_meta (
				path, size, mtime_ms, width, height, duration_sec, detail_probed,
				video_codec, audio_codec, container, bitrate, fps, has_audio, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(path) DO UPDATE SET
				size = excluded.size,
				mtime_ms = excluded.mtime_ms,
				width = excluded.width,
				height = excluded.height,
				duration_sec = excluded.duration_sec,
				detail_probed = CASE
					WHEN excluded.detail_probed = 1 THEN 1
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.detail_probed
					ELSE 0
				END,
				video_codec = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.video_codec
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.video_codec
					ELSE NULL
				END,
				audio_codec = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.audio_codec
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.audio_codec
					ELSE NULL
				END,
				container = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.container
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.container
					ELSE NULL
				END,
				bitrate = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.bitrate
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.bitrate
					ELSE NULL
				END,
				fps = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.fps
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.fps
					ELSE NULL
				END,
				has_audio = CASE
					WHEN excluded.detail_probed = 1 THEN excluded.has_audio
					WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.has_audio
					ELSE NULL
				END,
				updated_at = excluded.updated_at
		`)
		if err != nil {
			return err
		}
		defer stmt.Close()

		for _, item := range items {
			detailProbed := 0
			if item.DetailProbed {
				detailProbed = 1
			}
			var (
				videoCodec any
				audioCodec any
				container  any
				bitrate    any
				fps        any
				hasAudio   any
			)
			if item.Probe != nil {
				if item.Probe.VideoCodec != nil {
					videoCodec = *item.Probe.VideoCodec
				}
				if item.Probe.AudioCodec != nil {
					audioCodec = *item.Probe.AudioCodec
				}
				if item.Probe.Container != nil {
					container = *item.Probe.Container
				}
				if item.Probe.Bitrate != nil {
					bitrate = *item.Probe.Bitrate
				}
				if item.Probe.FPS != nil {
					fps = *item.Probe.FPS
				}
				if item.Probe.HasAudio {
					hasAudio = 1
				} else {
					hasAudio = 0
				}
			}
			var widthVal, heightVal, durVal any
			if item.Width != nil {
				widthVal = *item.Width
			}
			if item.Height != nil {
				heightVal = *item.Height
			}
			if item.DurationSec != nil {
				durVal = *item.DurationSec
			}
			if _, err := stmt.Exec(
				item.Path, item.Size, item.MtimeMs, widthVal, heightVal, durVal, detailProbed,
				videoCodec, audioCodec, container, bitrate, fps, hasAudio, now,
			); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteMetaByPaths(paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	return db.WithTx(context.Background(), s.cacheDB, func(tx *sql.Tx) error {
		stmt, err := tx.Prepare("DELETE FROM media_meta WHERE path = ?")
		if err != nil {
			return err
		}
		defer stmt.Close()
		for _, p := range paths {
			if _, err := stmt.Exec(p); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteMetaByPrefix(dirPath string) error {
	normalized := strings.TrimRight(dirPath, "/")
	if normalized == "" {
		normalized = "/"
	}
	_, err := s.cacheDB.Exec(
		"DELETE FROM media_meta WHERE path = ? OR path LIKE ?",
		normalized, normalized+"/%",
	)
	return err
}

func (s *Store) ListFavoritePaths() (map[string]struct{}, error) {
	rows, err := s.settingsDB.Query("SELECT path FROM media_favorite")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]struct{})
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		out[p] = struct{}{}
	}
	return out, rows.Err()
}

func (s *Store) IsFavorite(filePath string) (bool, error) {
	var exists int
	err := s.settingsDB.QueryRow("SELECT 1 FROM media_favorite WHERE path = ?", filePath).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (s *Store) SetFavorites(paths []string, favorite bool) error {
	if len(paths) == 0 {
		return nil
	}
	now := time.Now().UnixMilli()
	return db.WithTx(context.Background(), s.settingsDB, func(tx *sql.Tx) error {
		var stmt *sql.Stmt
		var err error
		if favorite {
			stmt, err = tx.Prepare("INSERT INTO media_favorite (path, created_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING")
		} else {
			stmt, err = tx.Prepare("DELETE FROM media_favorite WHERE path = ?")
		}
		if err != nil {
			return err
		}
		defer stmt.Close()
		for _, p := range paths {
			if favorite {
				if _, err := stmt.Exec(p, now); err != nil {
					return err
				}
			} else {
				if _, err := stmt.Exec(p); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
