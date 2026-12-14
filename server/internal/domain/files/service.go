package files

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/domain/fsindex"
	"hostdeck/server/internal/httpx"
)

const (
	UploadPartSuffix    = ".uploading.part"
	OperationPartSuffix = ".operation.part"

	MaxEditableBytes    = 2 * 1024 * 1024
	MaxUploadBytes      = 512 * 1024 * 1024
	TransferConcurrency = 8
	copyBufferSize      = 256 * 1024
)

var textExtensions = map[string]struct{}{
	"bash": {}, "c": {}, "cc": {}, "cfg": {}, "conf": {}, "cpp": {},
	"css": {}, "csv": {}, "env": {}, "gitignore": {}, "go": {}, "gradle": {},
	"groovy": {}, "h": {}, "hpp": {}, "htm": {}, "html": {}, "ini": {},
	"java": {}, "js": {}, "json": {}, "jsx": {}, "kt": {}, "kts": {},
	"less": {}, "log": {}, "md": {}, "mjs": {}, "php": {}, "properties": {},
	"py": {}, "rs": {}, "scss": {}, "sh": {}, "sql": {}, "svg": {},
	"toml": {}, "ts": {}, "tsx": {}, "txt": {}, "vue": {}, "xml": {},
	"yaml": {}, "yml": {}, "zsh": {},
}

var textNames = map[string]struct{}{
	"dockerfile":    {},
	"makefile":      {},
	"gemfile":       {},
	"rakefile":      {},
	".gitignore":    {},
	".editorconfig": {},
	".env":          {},
}

var previewMimeByExt = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
	".svg":  "image/svg+xml",
	".mp4":  "video/mp4",
	".m4v":  "video/mp4",
	".webm": "video/webm",
	".mov":  "video/quicktime",
	".mkv":  "video/x-matroska",
	".mp3":  "audio/mpeg",
	".m4a":  "audio/mp4",
	".aac":  "audio/aac",
	".wav":  "audio/wav",
	".ogg":  "audio/ogg",
	".flac": "audio/flac",
	".pdf":  "application/pdf",
	".txt":  "text/plain; charset=utf-8",
	".md":   "text/plain; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".xml":  "text/plain; charset=utf-8",
	".csv":  "text/plain; charset=utf-8",
}

// HostLookup resolves a remote host by ID for cross-host transfers.
type HostLookup func(hostID string) (*RemoteHostInfo, error)

// Service implements all file system operations within the configured file root.
type Service struct {
	cfg        *config.Config
	fsIndex    *fsindex.Client
	hostLookup HostLookup

	dbMu       sync.Mutex
	settingsDB *sql.DB
}

// NewService constructs a files Service.
// If fsIndexClient is nil, a default fsindex.Client is created.
func NewService(cfg *config.Config, fsIndexClient *fsindex.Client) *Service {
	if fsIndexClient == nil {
		fsIndexClient = fsindex.NewClient("", "")
	}
	return &Service{
		cfg:     cfg,
		fsIndex: fsIndexClient,
	}
}

// WithHostLookup overrides remote host lookup (useful for wiring or tests).
func (s *Service) WithHostLookup(fn HostLookup) *Service {
	s.hostLookup = fn
	return s
}

func (s *Service) getSettingsDB() *sql.DB {
	if s.cfg == nil || s.cfg.SettingsDatabaseFile == "" {
		return nil
	}
	s.dbMu.Lock()
	defer s.dbMu.Unlock()
	if s.settingsDB != nil {
		return s.settingsDB
	}
	if _, err := os.Stat(s.cfg.SettingsDatabaseFile); err != nil {
		return nil
	}
	conn, err := db.OpenReadOnly(s.cfg.SettingsDatabaseFile)
	if err != nil {
		return nil
	}
	s.settingsDB = conn
	return conn
}

func (s *Service) effectiveFilesSettings() (rootPath, defaultPath string) {
	rootPath = "/"
	if s.cfg != nil && s.cfg.FileRoot != "" {
		rootPath = s.cfg.FileRoot
	}
	conn := s.getSettingsDB()
	if conn == nil {
		return rootPath, ""
	}
	var raw string
	if err := conn.QueryRow("SELECT config_json FROM server_feature_config WHERE id = 'local'").Scan(&raw); err != nil {
		return rootPath, ""
	}
	var parsed struct {
		Files struct {
			RootPath    string `json:"rootPath"`
			DefaultPath string `json:"defaultPath"`
		} `json:"files"`
	}
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return rootPath, ""
	}
	if v := strings.TrimSpace(parsed.Files.RootPath); v != "" {
		if abs, err := filepath.Abs(v); err == nil {
			rootPath = abs
		}
	}
	if v := strings.TrimSpace(parsed.Files.DefaultPath); v != "" {
		if abs, err := filepath.Abs(v); err == nil {
			defaultPath = abs
		}
	}
	return rootPath, defaultPath
}

func (s *Service) lookupRemoteHost(hostID string) (*RemoteHostInfo, error) {
	if s.hostLookup != nil {
		return s.hostLookup(hostID)
	}
	conn := s.getSettingsDB()
	if conn == nil {
		return nil, nil
	}
	var info RemoteHostInfo
	err := conn.QueryRow("SELECT id, name, host, port FROM host_remote WHERE id = ?", hostID).
		Scan(&info.ID, &info.Name, &info.Host, &info.Port)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &info, nil
}

// DescribeFileError converts common OS errno errors to readable Chinese messages.
func DescribeFileError(err error) string {
	if err == nil {
		return ""
	}
	var pub *httpx.PublicError
	if errors.As(err, &pub) {
		return pub.Message
	}
	var errno syscall.Errno
	if errors.As(err, &errno) {
		switch errno {
		case syscall.EACCES:
			return "没有访问权限"
		case syscall.EBUSY:
			return "目标正被占用"
		case syscall.EEXIST:
			return "同名条目已存在"
		case syscall.EISDIR:
			return "目标是目录"
		case syscall.EMFILE:
			return "打开的文件过多，请稍后重试"
		case syscall.ENOENT:
			return "路径不存在"
		case syscall.ENOSPC:
			return "磁盘空间不足"
		case syscall.ENOTDIR:
			return "路径中有部分不是目录"
		case syscall.ENOTEMPTY:
			return "目录非空"
		case syscall.EPERM:
			return "没有权限"
		case syscall.EROFS:
			return "只读文件系统"
		}
	}
	return err.Error()
}

