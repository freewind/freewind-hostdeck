package files

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const (
	TaskKindCopy              = "file_copy"
	TaskKindDelete            = "file_delete"
	TaskKindMove              = "file_move"
	TaskKindCrossHostTransfer = "file_cross_host_transfer"
	TaskKindCreate            = "file_create"
	TaskKindRename            = "file_rename"
	TaskKindWriteContent      = "file_write_content"

	MutationLockTarget = "files:mutations"
)

func encodeURIComponent(s string) string {
	return strings.ReplaceAll(url.QueryEscape(s), "+", "%20")
}

// DirectoryTarget matches TS fileDirectoryTarget.
func DirectoryTarget(parentPath string) string {
	return "files:dir:" + encodeURIComponent(parentPath)
}

// BatchTarget matches TS fileTaskTarget.
func BatchTarget(paths []string) string {
	sorted := append([]string(nil), paths...)
	sort.Strings(sorted)
	encoded := make([]string, len(sorted))
	for i, p := range sorted {
		encoded[i] = encodeURIComponent(p)
	}
	return "files:" + strings.Join(encoded, "|")
}

type createTaskPayload struct {
	Kind       string `json:"kind"`
	ParentPath string `json:"parentPath"`
	Name       string `json:"name"`
}

type renameTaskPayload struct {
	Path string `json:"path"`
	Name string `json:"name"`
}

type writeContentTaskPayload struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

type deleteTaskPayload struct {
	Paths     []string `json:"paths"`
	Permanent bool     `json:"permanent"`
}

type transferTaskPayload struct {
	Paths          []string `json:"paths"`
	DestPath       string   `json:"destPath"`
	ConflictPolicy string   `json:"conflictPolicy"`
}

func decodePayload[T any](raw any) (T, error) {
	var zero T
	if v, ok := raw.(T); ok {
		return v, nil
	}
	b, err := json.Marshal(raw)
	if err != nil {
		return zero, err
	}
	var out T
	if err := json.Unmarshal(b, &out); err != nil {
		return zero, err
	}
	return out, nil
}

func toTaskProgress(p OperationProgress) tasks.Progress {
	cur := p.Done
	return tasks.Progress{
		Stage:   p.Stage,
		Current: &cur,
		Total:   p.Total,
		Message: p.CurrentTarget,
	}
}

