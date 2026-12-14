package fsindex

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const taskRequestIDHeader = "x-task-request-id"

var taskRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

// SyncProgress matches FsIndexSyncProgressSchema.
type SyncProgress struct {
	Phase            string  `json:"phase"`
	Mode             string  `json:"mode"`
	Dirs             int64   `json:"dirs"`
	Files            int64   `json:"files"`
	Skipped          int64   `json:"skipped"`
	TotalSize        int64   `json:"totalSize"`
	ChangedDirsDone  *int64  `json:"changedDirsDone"`
	ChangedDirsTotal *int64  `json:"changedDirsTotal"`
	CurrentPath      *string `json:"currentPath"`
	ElapsedMs        int64   `json:"elapsedMs"`
}

// StatusResponse matches FsIndexStatusSchema.
type StatusResponse struct {
	Ready              bool             `json:"ready"`
	DataDir            string           `json:"dataDir"`
	IndexPath          string           `json:"indexPath"`
	ConfigPath         string           `json:"configPath"`
	Platform           string           `json:"platform"`
	BuiltAt            *int64           `json:"builtAt"`
	UpdatedAt          *int64           `json:"updatedAt"`
	Roots              []string         `json:"roots"`
	DirCount           int64            `json:"dirCount"`
	FileCount          int64            `json:"fileCount"`
	TotalSize          int64            `json:"totalSize"`
	TotalAllocatedSize int64            `json:"totalAllocatedSize"`
	IndexSizeBytes     int64            `json:"indexSizeBytes"`
	IncrementalCapable bool             `json:"incrementalCapable"`
	IncrementalReason  *string          `json:"incrementalReason"`
	SkippedCount       int64            `json:"skippedCount"`
	SkippedPaths       []CliSkippedPath `json:"skippedPaths"`
	Freshness          string           `json:"freshness"`
	Stale              bool             `json:"stale"`
	StaleReason        *string          `json:"staleReason"`
	Updating           bool             `json:"updating"`
	AgeMs              *int64           `json:"ageMs"`
	ConfigRoots        []string         `json:"configRoots"`
	ConfigRootsChanged bool             `json:"configRootsChanged"`
	CursorEventID      *int64           `json:"cursorEventId"`
	CurrentEventID     *int64           `json:"currentEventId"`
	EventLag           *int64           `json:"eventLag"`
	WatchInstalled     bool             `json:"watchInstalled"`
	WatchRunning       bool             `json:"watchRunning"`
	WatchPID           *int64           `json:"watchPid"`
	SyncProgress       *SyncProgress    `json:"syncProgress"`
}

// Settings matches FsIndexSettingsSchema.
type Settings struct {
	Roots              []string `json:"roots"`
	Exclude            string   `json:"exclude"`
	RespectGitignore   bool     `json:"respectGitignore"`
	Workers            int      `json:"workers"`
	DefaultSearchLimit int      `json:"defaultSearchLimit"`
}

// BrowseNode matches FsIndexBrowseNodeSchema.
type BrowseNode struct {
	Path          string         `json:"path"`
	Name          string         `json:"name"`
	Kind          string         `json:"kind"`
	Size          int64          `json:"size"`
	AllocatedSize int64          `json:"allocatedSize"`
	Mtime         int64          `json:"mtime"`
	Hidden        bool           `json:"hidden"`
	FileCount     *int64         `json:"fileCount,omitempty"`
	DirCount      *int64         `json:"dirCount,omitempty"`
	Score         *float64       `json:"score,omitempty"`
	Attrs         map[string]any `json:"attrs,omitempty"`
}

// BrowseResponse matches FsIndexBrowseResponseSchema.
type BrowseResponse struct {
	Path       string       `json:"path"`
	Query      string       `json:"query"`
	Mode       string       `json:"mode"`
	IndexedAt  *int64       `json:"indexedAt"`
	TotalCount int64        `json:"totalCount"`
	Truncated  bool         `json:"truncated"`
	Items      []BrowseNode `json:"items"`
}

