package database

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"hostdeck/server/internal/db"
)

const backupManifestVersion = 1

var appRequiredTables = []string{
	"traffic_samples",
	"traffic_snapshots",
	"traffic_snapshot_entries",
}

type BackupManifestEntry struct {
	ID                   string              `json:"id"`
	FileName             string              `json:"fileName"`
	CreatedAt            int64               `json:"createdAt"`
	SizeBytes            int64               `json:"sizeBytes"`
	Source               string              `json:"source"`
	ContentSignature     string              `json:"contentSignature"`
	StructureSignature   string              `json:"structureSignature"`
	TableCount           *int                `json:"tableCount"`
	RowCount             *int                `json:"rowCount"`
	OriginalFileName     *string             `json:"originalFileName"`
	RestoreBlockedReason *string             `json:"restoreBlockedReason"`
	Status               string              `json:"status"` // "pending" | "published"
	Identity             *BackupFileIdentity `json:"identity"`
}

type BackupManifest struct {
	Version int                   `json:"version"`
	Entries []BackupManifestEntry `json:"entries"`
}

func emptyManifest() BackupManifest {
	return BackupManifest{Version: backupManifestVersion, Entries: make([]BackupManifestEntry, 0)}
}

func loadManifest(dir string) BackupManifest {
	file := manifestFilePath(dir)
	text, ok := readTextFileIfExists(file)
	if !ok {
		return emptyManifest()
	}
	var raw struct {
		Entries []json.RawMessage `json:"entries"`
	}
	if err := json.Unmarshal([]byte(text), &raw); err != nil || raw.Entries == nil {
		moveFileAside(file, "unreadable")
		return emptyManifest()
	}
	entries := make([]BackupManifestEntry, 0, len(raw.Entries))
	seen := make(map[string]struct{}, len(raw.Entries))
	for _, item := range raw.Entries {
		var e BackupManifestEntry
		if err := json.Unmarshal(item, &e); err != nil {
			continue
		}
		if e.ID == "" || e.FileName == "" {
			continue
		}
		if _, _, valid := parseBackupFileName(e.FileName); !valid {
			continue
		}
		if e.Source != "manual" && e.Source != "import" && e.Source != "pre_restore" {
			continue
		}
		if e.ContentSignature == "" || e.StructureSignature == "" {
			continue
		}
		if e.Status != "pending" && e.Status != "published" {
			continue
		}
		if _, dup := seen[e.ID]; dup {
			continue
		}
		seen[e.ID] = struct{}{}
		entries = append(entries, e)
	}
	return BackupManifest{Version: backupManifestVersion, Entries: entries}
}

func saveManifest(dir string, manifest BackupManifest) error {
	manifest.Version = backupManifestVersion
	if manifest.Entries == nil {
		manifest.Entries = make([]BackupManifestEntry, 0)
	}
	b, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(manifestFilePath(dir), append(b, '\n'), backupFileMode)
}

func findEntry(manifest BackupManifest, id string) *BackupManifestEntry {
	for i := range manifest.Entries {
		if manifest.Entries[i].ID == id {
			e := manifest.Entries[i]
			return &e
		}
	}
	return nil
}

func upsertEntry(manifest BackupManifest, entry BackupManifestEntry) BackupManifest {
	out := make([]BackupManifestEntry, 0, len(manifest.Entries)+1)
	for _, item := range manifest.Entries {
		if item.ID != entry.ID {
			out = append(out, item)
		}
	}
	out = append(out, entry)
	return BackupManifest{Version: backupManifestVersion, Entries: out}
}

func dropEntry(manifest BackupManifest, id string) BackupManifest {
	out := make([]BackupManifestEntry, 0, len(manifest.Entries))
	for _, item := range manifest.Entries {
		if item.ID != id {
			out = append(out, item)
		}
	}
	return BackupManifest{Version: backupManifestVersion, Entries: out}
}

func sortEntries(entries []BackupManifestEntry) []BackupManifestEntry {
	out := append([]BackupManifestEntry(nil), entries...)
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt > out[j].CreatedAt
		}
		return out[i].ID < out[j].ID
	})
	return out
}

func deriveIntegrity(entry BackupManifestEntry, current *BackupFileIdentity) BackupIntegrity {
	if current == nil {
		return BackupIntegrity{OK: false, Reason: "备份文件不存在"}
	}
	if entry.Status != "published" {
		return BackupIntegrity{OK: false, Reason: "上次备份没有完成发布"}
	}
	if entry.Identity == nil {
		return BackupIntegrity{OK: false, Reason: "缺少发布时的文件身份记录，尚未核实"}
	}
	if !sameFileIdentity(*entry.Identity, *current) {
		return BackupIntegrity{OK: false, Reason: "备份文件在发布后被改动"}
	}
	return BackupIntegrity{OK: true}
}

