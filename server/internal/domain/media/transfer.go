package media

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

const (
	maxMediaUploadBytes = 2 * 1024 * 1024 * 1024 // 2 GiB
	thumbCacheControl   = "private, max-age=86400"
)

var mimeByExt = map[string]string{
	"jpg":  "image/jpeg",
	"jpeg": "image/jpeg",
	"png":  "image/png",
	"webp": "image/webp",
	"gif":  "image/gif",
	"heic": "image/heic",
	"heif": "image/heif",
	"avif": "image/avif",
	"bmp":  "image/bmp",
	"tiff": "image/tiff",
	"tif":  "image/tiff",
	"svg":  "image/svg+xml",
	"mp4":  "video/mp4",
	"mov":  "video/quicktime",
	"m4v":  "video/x-m4v",
	"webm": "video/webm",
	"mkv":  "video/x-matroska",
	"avi":  "video/x-msvideo",
	"flv":  "video/x-flv",
	"ts":   "video/mp2t",
	"wmv":  "video/x-ms-wmv",
	"mp3":  "audio/mpeg",
	"flac": "audio/flac",
	"wav":  "audio/wav",
	"m4a":  "audio/mp4",
	"aac":  "audio/aac",
	"ogg":  "audio/ogg",
	"opus": "audio/opus",
	"aiff": "audio/aiff",
	"alac": "audio/mp4",
}

type thumbInFlight struct {
	done chan struct{}
	path string
}

type thumbDeduper struct {
	mu    sync.Mutex
	calls map[string]*thumbInFlight
}

func newThumbDeduper() *thumbDeduper {
	return &thumbDeduper{calls: make(map[string]*thumbInFlight)}
}

func (d *thumbDeduper) do(key string, fn func() string) string {
	d.mu.Lock()
	if call, ok := d.calls[key]; ok {
		d.mu.Unlock()
		<-call.done
		return call.path
	}
	call := &thumbInFlight{done: make(chan struct{})}
	d.calls[key] = call
	d.mu.Unlock()

	call.path = fn()
	close(call.done)

	d.mu.Lock()
	delete(d.calls, key)
	d.mu.Unlock()
	return call.path
}

// ParseThumbWidthBucket clamps requested thumbnail width into 320, 480, or 640.
func ParseThumbWidthBucket(raw string) int {
	if raw == "" {
		return 480
	}
	parsed, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) || parsed <= 0 {
		return 480
	}
	if parsed <= 320 {
		return 320
	}
	if parsed <= 480 {
		return 480
	}
	return 640
}

func buildFileEtag(size, mtimeMs int64) string {
	return fmt.Sprintf(`"%d-%d"`, size, mtimeMs)
}

func matchesIfNoneMatch(header, etag string) bool {
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		tag := strings.TrimSpace(part)
		if tag == "*" || tag == etag || tag == "W/"+etag {
			return true
		}
	}
	return false
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func isPathInsideConfiguredFolders(store *Store, targetPath string) bool {
	lst, err := os.Lstat(targetPath)
	if err != nil || lst.Mode()&os.ModeSymlink != 0 || !lst.Mode().IsRegular() {
		return false
	}
	realTarget, err := filepath.EvalSymlinks(targetPath)
	if err != nil {
		return false
	}
	folders, err := store.ListFolders()
	if err != nil {
		return false
	}
	for _, folder := range folders {
		realRoot, err := filepath.EvalSymlinks(folder.Path)
		if err != nil {
			continue
		}
		if realTarget == realRoot || strings.HasPrefix(realTarget, realRoot+string(os.PathSeparator)) {
			return true
		}
	}
	return false
}

func isPathInsideTrashDir(targetPath string) bool {
	lst, err := os.Lstat(targetPath)
	if err != nil || lst.Mode()&os.ModeSymlink != 0 || !lst.Mode().IsRegular() {
		return false
	}
	realTarget, err := filepath.EvalSymlinks(targetPath)
	if err != nil {
		return false
	}
	realTrash, err := filepath.EvalSymlinks(cli.ResolveTrashDir(""))
	if err != nil {
		return false
	}
	return realTarget == realTrash || strings.HasPrefix(realTarget, realTrash+string(os.PathSeparator))
}

type resolvedMediaFile struct {
	ID      string
	Kind    MediaKind
	Path    string
	Name    string
	Ext     string
	MtimeMs int64
}