// IsEditableTextFile checks whether fileName is allowed for online text editing.
func IsEditableTextFile(fileName string) bool {
	lower := strings.ToLower(fileName)
	if _, ok := textNames[lower]; ok {
		return true
	}
	dot := strings.LastIndexByte(lower, '.')
	if dot <= 0 {
		return false
	}
	_, ok := textExtensions[lower[dot+1:]]
	return ok
}

func assertSafeName(name string) (string, error) {
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\") {
		return "", httpx.BadRequest("名称不合法")
	}
	return name, nil
}

func isRelativeOutside(rel string) bool {
	return rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel)
}

// ResolvePath resolves input within the configured file root, preventing traversal.
func (s *Service) ResolvePath(input string) (string, error) {
	rootPath, defaultPath := s.effectiveFilesSettings()
	fallback := defaultPath
	if fallback == "" {
		fallback = rootPath
	}
	raw := input
	if raw == "" {
		raw = fallback
	}
	target, err := filepath.Abs(raw)
	if err != nil {
		return "", httpx.BadRequest("路径不在允许范围")
	}
	rel, err := filepath.Rel(rootPath, target)
	if err != nil || isRelativeOutside(rel) {
		return "", httpx.BadRequest("路径不在允许范围")
	}
	return target, nil
}

func (s *Service) assertWithinRoot(target string) error {
	rootPath, _ := s.effectiveFilesSettings()
	if realRoot, err := filepath.EvalSymlinks(rootPath); err == nil {
		rootPath = realRoot
	}
	rel, err := filepath.Rel(rootPath, target)
	if err != nil || isRelativeOutside(rel) {
		return httpx.Forbidden("路径通过符号链接越出允许范围")
	}
	return nil
}

// ResolveExistingPath resolves an existing path, rejecting symlinks and escaping targets.
func (s *Service) ResolveExistingPath(input string) (string, error) {
	target, err := s.ResolvePath(input)
	if err != nil {
		return "", err
	}
	info, err := os.Lstat(target)
	if err != nil {
		return "", err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return "", httpx.Forbidden("不允许操作符号链接")
	}
	resolved, err := filepath.EvalSymlinks(target)
	if err != nil {
		return "", err
	}
	if err := s.assertWithinRoot(resolved); err != nil {
		return "", err
	}
	return resolved, nil
}

// ResolveExistingDirectory resolves an existing directory within the file root.
func (s *Service) ResolveExistingDirectory(input string) (string, error) {
	target, err := s.ResolveExistingPath(input)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(target)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", httpx.BadRequest("不是目录")
	}
	return target, nil
}

// IsInside reports whether target equals ancestor or is a descendant of ancestor.
func IsInside(ancestor, target string) bool {
	if target == ancestor {
		return true
	}
	prefix := ancestor
	if !strings.HasSuffix(prefix, string(filepath.Separator)) {
		prefix += string(filepath.Separator)
	}
	return strings.HasPrefix(target, prefix)
}

func devIno(info os.FileInfo) (dev int64, ino uint64, ok bool) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok || st == nil {
		return 0, 0, false
	}
	return int64(st.Dev), uint64(st.Ino), true
}

func sameDevIno(a, b os.FileInfo) bool {
	ad, ai, aok := devIno(a)
	bd, bi, bok := devIno(b)
	return aok && bok && ad == bd && ai == bi
}

func pathExists(p string) bool {
	_, err := os.Lstat(p)
	return err == nil
}

// GetChildDirectorySizes fetches aggregated child directory sizes via freewind-fs-index.
func (s *Service) GetChildDirectorySizes(ctx context.Context, dir string) map[string]int64 {
	result := make(map[string]int64)
	if s.fsIndex == nil {
		return result
	}
	zero := 0
	res, err := s.fsIndex.Browse(ctx, fsindex.BrowseOptions{
		Path:  dir,
		Kind:  "dir",
		Limit: &zero,
	})
	if err != nil || res == nil {
		return result
	}
	for _, item := range res.Items {
		if item.Kind == "dir" {
			result[item.Path] = item.Size
		}
	}
	return result
}

// ListDirectory lists immediate child files and directories of targetPath.
func (s *Service) ListDirectory(ctx context.Context, targetPath string) (*DirectoryResponse, error) {
	dir, err := s.ResolveExistingDirectory(targetPath)
	if err != nil {
		return nil, err
	}
	dirents, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}

	entries := make([]FileEntry, 0, len(dirents))
	hasDir := false
	for _, de := range dirents {
		name := de.Name()
		if strings.HasSuffix(name, UploadPartSuffix) || strings.HasSuffix(name, OperationPartSuffix) {
			continue
		}
		typ := de.Type()
		if !typ.IsDir() && !typ.IsRegular() {
			continue
		}
		fullPath := filepath.Join(dir, name)
		info, err := os.Stat(fullPath)
		if err != nil {
			return nil, err
		}
		kind := "file"
		size := info.Size()
		if typ.IsDir() {
			kind = "dir"
			size = 0
			hasDir = true
		}
		entries = append(entries, FileEntry{
			Name:     name,
			Path:     fullPath,
			Kind:     kind,
			Size:     size,
			Modified: info.ModTime().Unix(),
		})
	}

	if hasDir {
		sizes := s.GetChildDirectorySizes(ctx, dir)
		for i := range entries {
			if entries[i].Kind == "dir" {
				if sz, ok := sizes[entries[i].Path]; ok {
					entries[i].Size = sz
				}
			}
		}
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Kind != entries[j].Kind {
			return entries[i].Kind == "dir"
		}
		li := strings.ToLower(entries[i].Name)
		lj := strings.ToLower(entries[j].Name)
		if li != lj {
			return li < lj
		}
		return entries[i].Name < entries[j].Name
	})

	return &DirectoryResponse{
		Path:    dir,
		Entries: entries,
	}, nil
}

