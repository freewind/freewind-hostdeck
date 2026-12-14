package fsindex

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"hostdeck/server/internal/tasks"
)

const RebuildTaskKind = "fs_index_rebuild"

// RebuildPayload is the task payload for fs_index_rebuild.
type RebuildPayload struct {
	Scope string   `json:"scope"`
	Path  string   `json:"path,omitempty"`
	Paths []string `json:"paths,omitempty"`
}

// RebuildResult matches FsIndexRebuildResultSchema.
type RebuildResult struct {
	Scope              string   `json:"scope"`
	Mode               string   `json:"mode"`
	Roots              []string `json:"roots"`
	ChangedDirs        *int64   `json:"changedDirs"`
	FallbackReason     *string  `json:"fallbackReason"`
	DirCount           int64    `json:"dirCount"`
	FileCount          int64    `json:"fileCount"`
	TotalSize          int64    `json:"totalSize"`
	TotalAllocatedSize int64    `json:"totalAllocatedSize"`
	IndexSizeBytes     int64    `json:"indexSizeBytes"`
	SkippedCount       int64    `json:"skippedCount"`
	UpdatedAt          int64    `json:"updatedAt"`
	ElapsedMs          int64    `json:"elapsedMs"`
}

func encodeURIComponent(s string) string {
	return strings.ReplaceAll(url.QueryEscape(s), "+", "%20")
}

// RebuildTaskTarget matches TS fsIndexRebuildTaskTarget.
func RebuildTaskTarget(scope string, paths []string) string {
	if scope == "full" || scope == "incremental" {
		return "scan:/"
	}
	seen := make(map[string]struct{}, len(paths))
	normalized := make([]string, 0, len(paths))
	for _, p := range paths {
		if p == "" {
			continue
		}
		if _, ok := seen[p]; ok {
			continue
		}
		seen[p] = struct{}{}
		normalized = append(normalized, p)
	}
	sort.Strings(normalized)
	if len(normalized) == 0 {
		return "fs-index:dir:" + encodeURIComponent("/")
	}
	if len(normalized) == 1 {
		return "fs-index:dir:" + encodeURIComponent(normalized[0])
	}
	encoded := make([]string, len(normalized))
	for i, p := range normalized {
		encoded[i] = encodeURIComponent(p)
	}
	return "fs-index:dirs:" + strings.Join(encoded, "|")
}

func phaseLabel(phase, mode string) string {
	switch phase {
	case "checking":
		return "检查目录变更"
	case "scanning":
		switch mode {
		case "incremental":
			return "增量扫描目录"
		case "directory":
			return "更新指定目录"
		default:
			return "全量扫描磁盘"
		}
	case "aggregating":
		return "汇总目录大小"
	case "writing":
		return "写入索引文件"
	case "requires_full_scan":
		return "需要全量重扫"
	case "done":
		return "完成"
	default:
		return "更新索引"
	}
}

func cliProgressToTaskProgress(p CliUpdateProgress) tasks.Progress {
	var cur int64
	var tot *int64
	if p.ChangedDirsTotal != nil && *p.ChangedDirsTotal > 0 {
		if p.ChangedDirsDone != nil {
			cur = *p.ChangedDirsDone
		}
		t := *p.ChangedDirsTotal
		tot = &t
	} else {
		cur = p.Files + p.Dirs
	}
	msg := ""
	if p.CurrentPath != nil {
		msg = *p.CurrentPath
	}
	return tasks.Progress{
		Stage:   phaseLabel(p.Phase, p.Mode),
		Current: &cur,
		Total:   tot,
		Message: msg,
	}
}

func decodeRebuildPayload(raw any) (RebuildPayload, error) {
	if p, ok := raw.(RebuildPayload); ok {
		if p.Scope == "" {
			p.Scope = "incremental"
		}
		return p, nil
	}
	if p, ok := raw.(*RebuildPayload); ok && p != nil {
		out := *p
		if out.Scope == "" {
			out.Scope = "incremental"
		}
		return out, nil
	}
	b, err := json.Marshal(raw)
	if err != nil {
		return RebuildPayload{}, err
	}
	var out RebuildPayload
	if err := json.Unmarshal(b, &out); err != nil {
		return RebuildPayload{}, err
	}
	if out.Scope == "" {
		out.Scope = "incremental"
	}
	return out, nil
}

