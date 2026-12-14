package database

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	backupDirMode    = 0o700
	backupFileMode   = 0o600
	manifestFileName = "manifest.json"
	tempFileSuffix   = ".tmp"
)

var (
	backupFileNamePattern = regexp.MustCompile(`^snapshots-\d{8}T\d{6}\d{3}Z-[A-Za-z0-9_-]{6,32}\.sqlite3$`)
	backupFileNameParts   = regexp.MustCompile(`^snapshots-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-([A-Za-z0-9_-]{6,32})\.sqlite3$`)
)

// BackupError carries a stable backup error code for HTTP mapping.
type BackupError struct {
	Code    string
	Message string
}

func (e *BackupError) Error() string { return e.Message }

func newBackupError(code, msg string) *BackupError {
	return &BackupError{Code: code, Message: msg}
}

func formatBytes(bytes int64) string {
	if bytes < 0 {
		bytes = 0
	}
	units := []string{"B", "KB", "MB", "GB", "TB"}
	val := float64(bytes)
	idx := 0
	for val >= 1024 && idx < len(units)-1 {
		val /= 1024
		idx++
	}
	if idx == 0 {
		return fmt.Sprintf("%d B", bytes)
	}
	return fmt.Sprintf("%.1f %s", val, units[idx])
}

func ensurePrivateDirectory(dir string) error {
	if err := os.MkdirAll(dir, backupDirMode); err != nil {
		return err
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return newBackupError("backup_invalid", "备份目录不是普通目录，已拒绝："+dir)
	}
	return os.Chmod(dir, backupDirMode)
}

func utcTimestamp(ms int64) string {
	t := time.UnixMilli(ms).UTC()
	return fmt.Sprintf("%04d%02d%02dT%02d%02d%02d%03dZ",
		t.Year(), int(t.Month()), t.Day(),
		t.Hour(), t.Minute(), t.Second(), t.Nanosecond()/1_000_000)
}

func buildBackupFileName(createdAt int64, id string) string {
	return fmt.Sprintf("snapshots-%s-%s.sqlite3", utcTimestamp(createdAt), id)
}

func isBackupFileName(name string) bool {
	return backupFileNamePattern.MatchString(name)
}

func parseBackupFileName(name string) (int64, string, bool) {
	m := backupFileNameParts.FindStringSubmatch(name)
	if len(m) != 9 {
		return 0, "", false
	}
	year, _ := strconv.Atoi(m[1])
	month, _ := strconv.Atoi(m[2])
	day, _ := strconv.Atoi(m[3])
	hour, _ := strconv.Atoi(m[4])
	minute, _ := strconv.Atoi(m[5])
	sec, _ := strconv.Atoi(m[6])
	ms, _ := strconv.Atoi(m[7])
	id := m[8]
	if !backupIDPattern.MatchString(id) {
		return 0, "", false
	}
	t := time.Date(year, time.Month(month), day, hour, minute, sec, ms*1_000_000, time.UTC)
	createdAt := t.UnixMilli()
	if buildBackupFileName(createdAt, id) != name {
		return 0, "", false
	}
	return createdAt, id, true
}

func createBackupID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func allocateBackupFileName(dir string, createdAt int64, takenIDs map[string]struct{}) (string, string, error) {
	for attempt := 0; attempt < 10; attempt++ {
		id := createBackupID()
		if !backupIDPattern.MatchString(id) {
			continue
		}
		if _, taken := takenIDs[id]; taken {
			continue
		}
		fileName := buildBackupFileName(createdAt, id)
		if _, err := os.Stat(filepath.Join(dir, fileName)); err == nil {
			continue
		}
		return id, fileName, nil
	}
	return "", "", newBackupError("backup_invalid", "无法生成唯一的备份文件名，请稍后重试")
}

func tempFilePathFor(dir, fileName string) string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return filepath.Join(dir, fmt.Sprintf(".%s.%s%s", fileName, hex.EncodeToString(b), tempFileSuffix))
}

func isTemporaryFileName(name string) bool {
	return strings.HasPrefix(name, ".") && strings.HasSuffix(name, tempFileSuffix)
}

func manifestFilePath(dir string) string {
	return filepath.Join(dir, manifestFileName)
}

func freeBytesAt(dir string) (int64, error) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(dir, &st); err != nil {
		return 0, err
	}
	return int64(st.Bavail) * int64(st.Bsize), nil
}

func requiredBytesFor(sourceBytes int64) int64 {
	return int64(math.Ceil(float64(sourceBytes)*1.05)) + 16*1024*1024
}

type BackupFileIdentity struct {
	Ino     uint64  `json:"ino"`
	Size    int64   `json:"size"`
	MtimeMs float64 `json:"mtimeMs"`
}

func identityFromInfo(info os.FileInfo) BackupFileIdentity {
	var ino uint64
	if st, ok := info.Sys().(*syscall.Stat_t); ok && st != nil {
		ino = st.Ino
	}
	mtimeMs := float64(info.ModTime().UnixNano()) / 1e6
	return BackupFileIdentity{
		Ino:     ino,
		Size:    info.Size(),
		MtimeMs: mtimeMs,
	}
}

