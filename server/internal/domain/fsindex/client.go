package fsindex

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/pelletier/go-toml/v2"
	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/httpx"
)

// CliSkippedPath matches freewind-fs-index CLI skipped_paths element.
type CliSkippedPath struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

// CliUpdateProgress matches freewind-fs-index CLI progress JSONL events.
type CliUpdateProgress struct {
	Event            string  `json:"event,omitempty"`
	Phase            string  `json:"phase"`
	Mode             string  `json:"mode"`
	Dirs             int64   `json:"dirs"`
	Files            int64   `json:"files"`
	Skipped          int64   `json:"skipped"`
	TotalSize        int64   `json:"total_size"`
	ChangedDirsDone  *int64  `json:"changed_dirs_done,omitempty"`
	ChangedDirsTotal *int64  `json:"changed_dirs_total,omitempty"`
	CurrentPath      *string `json:"current_path,omitempty"`
	ElapsedMs        int64   `json:"elapsed_ms"`
}

// CliStatusResponse matches `freewind-fs-index status --json`.
type CliStatusResponse struct {
	Ready              bool               `json:"ready"`
	DataDir            string             `json:"data_dir"`
	IndexPath          string             `json:"index_path"`
	ConfigPath         string             `json:"config_path"`
	Platform           string             `json:"platform"`
	BuiltAtMs          *int64             `json:"built_at_ms"`
	UpdatedAtMs        *int64             `json:"updated_at_ms"`
	Roots              []string           `json:"roots"`
	DirCount           int64              `json:"dir_count"`
	FileCount          int64              `json:"file_count"`
	TotalSize          int64              `json:"total_size"`
	TotalAllocatedSize int64              `json:"total_allocated_size"`
	IndexSizeBytes     int64              `json:"index_size_bytes"`
	IncrementalCapable bool               `json:"incremental_capable"`
	IncrementalReason  *string            `json:"incremental_reason"`
	SkippedCount       int64              `json:"skipped_count"`
	SkippedPaths       []CliSkippedPath   `json:"skipped_paths"`
	Freshness          string             `json:"freshness,omitempty"`
	Stale              *bool              `json:"stale,omitempty"`
	StaleReason        *string            `json:"stale_reason,omitempty"`
	Updating           *bool              `json:"updating,omitempty"`
	AgeMs              *int64             `json:"age_ms,omitempty"`
	ConfigRoots        []string           `json:"config_roots,omitempty"`
	ConfigRootsChanged *bool              `json:"config_roots_changed,omitempty"`
	CursorEventID      *int64             `json:"cursor_event_id,omitempty"`
	CurrentEventID     *int64             `json:"current_event_id,omitempty"`
	EventLag           *int64             `json:"event_lag,omitempty"`
	WatchInstalled     *bool              `json:"watch_installed,omitempty"`
	WatchRunning       *bool              `json:"watch_running,omitempty"`
	WatchPID           *int64             `json:"watch_pid,omitempty"`
	SyncProgress       *CliUpdateProgress `json:"sync_progress,omitempty"`
}

// CliUpdateResponse matches `freewind-fs-index update --json`.
type CliUpdateResponse struct {
	Mode               string   `json:"mode"`
	Roots              []string `json:"roots"`
	ChangedDirs        *int64   `json:"changed_dirs"`
	FallbackReason     *string  `json:"fallback_reason"`
	DirCount           int64    `json:"dir_count"`
	FileCount          int64    `json:"file_count"`
	TotalSize          int64    `json:"total_size"`
	TotalAllocatedSize int64    `json:"total_allocated_size"`
	IndexSizeBytes     int64    `json:"index_size_bytes"`
	SkippedCount       int64    `json:"skipped_count"`
	UpdatedAtMs        int64    `json:"updated_at_ms"`
	ElapsedMs          int64    `json:"elapsed_ms"`
}

