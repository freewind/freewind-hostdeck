package media

import (
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

var taskRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

// Service encapsulates the media domain store, fs-index client, task runner integration,
// and HTTP handlers.
type Service struct {
	cfg          *config.Config
	store        *Store
	runner       *tasks.Runner
	fsIndex      *FsIndexClient
	thumbDeduper *thumbDeduper
}

// NewService constructs a media Service backed by settings.sqlite3 and cache.sqlite3,
// and registers the media_video_samples executor on runner when non-nil.
func NewService(cfg *config.Config, runner *tasks.Runner) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile, cfg.CacheDatabaseFile)
	if err != nil {
		return nil, err
	}
	if runner != nil {
		runner.Register(MediaVideoSamplesKind, runMediaVideoSamplesExecutor)
	}
	return &Service{
		cfg:          cfg,
		store:        store,
		runner:       runner,
		fsIndex:      NewFsIndexClient(),
		thumbDeduper: newThumbDeduper(),
	}, nil
}

// Close releases underlying SQLite database handles.
func (s *Service) Close() error {
	if s == nil || s.store == nil {
		return nil
	}
	return s.store.Close()
}

// ResolveMediaFolderPath expands leading ~ to homeDir and resolves to an absolute path.
func ResolveMediaFolderPath(rawPath, homeDir string) string {
	trimmed := strings.TrimSpace(rawPath)
	if homeDir == "" {
		homeDir, _ = os.UserHomeDir()
	}
	if trimmed == "~" {
		abs, err := filepath.Abs(homeDir)
		if err == nil {
			return abs
		}
		return homeDir
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, `~\`) {
		abs, err := filepath.Abs(filepath.Join(homeDir, trimmed[2:]))
		if err == nil {
			return abs
		}
		return filepath.Join(homeDir, trimmed[2:])
	}
	abs, err := filepath.Abs(trimmed)
	if err == nil {
		return abs
	}
	return trimmed
}

// RegisterRoutes mounts all media endpoints onto mux.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/media", s.handleGetLibrary)
	mux.HandleFunc("GET /api/media/trash", s.handleGetTrash)
	mux.HandleFunc("GET /api/media/capabilities", s.handleGetCapabilities)
	mux.HandleFunc("GET /api/media/folders", s.handleListFolders)
	mux.HandleFunc("POST /api/media/folders", s.handleAddFolder)
	mux.HandleFunc("DELETE /api/media/folders/{folderId}", s.handleDeleteFolder)
	mux.HandleFunc("GET /api/media/directories", s.handleListDirectories)
	mux.HandleFunc("POST /api/media/items/query", s.handleQueryItems)
	mux.HandleFunc("GET /api/media/items/{itemId}", s.handleGetItem)
	mux.HandleFunc("POST /api/media/scan", s.handleScan)
	mux.HandleFunc("POST /api/media/scan/stream", s.handleScanStream)
	mux.HandleFunc("GET /api/media/discover", s.handleDiscover)
	mux.HandleFunc("GET /api/media/discover/stream", s.handleDiscoverStream)
	mux.HandleFunc("POST /api/media/items/favorite", s.handleSetFavorites)
	mux.HandleFunc("POST /api/media/items/delete", s.handleDeleteItems)
	mux.HandleFunc("POST /api/media/directories/delete", s.handleDeleteDirectory)
	mux.HandleFunc("POST /api/media/directories/video-samples", s.handleGenerateVideoSamples)
	mux.HandleFunc("GET /api/media/thumb/{itemId}", s.handleThumb)
	mux.HandleFunc("GET /api/media/stream/{itemId}", s.handleStream)
	mux.HandleFunc("GET /api/media/download", s.handleDownload)
	mux.HandleFunc("POST /api/media/upload", s.handleUpload)
}

func (s *Service) handleGetLibrary(w http.ResponseWriter, r *http.Request) {
	folders, err := s.store.ListFolders()
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	items, lastScannedAt, err := s.ListMediaItemsFromIndex(r.Context())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, MediaLibraryResponse{
		Folders:       folders,
		Items:         items,
		LastScannedAt: lastScannedAt,
	})
}

func (s *Service) handleGetTrash(w http.ResponseWriter, r *http.Request) {
	res, err := s.ListMediaTrashItems(r.Context())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleGetCapabilities(w http.ResponseWriter, r *http.Request) {
	res, err := s.GetMediaCapabilities(r.Context())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleListFolders(w http.ResponseWriter, r *http.Request) {
	res, err := s.ListMediaFoldersWithStats(r.Context())
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleAddFolder(w http.ResponseWriter, r *http.Request) {
	var body AddMediaFolderBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	body.Path = strings.TrimSpace(body.Path)
	body.Label = strings.TrimSpace(body.Label)
	if body.Path == "" {
		httpx.WriteError(w, httpx.BadRequest("请输入目录路径"))
		return
	}
	if utf8.RuneCountInString(body.Label) > 64 {
		httpx.WriteError(w, httpx.BadRequest("目录名称不能超过 64 个字符"))
		return
	}

	resolved := ResolveMediaFolderPath(body.Path, "")
	lst, err := os.Lstat(resolved)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			httpx.WriteError(w, httpx.NotFound("目录不存在："+resolved))
			return
		}
		httpx.WriteError(w, err)
		return
	}
	if lst.Mode()&os.ModeSymlink != 0 || !lst.IsDir() {
		httpx.WriteError(w, httpx.BadRequest("只支持添加真实存在的普通目录"))
		return
	}
	realPath, err := filepath.EvalSymlinks(resolved)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	existing, err := s.store.FindFolderByPath(realPath)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if existing != nil {
		httpx.WriteError(w, httpx.Conflict("目录已添加："+realPath))
		return
	}
	label := body.Label
	if label == "" {
		label = filepath.Base(realPath)
		if label == "" || label == "." {
			label = realPath
		}
	}
	created, err := s.store.AddFolder(realPath, label)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, created)
}

func (s *Service) handleDeleteFolder(w http.ResponseWriter, r *http.Request) {
	folderID := strings.TrimSpace(r.PathValue("folderId"))
	if folderID == "" {
		httpx.WriteError(w, httpx.BadRequest("缺少目录 ID"))
		return
	}
	removed, err := s.store.DeleteFolder(folderID)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if !removed {
		httpx.WriteError(w, httpx.NotFound("目录不存在"))
		return
	}
	httpx.WriteAction(w, http.StatusOK, "已移除目录及其缓存索引")
}

func (s *Service) handleListDirectories(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	kind := strings.TrimSpace(q.Get("kind"))
	if kind == "" {
		kind = "all"
	}
	if kind != "all" && !IsValidMediaKind(MediaKind(kind)) {
		httpx.WriteError(w, httpx.BadRequest("无效的媒体类型参数"))
		return
	}
	query := MediaDirectoriesQuery{
		FolderID:   strings.TrimSpace(q.Get("folderId")),
		ParentPath: strings.TrimSpace(q.Get("parentPath")),
		Kind:       kind,
		Flat:       httpx.QueryBool(r, "flat", false),
	}
	res, err := s.ListMediaDirectories(r.Context(), query)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleQueryItems(w http.ResponseWriter, r *http.Request) {
	var body MediaItemsQueryBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if body.Offset < 0 {
		httpx.WriteError(w, httpx.BadRequest("offset 不能为负数"))
		return
	}
	if body.Limit != nil && *body.Limit < 0 {
		httpx.WriteError(w, httpx.BadRequest("limit 不能为负数"))
		return
	}
	if body.Kinds != nil {
		if len(body.Kinds) == 0 {
			httpx.WriteError(w, httpx.BadRequest("kinds 不能为空数组"))
			return
		}
		for _, k := range body.Kinds {
			if !IsValidMediaKind(k) {
				httpx.WriteError(w, httpx.BadRequest("无效的媒体类型："+string(k)))
				return
			}
		}
	}
	if body.SortBy != "" {
		switch body.SortBy {
		case "mtime", "name", "size", "duration", "random":
		default:
			httpx.WriteError(w, httpx.BadRequest("无效的 sortBy 参数"))
			return
		}
	}
	if body.SortOrder != "" && body.SortOrder != "asc" && body.SortOrder != "desc" {
		httpx.WriteError(w, httpx.BadRequest("无效的 sortOrder 参数"))
		return
	}
	res, err := s.QueryMediaItems(r.Context(), body)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleGetItem(w http.ResponseWriter, r *http.Request) {
	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if itemID == "" {
		httpx.WriteError(w, httpx.BadRequest("缺少媒体条目 ID"))
		return
	}
	probe := httpx.QueryBool(r, "probe", false)
	res, err := s.GetMediaItemDetail(r.Context(), itemID, probe)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleScan(w http.ResponseWriter, r *http.Request) {
	var body MediaScanBody
	if err := httpx.DecodeOptionalJSON(r, &body); err != nil {
		httpx.WriteError(w, httpx.BadRequest("扫描参数非法"))
		return
	}
	res, err := s.ScanMediaLibrary(r.Context(), ScanOptions{
		DirPath:    body.DirPath,
		ForceProbe: body.ForceProbe,
	})
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, MediaScanResponse{
		ScannedCount: len(res.Items),
		FolderCount:  res.FolderCount,
		Counts:       res.Counts,
		ScannedAt:    res.ScannedAt,
		Items:        res.Items,
	})
}

func (s *Service) handleScanStream(w http.ResponseWriter, r *http.Request) {
	var body MediaScanBody
	if err := httpx.DecodeOptionalJSON(r, &body); err != nil {
		httpx.WriteError(w, httpx.BadRequest("扫描参数 JSON 解析失败"))
		return
	}
	sse, err := httpx.StartSSE(w)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	ctx := r.Context()
	var writeMu sync.Mutex
	send := func(event string, payload any) {
		if ctx.Err() != nil {
			return
		}
		writeMu.Lock()
		defer writeMu.Unlock()
		_ = sse.SendEvent(event, payload)
	}

	res, err := s.ScanMediaLibrary(ctx, ScanOptions{
		DirPath:    body.DirPath,
		ForceProbe: body.ForceProbe,
		OnProgress: func(progress MediaScanProgress) {
			send("progress", progress)
		},
		OnBatch: func(items []MediaItem, progress MediaScanProgress) {
			send("batch", map[string]any{"items": items, "progress": progress})
		},
		OnProbeBatch: func(items []MediaItem, progress MediaScanProgress) {
			send("update", map[string]any{"items": items, "progress": progress})
		},
	})
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		status := http.StatusInternalServerError
		var pub *httpx.PublicError
		if errors.As(err, &pub) {
			status = pub.Status
		}
		msg := err.Error()
		if msg == "" {
			msg = "媒体库扫描失败"
		}
		send("error", map[string]any{"message": msg, "status": status})
		return
	}
	send("result", map[string]any{
		"scannedCount": len(res.Items),
		"folderCount":  res.FolderCount,
		"counts":       res.Counts,
		"scannedAt":    res.ScannedAt,
	})
}

func (s *Service) handleDiscover(w http.ResponseWriter, r *http.Request) {
	res, err := s.DiscoverMediaDirectories(r.Context(), nil)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleDiscoverStream(w http.ResponseWriter, r *http.Request) {
	sse, err := httpx.StartSSE(w)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	ctx := r.Context()
	var lastEmit time.Time
	lastStage := ""

	res, err := s.DiscoverMediaDirectories(ctx, func(progress MediaDiscoverProgress) {
		if ctx.Err() != nil {
			return
		}
		now := time.Now()
		if progress.Stage == lastStage && progress.Percent < 98 && now.Sub(lastEmit) < 80*time.Millisecond {
			return
		}
		lastEmit = now
		lastStage = progress.Stage
		_ = sse.SendEvent("progress", progress)
	})
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		msg := err.Error()
		if msg == "" {
			msg = "全盘索引查找失败"
		}
		_ = sse.SendEvent("error", map[string]any{"message": msg})
		return
	}
	_ = sse.SendEvent("result", res)
}

func (s *Service) handleSetFavorites(w http.ResponseWriter, r *http.Request) {
	var body SetMediaFavoritesBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if len(body.IDs) == 0 || len(body.IDs) > 200 {
		httpx.WriteError(w, httpx.BadRequest("收藏条目数量须在 1~200 之间"))
		return
	}
	folders, err := s.store.ListFolders()
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	paths := make([]string, 0, len(body.IDs))
	updatedIDs := make([]string, 0, len(body.IDs))
	for _, rawID := range body.IDs {
		id := strings.TrimSpace(rawID)
		if id == "" {
			httpx.WriteError(w, httpx.BadRequest("收藏条目 ID 不能为空"))
			return
		}
		decoded := DecodeMediaItemPath(id)
		if decoded == "" {
			continue
		}
		normalized := normalizeMediaPath(decoded)
		inside := false
		for i := range folders {
			if isPathInsideRoot(normalized, folders[i].Path) {
				inside = true
				break
			}
		}
		if !inside {
			continue
		}
		paths = append(paths, normalized)
		updatedIDs = append(updatedIDs, id)
	}
	if err := s.store.SetFavorites(paths, body.Favorite); err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, SetMediaFavoritesResponse{
		UpdatedIDs: updatedIDs,
		Favorite:   body.Favorite,
	})
}

func (s *Service) handleDeleteItems(w http.ResponseWriter, r *http.Request) {
	var body DeleteMediaItemsBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if len(body.IDs) == 0 || len(body.IDs) > 200 {
		httpx.WriteError(w, httpx.BadRequest("删除条目数量须在 1~200 之间"))
		return
	}
	cleaned := make([]string, 0, len(body.IDs))
	for _, id := range body.IDs {
		t := strings.TrimSpace(id)
		if t == "" {
			httpx.WriteError(w, httpx.BadRequest("删除条目 ID 不能为空"))
			return
		}
		cleaned = append(cleaned, t)
	}
	res := s.DeleteMediaItemsSafe(cleaned, body.Permanent)
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleDeleteDirectory(w http.ResponseWriter, r *http.Request) {
	var body DeleteMediaDirectoryBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if strings.TrimSpace(body.DirPath) == "" {
		httpx.WriteError(w, httpx.BadRequest("缺少目录路径"))
		return
	}
	res, err := s.DeleteMediaDirectorySafe(body.DirPath, body.Permanent)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (s *Service) handleGenerateVideoSamples(w http.ResponseWriter, r *http.Request) {
	reqID := strings.TrimSpace(r.Header.Get("x-task-request-id"))
	if !taskRequestIDPattern.MatchString(reqID) {
		httpx.WriteError(w, httpx.BadRequest("请求标识只能包含字母、数字、下划线和连字符"))
		return
	}
	var body MediaVideoSamplesBody
	if err := httpx.DecodeJSON(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if strings.TrimSpace(body.DirPath) == "" {
		httpx.WriteError(w, httpx.BadRequest("缺少目录路径"))
		return
	}
	count := 12
	if body.Count != nil {
		count = *body.Count
	}
	if count < 1 || count > 100 {
		httpx.WriteError(w, httpx.BadRequest("count 须在 1~100 之间"))
		return
	}
	if body.MaxWidth != nil && (*body.MaxWidth < 64 || *body.MaxWidth > 7680) {
		httpx.WriteError(w, httpx.BadRequest("maxWidth 须在 64~7680 之间"))
		return
	}
	jobs := 4
	if body.Jobs != nil {
		jobs = *body.Jobs
	}
	if jobs < 1 || jobs > 16 {
		httpx.WriteError(w, httpx.BadRequest("jobs 须在 1~16 之间"))
		return
	}

	realDir, err := ResolveMediaVideoSamplesDir(s.store, body.DirPath)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if s.runner == nil {
		httpx.WriteError(w, httpx.Internal("任务执行器未初始化"))
		return
	}
	res := s.runner.Submit(tasks.SubmitRequest{
		Kind:      MediaVideoSamplesKind,
		Target:    MediaVideoSamplesTaskTarget(realDir),
		RequestID: reqID,
		Payload: videoSamplesPayload{
			DirPath:   realDir,
			Count:     count,
			MaxWidth:  body.MaxWidth,
			Jobs:      jobs,
			Overwrite: body.Overwrite,
		},
	})
	tasks.RespondOutcome(w, res, http.StatusOK, nil)
}

func (s *Service) handleThumb(w http.ResponseWriter, r *http.Request) {
	itemID := r.PathValue("itemId")
	item := resolveMediaItemByID(s.store, itemID)
	if item == nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	if item.Kind == KindPhotos && item.Ext == "svg" {
		serveThumbFile(w, r, item.Path, "image/svg+xml")
		return
	}
	var timeSec *float64
	if rawT := r.URL.Query().Get("t"); rawT != "" {
		if parsed, err := strconv.ParseFloat(rawT, 64); err == nil && !math.IsNaN(parsed) && !math.IsInf(parsed, 0) && parsed >= 0 && item.Kind == KindVideos {
			timeSec = &parsed
		}
	}
	width := ParseThumbWidthBucket(r.URL.Query().Get("w"))
	thumbPath := s.generateThumbFile(r.Context(), item.Kind, item.Path, item.MtimeMs, timeSec, width)
	if thumbPath != "" {
		serveThumbFile(w, r, thumbPath, "image/jpeg")
		return
	}
	if item.Kind == KindPhotos {
		mime := mimeByExt[item.Ext]
		if mime == "" {
			mime = "application/octet-stream"
		}
		serveThumbFile(w, r, item.Path, mime)
		return
	}
	httpx.WriteError(w, httpx.NotFound("无法生成缩略图"))
}

func (s *Service) handleStream(w http.ResponseWriter, r *http.Request) {
	itemID := r.PathValue("itemId")
	item := resolveMediaItemByID(s.store, itemID)
	if item == nil {
		httpx.WriteError(w, httpx.NotFound("媒体文件不存在"))
		return
	}
	download := r.URL.Query().Get("download") == "1"
	streamFileWithRange(w, r, item.Path, item.Ext, item.Name, download, r.Method == http.MethodHead)
}

func (s *Service) handleDownload(w http.ResponseWriter, r *http.Request) {
	rawIDs := r.URL.Query().Get("ids")
	var ids []string
	for _, part := range strings.Split(rawIDs, ",") {
		t := strings.TrimSpace(part)
		if t != "" {
			ids = append(ids, t)
		}
	}
	if len(ids) == 0 {
		httpx.WriteError(w, httpx.BadRequest("缺少下载条目 ID"))
		return
	}
	items := make([]*resolvedMediaFile, 0, len(ids))
	for _, id := range ids {
		if item := resolveMediaItemByID(s.store, id); item != nil {
			items = append(items, item)
		}
	}
	if len(items) == 0 {
		httpx.WriteError(w, httpx.NotFound("没有可下载的媒体文件"))
		return
	}
	if len(items) == 1 {
		streamFileWithRange(w, r, items[0].Path, items[0].Ext, items[0].Name, true, false)
		return
	}

	tmpZip := filepath.Join(os.TempDir(), fmt.Sprintf("cm-media-%d-%s.zip", time.Now().UnixMilli(), randomHex(6)))
	defer os.Remove(tmpZip)

	zipBin := cli.ResolveBin("zip", "/usr/bin/zip")
	args := make([]string, 0, len(items)+3)
	args = append(args, "-j", "-q", tmpZip)
	for _, it := range items {
		args = append(args, it.Path)
	}
	if _, err := cli.Run(r.Context(), 120*time.Second, zipBin, args...); err != nil {
		httpx.WriteError(w, httpx.Internal("打包下载失败："+err.Error()))
		return
	}
	st, err := os.Stat(tmpZip)
	if err != nil {
		httpx.WriteError(w, httpx.Internal("打包下载失败："+err.Error()))
		return
	}
	f, err := os.Open(tmpZip)
	if err != nil {
		httpx.WriteError(w, httpx.Internal("打包下载失败："+err.Error()))
		return
	}
	defer f.Close()

	h := w.Header()
	h.Set("Content-Type", "application/zip")
	h.Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	h.Set("Content-Disposition", fmt.Sprintf(`attachment; filename="media-batch-%d.zip"`, len(items)))
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, f)
}

func (s *Service) handleUpload(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	folderID := strings.TrimSpace(q.Get("folderId"))
	rawDirPath := strings.TrimSpace(q.Get("dirPath"))
	rawFileName := q.Get("fileName")
	safeName := strings.TrimSpace(filepath.Base(rawFileName))
	if (folderID == "" && rawDirPath == "") || safeName == "" || safeName == "." || safeName == "/" {
		httpx.WriteError(w, httpx.BadRequest("缺少目标目录或文件名"))
		return
	}
	kind := DetectMediaKind(safeName)
	if kind == "" {
		httpx.WriteError(w, httpx.BadRequest("不支持的文件格式："+safeName))
		return
	}

	var folder *MediaFolder
	var err error
	if folderID != "" {
		folder, err = s.store.GetFolder(folderID)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
	}
	if folder == nil && rawDirPath != "" {
		cleanTarget := filepath.Clean(rawDirPath)
		allFolders, ferr := s.store.ListFolders()
		if ferr != nil {
			httpx.WriteError(w, ferr)
			return
		}
		for i := range allFolders {
			f := allFolders[i]
			rel, rerr := filepath.Rel(filepath.Clean(f.Path), cleanTarget)
			if rerr == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				folder = &f
				break
			}
		}
	}
	if folder == nil {
		httpx.WriteError(w, httpx.NotFound("目标目录不存在"))
		return
	}
	if _, err := os.Stat(folder.Path); err != nil {
		httpx.WriteError(w, httpx.NotFound("目标目录不存在"))
		return
	}

	targetDir := folder.Path
	if rawDirPath != "" {
		cleanTarget := filepath.Clean(rawDirPath)
		rel, rerr := filepath.Rel(filepath.Clean(folder.Path), cleanTarget)
		if rerr != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			httpx.WriteError(w, httpx.BadRequest("目标子目录超出媒体库范围"))
			return
		}
		targetDir = cleanTarget
		if err := os.MkdirAll(targetDir, 0o755); err != nil {
			httpx.WriteError(w, err)
			return
		}
	}

	destPath := filepath.Join(targetDir, safeName)
	skipIfExists := q.Get("skipIfExists") == "1" || strings.EqualFold(q.Get("skipIfExists"), "true")
	if skipIfExists {
		if st, serr := os.Stat(destPath); serr == nil && !st.IsDir() {
			if r.ContentLength <= 0 || st.Size() == r.ContentLength {
				realPath, rerr := filepath.EvalSymlinks(destPath)
				if rerr != nil {
					realPath = destPath
				}
				item := BuildMediaItem(BuildMediaItemInput{
					ID:       MediaItemIDFor(kind, realPath),
					Kind:     kind,
					FolderID: folder.ID,
					Path:     realPath,
					Name:     safeName,
					Size:     st.Size(),
					MtimeMs:  st.ModTime().UnixMilli(),
				})
				httpx.WriteJSON(w, http.StatusOK, item)
				return
			}
		}
	}

	partPath := filepath.Join(targetDir, fmt.Sprintf(".%s.%d.uploading.part", safeName, time.Now().UnixMilli()))
	defer os.Remove(partPath)

	out, err := os.OpenFile(partPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}

	_, copyErr := io.Copy(out, r.Body)
	closeErr := out.Close()
	if copyErr != nil {
		httpx.WriteError(w, httpx.Internal(copyErr.Error()))
		return
	}
	if closeErr != nil {
		httpx.WriteError(w, httpx.Internal(closeErr.Error()))
		return
	}
	if err := os.Rename(partPath, destPath); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if rawMtime := strings.TrimSpace(q.Get("mtimeMs")); rawMtime != "" {
		if ms, perr := strconv.ParseInt(rawMtime, 10, 64); perr == nil && ms > 0 {
			t := time.UnixMilli(ms)
			_ = os.Chtimes(destPath, t, t)
		}
	}

	realPath, err := filepath.EvalSymlinks(destPath)
	if err != nil {
		realPath = destPath
	}
	st, err := os.Stat(realPath)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	item := BuildMediaItem(BuildMediaItemInput{
		ID:       MediaItemIDFor(kind, realPath),
		Kind:     kind,
		FolderID: folder.ID,
		Path:     realPath,
		Name:     safeName,
		Size:     st.Size(),
		MtimeMs:  st.ModTime().UnixMilli(),
	})
	httpx.WriteJSON(w, http.StatusCreated, item)
}