func toDatabaseBackup(dir string, entry BackupManifestEntry) Backup {
	file := filepath.Join(dir, entry.FileName)
	sizeBytes := entry.SizeBytes
	if s, ok := backupFileSize(file); ok {
		sizeBytes = s
	}
	return Backup{
		ID:                   entry.ID,
		FileName:             entry.FileName,
		CreatedAt:            entry.CreatedAt,
		SizeBytes:            sizeBytes,
		Source:               entry.Source,
		Integrity:            deriveIntegrity(entry, currentFileIdentity(file)),
		ContentSignature:     entry.ContentSignature,
		TableCount:           entry.TableCount,
		RowCount:             entry.RowCount,
		OriginalFileName:     entry.OriginalFileName,
		RestoreBlockedReason: entry.RestoreBlockedReason,
	}
}

func computeStructureSignature(conn *sql.DB) (string, error) {
	rows, err := conn.Query("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var lines []string
	for rows.Next() {
		var typ, name string
		var sqlText sql.NullString
		if err := rows.Scan(&typ, &name, &sqlText); err != nil {
			return "", err
		}
		lines = append(lines, fmt.Sprintf("%s:%s:%s", typ, name, sqlText.String))
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	sum := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return hex.EncodeToString(sum[:]), nil
}

func computeContentSignature(file string, onBytes func(int64)) (string, error) {
	f, err := os.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	buf := make([]byte, 1<<20)
	var total int64
	for {
		n, rerr := f.Read(buf)
		if n > 0 {
			_, _ = h.Write(buf[:n])
			total += int64(n)
			if onBytes != nil {
				onBytes(total)
			}
		}
		if rerr != nil {
			if rerr == io.EOF {
				break
			}
			return "", rerr
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func findMissingAppTables(names []string) []string {
	have := make(map[string]struct{}, len(names))
	for _, n := range names {
		have[n] = struct{}{}
	}
	var missing []string
	for _, req := range appRequiredTables {
		if _, ok := have[req]; !ok {
			missing = append(missing, req)
		}
	}
	return missing
}

type backupContentInspection struct {
	Integrity            BackupIntegrity
	StructureSignature   *string
	TableCount           *int
	RestoreBlockedReason *string
}

func inspectBackupContent(file string) backupContentInspection {
	conn, err := db.OpenReadOnly(file)
	if err != nil {
		return backupContentInspection{
			Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
		}
	}
	defer conn.Close()

	rows, err := conn.Query("SELECT * FROM pragma_integrity_check() LIMIT 1")
	if err != nil {
		return backupContentInspection{
			Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
		}
	}
	var verdict string
	count := 0
	for rows.Next() {
		count++
		if err := rows.Scan(&verdict); err != nil {
			_ = rows.Close()
			return backupContentInspection{
				Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
			}
		}
	}
	_ = rows.Close()
	if count != 1 || verdict != "ok" {
		return backupContentInspection{
			Integrity: BackupIntegrity{OK: false, Reason: "完整性校验未通过"},
		}
	}

	tRows, err := conn.Query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
	if err != nil {
		return backupContentInspection{
			Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
		}
	}
	var tableNames []string
	for tRows.Next() {
		var name string
		if err := tRows.Scan(&name); err != nil {
			_ = tRows.Close()
			return backupContentInspection{
				Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
			}
		}
		tableNames = append(tableNames, name)
	}
	_ = tRows.Close()

	sig, err := computeStructureSignature(conn)
	if err != nil {
		return backupContentInspection{
			Integrity: BackupIntegrity{OK: false, Reason: "无法作为 SQLite 库读取：" + truncateStr(err.Error(), 120)},
		}
	}
	tc := len(tableNames)
	var blocked *string
	if missing := findMissingAppTables(tableNames); len(missing) > 0 {
		msg := fmt.Sprintf("缺少应用必要表：%s，不是可恢复到本应用的数据库", strings.Join(missing, "、"))
		blocked = &msg
	}
	return backupContentInspection{
		Integrity:            BackupIntegrity{OK: true},
		StructureSignature:   &sig,
		TableCount:           &tc,
		RestoreBlockedReason: blocked,
	}
}

func truncateStr(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen]
}

type backupDirectoryScan struct {
	Files          []backupDirEntry
	TemporaryFiles []string
	SymbolicLinks  []string
}

func scanBackupDirectory(dir string) (backupDirectoryScan, error) {
	entries, err := listBackupDirectory(dir)
	if err != nil {
		return backupDirectoryScan{}, err
	}
	scan := backupDirectoryScan{
		Files:          make([]backupDirEntry, 0),
		TemporaryFiles: make([]string, 0),
		SymbolicLinks:  make([]string, 0),
	}
	for _, e := range entries {
		if e.SymbolicLink {
			scan.SymbolicLinks = append(scan.SymbolicLinks, e.Name)
			continue
		}
		if isBackupFileName(e.Name) {
			scan.Files = append(scan.Files, e)
			continue
		}
		if isTemporaryFileName(e.Name) {
			scan.TemporaryFiles = append(scan.TemporaryFiles, e.Name)
		}
	}
	return scan, nil
}