func sameFileIdentity(left, right BackupFileIdentity) bool {
	return left.Ino == right.Ino && left.Size == right.Size && math.Abs(left.MtimeMs-right.MtimeMs) < 1.0
}

func backupFilePathOf(dir, fileName string) (string, error) {
	if !isBackupFileName(fileName) {
		return "", newBackupError("backup_invalid", "备份文件名不合法，已拒绝访问")
	}
	absDir, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	file := filepath.Join(absDir, fileName)
	if filepath.Dir(file) != absDir {
		return "", newBackupError("backup_invalid", "备份文件不在备份目录内，已拒绝访问")
	}
	return file, nil
}

func assertBackupFileInDirectory(dir, file string) (BackupFileIdentity, error) {
	info, err := os.Lstat(file)
	if err != nil {
		return BackupFileIdentity{}, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return BackupFileIdentity{}, newBackupError("backup_invalid", "备份文件是符号链接，已拒绝")
	}
	if !info.Mode().IsRegular() {
		return BackupFileIdentity{}, newBackupError("backup_invalid", "备份路径不是普通文件，已拒绝")
	}
	realDir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return BackupFileIdentity{}, err
	}
	realFile, err := filepath.EvalSymlinks(file)
	if err != nil {
		return BackupFileIdentity{}, err
	}
	if filepath.Dir(realFile) != realDir {
		return BackupFileIdentity{}, newBackupError("backup_invalid", "备份文件的真实路径不在备份目录内，已拒绝")
	}
	return identityFromInfo(info), nil
}

func openVerifiedBackupFile(dir, file string) (*os.File, error) {
	before, err := assertBackupFileInDirectory(dir, file)
	if err != nil {
		return nil, err
	}
	fd, err := syscall.Open(file, syscall.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(fd), file)
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	after := identityFromInfo(info)
	if !sameFileIdentity(before, after) {
		_ = f.Close()
		return nil, newBackupError("backup_invalid", "备份文件在打开时已发生变化，已拒绝")
	}
	return f, nil
}

func writeFileAtomic(target string, content []byte, mode os.FileMode) error {
	dir := filepath.Dir(target)
	if err := os.MkdirAll(dir, backupDirMode); err != nil {
		return err
	}
	temp := tempFilePathFor(dir, filepath.Base(target))
	f, err := os.OpenFile(temp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return err
	}
	if _, err := f.Write(content); err != nil {
		_ = f.Close()
		_ = os.Remove(temp)
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		_ = os.Remove(temp)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(temp)
		return err
	}
	if err := os.Rename(temp, target); err != nil {
		_ = os.Remove(temp)
		return err
	}
	return nil
}

func readTextFileIfExists(file string) (string, bool) {
	b, err := os.ReadFile(file)
	if err != nil {
		return "", false
	}
	return string(b), true
}

func moveFileAside(file, tag string) string {
	if _, err := os.Stat(file); err != nil {
		return ""
	}
	target := fmt.Sprintf("%s.%s-%d", file, tag, time.Now().UnixMilli())
	if err := os.Rename(file, target); err != nil {
		return ""
	}
	return target
}

func removeFileIfExists(file string) {
	_ = os.Remove(file)
}

func removeBackupFile(dir, file string, expected BackupFileIdentity) error {
	current, err := assertBackupFileInDirectory(dir, file)
	if err != nil {
		return err
	}
	if !sameFileIdentity(current, expected) {
		return newBackupError("backup_invalid", "备份文件在校验后被改动，已停止删除")
	}
	return os.Remove(file)
}

type backupDirEntry struct {
	Name         string
	SizeBytes    int64
	Identity     BackupFileIdentity
	SymbolicLink bool
}

func listBackupDirectory(dir string) ([]backupDirEntry, error) {
	items, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	entries := make([]backupDirEntry, 0, len(items))
	for _, item := range items {
		typ := item.Type()
		if !typ.IsRegular() && typ&os.ModeSymlink == 0 {
			continue
		}
		info, err := os.Lstat(filepath.Join(dir, item.Name()))
		if err != nil {
			continue
		}
		entries = append(entries, backupDirEntry{
			Name:         item.Name(),
			SizeBytes:    info.Size(),
			Identity:     identityFromInfo(info),
			SymbolicLink: info.Mode()&os.ModeSymlink != 0,
		})
	}
	return entries, nil
}

func backupFileSize(file string) (int64, bool) {
	info, err := os.Lstat(file)
	if err != nil {
		return 0, false
	}
	return info.Size(), true
}

func currentFileIdentity(file string) *BackupFileIdentity {
	info, err := os.Lstat(file)
	if err != nil {
		return nil
	}
	id := identityFromInfo(info)
	return &id
}

func fileExists(file string) bool {
	_, err := os.Stat(file)
	return err == nil
}

func processIsAlive(pid int) bool {
	err := syscall.Kill(pid, 0)
	if err == nil {
		return true
	}
	return !errors.Is(err, syscall.ESRCH)
}
