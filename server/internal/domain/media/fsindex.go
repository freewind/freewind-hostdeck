package media

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"hostdeck/server/internal/cli"
)

type FsIndexSkippedPath struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

type FsIndexStatus struct {
	Ready        bool                 `json:"ready"`
	UpdatedAtMs  *int64               `json:"updated_at_ms"`
	DirCount     int64                `json:"dir_count"`
	FileCount    int64                `json:"file_count"`
	SkippedPaths []FsIndexSkippedPath `json:"skipped_paths"`
}

type FsIndexUpdateProgress struct {
	Phase       string  `json:"phase"`
	CurrentPath *string `json:"current_path"`
}

type FsIndexEntry struct {
	Path    string         `json:"path"`
	Name    string         `json:"name"`
	Kind    string         `json:"kind"`
	Size    int64          `json:"size"`
	MtimeMs int64          `json:"mtime_ms"`
	Hidden  bool           `json:"hidden"`
	Attrs   map[string]any `json:"attrs,omitempty"`
}

type FsIndexSearchOptions struct {
	Roots     []string
	Kind      string
	NoHidden  bool
	Ext       []string
	Exclude   []string
	MaxDepth  int
	Limit     int
	WithAttrs bool
}

// FsIndexClient calls freewind-fs-index via HTTP when available, falling back to CLI.
type FsIndexClient struct {
	Bin         string
	DataDir     string
	HttpBaseURL string
	httpClient  *http.Client
}

func resolveFsIndexHTTPBaseURL() string {
	raw := strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_ADDR"))
	if raw == "" {
		raw = "127.0.0.1:47291"
	}
	raw = strings.TrimRight(raw, "/")
	if strings.HasPrefix(strings.ToLower(raw), "http://") || strings.HasPrefix(strings.ToLower(raw), "https://") {
		return raw
	}
	return "http://" + raw
}

func NewFsIndexClient() *FsIndexClient {
	bin := strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_BIN"))
	if bin == "" {
		bin = cli.ResolveBin("freewind-fs-index")
	}
	return &FsIndexClient{
		Bin:         bin,
		DataDir:     strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_HOME")),
		HttpBaseURL: resolveFsIndexHTTPBaseURL(),
		httpClient:  &http.Client{Timeout: 30 * time.Second},
	}
}

func (c *FsIndexClient) withBaseArgs(args []string) []string {
	if c.DataDir != "" {
		out := make([]string, 0, len(args)+2)
		out = append(out, "--data-dir", c.DataDir)
		out = append(out, args...)
		return out
	}
	return args
}

func (c *FsIndexClient) Status(ctx context.Context) (FsIndexStatus, error) {
	if c.DataDir == "" && c.HttpBaseURL != "" && c.httpClient != nil {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.HttpBaseURL+"/api/status", nil)
		if err == nil {
			resp, err := c.httpClient.Do(req)
			if err == nil {
				defer resp.Body.Close()
				if resp.StatusCode >= 200 && resp.StatusCode < 300 {
					var st FsIndexStatus
					if json.NewDecoder(resp.Body).Decode(&st) == nil {
						return st, nil
					}
				}
			}
		}
	}
	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs([]string{"status", "--json"})...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return FsIndexStatus{}, errors.New("已取消")
		}
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = strings.TrimSpace(stdout.String())
		}
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index status 失败: %v", err)
		}
		return FsIndexStatus{}, errors.New(msg)
	}
	var st FsIndexStatus
	if err := json.Unmarshal(bytes.TrimSpace(stdout.Bytes()), &st); err != nil {
		return FsIndexStatus{}, fmt.Errorf("解析 freewind-fs-index JSON 输出失败: %w", err)
	}
	return st, nil
}

func (c *FsIndexClient) Update(ctx context.Context, paths []string, onProgress func(FsIndexUpdateProgress)) error {
	args := []string{"update", "--progress", "--json"}
	if len(paths) > 0 {
		args = append(args, "--")
		args = append(args, paths...)
	}
	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs(args)...)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return fmt.Errorf("启动 freewind-fs-index 失败: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动 freewind-fs-index 失败: %w", err)
	}

	var stderrLines []string
	sc := bufio.NewScanner(stderrPipe)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var prog FsIndexUpdateProgress
		if json.Unmarshal([]byte(line), &prog) == nil && prog.Phase != "" {
			if onProgress != nil {
				onProgress(prog)
			}
			continue
		}
		stderrLines = append(stderrLines, line)
	}

	err = cmd.Wait()
	if ctx.Err() != nil {
		return errors.New("已取消")
	}
	if err != nil {
		msg := strings.TrimSpace(strings.Join(stderrLines, "\n"))
		if msg == "" {
			msg = strings.TrimSpace(stdout.String())
		}
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index update 失败: %v", err)
		}
		return errors.New(msg)
	}
	return nil
}

