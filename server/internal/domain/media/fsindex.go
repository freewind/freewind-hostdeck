package media

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"

	"hostdeck/server/internal/cli"
)

type FsIndexStatus struct {
	Ready       bool   `json:"ready"`
	UpdatedAtMs *int64 `json:"updated_at_ms"`
	DirCount    int64  `json:"dir_count"`
	FileCount   int64  `json:"file_count"`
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

// FsIndexClient is a self-contained CLI wrapper around freewind-fs-index.
type FsIndexClient struct {
	Bin     string
	DataDir string
}

func NewFsIndexClient() *FsIndexClient {
	bin := strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_BIN"))
	if bin == "" {
		bin = cli.ResolveBin("freewind-fs-index")
	}
	return &FsIndexClient{
		Bin:     bin,
		DataDir: strings.TrimSpace(os.Getenv("FREEWIND_FS_INDEX_HOME")),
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