// CleanResult matches FsIndexCleanResultSchema.
type CleanResult struct {
	Removed bool `json:"removed"`
}

// SearchRequest matches FsIndexSearchBodySchema.
type SearchRequest struct {
	Roots         []string `json:"roots,omitempty"`
	Keyword       string   `json:"keyword,omitempty"`
	Mode          string   `json:"mode,omitempty"`
	CaseSensitive bool     `json:"caseSensitive,omitempty"`
	Kind          string   `json:"kind,omitempty"`
	Ext           []string `json:"ext,omitempty"`
	PathGlob      string   `json:"pathGlob,omitempty"`
	Exclude       []string `json:"exclude,omitempty"`
	MaxDepth      *int     `json:"maxDepth,omitempty"`
	NoHidden      bool     `json:"noHidden,omitempty"`
	MinSize       *int64   `json:"minSize,omitempty"`
	SortBy        string   `json:"sortBy,omitempty"`
	SortOrder     string   `json:"sortOrder,omitempty"`
	Limit         *int     `json:"limit,omitempty"`
	WithAttrs     bool     `json:"withAttrs,omitempty"`
	HasAttr       []string `json:"hasAttr,omitempty"`
	MissingAttr   []string `json:"missingAttr,omitempty"`
	WhereAttr     []string `json:"whereAttr,omitempty"`
	SortAttr      string   `json:"sortAttr,omitempty"`
}

// SearchItem matches FsIndexSearchItemSchema.
type SearchItem struct {
	Path          string         `json:"path"`
	Name          string         `json:"name"`
	Kind          string         `json:"kind"`
	Size          int64          `json:"size"`
	AllocatedSize int64          `json:"allocatedSize"`
	Mtime         int64          `json:"mtime"`
	Hidden        bool           `json:"hidden"`
	Score         float64        `json:"score"`
	Attrs         map[string]any `json:"attrs,omitempty"`
}

// SearchResult matches FsIndexSearchResultSchema.
type SearchResult struct {
	Roots        []string       `json:"roots"`
	Keyword      *string        `json:"keyword"`
	Items        []SearchItem   `json:"items"`
	TotalMatches int64          `json:"totalMatches"`
	Limit        int64          `json:"limit"`
	Truncated    bool           `json:"truncated"`
	IndexedAt    *int64         `json:"indexedAt"`
	ElapsedMs    int64          `json:"elapsedMs"`
	Debug        map[string]any `json:"debug,omitempty"`
}

// AttrSetRequestItem matches FsIndexAttrSetItemSchema.
type AttrSetRequestItem struct {
	Path    string         `json:"path"`
	Attrs   map[string]any `json:"attrs"`
	Size    *int64         `json:"size,omitempty"`
	MtimeMs *int64         `json:"mtimeMs,omitempty"`
}

// AttrSetRequest matches FsIndexAttrSetBodySchema.
type AttrSetRequest struct {
	Items   []AttrSetRequestItem `json:"items"`
	Replace bool                 `json:"replace,omitempty"`
}

// AttrSetResult matches FsIndexAttrSetResultSchema.
type AttrSetResult struct {
	Written      int64 `json:"written"`
	Deleted      int64 `json:"deleted"`
	Skipped      int64 `json:"skipped"`
	TotalEntries int64 `json:"totalEntries"`
	ElapsedMs    int64 `json:"elapsedMs"`
}

func msToSecPtr(ms *int64) *int64 {
	if ms == nil {
		return nil
	}
	v := *ms / 1000
	return &v
}