type FsIndexPatchOp struct {
	Op   string `json:"op"`
	Path string `json:"path,omitempty"`
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
}

func (c *FsIndexClient) Patch(ctx context.Context, ops []FsIndexPatchOp) error {
	if len(ops) == 0 {
		return nil
	}
	payload, err := json.Marshal(ops)
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs([]string{"patch", "--stdin", "--json"})...)
	cmd.Stdin = bytes.NewReader(payload)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = strings.TrimSpace(stdout.String())
		}
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index patch 失败: %v", err)
		}
		return errors.New(msg)
	}
	return nil
}

func (c *FsIndexClient) SearchStream(ctx context.Context, opts FsIndexSearchOptions, onItem func(FsIndexEntry)) error {
	if c.DataDir == "" && c.HttpBaseURL != "" && c.httpClient != nil {
		bodyMap := map[string]any{
			"roots":      opts.Roots,
			"kind":       opts.Kind,
			"no_hidden":  opts.NoHidden,
			"extensions": opts.Ext,
			"exclude":    opts.Exclude,
			"with_attrs": opts.WithAttrs,
			"jsonl":      true,
		}
		if opts.MaxDepth > 0 {
			bodyMap["max_depth"] = opts.MaxDepth
		}
		if opts.Limit >= 0 {
			bodyMap["limit"] = opts.Limit
		}
		if payload, err := json.Marshal(bodyMap); err == nil {
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.HttpBaseURL+"/api/search", bytes.NewReader(payload))
			if err == nil {
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("Accept", "application/x-ndjson")
				resp, err := c.httpClient.Do(req)
				if err == nil {
					defer resp.Body.Close()
					if resp.StatusCode >= 200 && resp.StatusCode < 300 {
						sc := bufio.NewScanner(resp.Body)
						sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
						for sc.Scan() {
							if ctx.Err() != nil {
								return errors.New("已取消")
							}
							line := strings.TrimSpace(sc.Text())
							if line == "" {
								continue
							}
							var item FsIndexEntry
							if json.Unmarshal([]byte(line), &item) != nil {
								continue
							}
							if onItem != nil {
								onItem(item)
							}
						}
						if ctx.Err() != nil {
							return errors.New("已取消")
						}
						return nil
					}
				}
			}
		}
	}
	args := []string{"search", "--jsonl"}
	for _, root := range opts.Roots {
		if strings.TrimSpace(root) != "" {
			args = append(args, "--root", root)
		}
	}
	if opts.Kind != "" {
		args = append(args, "--kind", opts.Kind)
	}
	if len(opts.Ext) > 0 {
		args = append(args, "--ext", strings.Join(opts.Ext, ","))
	}
	for _, rule := range opts.Exclude {
		if strings.TrimSpace(rule) != "" {
			args = append(args, "--exclude", rule)
		}
	}
	if opts.MaxDepth > 0 {
		args = append(args, "--max-depth", strconv.Itoa(opts.MaxDepth))
	}
	if opts.NoHidden {
		args = append(args, "--no-hidden")
	}
	if opts.Limit >= 0 {
		args = append(args, "--limit", strconv.Itoa(opts.Limit))
	}
	if opts.WithAttrs {
		args = append(args, "--with-attrs")
	}

	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs(args)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("启动 freewind-fs-index 失败: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动 freewind-fs-index 失败: %w", err)
	}

	sc := bufio.NewScanner(stdoutPipe)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for sc.Scan() {
		if ctx.Err() != nil {
			break
		}
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var item FsIndexEntry
		if err := json.Unmarshal([]byte(line), &item); err != nil {
			continue
		}
		if onItem != nil {
			onItem(item)
		}
	}

	err = cmd.Wait()
	if ctx.Err() != nil {
		return errors.New("已取消")
	}
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index search 失败: %v", err)
		}
		return errors.New(msg)
	}
	return nil
}