// CliEntryItem matches items returned by `search` and `browse`.
type CliEntryItem struct {
	Path          string         `json:"path"`
	Name          string         `json:"name"`
	Kind          string         `json:"kind"`
	Size          int64          `json:"size"`
	AllocatedSize int64          `json:"allocated_size"`
	FileCount     *int64         `json:"file_count,omitempty"`
	DirCount      *int64         `json:"dir_count,omitempty"`
	MtimeMs       int64          `json:"mtime_ms"`
	BirthtimeMs   *int64         `json:"birthtime_ms,omitempty"`
	Dev           *int64         `json:"dev,omitempty"`
	Inode         *int64         `json:"inode,omitempty"`
	Nlink         *int64         `json:"nlink,omitempty"`
	Hidden        bool           `json:"hidden"`
	Readonly      *bool          `json:"readonly,omitempty"`
	Score         *float64       `json:"score,omitempty"`
	Attrs         map[string]any `json:"attrs,omitempty"`
}

// CliSearchResponse matches `freewind-fs-index search --json`.
type CliSearchResponse struct {
	Roots        []string       `json:"roots"`
	Keyword      *string        `json:"keyword"`
	Mode         string         `json:"mode"`
	Items        []CliEntryItem `json:"items"`
	TotalMatches int64          `json:"total_matches"`
	Limit        int64          `json:"limit"`
	Truncated    bool           `json:"truncated"`
	IndexedAtMs  *int64         `json:"indexed_at_ms"`
	ElapsedMs    int64          `json:"elapsed_ms"`
	Debug        map[string]any `json:"debug,omitempty"`
}

// CliBrowseResponse matches `freewind-fs-index browse --json`.
type CliBrowseResponse struct {
	Path        string         `json:"path"`
	Items       []CliEntryItem `json:"items"`
	TotalCount  int64          `json:"total_count"`
	Truncated   bool           `json:"truncated"`
	IndexedAtMs *int64         `json:"indexed_at_ms"`
}

// CliConfig matches `freewind-fs-index config show --json` and config.toml.
type CliConfig struct {
	Roots              []string `json:"roots" toml:"roots"`
	Exclude            string   `json:"exclude" toml:"exclude"`
	RespectGitignore   *bool    `json:"respect_gitignore" toml:"respect_gitignore"`
	Workers            int      `json:"workers" toml:"workers"`
	DefaultSearchLimit int      `json:"default_search_limit" toml:"default_search_limit"`
}

// CliCleanResponse matches `freewind-fs-index clean --json`.
type CliCleanResponse struct {
	Removed bool `json:"removed"`
}

// PatchOp describes a single incremental patch operation passed to `patch --stdin --json`.
type PatchOp struct {
	Op            string `json:"op"`
	Path          string `json:"path,omitempty"`
	From          string `json:"from,omitempty"`
	To            string `json:"to,omitempty"`
	Kind          string `json:"kind,omitempty"`
	Size          *int64 `json:"size,omitempty"`
	AllocatedSize *int64 `json:"allocated_size,omitempty"`
	MtimeMs       *int64 `json:"mtime_ms,omitempty"`
	Hidden        *bool  `json:"hidden,omitempty"`
}

// CliPatchResponse matches `freewind-fs-index patch --stdin --json`.
type CliPatchResponse struct {
	Applied            int64 `json:"applied"`
	Skipped            int64 `json:"skipped"`
	DirCount           int64 `json:"dir_count"`
	FileCount          int64 `json:"file_count"`
	TotalSize          int64 `json:"total_size"`
	TotalAllocatedSize int64 `json:"total_allocated_size"`
	IndexSizeBytes     int64 `json:"index_size_bytes"`
	UpdatedAtMs        int64 `json:"updated_at_ms"`
	ElapsedMs          int64 `json:"elapsed_ms"`
}

// SearchOptions configures a `freewind-fs-index search` invocation.
type SearchOptions struct {
	Keyword       string
	Roots         []string
	Mode          string
	CaseSensitive bool
	Kind          string
	Ext           []string
	Glob          string
	Exclude       []string
	MaxDepth      *int
	NoHidden      bool
	MinSize       *int64
	Sort          string
	Order         string
	Limit         *int
	WithAttrs     bool
	HasAttr       []string
	MissingAttr   []string
	WhereAttr     []string
	SortAttr      string
}