func toStatusResponse(raw *CliStatusResponse) StatusResponse {
	roots := raw.Roots
	if roots == nil {
		roots = []string{}
	}
	skippedPaths := raw.SkippedPaths
	if skippedPaths == nil {
		skippedPaths = []CliSkippedPath{}
	}
	freshness := raw.Freshness
	if freshness == "" {
		if raw.Ready {
			freshness = "fresh"
		} else {
			freshness = "not_ready"
		}
	}
	stale := !raw.Ready
	if raw.Stale != nil {
		stale = *raw.Stale
	}
	updating := false
	if raw.Updating != nil {
		updating = *raw.Updating
	}
	configRoots := raw.ConfigRoots
	if configRoots == nil {
		configRoots = roots
	}
	configRootsChanged := false
	if raw.ConfigRootsChanged != nil {
		configRootsChanged = *raw.ConfigRootsChanged
	}
	watchInstalled := false
	if raw.WatchInstalled != nil {
		watchInstalled = *raw.WatchInstalled
	}
	watchRunning := false
	if raw.WatchRunning != nil {
		watchRunning = *raw.WatchRunning
	}
	var syncProg *SyncProgress
	if raw.SyncProgress != nil {
		syncProg = &SyncProgress{
			Phase:            raw.SyncProgress.Phase,
			Mode:             raw.SyncProgress.Mode,
			Dirs:             raw.SyncProgress.Dirs,
			Files:            raw.SyncProgress.Files,
			Skipped:          raw.SyncProgress.Skipped,
			TotalSize:        raw.SyncProgress.TotalSize,
			ChangedDirsDone:  raw.SyncProgress.ChangedDirsDone,
			ChangedDirsTotal: raw.SyncProgress.ChangedDirsTotal,
			CurrentPath:      raw.SyncProgress.CurrentPath,
			ElapsedMs:        raw.SyncProgress.ElapsedMs,
		}
	}

	return StatusResponse{
		Ready:              raw.Ready,
		DataDir:            raw.DataDir,
		IndexPath:          raw.IndexPath,
		ConfigPath:         raw.ConfigPath,
		Platform:           raw.Platform,
		BuiltAt:            msToSecPtr(raw.BuiltAtMs),
		UpdatedAt:          msToSecPtr(raw.UpdatedAtMs),
		Roots:              roots,
		DirCount:           raw.DirCount,
		FileCount:          raw.FileCount,
		TotalSize:          raw.TotalSize,
		TotalAllocatedSize: raw.TotalAllocatedSize,
		IndexSizeBytes:     raw.IndexSizeBytes,
		IncrementalCapable: raw.IncrementalCapable,
		IncrementalReason:  raw.IncrementalReason,
		SkippedCount:       raw.SkippedCount,
		SkippedPaths:       skippedPaths,
		Freshness:          freshness,
		Stale:              stale,
		StaleReason:        raw.StaleReason,
		Updating:           updating,
		AgeMs:              raw.AgeMs,
		ConfigRoots:        configRoots,
		ConfigRootsChanged: configRootsChanged,
		CursorEventID:      raw.CursorEventID,
		CurrentEventID:     raw.CurrentEventID,
		EventLag:           raw.EventLag,
		WatchInstalled:     watchInstalled,
		WatchRunning:       watchRunning,
		WatchPID:           raw.WatchPID,
		SyncProgress:       syncProg,
	}
}

func toSettings(raw *CliConfig) Settings {
	roots := raw.Roots
	if roots == nil {
		roots = []string{}
	}
	respect := true
	if raw.RespectGitignore != nil {
		respect = *raw.RespectGitignore
	}
	return Settings{
		Roots:              roots,
		Exclude:            raw.Exclude,
		RespectGitignore:   respect,
		Workers:            raw.Workers,
		DefaultSearchLimit: raw.DefaultSearchLimit,
	}
}

func toBrowseNode(item CliEntryItem) BrowseNode {
	return BrowseNode{
		Path:          item.Path,
		Name:          item.Name,
		Kind:          item.Kind,
		Size:          item.Size,
		AllocatedSize: item.AllocatedSize,
		Mtime:         item.MtimeMs / 1000,
		Hidden:        item.Hidden,
		FileCount:     item.FileCount,
		DirCount:      item.DirCount,
		Score:         item.Score,
		Attrs:         item.Attrs,
	}
}