// CreateDirectory creates a new directory under parentPath.
func (s *Service) CreateDirectory(parentPath, name string) (string, error) {
	parent, err := s.ResolveExistingDirectory(parentPath)
	if err != nil {
		return "", err
	}
	safe, err := assertSafeName(name)
	if err != nil {
		return "", err
	}
	created := filepath.Join(parent, safe)
	if err := os.Mkdir(created, 0o755); err != nil {
		return "", err
	}
	return created, nil
}

// CreateFile creates a new empty file under parentPath, failing if it already exists.
func (s *Service) CreateFile(parentPath, name string) (string, error) {
	parent, err := s.ResolveExistingDirectory(parentPath)
	if err != nil {
		return "", err
	}
	safe, err := assertSafeName(name)
	if err != nil {
		return "", err
	}
	created := filepath.Join(parent, safe)
	f, err := os.OpenFile(created, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return "", err
	}
	if err := f.Close(); err != nil {
		return "", err
	}
	return created, nil
}

// RenameEntry renames targetPath to name within the same parent directory.
func (s *Service) RenameEntry(targetPath, name string) (string, string, error) {
	source, err := s.ResolveExistingPath(targetPath)
	if err != nil {
		return "", "", err
	}
	safe, err := assertSafeName(name)
	if err != nil {
		return "", "", err
	}
	destination := filepath.Join(filepath.Dir(source), safe)
	if destination != source && pathExists(destination) {
		return "", "", httpx.Conflict("目标位置已存在同名条目")
	}
	if err := os.Rename(source, destination); err != nil {
		return "", "", err
	}
	return source, destination, nil
}

// --- Recursive delete / copy / move ---

type transferCounter struct {
	mu      sync.Mutex
	done    int64
	bytes   int64
	removed int64
}

type partialOpError struct {
	destination string
	message     string
}

func (e *partialOpError) Error() string { return e.message }

func removeTree(ctx context.Context, target string, counter *transferCounter, report func(OperationProgress), sem chan struct{}) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	sem <- struct{}{}
	info, err := os.Lstat(target)
	<-sem
	if err != nil {
		return err
	}
	if info.IsDir() {
		sem <- struct{}{}
		entries, err := os.ReadDir(target)
		<-sem
		if err != nil {
			return err
		}
		var wg sync.WaitGroup
		var errMu sync.Mutex
		var firstErr error
		for _, e := range entries {
			if ctx.Err() != nil {
				break
			}
			errMu.Lock()
			failed := firstErr != nil
			errMu.Unlock()
			if failed {
				break
			}
			child := filepath.Join(target, e.Name())
			wg.Add(1)
			go func(p string) {
				defer wg.Done()
				if err := removeTree(ctx, p, counter, report, sem); err != nil {
					errMu.Lock()
					if firstErr == nil {
						firstErr = err
					}
					errMu.Unlock()
				}
			}(child)
		}
		wg.Wait()
		if firstErr != nil {
			return firstErr
		}
		sem <- struct{}{}
		err = os.Remove(target)
		<-sem
		if err != nil {
			return err
		}
		counter.mu.Lock()
		counter.removed++
		counter.mu.Unlock()
		return nil
	}

	sem <- struct{}{}
	err = os.Remove(target)
	<-sem
	if err != nil {
		return err
	}
	counter.mu.Lock()
	counter.removed++
	counter.done++
	counter.bytes += info.Size()
	d, b := counter.done, counter.bytes
	counter.mu.Unlock()
	if report != nil {
		report(OperationProgress{
			Done:          d,
			Total:         nil,
			BytesDone:     b,
			Stage:         "删除中",
			CurrentTarget: target,
		})
	}
	return nil
}

// DeleteEntries moves paths to Trash or permanently deletes them.
func (s *Service) DeleteEntries(ctx context.Context, paths []string, permanent bool, report func(OperationProgress)) FileBatchResult {
	completed := make([]string, 0, len(paths))
	failed := make([]FileBatchFailure, 0)
	partial := make([]FileBatchPartial, 0)
	skipped := make([]string, 0)
	counter := &transferCounter{}

	stage := "回收中"
	var totalPtr *int64
	if permanent {
		stage = "删除中"
	} else {
		t := int64(len(paths))
		totalPtr = &t
	}
	if report != nil {
		report(OperationProgress{
			Done:      0,
			Total:     totalPtr,
			BytesDone: 0,
			Stage:     stage,
		})
	}

	for _, item := range paths {
		counter.mu.Lock()
		removedBefore := counter.removed
		counter.mu.Unlock()

		target, err := s.ResolveExistingPath(item)
		if err != nil {
			failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
			continue
		}

		if permanent {
			sem := make(chan struct{}, TransferConcurrency)
			err = removeTree(ctx, target, counter, report, sem)
		} else {
			_, err = cli.MoveToTrash(target, "")
			if err == nil {
				counter.mu.Lock()
				counter.removed++
				counter.done++
				d, b := counter.done, counter.bytes
				counter.mu.Unlock()
				if report != nil {
					report(OperationProgress{
						Done:          d,
						Total:         totalPtr,
						BytesDone:     b,
						Stage:         "回收中",
						CurrentTarget: target,
					})
				}
			}
		}

		if err != nil {
			counter.mu.Lock()
			removed := counter.removed - removedBefore
			counter.mu.Unlock()
			if removed > 0 {
				partial = append(partial, FileBatchPartial{
					Path:    item,
					Message: fmt.Sprintf("已移除 %d 项，但删除其余内容失败：%s", removed, DescribeFileError(err)),
				})
			} else {
				failed = append(failed, FileBatchFailure{
					Path:    item,
					Message: DescribeFileError(err),
				})
			}
			continue
		}
		completed = append(completed, target)
	}

	return FileBatchResult{
		Completed: completed,
		Failed:    failed,
		Partial:   partial,
		Skipped:   skipped,
		Bytes:     nil,
	}
}