// BrowseOptions configures a `freewind-fs-index browse` invocation.
type BrowseOptions struct {
	Path      string
	Kind      string
	Sort      string
	Order     string
	Limit     *int
	WithAttrs bool
}

// AttrSetItem describes one file's attribute update passed to `attrs set --stdin --json`.
type AttrSetItem struct {
	Path    string         `json:"path"`
	Attrs   map[string]any `json:"attrs"`
	Size    *int64         `json:"size,omitempty"`
	MtimeMs *int64         `json:"mtime_ms,omitempty"`
}

// CliAttrSetResponse matches `freewind-fs-index attrs set --stdin --json`.
type CliAttrSetResponse struct {
	Written         int64 `json:"written"`
	Deleted         int64 `json:"deleted"`
	Skipped         int64 `json:"skipped"`
	TotalAttrsCount int64 `json:"total_attrs_count"`
	ElapsedMs       int64 `json:"elapsed_ms"`
}

// CliAttrGetItem matches items returned by `freewind-fs-index attrs get --json`.
type CliAttrGetItem struct {
	Path        string         `json:"path"`
	Status      string         `json:"status"`
	Attrs       map[string]any `json:"attrs,omitempty"`
	UpdatedAtMs *int64         `json:"updated_at_ms,omitempty"`
}

// CliAttrDeleteResponse matches `freewind-fs-index attrs delete --json`.
type CliAttrDeleteResponse struct {
	Deleted         int64 `json:"deleted"`
	Updated         int64 `json:"updated"`
	Skipped         int64 `json:"skipped"`
	TotalAttrsCount int64 `json:"total_attrs_count"`
	ElapsedMs       int64 `json:"elapsed_ms"`
}

// CliAttrGcResponse matches `freewind-fs-index attrs gc --json`.
type CliAttrGcResponse struct {
	Removed   int64 `json:"removed"`
	DryRun    bool  `json:"dry_run"`
	ElapsedMs int64 `json:"elapsed_ms"`
}

// CliAttrStatsResponse matches `freewind-fs-index attrs stats --json`.
type CliAttrStatsResponse struct {
	Exists      bool   `json:"exists"`
	AttrsPath   string `json:"attrs_path"`
	EntryCount  int64  `json:"entry_count"`
	VolumeCount int64  `json:"volume_count"`
	DBSizeBytes int64  `json:"db_size_bytes"`
}

// UpdateOptions configures a `freewind-fs-index update` invocation.
type UpdateOptions struct {
	Full           bool
	NoFullFallback bool
	Paths          []string
	OnProgress     func(CliUpdateProgress)
}

var (
	reNotReady     = regexp.MustCompile(`(?i)index not found|not built`)
	reLockConflict = regexp.MustCompile(`(?i)lock|already running|busy`)
)

// CLIError represents a failure returned by the `freewind-fs-index` CLI.
type CLIError struct {
	Message  string
	ExitCode int
	Stderr   string
}

func (e *CLIError) Error() string {
	return e.Message
}

func (e *CLIError) IsNotReady() bool {
	target := e.Stderr
	if target == "" {
		target = e.Message
	}
	return reNotReady.MatchString(target)
}

func (e *CLIError) IsLockConflict() bool {
	target := e.Stderr
	if target == "" {
		target = e.Message
	}
	return reLockConflict.MatchString(target)
}

// Client wraps the external `freewind-fs-index` CLI binary.
// It is safe for concurrent use and shared across fsindex, files, and media domains.
type Client struct {
	Bin     string
	DataDir string
}

// NewClient creates a Client. Empty bin/dataDir fall back to env vars and PATH discovery.
func NewClient(bin, dataDir string) *Client {
	if strings.TrimSpace(bin) == "" {
		if envBin := strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_BIN")); envBin != "" {
			bin = envBin
		} else {
			bin = cli.ResolveBin("freewind-fs-index")
		}
	}
	if strings.TrimSpace(dataDir) == "" {
		dataDir = strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_HOME"))
	}
	return &Client{
		Bin:     bin,
		DataDir: dataDir,
	}
}