func resolveMediaItemByID(store *Store, itemID string) *resolvedMediaFile {
	decoded := DecodeMediaItemPath(itemID)
	if decoded == "" || (!isPathInsideConfiguredFolders(store, decoded) && !isPathInsideTrashDir(decoded)) {
		return nil
	}
	name := filepath.Base(decoded)
	kind := DetectMediaKind(name)
	if kind == "" {
		return nil
	}
	st, err := os.Stat(decoded)
	if err != nil || !st.Mode().IsRegular() {
		return nil
	}
	return &resolvedMediaFile{
		ID:      itemID,
		Kind:    kind,
		Path:    decoded,
		Name:    name,
		Ext:     strings.ToLower(strings.TrimPrefix(filepath.Ext(name), ".")),
		MtimeMs: st.ModTime().UnixMilli(),
	}
}

func countMediaFilesRecursive(dirPath string) int {
	total := 0
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return 0
	}
	for _, ent := range entries {
		full := filepath.Join(dirPath, ent.Name())
		if ent.IsDir() {
			total += countMediaFilesRecursive(full)
		} else if ent.Type().IsRegular() && DetectMediaKind(ent.Name()) != "" {
			total++
		}
	}
	return total
}

func (s *Service) generateThumbFileUncached(ctx context.Context, kind MediaKind, filePath, thumbPath string, width int, seekBucket *int) string {
	tmpPath := fmt.Sprintf("%s.%d.%d.%s.tmp.jpg", thumbPath, os.Getpid(), time.Now().UnixMilli(), randomHex(6))
	defer os.Remove(tmpPath)

	commitTmp := func() string {
		if _, err := os.Stat(tmpPath); err != nil {
			return ""
		}
		if err := os.Rename(tmpPath, thumbPath); err != nil {
			_ = os.Remove(tmpPath)
			if _, err2 := os.Stat(thumbPath); err2 == nil {
				return thumbPath
			}
			return ""
		}
		return thumbPath
	}

	if kind == KindPhotos {
		if runtime.GOOS == "darwin" {
			_, err := cli.Run(ctx, 8*time.Second, "/usr/bin/sips",
				"-s", "format", "jpeg",
				"-Z", strconv.Itoa(width),
				filePath,
				"--out", tmpPath,
			)
			if err == nil {
				if committed := commitTmp(); committed != "" {
					return committed
				}
			} else {
				_ = os.Remove(tmpPath)
			}
		}
		_, err := cli.Run(ctx, 10*time.Second, "ffmpeg",
			"-y",
			"-i", filePath,
			"-vf", fmt.Sprintf("scale='min(%d,iw)':-2", width),
			"-frames:v", "1",
			tmpPath,
		)
		if err == nil {
			return commitTmp()
		}
		_ = os.Remove(tmpPath)
		return ""
	}

	if kind == KindVideos {
		seekPoints := []string{"1", "0"}
		if seekBucket != nil {
			seekPoints = []string{strconv.Itoa(*seekBucket)}
		}
		scaleExpr := fmt.Sprintf("scale='min(%d,iw)':-2", width)
		for _, seek := range seekPoints {
			_, err := cli.Run(ctx, 12*time.Second, "ffmpeg",
				"-y",
				"-ss", seek,
				"-i", filePath,
				"-frames:v", "1",
				"-vf", scaleExpr,
				tmpPath,
			)
			if err == nil {
				if committed := commitTmp(); committed != "" {
					return committed
				}
			} else {
				_ = os.Remove(tmpPath)
			}
		}
	}
	return ""
}

func (s *Service) generateThumbFile(ctx context.Context, kind MediaKind, filePath string, mtimeMs int64, timeSec *float64, width int) string {
	thumbDir := filepath.Join(s.cfg.DataDir, "media-thumbs")
	_ = os.MkdirAll(thumbDir, 0o755)

	var seekBucket *int
	if kind == KindVideos && timeSec != nil && !math.IsNaN(*timeSec) && !math.IsInf(*timeSec, 0) && *timeSec >= 0 {
		v := int(math.Round(*timeSec))
		if v < 0 {
			v = 0
		}
		seekBucket = &v
	}

	sum := sha256.Sum256([]byte(filePath))
	thumbKey := hex.EncodeToString(sum[:])[:24]
	var filename string
	if seekBucket != nil {
		filename = fmt.Sprintf("%s-%s-%d-w%d-t%d.jpg", kind, thumbKey, mtimeMs, width, *seekBucket)
	} else {
		filename = fmt.Sprintf("%s-%s-%d-w%d.jpg", kind, thumbKey, mtimeMs, width)
	}
	thumbPath := filepath.Join(thumbDir, filename)
	if _, err := os.Stat(thumbPath); err == nil {
		return thumbPath
	}

	return s.thumbDeduper.do(thumbPath, func() string {
		if _, err := os.Stat(thumbPath); err == nil {
			return thumbPath
		}
		return s.generateThumbFileUncached(ctx, kind, filePath, thumbPath, width, seekBucket)
	})
}

