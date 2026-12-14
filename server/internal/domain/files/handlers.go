package files

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const taskRequestIDHeader = "x-task-request-id"

var taskRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

func validateTaskRequestID(r *http.Request) (string, error) {
	reqID := strings.TrimSpace(r.Header.Get(taskRequestIDHeader))
	if !taskRequestIDPattern.MatchString(reqID) {
		return "", httpx.BadRequest("缺少或非法的 x-task-request-id 请求头")
	}
	return reqID, nil
}

func validateConflictPolicy(p string) (string, error) {
	if p == "" {
		return "fail", nil
	}
	switch p {
	case "fail", "overwrite", "skip", "rename":
		return p, nil
	default:
		return "", httpx.BadRequest("非法的 conflictPolicy 参数")
	}
}

func validatePathsList(paths []string) error {
	if len(paths) == 0 || len(paths) > 64 {
		return httpx.BadRequest("paths 数量必须在 1 到 64 之间")
	}
	for _, p := range paths {
		if p == "" {
			return httpx.BadRequest("paths 中不能包含空路径")
		}
	}
	return nil
}

// RegisterRoutes registers all /api/files/* endpoints and file task executors.
func RegisterRoutes(mux *http.ServeMux, svc *Service, runner *tasks.Runner) {
	RegisterTasks(runner, svc)

	submitBatch := func(w http.ResponseWriter, kind string, paths []string, destPath string, payload any, reqID string) {
		targetPaths := append([]string(nil), paths...)
		if destPath != "" {
			targetPaths = append(targetPaths, destPath)
		}
		res := runner.Submit(tasks.SubmitRequest{
			Kind:       kind,
			Target:     BatchTarget(targetPaths),
			LockTarget: MutationLockTarget,
			Payload:    payload,
			RequestID:  reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	}

	submitEntry := func(w http.ResponseWriter, kind, target string, payload any, reqID string) {
		res := runner.Submit(tasks.SubmitRequest{
			Kind:       kind,
			Target:     target,
			LockTarget: MutationLockTarget,
			Payload:    payload,
			RequestID:  reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	}

	mux.HandleFunc("GET /api/files/directory", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.ListDirectory(r.Context(), r.URL.Query().Get("path"))
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("POST /api/files/directories", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body struct {
			ParentPath string `json:"parentPath"`
			Name       string `json:"name"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Name == "" {
			httpx.WriteError(w, httpx.BadRequest("name 不能为空"))
			return
		}
		submitEntry(w, TaskKindCreate, DirectoryTarget(body.ParentPath), createTaskPayload{
			Kind:       "dir",
			ParentPath: body.ParentPath,
			Name:       body.Name,
		}, reqID)
	})

	mux.HandleFunc("POST /api/files/entries", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body struct {
			ParentPath string `json:"parentPath"`
			Name       string `json:"name"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Name == "" {
			httpx.WriteError(w, httpx.BadRequest("name 不能为空"))
			return
		}
		submitEntry(w, TaskKindCreate, DirectoryTarget(body.ParentPath), createTaskPayload{
			Kind:       "file",
			ParentPath: body.ParentPath,
			Name:       body.Name,
		}, reqID)
	})

	mux.HandleFunc("PUT /api/files/entries/name", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body struct {
			Path string `json:"path"`
			Name string `json:"name"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Path == "" || body.Name == "" {
			httpx.WriteError(w, httpx.BadRequest("path 与 name 不能为空"))
			return
		}
		submitEntry(w, TaskKindRename, DirectoryTarget(filepath.Dir(body.Path)), renameTaskPayload{
			Path: body.Path,
			Name: body.Name,
		}, reqID)
	})

	mux.HandleFunc("DELETE /api/files/entries", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		paths := r.URL.Query()["paths"]
		if err := validatePathsList(paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		permanent := httpx.QueryBool(r, "permanent", false)
		submitBatch(w, TaskKindDelete, paths, "", deleteTaskPayload{
			Paths:     paths,
			Permanent: permanent,
		}, reqID)
	})

	mux.HandleFunc("POST /api/files/entries/copy", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body transferTaskPayload
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validatePathsList(body.Paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.DestPath == "" {
			httpx.WriteError(w, httpx.BadRequest("destPath 不能为空"))
			return
		}
		policy, err := validateConflictPolicy(body.ConflictPolicy)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.ConflictPolicy = policy
		submitBatch(w, TaskKindCopy, body.Paths, body.DestPath, body, reqID)
	})

	mux.HandleFunc("POST /api/files/entries/move", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body transferTaskPayload
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validatePathsList(body.Paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.DestPath == "" {
			httpx.WriteError(w, httpx.BadRequest("destPath 不能为空"))
			return
		}
		policy, err := validateConflictPolicy(body.ConflictPolicy)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.ConflictPolicy = policy
		submitBatch(w, TaskKindMove, body.Paths, body.DestPath, body, reqID)
	})

	mux.HandleFunc("POST /api/files/entries/restore", func(w http.ResponseWriter, r *http.Request) {
		var body RestoreEntriesBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Entries) == 0 {
			httpx.WriteError(w, httpx.BadRequest("entries 不能为空"))
			return
		}
		completed := make([]string, 0, len(body.Entries))
		failed := make([]FileBatchFailure, 0)
		for _, entry := range body.Entries {
			if err := cli.RestoreFromTrash(entry.TrashPath, entry.SourcePath, ""); err != nil {
				failed = append(failed, FileBatchFailure{Path: entry.SourcePath, Message: DescribeFileError(err)})
				continue
			}
			completed = append(completed, entry.SourcePath)
		}
		httpx.WriteJSON(w, http.StatusOK, FileBatchResult{
			Completed: completed,
			Failed:    failed,
			Skipped:   []string{},
			Bytes:     nil,
		})
	})

	mux.HandleFunc("POST /api/files/cross-host-transfer", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body CrossHostTransferBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Mode != "copy" && body.Mode != "move" {
			httpx.WriteError(w, httpx.BadRequest("mode 必须为 copy 或 move"))
			return
		}
		if body.SourceHostID == "" || body.DestHostID == "" || body.DestPath == "" {
			httpx.WriteError(w, httpx.BadRequest("sourceHostId、destHostId 和 destPath 不能为空"))
			return
		}
		if err := validatePathsList(body.Paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		policy, err := validateConflictPolicy(body.ConflictPolicy)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		body.ConflictPolicy = policy
		submitBatch(w, TaskKindCrossHostTransfer, body.Paths, body.DestPath, body, reqID)
	})

	mux.HandleFunc("POST /api/files/transfer-manifest", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Paths []string `json:"paths"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := validatePathsList(body.Paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		res, err := svc.BuildTransferManifest(body.Paths)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/files/content", func(w http.ResponseWriter, r *http.Request) {
		res, err := svc.ReadFileContent(r.URL.Query().Get("path"))
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("PUT /api/files/content", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body writeContentTaskPayload
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Path == "" {
			httpx.WriteError(w, httpx.BadRequest("path 不能为空"))
			return
		}
		if len(body.Content) > MaxEditableBytes {
			httpx.WriteError(w, httpx.BadRequest("文件内容超过 2 MB，不支持保存"))
			return
		}
		submitEntry(w, TaskKindWriteContent, DirectoryTarget(filepath.Dir(body.Path)), body, reqID)
	})

	mux.HandleFunc("GET /api/files/search", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		queryStr := q.Get("query")
		if len(queryStr) == 0 || len(queryStr) > 256 {
			httpx.WriteError(w, httpx.BadRequest("query 长度必须在 1 到 256 之间"))
			return
		}
		mode := q.Get("mode")
		if mode == "" {
			mode = "substring"
		}
		maxDepth := httpx.QueryInt(r, "maxDepth", 3)
		if maxDepth < 1 {
			maxDepth = 1
		}
		if maxDepth > 32 {
			maxDepth = 32
		}
		limit := httpx.QueryInt(r, "limit", 200)
		if limit < 1 {
			limit = 1
		}
		if limit > 500 {
			limit = 500
		}
		res, err := svc.SearchFiles(r.Context(), SearchInput{
			Root:          q.Get("root"),
			Query:         queryStr,
			Mode:          mode,
			CaseSensitive: httpx.QueryBool(r, "caseSensitive", false),
			SearchContent: httpx.QueryBool(r, "searchContent", false),
			Scope:         q.Get("scope"),
			MaxDepth:      maxDepth,
			Limit:         limit,
		})
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/files/download", func(w http.ResponseWriter, r *http.Request) {
		f, size, name, err := svc.OpenDownload(r.URL.Query().Get("path"))
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		defer f.Close()

		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", encodeURIComponent(name)))
		w.WriteHeader(http.StatusOK)
		buf := make([]byte, copyBufferSize)
		_, _ = io.CopyBuffer(w, f, buf)
	})

	mux.HandleFunc("GET /api/files/preview", func(w http.ResponseWriter, r *http.Request) {
		info, err := svc.ResolvePreviewFile(r.URL.Query().Get("path"))
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}

		h := w.Header()
		h.Set("Accept-Ranges", "bytes")
		h.Set("Content-Type", info.Mime)
		h.Set("Content-Disposition", fmt.Sprintf("inline; filename*=UTF-8''%s", encodeURIComponent(info.Name)))
		h.Set("Cache-Control", "private, max-age=60")
		h.Set("X-Content-Type-Options", "nosniff")
		if info.Mime == "image/svg+xml" {
			h.Set("Content-Security-Policy", "sandbox")
		}

		rangeHeader := r.Header.Get("Range")
		if strings.HasPrefix(rangeHeader, "bytes=") && info.Size > 0 {
			spec := strings.TrimPrefix(rangeHeader, "bytes=")
			// Take first range if multiple are comma-separated.
			if idx := strings.IndexByte(spec, ','); idx >= 0 {
				spec = spec[:idx]
			}
			parts := strings.SplitN(spec, "-", 2)
			if len(parts) != 2 {
				h.Set("Content-Range", fmt.Sprintf("bytes */%d", info.Size))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
			var start, end int64
			var parseErr error
			if parts[0] != "" {
				start, parseErr = strconv.ParseInt(strings.TrimSpace(parts[0]), 10, 64)
			}
			if parseErr == nil {
				if parts[1] != "" {
					end, parseErr = strconv.ParseInt(strings.TrimSpace(parts[1]), 10, 64)
					if end > info.Size-1 {
						end = info.Size - 1
					}
				} else {
					end = info.Size - 1
				}
			}
			if parseErr != nil || start < 0 || end >= info.Size || start > end {
				h.Set("Content-Range", fmt.Sprintf("bytes */%d", info.Size))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}

			f, err := os.Open(info.ResolvedPath)
			if err != nil {
				httpx.WriteCommonError(w, err)
				return
			}
			defer f.Close()
			if _, err := f.Seek(start, io.SeekStart); err != nil {
				httpx.WriteCommonError(w, err)
				return
			}
			length := end - start + 1
			h.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, info.Size))
			h.Set("Content-Length", strconv.FormatInt(length, 10))
			w.WriteHeader(http.StatusPartialContent)
			buf := make([]byte, copyBufferSize)
			_, _ = io.CopyBuffer(w, io.LimitReader(f, length), buf)
			return
		}

		f, err := os.Open(info.ResolvedPath)
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		defer f.Close()
		h.Set("Content-Length", strconv.FormatInt(info.Size, 10))
		w.WriteHeader(http.StatusOK)
		buf := make([]byte, copyBufferSize)
		_, _ = io.CopyBuffer(w, f, buf)
	})

	// --- Streaming upload & cross-host transfer helper endpoints ---

	mux.HandleFunc("POST /api/files/uploads", func(w http.ResponseWriter, r *http.Request) {
		targetPath := r.URL.Query().Get("targetPath")
		relativePath := r.URL.Query().Get("relativePath")
		if targetPath == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 targetPath 参数"))
			return
		}
		file, err := svc.ReceiveUpload(targetPath, relativePath, r.Body)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, UploadResponse{
			Message: "文件已上传",
			File:    *file,
		})
	})

	mux.HandleFunc("POST /api/files/transfer-receive", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		targetPath := q.Get("targetPath")
		relativePath := q.Get("relativePath")
		if targetPath == "" || relativePath == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 targetPath 或 relativePath 参数"))
			return
		}
		overwrite := q.Get("overwrite") == "1"
		var mtime int64
		if raw := strings.TrimSpace(q.Get("mtime")); raw != "" {
			if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 {
				mtime = int64(v)
			}
		}
		file, err := svc.ReceiveTransferFile(targetPath, relativePath, r.Body, overwrite, mtime)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, UploadResponse{
			Message: "文件已接收",
			File:    *file,
		})
	})

	mux.HandleFunc("POST /api/files/transfer-mkdir", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			TargetPath string   `json:"targetPath"`
			Dirs       []string `json:"dirs"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.TargetPath == "" {
			httpx.WriteError(w, httpx.BadRequest("缺少 targetPath 参数"))
			return
		}
		if err := svc.EnsureTransferDirectories(body.TargetPath, body.Dirs); err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, "目录已就绪")
	})

	mux.HandleFunc("POST /api/files/transfer-cleanup", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Paths []string `json:"paths"`
		}
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := svc.CleanupTransferSources(body.Paths); err != nil {
			httpx.WriteError(w, err)
			return
		}
		httpx.WriteAction(w, http.StatusOK, "源端已清理")
	})
}