// RegisterTasks registers the fs_index_rebuild executor on runner.
func RegisterTasks(runner *tasks.Runner, client *Client) {
	if runner == nil {
		return
	}
	if client == nil {
		client = NewClient("", "")
	}
	runner.Register(RebuildTaskKind, func(ctx context.Context, payload any, reportProgress func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodeRebuildPayload(payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		return runRebuildTask(ctx, client, p, reportProgress)
	})
}

func runRebuildTask(
	ctx context.Context,
	client *Client,
	payload RebuildPayload,
	reportProgress func(tasks.Progress),
) (tasks.Outcome, error) {
	scope := payload.Scope
	if scope == "" {
		scope = "incremental"
	}

	seen := make(map[string]struct{})
	var targetPaths []string
	for _, raw := range append(append([]string{}, payload.Paths...), payload.Path) {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		targetPaths = append(targetPaths, trimmed)
	}

	initStage := "检查增量变更"
	if scope == "full" {
		initStage = "准备全量重建"
	} else if scope == "directory" {
		initStage = "准备更新目录"
	}
	zero := int64(0)
	initMsg := ""
	if len(targetPaths) > 0 {
		initMsg = targetPaths[0]
	}
	reportProgress(tasks.Progress{
		Stage:   initStage,
		Current: &zero,
		Message: initMsg,
	})

	updateOpts := UpdateOptions{
		Full:           scope == "full",
		NoFullFallback: scope == "incremental",
		OnProgress: func(p CliUpdateProgress) {
			reportProgress(cliProgressToTaskProgress(p))
		},
	}
	if scope == "directory" && len(targetPaths) > 0 {
		updateOpts.Paths = targetPaths
	}

	res, err := client.Update(ctx, updateOpts)
	if err != nil {
		return tasks.Outcome{}, err
	}

	roots := res.Roots
	if roots == nil {
		roots = []string{}
	}
	result := RebuildResult{
		Scope:              scope,
		Mode:               res.Mode,
		Roots:              roots,
		ChangedDirs:        res.ChangedDirs,
		FallbackReason:     res.FallbackReason,
		DirCount:           res.DirCount,
		FileCount:          res.FileCount,
		TotalSize:          res.TotalSize,
		TotalAllocatedSize: res.TotalAllocatedSize,
		IndexSizeBytes:     res.IndexSizeBytes,
		SkippedCount:       res.SkippedCount,
		UpdatedAt:          res.UpdatedAtMs / 1000,
		ElapsedMs:          res.ElapsedMs,
	}

	countSummary := fmt.Sprintf("%d 个目录、%d 个文件", res.DirCount, res.FileCount)
	skippedSuffix := ""
	if res.SkippedCount > 0 {
		skippedSuffix = fmt.Sprintf("（跳过 %d 个无权限路径）", res.SkippedCount)
	}

	var message string
	switch {
	case res.Mode == "requires_full_scan":
		reason := "当前无法执行增量更新"
		if res.FallbackReason != nil && *res.FallbackReason != "" {
			reason = *res.FallbackReason
		}
		message = fmt.Sprintf("需要全量重扫磁盘：%s", reason)
	case scope == "directory" && len(targetPaths) == 1:
		message = fmt.Sprintf("已更新目录 %s（%s）%s", targetPaths[0], countSummary, skippedSuffix)
	case scope == "directory" && len(targetPaths) > 1:
		message = fmt.Sprintf("已更新 %d 个目录（%s）%s", len(targetPaths), countSummary, skippedSuffix)
	case res.Mode == "incremental":
		if res.ChangedDirs != nil && *res.ChangedDirs > 0 {
			message = fmt.Sprintf("已完成增量更新（更新 %d 个变动目录，共 %s）%s", *res.ChangedDirs, countSummary, skippedSuffix)
		} else {
			message = fmt.Sprintf("索引已是最新，无目录变动（共 %s）", countSummary)
		}
	default:
		message = fmt.Sprintf("已完成全量重建（%s）%s", countSummary, skippedSuffix)
	}

	status := tasks.StatusDone
	if res.SkippedCount > 0 {
		status = tasks.StatusPartial
	}
	return tasks.Outcome{
		Status:  status,
		Result:  result,
		Message: &message,
	}, nil
}