func (c *Client) withBaseArgs(args []string) []string {
	if c.DataDir != "" {
		out := make([]string, 0, len(args)+2)
		out = append(out, "--data-dir", c.DataDir)
		out = append(out, args...)
		return out
	}
	return args
}

func buildSearchArgs(opts SearchOptions, format string) []string {
	flag := "--json"
	if format == "jsonl" {
		flag = "--jsonl"
	}
	args := []string{"search", flag}
	for _, root := range opts.Roots {
		if strings.TrimSpace(root) != "" {
			args = append(args, "--root", root)
		}
	}
	if opts.Mode != "" {
		args = append(args, "--mode", opts.Mode)
	}
	if opts.CaseSensitive {
		args = append(args, "--case-sensitive")
	}
	if opts.Kind != "" {
		args = append(args, "--kind", opts.Kind)
	}
	if len(opts.Ext) > 0 {
		args = append(args, "--ext", strings.Join(opts.Ext, ","))
	}
	if opts.Glob != "" {
		args = append(args, "--glob", opts.Glob)
	}
	for _, rule := range opts.Exclude {
		if strings.TrimSpace(rule) != "" {
			args = append(args, "--exclude", rule)
		}
	}
	if opts.MaxDepth != nil {
		args = append(args, "--max-depth", strconv.Itoa(*opts.MaxDepth))
	}
	if opts.NoHidden {
		args = append(args, "--no-hidden")
	}
	if opts.MinSize != nil && *opts.MinSize > 0 {
		args = append(args, "--min-size", strconv.FormatInt(*opts.MinSize, 10))
	}
	if opts.Sort != "" {
		args = append(args, "--sort", opts.Sort)
	}
	if opts.Order != "" {
		args = append(args, "--order", opts.Order)
	}
	if opts.Limit != nil {
		args = append(args, "--limit", strconv.Itoa(*opts.Limit))
	}
	if opts.WithAttrs {
		args = append(args, "--with-attrs")
	}
	for _, key := range opts.HasAttr {
		if strings.TrimSpace(key) != "" {
			args = append(args, "--has-attr", key)
		}
	}
	for _, key := range opts.MissingAttr {
		if strings.TrimSpace(key) != "" {
			args = append(args, "--missing-attr", key)
		}
	}
	for _, expr := range opts.WhereAttr {
		if strings.TrimSpace(expr) != "" {
			args = append(args, "--where", expr)
		}
	}
	if trimmed := strings.TrimSpace(opts.SortAttr); trimmed != "" {
		args = append(args, "--sort-attr", trimmed)
	}
	if kw := strings.TrimSpace(opts.Keyword); kw != "" {
		args = append(args, "--", kw)
	}
	return args
}

func (c *Client) execJSON(ctx context.Context, args []string, stdinData []byte, dst any) error {
	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs(args)...)
	var stdoutBuf, stderrBuf bytes.Buffer
	cmd.Stdout = &stdoutBuf
	cmd.Stderr = &stderrBuf
	if stdinData != nil {
		cmd.Stdin = bytes.NewReader(stdinData)
	}
	err := cmd.Run()
	if ctx.Err() != nil {
		return errors.New("已取消")
	}
	stdout := strings.TrimSpace(stdoutBuf.String())
	stderr := strings.TrimSpace(stderrBuf.String())
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			code := exitErr.ExitCode()
			msg := stderr
			if msg == "" {
				msg = stdout
			}
			if msg == "" {
				msg = fmt.Sprintf("freewind-fs-index 退出码 %d", code)
			}
			errText := stderr
			if errText == "" {
				errText = stdout
			}
			return &CLIError{Message: msg, ExitCode: code, Stderr: errText}
		}
		return &CLIError{
			Message:  fmt.Sprintf("启动 freewind-fs-index 失败: %s", err.Error()),
			ExitCode: -1,
			Stderr:   err.Error(),
		}
	}
	if err := json.Unmarshal([]byte(stdout), dst); err != nil {
		errText := stderr
		if errText == "" {
			errText = stdout
		}
		return &CLIError{
			Message:  fmt.Sprintf("解析 freewind-fs-index JSON 输出失败: %s", err.Error()),
			ExitCode: 0,
			Stderr:   errText,
		}
	}
	return nil
}