func mapCLIError(err error) error {
	var cliErr *CLIError
	if errors.As(err, &cliErr) && cliErr.IsNotReady() {
		return httpx.Conflict("尚未建立文件索引，请先执行全量重建或增量更新")
	}
	return err
}

func resolveExistingDirWithinRoot(fileRoot, input string) (string, error) {
	if fileRoot == "" {
		fileRoot = "/"
	}
	rootAbs, err := filepath.Abs(fileRoot)
	if err != nil {
		return "", err
	}
	targetIn := input
	if targetIn == "" {
		targetIn = rootAbs
	}
	targetAbs, err := filepath.Abs(targetIn)
	if err != nil {
		return "", httpx.BadRequest("路径不在允许范围")
	}
	rel, err := filepath.Rel(rootAbs, targetAbs)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", httpx.BadRequest("路径不在允许范围")
	}
	linfo, err := os.Lstat(targetAbs)
	if err != nil {
		return "", err
	}
	if linfo.Mode()&os.ModeSymlink != 0 {
		return "", httpx.Forbidden("不允许操作符号链接")
	}
	resolved, err := filepath.EvalSymlinks(targetAbs)
	if err != nil {
		return "", err
	}
	relResolved, err := filepath.Rel(rootAbs, resolved)
	if err != nil || relResolved == ".." || strings.HasPrefix(relResolved, ".."+string(filepath.Separator)) || filepath.IsAbs(relResolved) {
		return "", httpx.Forbidden("路径通过符号链接越出允许范围")
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", httpx.BadRequest("不是目录")
	}
	return resolved, nil
}

func validateTaskRequestID(r *http.Request) (string, error) {
	reqID := strings.TrimSpace(r.Header.Get(taskRequestIDHeader))
	if !taskRequestIDPattern.MatchString(reqID) {
		return "", httpx.BadRequest("缺少或非法的 x-task-request-id 请求头")
	}
	return reqID, nil
}