// RegisterTasks registers all 7 file mutation task kinds on runner.
func RegisterTasks(runner *tasks.Runner, svc *Service) {
	if runner == nil || svc == nil {
		return
	}

	runner.Register(TaskKindCreate, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[createTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		one := int64(1)
		stage := "新建文件"
		if p.Kind == "dir" {
			stage = "新建文件夹"
		}
		report(toTaskProgress(OperationProgress{Done: 0, Total: &one, Stage: stage}))
		if p.Kind == "dir" {
			if _, err := svc.CreateDirectory(p.ParentPath, p.Name); err != nil {
				return tasks.Outcome{}, err
			}
		} else {
			if _, err := svc.CreateFile(p.ParentPath, p.Name); err != nil {
				return tasks.Outcome{}, err
			}
		}
		report(toTaskProgress(OperationProgress{Done: 1, Total: &one, Stage: "完成"}))
		msg := fmt.Sprintf("已新建文件：%s", p.Name)
		if p.Kind == "dir" {
			msg = fmt.Sprintf("已新建文件夹：%s", p.Name)
		}
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  httpx.ActionResponse{Message: msg},
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindRename, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[renameTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		one := int64(1)
		report(toTaskProgress(OperationProgress{Done: 0, Total: &one, Stage: "重命名", CurrentTarget: p.Path}))
		if _, _, err := svc.RenameEntry(p.Path, p.Name); err != nil {
			return tasks.Outcome{}, err
		}
		report(toTaskProgress(OperationProgress{Done: 1, Total: &one, Stage: "完成"}))
		msg := fmt.Sprintf("已重命名为：%s", p.Name)
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  httpx.ActionResponse{Message: msg},
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindWriteContent, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[writeContentTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		one := int64(1)
		report(toTaskProgress(OperationProgress{Done: 0, Total: &one, Stage: "保存内容", CurrentTarget: p.Path}))
		if _, _, err := svc.WriteFileContent(p.Path, p.Content); err != nil {
			return tasks.Outcome{}, err
		}
		report(toTaskProgress(OperationProgress{Done: 1, Total: &one, BytesDone: int64(len(p.Content)), Stage: "完成"}))
		msg := "文件已保存"
		return tasks.Outcome{
			Status:  tasks.StatusDone,
			Result:  httpx.ActionResponse{Message: msg},
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindDelete, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[deleteTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		verb := "回收"
		if p.Permanent {
			verb = "永久删除"
		}
		res := svc.DeleteEntries(ctx, p.Paths, p.Permanent, func(prog OperationProgress) {
			report(toTaskProgress(prog))
		})
		issues := len(res.Failed) + len(res.Partial)
		msg := fmt.Sprintf("已%s %d 项", verb, len(res.Completed))
		status := tasks.StatusDone
		if issues > 0 {
			msg = fmt.Sprintf("已%s %d 项，%d 项需要核实", verb, len(res.Completed), issues)
			status = tasks.StatusPartial
		}
		return tasks.Outcome{
			Status:  status,
			Result:  res,
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindCopy, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[transferTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		res, err := svc.CopyEntries(ctx, p.Paths, p.DestPath, p.ConflictPolicy, func(prog OperationProgress) {
			report(toTaskProgress(prog))
		})
		if err != nil {
			return tasks.Outcome{}, err
		}
		issues := len(res.Failed) + len(res.Partial)
		var msg string
		status := tasks.StatusDone
		if issues == 0 {
			msg = fmt.Sprintf("已复制 %d 项", len(res.Completed))
			if len(res.Skipped) > 0 {
				msg += fmt.Sprintf("，跳过 %d 项", len(res.Skipped))
			}
		} else {
			msg = fmt.Sprintf("已复制 %d 项，%d 项需要核实", len(res.Completed), issues)
			status = tasks.StatusPartial
		}
		return tasks.Outcome{
			Status:  status,
			Result:  res,
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindMove, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[transferTaskPayload](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		res, err := svc.MoveEntries(ctx, p.Paths, p.DestPath, p.ConflictPolicy, func(prog OperationProgress) {
			report(toTaskProgress(prog))
		})
		if err != nil {
			return tasks.Outcome{}, err
		}
		issues := len(res.Failed) + len(res.Partial)
		var msg string
		status := tasks.StatusDone
		if issues == 0 {
			msg = fmt.Sprintf("已移动 %d 项", len(res.Completed))
			if len(res.Skipped) > 0 {
				msg += fmt.Sprintf("，跳过 %d 项", len(res.Skipped))
			}
		} else {
			msg = fmt.Sprintf("已移动 %d 项，%d 项需要核实", len(res.Completed), issues)
			status = tasks.StatusPartial
		}
		return tasks.Outcome{
			Status:  status,
			Result:  res,
			Message: &msg,
		}, nil
	})

	runner.Register(TaskKindCrossHostTransfer, func(ctx context.Context, payload any, report func(tasks.Progress)) (tasks.Outcome, error) {
		p, err := decodePayload[CrossHostTransferBody](payload)
		if err != nil {
			return tasks.Outcome{}, err
		}
		res, msg, isPartial, err := svc.RunCrossHostTransfer(ctx, p, func(prog OperationProgress) {
			report(toTaskProgress(prog))
		})
		if err != nil {
			return tasks.Outcome{}, err
		}
		status := tasks.StatusDone
		if isPartial {
			status = tasks.StatusPartial
		}
		return tasks.Outcome{
			Status:  status,
			Result:  res,
			Message: &msg,
		}, nil
	})
}