func copyRegularFile(ctx context.Context, source, destination string, counter *transferCounter, report func(OperationProgress)) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()

	info, err := in.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errors.New("不支持复制非普通文件")
	}

	out, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, info.Mode().Perm())
	if err != nil {
		return err
	}
	buf := make([]byte, copyBufferSize)
	for {
		if err := ctx.Err(); err != nil {
			_ = out.Close()
			return err
		}
		n, readErr := in.Read(buf)
		if n > 0 {
			written := 0
			for written < n {
				w, writeErr := out.Write(buf[written:n])
				if writeErr != nil {
					_ = out.Close()
					return writeErr
				}
				if w == 0 {
					_ = out.Close()
					return errors.New("复制写入未取得进展")
				}
				written += w
				counter.mu.Lock()
				counter.bytes += int64(w)
				d, b := counter.done, counter.bytes
				counter.mu.Unlock()
				if report != nil {
					report(OperationProgress{
						Done:          d,
						BytesDone:     b,
						Stage:         "复制中",
						CurrentTarget: source,
					})
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = out.Close()
			return readErr
		}
	}
	if err := out.Close(); err != nil {
		return err
	}
	counter.mu.Lock()
	counter.done++
	d, b := counter.done, counter.bytes
	counter.mu.Unlock()
	if report != nil {
		report(OperationProgress{
			Done:          d,
			BytesDone:     b,
			Stage:         "复制中",
			CurrentTarget: source,
		})
	}
	return nil
}

func copyRecursive(ctx context.Context, source, destination string, counter *transferCounter, report func(OperationProgress), sem chan struct{}) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	sem <- struct{}{}
	info, err := os.Lstat(source)
	<-sem
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return errors.New("不允许复制符号链接")
	}
	if info.IsDir() {
		sem <- struct{}{}
		err := os.MkdirAll(destination, 0o755)
		<-sem
		if err != nil {
			return err
		}
		sem <- struct{}{}
		entries, err := os.ReadDir(source)
		<-sem
		if err != nil {
			return err
		}
		var wg sync.WaitGroup
		var errMu sync.Mutex
		var firstErr error
		for _, e := range entries {
			if ctx.Err() != nil {
				break
			}
			errMu.Lock()
			failed := firstErr != nil
			errMu.Unlock()
			if failed {
				break
			}
			wg.Add(1)
			go func(name string) {
				defer wg.Done()
				if err := copyRecursive(ctx, filepath.Join(source, name), filepath.Join(destination, name), counter, report, sem); err != nil {
					errMu.Lock()
					if firstErr == nil {
						firstErr = err
					}
					errMu.Unlock()
				}
			}(e.Name())
		}
		wg.Wait()
		return firstErr
	}
	if !info.Mode().IsRegular() {
		return errors.New("不支持复制非普通文件")
	}
	sem <- struct{}{}
	defer func() { <-sem }()
	return copyRegularFile(ctx, source, destination, counter, report)
}

type publishedEntry struct {
	path string
	dev  int64
	ino  uint64
}

type publishedEntries struct {
	mu          sync.Mutex
	files       []publishedEntry
	directories []publishedEntry
}

func rollbackPublished(p *publishedEntries) []string {
	var failures []string
	for i := len(p.files) - 1; i >= 0; i-- {
		f := p.files[i]
		info, err := os.Lstat(f.path)
		if err != nil {
			if !errors.Is(err, os.ErrNotExist) {
				failures = append(failures, fmt.Sprintf("%s：%s", f.path, DescribeFileError(err)))
			}
			continue
		}
		dev, ino, ok := devIno(info)
		if !ok || dev != f.dev || ino != f.ino {
			failures = append(failures, fmt.Sprintf("目标已变化，未删除：%s", f.path))
			continue
		}
		if err := os.Remove(f.path); err != nil && !errors.Is(err, os.ErrNotExist) {
			failures = append(failures, fmt.Sprintf("%s：%s", f.path, DescribeFileError(err)))
		}
	}
	for i := len(p.directories) - 1; i >= 0; i-- {
		d := p.directories[i]
		info, err := os.Lstat(d.path)
		if err != nil {
			if !errors.Is(err, os.ErrNotExist) {
				failures = append(failures, fmt.Sprintf("%s：%s", d.path, DescribeFileError(err)))
			}
			continue
		}
		dev, ino, ok := devIno(info)
		if !ok || dev != d.dev || ino != d.ino {
			failures = append(failures, fmt.Sprintf("目录已变化，未删除：%s", d.path))
			continue
		}
		if err := os.Remove(d.path); err != nil && !errors.Is(err, os.ErrNotExist) {
			failures = append(failures, fmt.Sprintf("%s：%s", d.path, DescribeFileError(err)))
		}
	}
	return failures
}

func publishStagedDirectory(ctx context.Context, staging, destination string, sem chan struct{}, published *publishedEntries) error {
	sem <- struct{}{}
	entries, err := os.ReadDir(staging)
	<-sem
	if err != nil {
		return err
	}
	var wg sync.WaitGroup
	var errMu sync.Mutex
	var firstErr error
	for _, entry := range entries {
		if ctx.Err() != nil {
			break
		}
		errMu.Lock()
		failed := firstErr != nil
		errMu.Unlock()
		if failed {
			break
		}
		wg.Add(1)
		go func(name string) {
			defer wg.Done()
			stagedPath := filepath.Join(staging, name)
			targetPath := filepath.Join(destination, name)

			sem <- struct{}{}
			info, err := os.Lstat(stagedPath)
			<-sem
			if err != nil {
				errMu.Lock()
				if firstErr == nil {
					firstErr = err
				}
				errMu.Unlock()
				return
			}
			if info.Mode()&os.ModeSymlink != 0 {
				errMu.Lock()
				if firstErr == nil {
					firstErr = errors.New("临时副本中出现不允许提交的符号链接")
				}
				errMu.Unlock()
				return
			}
			if info.IsDir() {
				sem <- struct{}{}
				mkdirErr := os.Mkdir(targetPath, 0o755)
				var targetInfo os.FileInfo
				if mkdirErr == nil {
					targetInfo, mkdirErr = os.Lstat(targetPath)
				}
				<-sem
				if mkdirErr != nil {
					errMu.Lock()
					if firstErr == nil {
						firstErr = mkdirErr
					}
					errMu.Unlock()
					return
				}
				dev, ino, _ := devIno(targetInfo)
				published.mu.Lock()
				published.directories = append(published.directories, publishedEntry{path: targetPath, dev: dev, ino: ino})
				published.mu.Unlock()
				if err := publishStagedDirectory(ctx, stagedPath, targetPath, sem, published); err != nil {
					errMu.Lock()
					if firstErr == nil {
						firstErr = err
					}
					errMu.Unlock()
				}
				return
			}
			if !info.Mode().IsRegular() {
				errMu.Lock()
				if firstErr == nil {
					firstErr = errors.New("临时副本包含非普通文件")
				}
				errMu.Unlock()
				return
			}
			sem <- struct{}{}
			linkErr := os.Link(stagedPath, targetPath)
			<-sem
			if linkErr != nil {
				errMu.Lock()
				if firstErr == nil {
					firstErr = linkErr
				}
				errMu.Unlock()
				return
			}
			dev, ino, _ := devIno(info)
			published.mu.Lock()
			published.files = append(published.files, publishedEntry{path: targetPath, dev: dev, ino: ino})
			published.mu.Unlock()
		}(entry.Name())
	}
	wg.Wait()
	return firstErr
}