func (c *Client) Status(ctx context.Context) (*CliStatusResponse, error) {
	var res CliStatusResponse
	if err := c.execJSON(ctx, []string{"status", "--json"}, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) Update(ctx context.Context, opts UpdateOptions) (*CliUpdateResponse, error) {
	args := []string{"update", "--progress", "--json"}
	if opts.Full {
		args = append(args, "--full")
	}
	if opts.NoFullFallback {
		args = append(args, "--no-full-fallback")
	}
	if len(opts.Paths) > 0 {
		args = append(args, "--")
		args = append(args, opts.Paths...)
	}

	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs(args)...)
	var stdoutBuf bytes.Buffer
	cmd.Stdout = &stdoutBuf
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		return nil, &CLIError{Message: fmt.Sprintf("创建 stderr 管道失败: %s", err.Error()), ExitCode: -1, Stderr: err.Error()}
	}
	if err := cmd.Start(); err != nil {
		return nil, &CLIError{Message: fmt.Sprintf("启动 freewind-fs-index 失败: %s", err.Error()), ExitCode: -1, Stderr: err.Error()}
	}

	var stderrLines []string
	scanner := bufio.NewScanner(stderrPipe)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		trimmed := strings.TrimSpace(scanner.Text())
		if trimmed == "" {
			continue
		}
		var prog CliUpdateProgress
		if err := json.Unmarshal([]byte(trimmed), &prog); err == nil && prog.Phase != "" {
			if opts.OnProgress != nil {
				opts.OnProgress(prog)
			}
			continue
		}
		stderrLines = append(stderrLines, trimmed)
	}

	waitErr := cmd.Wait()
	if ctx.Err() != nil {
		return nil, errors.New("已取消")
	}
	stdout := strings.TrimSpace(stdoutBuf.String())
	stderr := strings.TrimSpace(strings.Join(stderrLines, "\n"))
	if waitErr != nil {
		code := -1
		var exitErr *exec.ExitError
		if errors.As(waitErr, &exitErr) {
			code = exitErr.ExitCode()
		}
		msg := stderr
		if msg == "" {
			msg = stdout
		}
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index update 退出码 %d", code)
		}
		errText := stderr
		if errText == "" {
			errText = stdout
		}
		return nil, &CLIError{Message: msg, ExitCode: code, Stderr: errText}
	}

	var res CliUpdateResponse
	if err := json.Unmarshal([]byte(stdout), &res); err != nil {
		errText := stderr
		if errText == "" {
			errText = stdout
		}
		return nil, &CLIError{
			Message:  fmt.Sprintf("解析 update 输出失败: %s", err.Error()),
			ExitCode: 0,
			Stderr:   errText,
		}
	}
	return &res, nil
}