// RegisterRoutes registers all /api/fs-index/* endpoints and the fs_index_rebuild task.
func RegisterRoutes(mux *http.ServeMux, cfg *config.Config, runner *tasks.Runner, client *Client) {
	if client == nil {
		client = NewClient("", "")
	}
	RegisterTasks(runner, client)

	fileRoot := "/"
	if cfg != nil && cfg.FileRoot != "" {
		fileRoot = cfg.FileRoot
	}

	mux.HandleFunc("GET /api/fs-index/status", func(w http.ResponseWriter, r *http.Request) {
		raw, err := client.Status(r.Context())
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, toStatusResponse(raw))
	})

	mux.HandleFunc("GET /api/fs-index/browse", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		targetPath := strings.TrimSpace(q.Get("path"))
		if targetPath == "" {
			targetPath = "/"
		}
		trimmedQuery := strings.TrimSpace(q.Get("query"))
		mode := q.Get("mode")
		if mode == "" {
			mode = "fuzzy"
		}
		kind := q.Get("kind")
		if kind == "" {
			kind = "all"
		}
		sortBy := q.Get("sort")
		order := q.Get("order")
		limit := httpx.QueryInt(r, "limit", 0)
		if limit < 0 {
			limit = 0
		}
		withAttrs := q.Get("withAttrs") == "true"

		if len(trimmedQuery) > 0 {
			var roots []string
			if targetPath != "/" {
				roots = []string{targetPath}
			}
			res, err := client.Search(r.Context(), SearchOptions{
				Keyword:   trimmedQuery,
				Roots:     roots,
				Mode:      mode,
				Kind:      kind,
				Sort:      sortBy,
				Order:     order,
				Limit:     &limit,
				WithAttrs: withAttrs,
			})
			if err != nil {
				httpx.WriteError(w, mapCLIError(err))
				return
			}
			items := make([]BrowseNode, 0, len(res.Items))
			for _, item := range res.Items {
				items = append(items, toBrowseNode(item))
			}
			httpx.WriteJSON(w, http.StatusOK, BrowseResponse{
				Path:       targetPath,
				Query:      trimmedQuery,
				Mode:       "search",
				IndexedAt:  msToSecPtr(res.IndexedAtMs),
				TotalCount: res.TotalMatches,
				Truncated:  res.Truncated,
				Items:      items,
			})
			return
		}

		res, err := client.Browse(r.Context(), BrowseOptions{
			Path:      targetPath,
			Kind:      kind,
			Sort:      sortBy,
			Order:     order,
			Limit:     &limit,
			WithAttrs: withAttrs,
		})
		if err != nil {
			httpx.WriteError(w, mapCLIError(err))
			return
		}
		items := make([]BrowseNode, 0, len(res.Items))
		for _, item := range res.Items {
			items = append(items, toBrowseNode(item))
		}
		httpx.WriteJSON(w, http.StatusOK, BrowseResponse{
			Path:       res.Path,
			Query:      "",
			Mode:       "browse",
			IndexedAt:  msToSecPtr(res.IndexedAtMs),
			TotalCount: res.TotalCount,
			Truncated:  res.Truncated,
			Items:      items,
		})
	})

	mux.HandleFunc("GET /api/fs-index/settings", func(w http.ResponseWriter, r *http.Request) {
		raw, err := client.GetConfig(r.Context())
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, toSettings(raw))
	})

	mux.HandleFunc("PUT /api/fs-index/settings", func(w http.ResponseWriter, r *http.Request) {
		var body Settings
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Workers < 0 || body.Workers > 256 {
			httpx.WriteError(w, httpx.BadRequest("workers 必须在 0 到 256 之间"))
			return
		}
		if body.DefaultSearchLimit < 1 || body.DefaultSearchLimit > 10000 {
			httpx.WriteError(w, httpx.BadRequest("defaultSearchLimit 必须在 1 到 10000 之间"))
			return
		}
		respect := body.RespectGitignore
		updated, err := client.UpdateConfig(r.Context(), CliConfig{
			Roots:              body.Roots,
			Exclude:            body.Exclude,
			RespectGitignore:   &respect,
			Workers:            body.Workers,
			DefaultSearchLimit: body.DefaultSearchLimit,
		})
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, toSettings(updated))
	})

	mux.HandleFunc("POST /api/fs-index/rebuild", func(w http.ResponseWriter, r *http.Request) {
		requestID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body struct {
			Scope string   `json:"scope"`
			Path  string   `json:"path"`
			Paths []string `json:"paths"`
		}
		if err := httpx.DecodeOptionalJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Scope == "" {
			body.Scope = "incremental"
		}
		if body.Scope != "incremental" && body.Scope != "full" && body.Scope != "directory" {
			httpx.WriteError(w, httpx.BadRequest("非法的 scope 参数"))
			return
		}

		var resolvedPaths []string
		if body.Scope == "directory" {
			var candidates []string
			for _, item := range append(append([]string{}, body.Paths...), body.Path) {
				if trimmed := strings.TrimSpace(item); trimmed != "" {
					candidates = append(candidates, trimmed)
				}
			}
			if len(candidates) == 0 {
				candidates = []string{"/"}
			}
			seen := make(map[string]struct{}, len(candidates))
			for _, cand := range candidates {
				normalized, err := resolveExistingDirWithinRoot(fileRoot, cand)
				if err != nil {
					httpx.WriteError(w, err)
					return
				}
				if _, ok := seen[normalized]; !ok {
					seen[normalized] = struct{}{}
					resolvedPaths = append(resolvedPaths, normalized)
				}
			}
		}

		payload := RebuildPayload{Scope: body.Scope}
		if len(resolvedPaths) == 1 {
			payload.Path = resolvedPaths[0]
		}
		if len(resolvedPaths) > 0 {
			payload.Paths = resolvedPaths
		}

		res := runner.Submit(tasks.SubmitRequest{
			Kind:      RebuildTaskKind,
			Target:    RebuildTaskTarget(body.Scope, resolvedPaths),
			Payload:   payload,
			RequestID: requestID,
		})
		tasks.RespondOutcome(w, res, http.StatusCreated, nil)
	})

	mux.HandleFunc("POST /api/fs-index/clean", func(w http.ResponseWriter, r *http.Request) {
		res, err := client.Clean(r.Context())
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, CleanResult{Removed: res.Removed})
	})

	mux.HandleFunc("POST /api/fs-index/search", func(w http.ResponseWriter, r *http.Request) {
		var body SearchRequest
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := client.Search(r.Context(), SearchOptions{
			Roots:         body.Roots,
			Keyword:       body.Keyword,
			Mode:          body.Mode,
			CaseSensitive: body.CaseSensitive,
			Kind:          body.Kind,
			Ext:           body.Ext,
			Glob:          body.PathGlob,
			Exclude:       body.Exclude,
			MaxDepth:      body.MaxDepth,
			NoHidden:      body.NoHidden,
			MinSize:       body.MinSize,
			Sort:          body.SortBy,
			Order:         body.SortOrder,
			Limit:         body.Limit,
			WithAttrs:     body.WithAttrs,
			HasAttr:       body.HasAttr,
			MissingAttr:   body.MissingAttr,
			WhereAttr:     body.WhereAttr,
			SortAttr:      body.SortAttr,
		})
		if err != nil {
			httpx.WriteError(w, mapCLIError(err))
			return
		}
		roots := res.Roots
		if roots == nil {
			roots = []string{}
		}
		items := make([]SearchItem, 0, len(res.Items))
		for _, item := range res.Items {
			score := 0.0
			if item.Score != nil {
				score = *item.Score
			}
			items = append(items, SearchItem{
				Path:          item.Path,
				Name:          item.Name,
				Kind:          item.Kind,
				Size:          item.Size,
				AllocatedSize: item.AllocatedSize,
				Mtime:         item.MtimeMs / 1000,
				Hidden:        item.Hidden,
				Score:         score,
				Attrs:         item.Attrs,
			})
		}
		httpx.WriteJSON(w, http.StatusOK, SearchResult{
			Roots:        roots,
			Keyword:      res.Keyword,
			Items:        items,
			TotalMatches: res.TotalMatches,
			Limit:        res.Limit,
			Truncated:    res.Truncated,
			IndexedAt:    msToSecPtr(res.IndexedAtMs),
			ElapsedMs:    res.ElapsedMs,
			Debug:        res.Debug,
		})
	})

	mux.HandleFunc("POST /api/fs-index/attrs/set", func(w http.ResponseWriter, r *http.Request) {
		var body AttrSetRequest
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Items) == 0 || len(body.Items) > 500 {
			httpx.WriteError(w, httpx.BadRequest("items 数量必须在 1 到 500 之间"))
			return
		}
		items := make([]AttrSetItem, 0, len(body.Items))
		for _, item := range body.Items {
			if item.Path == "" {
				httpx.WriteError(w, httpx.BadRequest("item.path 不能为空"))
				return
			}
			items = append(items, AttrSetItem{
				Path:    item.Path,
				Attrs:   item.Attrs,
				Size:    item.Size,
				MtimeMs: item.MtimeMs,
			})
		}
		res, err := client.AttrsSet(r.Context(), items, body.Replace)
		if err != nil {
			httpx.WriteError(w, mapCLIError(err))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, AttrSetResult{
			Written:      res.Written,
			Deleted:      res.Deleted,
			Skipped:      res.Skipped,
			TotalEntries: res.TotalAttrsCount,
			ElapsedMs:    res.ElapsedMs,
		})
	})
}