func copyToDestination(ctx context.Context, source, destination string, counter *transferCounter, report func(OperationProgress)) error {
	sem := make(chan struct{}, TransferConcurrency)
	staging := filepath.Join(
		filepath.Dir(destination),
		fmt.Sprintf(".%s.%s%s", filepath.Base(destination), uuid.NewString(), OperationPartSuffix),
	)
	stagingCreated := false
	publishedSuccessfully := false
	published := &publishedEntries{}

	var failure error
	if err := os.Mkdir(staging, 0o755); err != nil {
		return err
	}
	stagingCreated = true

	func() {
		info, err := os.Lstat(source)
		if err != nil {
			failure = err
			return
		}
		if info.Mode()&os.ModeSymlink != 0 {
			failure = errors.New("不允许复制符号链接")
			return
		}
		if info.IsDir() {
			if err := copyRecursive(ctx, source, staging, counter, report, sem); err != nil {
				failure = err
				return
			}
			if err := os.Mkdir(destination, 0o755); err != nil {
				failure = err
				return
			}
			rootInfo, err := os.Lstat(destination)
			if err != nil {
				failure = err
				return
			}
			dev, ino, _ := devIno(rootInfo)
			published.directories = append(published.directories, publishedEntry{path: destination, dev: dev, ino: ino})
			if err := publishStagedDirectory(ctx, staging, destination, sem, published); err != nil {
				failure = err
				return
			}
		} else if info.Mode().IsRegular() {
			stagedFile := filepath.Join(staging, "content")
			if err := copyRegularFile(ctx, source, stagedFile, counter, report); err != nil {
				failure = err
				return
			}
			stagedInfo, err := os.Lstat(stagedFile)
			if err != nil {
				failure = err
				return
			}
			if err := os.Link(stagedFile, destination); err != nil {
				failure = err
				return
			}
			dev, ino, _ := devIno(stagedInfo)
			published.files = append(published.files, publishedEntry{path: destination, dev: dev, ino: ino})
		} else {
			failure = errors.New("不支持复制非普通文件")
			return
		}
		publishedSuccessfully = true
	}()

	if failure != nil && (len(published.files) > 0 || len(published.directories) > 0) {
		if cleanupFailures := rollbackPublished(published); len(cleanupFailures) > 0 {
			failure = &partialOpError{
				destination: destination,
				message:     fmt.Sprintf("复制未完成，目标清理不完整：%s", strings.Join(cleanupFailures, "；")),
			}
		}
	}

	if stagingCreated {
		if err := os.RemoveAll(staging); err != nil {
			destRef := staging
			prefix := "复制未提交"
			if publishedSuccessfully {
				destRef = destination
				prefix = "目标已复制"
			}
			failure = &partialOpError{
				destination: destRef,
				message:     fmt.Sprintf("%s，临时副本 %s 清理失败：%s", prefix, staging, DescribeFileError(err)),
			}
		}
	}

	return failure
}

func (s *Service) resolveTransferTarget(paths []string, destPath string) (string, error) {
	destination, err := s.ResolveExistingDirectory(destPath)
	if err != nil {
		return "", err
	}
	for _, item := range paths {
		source, err := s.ResolveExistingPath(item)
		if err != nil {
			return "", err
		}
		if IsInside(source, destination) {
			return "", httpx.BadRequest("不能把目录操作到自身或其子目录")
		}
		if filepath.Dir(source) == destination {
			return "", httpx.Conflict("源与目标在同一目录")
		}
	}
	return destination, nil
}

// BuildUniqueEntryName generates a non-conflicting name like "foo (2)" or "report (2).pdf".
func BuildUniqueEntryName(baseName string, existsFn func(string) bool) string {
	if !existsFn(baseName) {
		return baseName
	}
	dot := strings.LastIndexByte(baseName, '.')
	hasExt := dot > 0 && dot < len(baseName)-1
	stem := baseName
	ext := ""
	if hasExt {
		stem = baseName[:dot]
		ext = baseName[dot:]
	}
	for i := 2; i < 10000; i++ {
		cand := fmt.Sprintf("%s (%d)%s", stem, i, ext)
		if !existsFn(cand) {
			return cand
		}
	}
	return fmt.Sprintf("%s (%d)%s", stem, time.Now().UnixMilli(), ext)
}