func (c *Client) Search(ctx context.Context, opts SearchOptions) (*CliSearchResponse, error) {
	var res CliSearchResponse
	if err := c.execJSON(ctx, buildSearchArgs(opts, "json"), nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

// SearchStream executes `search --jsonl` and invokes onItem for each streamed entry.
func (c *Client) SearchStream(ctx context.Context, opts SearchOptions, onItem func(CliEntryItem) error) (int, error) {
	args := buildSearchArgs(opts, "jsonl")
	cmd := exec.CommandContext(ctx, c.Bin, c.withBaseArgs(args)...)
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return 0, &CLIError{Message: fmt.Sprintf("创建 stdout 管道失败: %s", err.Error()), ExitCode: -1, Stderr: err.Error()}
	}
	var stderrBuf bytes.Buffer
	cmd.Stderr = &stderrBuf

	if err := cmd.Start(); err != nil {
		return 0, &CLIError{Message: fmt.Sprintf("启动 freewind-fs-index 失败: %s", err.Error()), ExitCode: -1, Stderr: err.Error()}
	}

	count := 0
	var cbErr error
	scanner := bufio.NewScanner(stdoutPipe)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		if ctx.Err() != nil {
			break
		}
		trimmed := strings.TrimSpace(scanner.Text())
		if trimmed == "" {
			continue
		}
		var item CliEntryItem
		if err := json.Unmarshal([]byte(trimmed), &item); err != nil {
			cbErr = err
			break
		}
		count++
		if onItem != nil {
			if err := onItem(item); err != nil {
				cbErr = err
				break
			}
		}
	}
	// Drain stdout to avoid blocking child if we broke early.
	_, _ = io.Copy(io.Discard, stdoutPipe)
	waitErr := cmd.Wait()

	if ctx.Err() != nil {
		return count, errors.New("已取消")
	}
	if cbErr != nil {
		return count, cbErr
	}
	if err := scanner.Err(); err != nil {
		return count, err
	}
	if waitErr != nil {
		code := -1
		var exitErr *exec.ExitError
		if errors.As(waitErr, &exitErr) {
			code = exitErr.ExitCode()
		}
		stderr := strings.TrimSpace(stderrBuf.String())
		msg := stderr
		if msg == "" {
			msg = fmt.Sprintf("freewind-fs-index search 退出码 %d", code)
		}
		return count, &CLIError{Message: msg, ExitCode: code, Stderr: stderr}
	}
	return count, nil
}