func serveThumbFile(w http.ResponseWriter, r *http.Request, filePath, contentType string) {
	st, err := os.Stat(filePath)
	if err != nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	etag := buildFileEtag(st.Size(), st.ModTime().UnixMilli())
	h := w.Header()
	h.Set("Cache-Control", thumbCacheControl)
	h.Set("Content-Type", contentType)
	h.Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	h.Set("ETag", etag)
	h.Set("Last-Modified", st.ModTime().UTC().Format(http.TimeFormat))
	if matchesIfNoneMatch(r.Header.Get("If-None-Match"), etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	f, err := os.Open(filePath)
	if err != nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	defer f.Close()
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, f)
}

func streamFileWithRange(w http.ResponseWriter, r *http.Request, filePath, ext, fileName string, download, headOnly bool) {
	st, err := os.Stat(filePath)
	if err != nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	total := st.Size()
	mime := mimeByExt[strings.ToLower(ext)]
	if mime == "" {
		mime = "application/octet-stream"
	}
	etag := buildFileEtag(total, st.ModTime().UnixMilli())
	lastModified := st.ModTime().UTC().Format(http.TimeFormat)

	h := w.Header()
	h.Set("Accept-Ranges", "bytes")
	h.Set("Content-Type", mime)
	h.Set("ETag", etag)
	h.Set("Last-Modified", lastModified)
	if download {
		h.Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", encodeURIComponent(fileName)))
	}

	rangeHeader := r.Header.Get("Range")
	if rangeHeader == "" && matchesIfNoneMatch(r.Header.Get("If-None-Match"), etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	if strings.HasPrefix(rangeHeader, "bytes=") {
		spec := strings.TrimSpace(strings.Split(rangeHeader[len("bytes="):], ",")[0])
		dashIdx := strings.IndexByte(spec, '-')
		if dashIdx == -1 || total == 0 {
			h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		startRaw := strings.TrimSpace(spec[:dashIdx])
		endRaw := strings.TrimSpace(spec[dashIdx+1:])

		var start, end int64
		if startRaw == "" && endRaw != "" {
			suffix, err := strconv.ParseInt(endRaw, 10, 64)
			if err != nil || suffix <= 0 {
				h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
			start = total - suffix
			if start < 0 {
				start = 0
			}
			end = total - 1
		} else {
			if startRaw == "" {
				h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
			var err error
			start, err = strconv.ParseInt(startRaw, 10, 64)
			if err != nil {
				h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
			if endRaw == "" {
				end = total - 1
			} else {
				end, err = strconv.ParseInt(endRaw, 10, 64)
				if err != nil {
					h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
					w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
					return
				}
				if end >= total {
					end = total - 1
				}
			}
		}

		if start < 0 || start >= total || end >= total || start > end {
			h.Set("Content-Range", fmt.Sprintf("bytes */%d", total))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}

		length := end - start + 1
		h.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, total))
		h.Set("Content-Length", strconv.FormatInt(length, 10))
		if headOnly {
			w.WriteHeader(http.StatusPartialContent)
			return
		}
		f, err := os.Open(filePath)
		if err != nil {
			httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
			return
		}
		defer f.Close()
		if _, err := f.Seek(start, io.SeekStart); err != nil {
			httpx.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusPartialContent)
		_, _ = io.CopyN(w, f, length)
		return
	}

	h.Set("Content-Length", strconv.FormatInt(total, 10))
	if headOnly {
		w.WriteHeader(http.StatusOK)
		return
	}
	f, err := os.Open(filePath)
	if err != nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	defer f.Close()
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, f)
}

func (s *Service) DeleteMediaItemsSafe(ids []string, permanent bool) DeleteMediaItemsResponse {
	verb := "回收"
	if permanent {
		verb = "永久删除"
	}
	deletedIDs := make([]string, 0)
	deletedPaths := make([]string, 0)
	trashed := make([]MediaTrashedEntry, 0)
	failed := make([]DeleteMediaItemFailure, 0)

	for _, id := range ids {
		decoded := DecodeMediaItemPath(id)
		if decoded == "" {
			failed = append(failed, DeleteMediaItemFailure{ID: id, Reason: "记录不存在"})
			continue
		}
		inConfigured := isPathInsideConfiguredFolders(s.store, decoded)
		inTrash := !inConfigured && isPathInsideTrashDir(decoded)
		if !inConfigured && !inTrash {
			failed = append(failed, DeleteMediaItemFailure{ID: id, Reason: "文件不在已配置目录内或已不存在"})
			continue
		}
		if inTrash && !permanent {
			failed = append(failed, DeleteMediaItemFailure{ID: id, Reason: "该文件已在废纸篓中，如需清理请执行永久删除"})
			continue
		}
		var err error
		if permanent {
			err = os.Remove(decoded)
		} else {
			var trashPath string
			trashPath, _, err = cli.MoveToTrashWithDest(decoded, "")
			if err == nil {
				trashed = append(trashed, MediaTrashedEntry{SourcePath: decoded, TrashPath: trashPath})
			}
		}
		if err != nil {
			reason := err.Error()
			if reason == "" {
				reason = verb + "失败"
			}
			failed = append(failed, DeleteMediaItemFailure{ID: id, Reason: reason})
			continue
		}
		deletedIDs = append(deletedIDs, id)
		deletedPaths = append(deletedPaths, decoded)
	}

	if len(deletedPaths) > 0 {
		_ = s.store.DeleteMetaByPaths(deletedPaths)
		ops := make([]FsIndexPatchOp, 0, len(deletedPaths))
		for _, p := range deletedPaths {
			ops = append(ops, FsIndexPatchOp{Op: "delete", Path: p})
		}
		_ = s.fsIndex.Patch(context.Background(), ops)
	}

	msg := fmt.Sprintf("没有文件被%s", verb)
	if len(deletedIDs) > 0 {
		msg = fmt.Sprintf("已%s %d 个文件", verb, len(deletedIDs))
		if len(failed) > 0 {
			msg += fmt.Sprintf("，%d 个失败", len(failed))
		}
	}
	return DeleteMediaItemsResponse{
		DeletedIDs: deletedIDs,
		Failed:     failed,
		Message:    msg,
		Trashed:    trashed,
	}
}

func (s *Service) DeleteMediaDirectorySafe(rawDirPath string, permanent bool) (DeleteMediaDirectoryResponse, error) {
	trimmed := strings.TrimSpace(rawDirPath)
	if trimmed == "" || !filepath.IsAbs(trimmed) {
		return DeleteMediaDirectoryResponse{}, httpx.BadRequest("目录路径必须为绝对路径")
	}
	lst, err := os.Lstat(trimmed)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return DeleteMediaDirectoryResponse{}, httpx.NotFound("目录不存在：" + trimmed)
		}
		return DeleteMediaDirectoryResponse{}, err
	}
	if lst.Mode()&os.ModeSymlink != 0 || !lst.IsDir() {
		return DeleteMediaDirectoryResponse{}, httpx.BadRequest("只能操作真实存在的普通目录")
	}
	realTarget, err := filepath.EvalSymlinks(trimmed)
	if err != nil {
		return DeleteMediaDirectoryResponse{}, err
	}

	folders, err := s.store.ListFolders()
	if err != nil {
		return DeleteMediaDirectoryResponse{}, err
	}
	insideSubdir := false
	for _, folder := range folders {
		realRoot, err := filepath.EvalSymlinks(folder.Path)
		if err != nil {
			continue
		}
		if realTarget == realRoot {
			return DeleteMediaDirectoryResponse{}, httpx.Forbidden("不允许直接移除已配置的媒体库根目录，请在「目录」管理中移除")
		}
		if strings.HasPrefix(realTarget, realRoot+string(os.PathSeparator)) {
			insideSubdir = true
			break
		}
	}
	if !insideSubdir {
		return DeleteMediaDirectoryResponse{}, httpx.Forbidden("目录不在已配置的媒体库范围内")
	}

	removedItemCount := countMediaFilesRecursive(realTarget)
	var trashPath string
	if permanent {
		if err := os.RemoveAll(realTarget); err != nil {
			return DeleteMediaDirectoryResponse{}, err
		}
	} else {
		var err error
		trashPath, _, err = cli.MoveToTrashWithDest(realTarget, "")
		if err != nil {
			return DeleteMediaDirectoryResponse{}, err
		}
	}
	_ = s.store.DeleteMetaByPrefix(realTarget)
	_ = s.fsIndex.Patch(context.Background(), []FsIndexPatchOp{{Op: "delete", Path: realTarget}})

	label := filepath.Base(realTarget)
	if label == "" || label == "." {
		label = realTarget
	}
	msg := "已回收目录至废纸篓：" + label
	if permanent {
		msg = "已从磁盘永久删除目录：" + label
	}
	return DeleteMediaDirectoryResponse{
		DeletedDirPath:   realTarget,
		RemovedItemCount: removedItemCount,
		Message:          msg,
		TrashPath:        trashPath,
	}, nil
}