// CopyEntries copies paths into destPath according to conflictPolicy.
func (s *Service) CopyEntries(ctx context.Context, paths []string, destPath, conflictPolicy string, report func(OperationProgress)) (FileBatchResult, error) {
	if conflictPolicy == "" {
		conflictPolicy = "fail"
	}
	destination, err := s.resolveTransferTarget(paths, destPath)
	if err != nil {
		return FileBatchResult{}, err
	}
	completed := make([]string, 0, len(paths))
	failed := make([]FileBatchFailure, 0)
	partial := make([]FileBatchPartial, 0)
	skipped := make([]string, 0)
	counter := &transferCounter{}

	for _, item := range paths {
		source, err := s.ResolveExistingPath(item)
		if err != nil {
			failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
			continue
		}
		baseName := filepath.Base(source)
		target := filepath.Join(destination, baseName)
		if pathExists(target) {
			switch conflictPolicy {
			case "skip":
				skipped = append(skipped, source)
				continue
			case "rename":
				unique := BuildUniqueEntryName(baseName, func(cand string) bool {
					return pathExists(filepath.Join(destination, cand))
				})
				target = filepath.Join(destination, unique)
			case "overwrite":
				if target == source {
					skipped = append(skipped, source)
					continue
				}
				if err := os.RemoveAll(target); err != nil {
					failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
					continue
				}
			default:
				failed = append(failed, FileBatchFailure{Path: item, Message: fmt.Sprintf("目标已存在同名条目：%s", baseName)})
				continue
			}
		}

		if err := copyToDestination(ctx, source, target, counter, report); err != nil {
			var perr *partialOpError
			if errors.As(err, &perr) {
				partial = append(partial, FileBatchPartial{
					Path:        item,
					Destination: perr.destination,
					Message:     perr.message,
				})
			} else {
				failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
			}
			continue
		}
		completed = append(completed, source)
	}

	b := counter.bytes
	return FileBatchResult{
		Completed: completed,
		Failed:    failed,
		Partial:   partial,
		Skipped:   skipped,
		Bytes:     &b,
	}, nil
}

// MoveEntries moves paths into destPath according to conflictPolicy, with EXDEV copy+remove fallback.
func (s *Service) MoveEntries(ctx context.Context, paths []string, destPath, conflictPolicy string, report func(OperationProgress)) (FileBatchResult, error) {
	if conflictPolicy == "" {
		conflictPolicy = "fail"
	}
	destination, err := s.resolveTransferTarget(paths, destPath)
	if err != nil {
		return FileBatchResult{}, err
	}
	completed := make([]string, 0, len(paths))
	failed := make([]FileBatchFailure, 0)
	partial := make([]FileBatchPartial, 0)
	skipped := make([]string, 0)
	counter := &transferCounter{}
	var writtenBytes int64

	for _, item := range paths {
		source, err := s.ResolveExistingPath(item)
		if err != nil {
			failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
			continue
		}
		baseName := filepath.Base(source)
		target := filepath.Join(destination, baseName)
		if pathExists(target) {
			switch conflictPolicy {
			case "skip":
				skipped = append(skipped, source)
				continue
			case "rename":
				unique := BuildUniqueEntryName(baseName, func(cand string) bool {
					return pathExists(filepath.Join(destination, cand))
				})
				target = filepath.Join(destination, unique)
			case "overwrite":
				if target == source {
					skipped = append(skipped, source)
					continue
				}
				if err := os.RemoveAll(target); err != nil {
					failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
					continue
				}
			default:
				failed = append(failed, FileBatchFailure{Path: item, Message: fmt.Sprintf("目标已存在同名条目：%s", baseName)})
				continue
			}
		}

		if err := os.Rename(source, target); err != nil {
			if !errors.Is(err, syscall.EXDEV) {
				failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
				continue
			}
			bytesBefore := counter.bytes
			if err := copyToDestination(ctx, source, target, counter, report); err != nil {
				var perr *partialOpError
				if errors.As(err, &perr) {
					partial = append(partial, FileBatchPartial{
						Path:        item,
						Destination: perr.destination,
						Message:     perr.message,
					})
				} else {
					failed = append(failed, FileBatchFailure{Path: item, Message: DescribeFileError(err)})
				}
				continue
			}
			writtenBytes += counter.bytes - bytesBefore

			delCounter := &transferCounter{}
			sem := make(chan struct{}, TransferConcurrency)
			if delErr := removeTree(ctx, source, delCounter, report, sem); delErr != nil {
				suffix := ""
				if delCounter.removed > 0 {
					suffix = fmt.Sprintf("（已移除 %d 项）", delCounter.removed)
				}
				partial = append(partial, FileBatchPartial{
					Path:        item,
					Destination: target,
					Message:     fmt.Sprintf("已复制到目标，但源路径未能完整删除%s：%s", suffix, DescribeFileError(delErr)),
				})
				continue
			}
		}
		completed = append(completed, source)
	}

	return FileBatchResult{
		Completed: completed,
		Failed:    failed,
		Partial:   partial,
		Skipped:   skipped,
		Bytes:     &writtenBytes,
	}, nil
}

// ReadFileContent reads an editable text file up to MaxEditableBytes.
func (s *Service) ReadFileContent(targetPath string) (*FileContentResponse, error) {
	value, err := s.ResolveExistingPath(targetPath)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(value)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("不是文件：%s", value)
	}
	if !IsEditableTextFile(filepath.Base(value)) {
		return nil, fmt.Errorf("该文件类型不支持在线编辑：%s", value)
	}
	if info.Size() > MaxEditableBytes {
		return nil, fmt.Errorf("文件超过 %d MB，不支持在线编辑：%s", MaxEditableBytes/(1024*1024), value)
	}
	raw, err := os.ReadFile(value)
	if err != nil {
		return nil, err
	}
	if bytes.IndexByte(raw, 0) >= 0 {
		return nil, fmt.Errorf("二进制文件不支持在线编辑：%s", value)
	}
	return &FileContentResponse{
		Path:     value,
		Content:  string(raw),
		Size:     info.Size(),
		Modified: info.ModTime().Unix(),
	}, nil
}

