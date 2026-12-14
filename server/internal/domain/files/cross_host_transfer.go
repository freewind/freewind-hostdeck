package files

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"hostdeck/server/internal/httpx"
)

const (
	localHostID    = "local"
	proxyHopHeader = "x-hostdeck-proxy-hop"
)

type hostEndpoint struct {
	local bool
	id    string
	name  string
	host  string
	port  int
}

func (e hostEndpoint) baseURL() string {
	h := e.host
	if strings.Contains(h, ":") && !strings.HasPrefix(h, "[") {
		h = "[" + h + "]"
	}
	return fmt.Sprintf("http://%s:%d", h, e.port)
}

func (s *Service) resolveHostEndpoint(hostID string) (hostEndpoint, error) {
	if hostID == localHostID {
		return hostEndpoint{local: true, id: localHostID}, nil
	}
	remote, err := s.lookupRemoteHost(hostID)
	if err != nil {
		return hostEndpoint{}, err
	}
	if remote == nil {
		return hostEndpoint{}, httpx.NotFound(fmt.Sprintf("找不到目标主机：%s", hostID))
	}
	return hostEndpoint{
		local: false,
		id:    remote.ID,
		name:  remote.Name,
		host:  remote.Host,
		port:  remote.Port,
	}, nil
}

var transferHTTPClient = &http.Client{}

func doJSONRequest(ctx context.Context, method, rawURL string, body any, dst any) error {
	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		bodyReader = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, bodyReader)
	if err != nil {
		return err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set(proxyHopHeader, "1")

	resp, err := transferHTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		var errBody struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(raw, &errBody) == nil && errBody.Message != "" {
			return errors.New(errBody.Message)
		}
		return fmt.Errorf("远程主机请求失败（HTTP %d）", resp.StatusCode)
	}
	if dst != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, dst); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) getTransferManifest(ctx context.Context, ep hostEndpoint, paths []string) (*TransferManifestResponse, error) {
	if ep.local {
		return s.BuildTransferManifest(paths)
	}
	var out TransferManifestResponse
	err := doJSONRequest(ctx, http.MethodPost, ep.baseURL()+"/api/files/transfer-manifest", map[string]any{"paths": paths}, &out)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (s *Service) listDestEntryNames(ctx context.Context, ep hostEndpoint, destPath string) (map[string]struct{}, error) {
	names := make(map[string]struct{})
	if ep.local {
		dir, err := s.ListDirectory(ctx, destPath)
		if err != nil {
			return nil, err
		}
		for _, e := range dir.Entries {
			names[e.Name] = struct{}{}
		}
		return names, nil
	}
	var dir struct {
		Entries []struct {
			Name string `json:"name"`
		} `json:"entries"`
	}
	u := ep.baseURL() + "/api/files/directory?path=" + url.QueryEscape(destPath)
	if err := doJSONRequest(ctx, http.MethodGet, u, nil, &dir); err != nil {
		return nil, err
	}
	for _, e := range dir.Entries {
		names[e.Name] = struct{}{}
	}
	return names, nil
}

func (s *Service) ensureDestDirsBatch(ctx context.Context, ep hostEndpoint, targetPath string, relDirs []string) error {
	if len(relDirs) == 0 {
		return nil
	}
	if ep.local {
		return s.EnsureTransferDirectories(targetPath, relDirs)
	}
	return doJSONRequest(ctx, http.MethodPost, ep.baseURL()+"/api/files/transfer-mkdir", map[string]any{
		"targetPath": targetPath,
		"dirs":       relDirs,
	}, nil)
}

func (s *Service) removeTransferSources(ctx context.Context, ep hostEndpoint, paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	if ep.local {
		return s.CleanupTransferSources(paths)
	}
	return doJSONRequest(ctx, http.MethodPost, ep.baseURL()+"/api/files/transfer-cleanup", map[string]any{
		"paths": paths,
	}, nil)
}

func removeLocalEmptyDirTree(rootAbs string, relDirs []string) {
	sorted := append([]string(nil), relDirs...)
	sort.Slice(sorted, func(i, j int) bool {
		return len(sorted[i]) > len(sorted[j])
	})
	for _, rel := range sorted {
		dirAbs := filepath.Join(rootAbs, rel)
		if entries, err := os.ReadDir(dirAbs); err == nil && len(entries) == 0 {
			_ = os.Remove(dirAbs)
		}
	}
	if entries, err := os.ReadDir(rootAbs); err == nil && len(entries) == 0 {
		_ = os.Remove(rootAbs)
	}
}

type progressReader struct {
	ctx     context.Context
	r       io.Reader
	onChunk func(int64)
}

func (p *progressReader) Read(buf []byte) (int, error) {
	if err := p.ctx.Err(); err != nil {
		return 0, errors.New("任务已停止")
	}
	n, err := p.r.Read(buf)
	if n > 0 && p.onChunk != nil {
		p.onChunk(int64(n))
	}
	return n, err
}

func openRemoteDownload(ctx context.Context, ep hostEndpoint, filePath string) (io.ReadCloser, error) {
	u := ep.baseURL() + "/api/files/download?path=" + url.QueryEscape(filePath)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set(proxyHopHeader, "1")
	resp, err := transferHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
		_ = resp.Body.Close()
		return nil, fmt.Errorf("读取源文件失败（HTTP %d）：%s", resp.StatusCode, string(body))
	}
	return resp.Body, nil
}