func (c *Client) Browse(ctx context.Context, opts BrowseOptions) (*CliBrowseResponse, error) {
	args := []string{"browse", "--json"}
	if opts.Kind != "" {
		args = append(args, "--kind", opts.Kind)
	}
	if opts.Sort != "" {
		args = append(args, "--sort", opts.Sort)
	}
	if opts.Order != "" {
		args = append(args, "--order", opts.Order)
	}
	if opts.Limit != nil {
		args = append(args, "--limit", strconv.Itoa(*opts.Limit))
	}
	if opts.WithAttrs {
		args = append(args, "--with-attrs")
	}
	args = append(args, "--", opts.Path)
	var res CliBrowseResponse
	if err := c.execJSON(ctx, args, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) AttrsSet(ctx context.Context, items []AttrSetItem, replace bool) (*CliAttrSetResponse, error) {
	if len(items) == 0 {
		return &CliAttrSetResponse{}, nil
	}
	args := []string{"attrs", "set", "--stdin", "--json"}
	if replace {
		args = append(args, "--replace")
	}
	payload, err := json.Marshal(items)
	if err != nil {
		return nil, err
	}
	var res CliAttrSetResponse
	if err := c.execJSON(ctx, args, payload, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) AttrsGet(ctx context.Context, paths []string, includeStale bool) ([]CliAttrGetItem, error) {
	if len(paths) == 0 {
		return []CliAttrGetItem{}, nil
	}
	args := []string{"attrs", "get", "--json"}
	if includeStale {
		args = append(args, "--include-stale")
	}
	args = append(args, "--")
	args = append(args, paths...)
	var res []CliAttrGetItem
	if err := c.execJSON(ctx, args, nil, &res); err != nil {
		return nil, err
	}
	if res == nil {
		res = []CliAttrGetItem{}
	}
	return res, nil
}

func (c *Client) AttrsDelete(ctx context.Context, paths []string, keys []string) (*CliAttrDeleteResponse, error) {
	if len(paths) == 0 {
		return &CliAttrDeleteResponse{}, nil
	}
	args := []string{"attrs", "delete", "--json"}
	for _, k := range keys {
		if strings.TrimSpace(k) != "" {
			args = append(args, "--key", k)
		}
	}
	args = append(args, "--")
	args = append(args, paths...)
	var res CliAttrDeleteResponse
	if err := c.execJSON(ctx, args, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) AttrsGc(ctx context.Context, dryRun bool) (*CliAttrGcResponse, error) {
	args := []string{"attrs", "gc", "--json"}
	if dryRun {
		args = append(args, "--dry-run")
	}
	var res CliAttrGcResponse
	if err := c.execJSON(ctx, args, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) AttrsStats(ctx context.Context) (*CliAttrStatsResponse, error) {
	var res CliAttrStatsResponse
	if err := c.execJSON(ctx, []string{"attrs", "stats", "--json"}, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) GetConfig(ctx context.Context) (*CliConfig, error) {
	var res CliConfig
	if err := c.execJSON(ctx, []string{"config", "show", "--json"}, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) GetConfigPath(ctx context.Context) (string, error) {
	var res struct {
		Path string `json:"path"`
	}
	if err := c.execJSON(ctx, []string{"config", "path", "--json"}, nil, &res); err != nil {
		return "", err
	}
	return res.Path, nil
}

func (c *Client) UpdateConfig(ctx context.Context, cfg CliConfig) (*CliConfig, error) {
	configPath, err := c.GetConfigPath(ctx)
	if err != nil {
		return nil, err
	}

	seen := make(map[string]struct{}, len(cfg.Roots))
	roots := make([]string, 0, len(cfg.Roots))
	for _, s := range cfg.Roots {
		trimmed := strings.TrimSpace(s)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		roots = append(roots, trimmed)
	}
	respect := true
	if cfg.RespectGitignore != nil {
		respect = *cfg.RespectGitignore
	}
	workers := cfg.Workers
	if workers < 0 {
		workers = 0
	}
	limit := cfg.DefaultSearchLimit
	if limit < 1 {
		limit = 1
	}

	normalized := CliConfig{
		Roots:              roots,
		Exclude:            cfg.Exclude,
		RespectGitignore:   &respect,
		Workers:            workers,
		DefaultSearchLimit: limit,
	}

	var previousContent []byte
	hadPrevious := false
	if raw, err := os.ReadFile(configPath); err == nil {
		previousContent = raw
		hadPrevious = true
	}

	if err := os.MkdirAll(filepath.Dir(configPath), 0o755); err != nil {
		return nil, err
	}
	tomlBytes, err := toml.Marshal(normalized)
	if err != nil {
		return nil, httpx.BadRequest(fmt.Sprintf("序列化索引配置失败：%s", err.Error()))
	}
	tmpPath := fmt.Sprintf("%s.%d.%d.tmp", configPath, os.Getpid(), time.Now().UnixMilli())
	if err := os.WriteFile(tmpPath, tomlBytes, 0o644); err != nil {
		return nil, err
	}
	if err := os.Rename(tmpPath, configPath); err != nil {
		_ = os.Remove(tmpPath)
		return nil, err
	}

	var checked struct {
		Valid  bool       `json:"valid"`
		Config *CliConfig `json:"config"`
		Error  string     `json:"error"`
	}
	checkErr := c.execJSON(ctx, []string{"config", "check", "--json"}, nil, &checked)
	if checkErr != nil || !checked.Valid {
		if hadPrevious {
			_ = os.WriteFile(configPath, previousContent, 0o644)
		}
		msg := checked.Error
		if checkErr != nil {
			msg = checkErr.Error()
		}
		if msg == "" {
			msg = "配置文件校验未通过"
		}
		return nil, httpx.BadRequest(fmt.Sprintf("索引配置校验失败（%s）: %s", configPath, msg))
	}
	if checked.Config != nil {
		return checked.Config, nil
	}
	return &normalized, nil
}

func (c *Client) Clean(ctx context.Context) (*CliCleanResponse, error) {
	var res CliCleanResponse
	if err := c.execJSON(ctx, []string{"clean", "--json"}, nil, &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (c *Client) Patch(ctx context.Context, ops []PatchOp) (*CliPatchResponse, error) {
	payload, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	var res CliPatchResponse
	if err := c.execJSON(ctx, []string{"patch", "--stdin", "--json"}, payload, &res); err != nil {
		return nil, err
	}
	return &res, nil
}