// WriteFileContent atomically writes an editable text file up to MaxEditableBytes.
func (s *Service) WriteFileContent(targetPath, content string) (string, int, error) {
	value, err := s.ResolveExistingPath(targetPath)
	if err != nil {
		return "", 0, err
	}
	info, err := os.Stat(value)
	if err != nil {
		return "", 0, err
	}
	if !info.Mode().IsRegular() {
		return "", 0, errors.New("不是文件")
	}
	if !IsEditableTextFile(filepath.Base(value)) {
		return "", 0, errors.New("该文件类型不支持在线编辑")
	}
	rawBytes := []byte(content)
	if len(rawBytes) > MaxEditableBytes {
		return "", 0, httpx.BadRequest("文件内容超过 2 MB，不支持保存")
	}

	tempPath := fmt.Sprintf("%s.%s.writing", value, uuid.NewString())
	out, err := os.OpenFile(tempPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, info.Mode().Perm())
	if err != nil {
		return "", 0, err
	}
	ownedInfo, err := out.Stat()
	if err != nil {
		_ = out.Close()
		_ = os.Remove(tempPath)
		return "", 0, err
	}

	cleanupTemp := func() {
		if cur, err := os.Lstat(tempPath); err == nil && sameDevIno(cur, ownedInfo) {
			_ = os.Remove(tempPath)
		}
	}

	if _, err := out.Write(rawBytes); err != nil {
		_ = out.Close()
		cleanupTemp()
		return "", 0, err
	}
	if err := out.Close(); err != nil {
		cleanupTemp()
		return "", 0, err
	}

	curInfo, err := os.Lstat(value)
	if err != nil {
		cleanupTemp()
		return "", 0, err
	}
	if curInfo.Mode()&os.ModeSymlink != 0 || !sameDevIno(curInfo, info) {
		cleanupTemp()
		return "", 0, errors.New("保存目标已变化，未覆盖新对象")
	}
	if err := os.Rename(tempPath, value); err != nil {
		cleanupTemp()
		return "", 0, err
	}
	return value, len(rawBytes), nil
}

// OpenDownload opens a file for streaming download. Caller must close the returned *os.File.
func (s *Service) OpenDownload(targetPath string) (*os.File, int64, string, error) {
	value, err := s.ResolveExistingPath(targetPath)
	if err != nil {
		return nil, 0, "", err
	}
	info, err := os.Stat(value)
	if err != nil {
		return nil, 0, "", err
	}
	if !info.Mode().IsRegular() {
		return nil, 0, "", errors.New("只能下载文件")
	}
	f, err := os.Open(value)
	if err != nil {
		return nil, 0, "", err
	}
	return f, info.Size(), filepath.Base(value), nil
}

// ResolvePreviewFile resolves file metadata and MIME type for inline preview.
func (s *Service) ResolvePreviewFile(targetPath string) (*PreviewFileInfo, error) {
	value, err := s.ResolveExistingPath(targetPath)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(value)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, httpx.BadRequest("只能预览文件")
	}
	ext := strings.ToLower(filepath.Ext(value))
	mimeType := previewMimeByExt[ext]
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	return &PreviewFileInfo{
		ResolvedPath: value,
		Size:         info.Size(),
		Name:         filepath.Base(value),
		Mime:         mimeType,
	}, nil
}

func (s *Service) ensureIntermediateDirs(destRoot string, segments []string) (string, error) {
	dir := destRoot
	for _, seg := range segments {
		next := filepath.Join(dir, seg)
		if err := os.Mkdir(next, 0o755); err != nil && !errors.Is(err, os.ErrExist) {
			return "", err
		}
		resolved, err := s.ResolveExistingDirectory(next)
		if err != nil {
			return "", err
		}
		dir = resolved
	}
	return dir, nil
}

func parseRelativeSegments(relativePath string) ([]string, string, error) {
	raw := strings.Split(relativePath, "/")
	segments := make([]string, 0, len(raw))
	for _, seg := range raw {
		if seg == "" {
			continue
		}
		safe, err := assertSafeName(seg)
		if err != nil {
			return nil, "", err
		}
		segments = append(segments, safe)
	}
	if len(segments) == 0 {
		return nil, "", httpx.BadRequest("非法名称")
	}
	fileName := segments[len(segments)-1]
	return segments[:len(segments)-1], fileName, nil
}

// ReceiveUpload streams an uploaded file (<= 512MB) to a temporary .uploading.part file and publishes atomically via link.
func (s *Service) ReceiveUpload(targetPath, relativePath string, source io.Reader) (*FileEntry, error) {
	destRoot, err := s.ResolveExistingDirectory(targetPath)
	if err != nil {
		return nil, err
	}
	dirSegs, fileName, err := parseRelativeSegments(relativePath)
	if err != nil {
		return nil, err
	}
	dir, err := s.ensureIntermediateDirs(destRoot, dirSegs)
	if err != nil {
		return nil, err
	}
	dirInfo, err := os.Lstat(dir)
	if err != nil {
		return nil, err
	}
	destination := filepath.Join(dir, fileName)
	partPath := destination + UploadPartSuffix
	if pathExists(destination) {
		return nil, httpx.Conflict("目标已存在同名文件")
	}
	if pathExists(partPath) {
		return nil, httpx.Conflict("该文件正在上传中")
	}

	out, err := os.OpenFile(partPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return nil, err
	}
	ownedInfo, err := out.Stat()
	if err != nil {
		_ = out.Close()
		_ = os.Remove(partPath)
		return nil, err
	}

	defer func() {
		_ = out.Close()
		if cur, err := os.Lstat(partPath); err == nil && sameDevIno(cur, ownedInfo) {
			_ = os.Remove(partPath)
		}
	}()

	buf := make([]byte, copyBufferSize)
	written, err := io.CopyBuffer(out, io.LimitReader(source, MaxUploadBytes+1), buf)
	if err != nil {
		return nil, err
	}
	if written > MaxUploadBytes {
		return nil, httpx.NewError(http.StatusRequestEntityTooLarge, "上传文件超过 512 MB 限制")
	}
	if err := out.Close(); err != nil {
		return nil, err
	}

	curDirInfo, err := os.Lstat(dir)
	if err != nil {
		return nil, err
	}
	if curDirInfo.Mode()&os.ModeSymlink != 0 || !sameDevIno(curDirInfo, dirInfo) {
		return nil, errors.New("上传目录已变化，未发布目标")
	}
	if err := os.Link(partPath, destination); err != nil {
		return nil, err
	}

	info, err := os.Stat(destination)
	if err != nil {
		return nil, err
	}
	return &FileEntry{
		Name:     fileName,
		Path:     destination,
		Kind:     "file",
		Size:     info.Size(),
		Modified: info.ModTime().Unix(),
	}, nil
}