func streamToRemoteReceive(ctx context.Context, ep hostEndpoint, targetPath, relativePath string, source io.Reader, overwrite bool, mtime, size int64) error {
	params := url.Values{}
	params.Set("targetPath", targetPath)
	params.Set("relativePath", relativePath)
	if overwrite {
		params.Set("overwrite", "1")
	} else {
		params.Set("overwrite", "0")
	}
	params.Set("mtime", strconv.FormatInt(mtime, 10))

	u := ep.baseURL() + "/api/files/transfer-receive?" + params.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, source)
	if err != nil {
		return err
	}
	req.ContentLength = size
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set(proxyHopHeader, "1")

	resp, err := transferHTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
		msg := fmt.Sprintf("写入目标文件失败（HTTP %d）", resp.StatusCode)
		var parsed struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(raw, &parsed) == nil && parsed.Message != "" {
			msg = parsed.Message
		} else if len(raw) > 0 {
			msg = fmt.Sprintf("%s：%s", msg, string(raw))
		}
		return errors.New(msg)
	}
	return nil
}

func (s *Service) transferSingleFile(
	ctx context.Context,
	sourceEp, destEp hostEndpoint,
	sourceFilePath, destRootPath, destRelPath string,
	size, mtime int64,
	overwrite bool,
	onChunk func(int64),
) error {
	var rawSource io.ReadCloser
	var err error
	if sourceEp.local {
		rawSource, err = os.Open(sourceFilePath)
	} else {
		rawSource, err = openRemoteDownload(ctx, sourceEp, sourceFilePath)
	}
	if err != nil {
		return err
	}
	defer rawSource.Close()

	metered := &progressReader{ctx: ctx, r: rawSource, onChunk: onChunk}
	if destEp.local {
		_, err = s.ReceiveTransferFile(destRootPath, destRelPath, metered, overwrite, mtime)
		return err
	}
	return streamToRemoteReceive(ctx, destEp, destRootPath, destRelPath, metered, overwrite, mtime, size)
}