// ReceiveTransferFile streams a cross-host transfer file (no 512MB limit), supporting overwrite and mtime preservation.
func (s *Service) ReceiveTransferFile(targetPath, relativePath string, source io.Reader, overwrite bool, mtime int64) (*FileEntry, error) {
	destRoot, err := s.ResolveExistingDirectory(targetPath)
	if err != nil {
		return nil, err
	}
	dirSegs, fileName, err := parseRelativeSegments(relativePath)
	if err != nil {
		return nil, err
	}
	dir, err := s.ensureIntermediateDirs(destRoot, dirSegs)
	if err != nil {
		return nil, err
	}
	dirInfo, err := os.Lstat(dir)
	if err != nil {
		return nil, err
	}
	destination := filepath.Join(dir, fileName)
	if !overwrite && pathExists(destination) {
		return nil, httpx.Conflict("目标已存在同名文件")
	}

	partPath := fmt.Sprintf("%s.%s%s", destination, uuid.NewString(), OperationPartSuffix)
	out, err := os.OpenFile(partPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return nil, err
	}
	ownedInfo, err := out.Stat()
	if err != nil {
		_ = out.Close()
		_ = os.Remove(partPath)
		return nil, err
	}

	defer func() {
		_ = out.Close()
		if cur, err := os.Lstat(partPath); err == nil && sameDevIno(cur, ownedInfo) {
			_ = os.Remove(partPath)
		}
	}()

	buf := make([]byte, copyBufferSize)
	if _, err := io.CopyBuffer(out, source, buf); err != nil {
		return nil, err
	}
	if err := out.Close(); err != nil {
		return nil, err
	}

	curDirInfo, err := os.Lstat(dir)
	if err != nil {
		return nil, err
	}
	if curDirInfo.Mode()&os.ModeSymlink != 0 || !sameDevIno(curDirInfo, dirInfo) {
		return nil, errors.New("目标目录已变化，未发布文件")
	}

	if overwrite {
		if err := os.Rename(partPath, destination); err != nil {
			return nil, err
		}
	} else {
		if err := os.Link(partPath, destination); err != nil {
			return nil, err
		}
	}

	if mtime > 0 {
		t := time.Unix(mtime, 0)
		_ = os.Chtimes(destination, t, t)
	}

	info, err := os.Stat(destination)
	if err != nil {
		return nil, err
	}
	return &FileEntry{
		Name:     fileName,
		Path:     destination,
		Kind:     "file",
		Size:     info.Size(),
		Modified: info.ModTime().Unix(),
	}, nil
}

// BuildTransferManifest recursively expands paths into an ordered manifest of directories and files.
func (s *Service) BuildTransferManifest(paths []string) (*TransferManifestResponse, error) {
	roots := make([]TransferManifestRoot, 0, len(paths))
	totalFiles := 0
	var totalBytes int64

	for _, item := range paths {
		source, err := s.ResolveExistingPath(item)
		if err != nil {
			return nil, err
		}
		info, err := os.Lstat(source)
		if err != nil {
			return nil, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, httpx.BadRequest(fmt.Sprintf("暂不支持跨主机传输符号链接：%s", item))
		}
		name := filepath.Base(source)
		if !info.IsDir() {
			totalFiles++
			totalBytes += info.Size()
			roots = append(roots, TransferManifestRoot{
				SourcePath: source,
				Name:       name,
				Kind:       "file",
				Dirs:       []string{},
				Files: []TransferManifestFile{
					{
						SourcePath:   source,
						RelativePath: "",
						Size:         info.Size(),
						Modified:     info.ModTime().Unix(),
					},
				},
			})
			continue
		}

		dirs := make([]string, 0)
		files := make([]TransferManifestFile, 0)
		var walk func(currentAbs, relPrefix string) error
		walk = func(currentAbs, relPrefix string) error {
			entries, err := os.ReadDir(currentAbs)
			if err != nil {
				return err
			}
			for _, e := range entries {
				if e.Type()&os.ModeSymlink != 0 {
					continue
				}
				childAbs := filepath.Join(currentAbs, e.Name())
				childRel := e.Name()
				if relPrefix != "" {
					childRel = relPrefix + "/" + e.Name()
				}
				if e.IsDir() {
					dirs = append(dirs, childRel)
					if err := walk(childAbs, childRel); err != nil {
						return err
					}
				} else if e.Type().IsRegular() {
					finfo, err := os.Lstat(childAbs)
					if err != nil {
						return err
					}
					totalFiles++
					totalBytes += finfo.Size()
					files = append(files, TransferManifestFile{
						SourcePath:   childAbs,
						RelativePath: childRel,
						Size:         finfo.Size(),
						Modified:     finfo.ModTime().Unix(),
					})
				}
			}
			return nil
		}
		if err := walk(source, ""); err != nil {
			return nil, err
		}
		roots = append(roots, TransferManifestRoot{
			SourcePath: source,
			Name:       name,
			Kind:       "dir",
			Dirs:       dirs,
			Files:      files,
		})
	}

	return &TransferManifestResponse{
		Roots:      roots,
		TotalFiles: totalFiles,
		TotalBytes: totalBytes,
	}, nil
}

// EnsureTransferDirectories idempotently creates relative subdirectories under targetPath.
func (s *Service) EnsureTransferDirectories(targetPath string, relativeDirs []string) error {
	destRoot, err := s.ResolveExistingDirectory(targetPath)
	if err != nil {
		return err
	}
	for _, rel := range relativeDirs {
		raw := strings.Split(rel, "/")
		segs := make([]string, 0, len(raw))
		for _, seg := range raw {
			if seg == "" {
				continue
			}
			safe, err := assertSafeName(seg)
			if err != nil {
				return err
			}
			segs = append(segs, safe)
		}
		if _, err := s.ensureIntermediateDirs(destRoot, segs); err != nil {
			return err
		}
	}
	return nil
}

// CleanupTransferSources removes confirmed transferred source files or empty directories.
func (s *Service) CleanupTransferSources(paths []string) error {
	for _, item := range paths {
		resolved, err := s.ResolvePath(item)
		if err != nil {
			return err
		}
		if !pathExists(resolved) {
			continue
		}
		if err := os.RemoveAll(resolved); err != nil {
			return err
		}
	}
	return nil
}