// RunCrossHostTransfer streams files/directories between local and/or remote HostDeck hosts.
func (s *Service) RunCrossHostTransfer(
	ctx context.Context,
	payload CrossHostTransferBody,
	report func(OperationProgress),
) (FileBatchResult, string, bool, error) {
	verb := "复制"
	if payload.Mode == "move" {
		verb = "移动"
	}

	sourceEp, err := s.resolveHostEndpoint(payload.SourceHostID)
	if err != nil {
		return FileBatchResult{}, "", false, err
	}
	destEp, err := s.resolveHostEndpoint(payload.DestHostID)
	if err != nil {
		return FileBatchResult{}, "", false, err
	}

	if report != nil {
		report(OperationProgress{Stage: "清点文件"})
	}

	manifest, err := s.getTransferManifest(ctx, sourceEp, payload.Paths)
	if err != nil {
		return FileBatchResult{}, "", false, err
	}
	existingNames, err := s.listDestEntryNames(ctx, destEp, payload.DestPath)
	if err != nil {
		return FileBatchResult{}, "", false, err
	}

	totalFiles := int64(manifest.TotalFiles)
	totalBytes := manifest.TotalBytes
	var doneFiles int64
	var bytesDone int64

	completed := make([]string, 0, len(manifest.Roots))
	failed := make([]FileBatchFailure, 0)
	partial := make([]FileBatchPartial, 0)
	skipped := make([]string, 0)

	emit := func(stage, currentTarget string) {
		if report == nil {
			return
		}
		tf := totalFiles
		tb := totalBytes
		report(OperationProgress{
			Done:          doneFiles,
			Total:         &tf,
			BytesDone:     bytesDone,
			BytesTotal:    &tb,
			Stage:         stage,
			CurrentTarget: currentTarget,
		})
	}

	emit(verb+"中", "")

	policy := payload.ConflictPolicy
	if policy == "" {
		policy = "fail"
	}

	for _, root := range manifest.Roots {
		if ctx.Err() != nil {
			return FileBatchResult{}, "", false, errors.New("任务已停止")
		}

		destRootName := root.Name
		_, hasConflict := existingNames[destRootName]
		allowOverwrite := false
		skipExistingFiles := false

		if hasConflict {
			switch policy {
			case "skip":
				if root.Kind == "file" {
					skipped = append(skipped, root.SourcePath)
					doneFiles++
					if len(root.Files) > 0 {
						bytesDone += root.Files[0].Size
					}
					emit(verb+"中", root.SourcePath)
					continue
				}
				skipExistingFiles = true
			case "rename":
				destRootName = BuildUniqueEntryName(root.Name, func(cand string) bool {
					_, ok := existingNames[cand]
					return ok
				})
			case "overwrite":
				allowOverwrite = true
			default:
				failed = append(failed, FileBatchFailure{
					Path:    root.SourcePath,
					Message: fmt.Sprintf("目标已存在同名条目：%s", root.Name),
				})
				continue
			}
		}
		existingNames[destRootName] = struct{}{}

		if root.Kind == "file" {
			if len(root.Files) == 0 {
				continue
			}
			f := root.Files[0]
			emit(verb+"中", f.SourcePath)
			err := s.transferSingleFile(ctx, sourceEp, destEp, f.SourcePath, payload.DestPath, destRootName, f.Size, f.Modified, allowOverwrite, func(n int64) {
				bytesDone += n
				emit(verb+"中", f.SourcePath)
			})
			if err != nil {
				if ctx.Err() != nil {
					return FileBatchResult{}, "", false, errors.New("任务已停止")
				}
				failed = append(failed, FileBatchFailure{Path: root.SourcePath, Message: err.Error()})
				continue
			}
			doneFiles++
			emit(verb+"中", f.SourcePath)

			if payload.Mode == "move" {
				if delErr := s.removeTransferSources(ctx, sourceEp, []string{f.SourcePath}); delErr != nil {
					partial = append(partial, FileBatchPartial{
						Path:        root.SourcePath,
						Destination: path.Join(payload.DestPath, destRootName),
						Message:     fmt.Sprintf("已复制到目标，但源文件删除失败：%s", delErr.Error()),
					})
					continue
				}
			}
			completed = append(completed, root.SourcePath)
			continue
		}

		// Directory transfer
		targetDirPath := path.Join(payload.DestPath, destRootName)
		allRelDirs := make([]string, 0, 1+len(root.Dirs))
		allRelDirs = append(allRelDirs, destRootName)
		for _, rd := range root.Dirs {
			allRelDirs = append(allRelDirs, destRootName+"/"+rd)
		}
		if err := s.ensureDestDirsBatch(ctx, destEp, payload.DestPath, allRelDirs); err != nil {
			if ctx.Err() != nil {
				return FileBatchResult{}, "", false, errors.New("任务已停止")
			}
			failed = append(failed, FileBatchFailure{
				Path:    root.SourcePath,
				Message: fmt.Sprintf("创建目标目录失败：%s", err.Error()),
			})
			continue
		}

		anyTransferred := false
		anyFailedInDir := false
		var failedInDirMsgs []string
		var pendingDeletes []string
		const deleteBatchSize = 16

		flushDeletes := func() error {
			if len(pendingDeletes) == 0 {
				return nil
			}
			batch := pendingDeletes
			pendingDeletes = nil
			return s.removeTransferSources(ctx, sourceEp, batch)
		}

		for _, f := range root.Files {
			if ctx.Err() != nil {
				return FileBatchResult{}, "", false, errors.New("任务已停止")
			}
			emit(verb+"中", f.SourcePath)
			destRel := destRootName + "/" + f.RelativePath
			err := s.transferSingleFile(ctx, sourceEp, destEp, f.SourcePath, payload.DestPath, destRel, f.Size, f.Modified, allowOverwrite, func(n int64) {
				bytesDone += n
				emit(verb+"中", f.SourcePath)
			})
			if err != nil {
				if ctx.Err() != nil {
					return FileBatchResult{}, "", false, errors.New("任务已停止")
				}
				msg := err.Error()
				if skipExistingFiles && strings.Contains(msg, "已存在同名文件") {
					doneFiles++
					bytesDone += f.Size
					emit(verb+"中", f.SourcePath)
					continue
				}
				anyFailedInDir = true
				failedInDirMsgs = append(failedInDirMsgs, fmt.Sprintf("%s: %s", f.RelativePath, msg))
				continue
			}

			doneFiles++
			anyTransferred = true
			emit(verb+"中", f.SourcePath)

			if payload.Mode == "move" {
				pendingDeletes = append(pendingDeletes, f.SourcePath)
				if f.Size >= 4*1024*1024 || len(pendingDeletes) >= deleteBatchSize {
					if delErr := flushDeletes(); delErr != nil {
						anyFailedInDir = true
						failedInDirMsgs = append(failedInDirMsgs, fmt.Sprintf("源端删除失败：%s", delErr.Error()))
					}
				}
			}
		}

		if payload.Mode == "move" {
			if delErr := flushDeletes(); delErr != nil {
				anyFailedInDir = true
				failedInDirMsgs = append(failedInDirMsgs, fmt.Sprintf("源端删除失败：%s", delErr.Error()))
			}
			if !anyFailedInDir {
				if sourceEp.local {
					removeLocalEmptyDirTree(root.SourcePath, root.Dirs)
				} else if delErr := s.removeTransferSources(ctx, sourceEp, []string{root.SourcePath}); delErr != nil {
					anyFailedInDir = true
					failedInDirMsgs = append(failedInDirMsgs, fmt.Sprintf("源目录清理失败：%s", delErr.Error()))
				}
			}
		}

		if anyFailedInDir {
			limit := len(failedInDirMsgs)
			if limit > 3 {
				limit = 3
			}
			joined := strings.Join(failedInDirMsgs[:limit], "；")
			if anyTransferred {
				partial = append(partial, FileBatchPartial{
					Path:        root.SourcePath,
					Destination: targetDirPath,
					Message:     joined,
				})
			} else {
				failed = append(failed, FileBatchFailure{
					Path:    root.SourcePath,
					Message: joined,
				})
			}
		} else {
			completed = append(completed, root.SourcePath)
		}
	}

	emit("完成", "")

	hasIssues := len(failed) > 0 || len(partial) > 0
	bDone := bytesDone
	result := FileBatchResult{
		Completed: completed,
		Failed:    failed,
		Partial:   partial,
		Skipped:   skipped,
		Bytes:     &bDone,
	}
	parts := []string{fmt.Sprintf("已%s %d 项", verb, len(completed))}
	if len(skipped) > 0 {
		parts = append(parts, fmt.Sprintf("跳过 %d 项", len(skipped)))
	}
	if hasIssues {
		parts = append(parts, fmt.Sprintf("%d 项需要核实", len(failed)+len(partial)))
	}
	return result, strings.Join(parts, "，"), hasIssues, nil
}
