package docker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

type ActionPayload struct {
	Action      string               `json:"action"`
	ContainerID string               `json:"containerId,omitempty"`
	Force       *bool                `json:"force,omitempty"`
	Container   *ContainerCreateBody `json:"container,omitempty"`
	Image       string               `json:"image,omitempty"`
	ImageID     string               `json:"imageId,omitempty"`
	Name        string               `json:"name,omitempty"`
	NetworkID   string               `json:"networkId,omitempty"`
}

func actionTargetOf(p ActionPayload) string {
	switch p.Action {
	case "containerStart", "containerStop", "containerRestart", "containerKill", "containerRemove":
		return "docker:container:" + p.ContainerID
	case "containerCreate":
		if p.Container != nil {
			if p.Container.Name != nil && *p.Container.Name != "" {
				return "docker:container:" + *p.Container.Name
			}
			return "docker:container:" + p.Container.Image
		}
		return "docker:container:"
	case "imagePull":
		return "docker:image:" + p.Image
	case "imageRemove":
		return "docker:image:" + p.ImageID
	case "volumeRemove":
		return "docker:volume:" + p.Name
	case "networkRemove":
		return "docker:network:" + p.NetworkID
	default:
		return "docker:action"
	}
}

func stageOf(p ActionPayload) string {
	switch p.Action {
	case "containerStart":
		return "启动容器 " + p.ContainerID
	case "containerStop":
		return "停止容器 " + p.ContainerID
	case "containerRestart":
		return "重启容器 " + p.ContainerID
	case "containerKill":
		return "强制终止容器 " + p.ContainerID
	case "containerRemove":
		return "删除容器 " + p.ContainerID
	case "containerCreate":
		label := ""
		if p.Container != nil {
			if p.Container.Name != nil && *p.Container.Name != "" {
				label = *p.Container.Name
			} else {
				label = p.Container.Image
			}
		}
		return "创建容器 " + label
	case "imagePull":
		return "拉取镜像 " + p.Image
	case "imageRemove":
		return "删除镜像 " + p.ImageID
	case "volumeRemove":
		return "删除卷 " + p.Name
	case "networkRemove":
		return "删除网络 " + p.NetworkID
	default:
		return "执行 Docker 操作"
	}
}

func normalizeDockerError(err error) error {
	var ce *CommandError
	if !errors.As(err, &ce) {
		return err
	}
	status := 500
	switch ce.Kind {
	case ErrInvalidInput:
		status = 400
	case ErrConflict:
		status = 409
	default:
		if isMissingContainerError(ce) {
			status = 404
		}
	}
	var msg string
	switch ce.Kind {
	case ErrInvalidInput:
		msg = "容器标识不合法，请重新读取列表"
	case ErrNotInstalled:
		msg = "未安装 Docker 或 Colima，请先安装"
	case ErrDaemonUnavailable:
		msg = "Docker 未运行，请先启动 Colima"
	case ErrConflict:
		msg = "该镜像被容器使用中，请先删除相关容器，或显式选择强制删除"
	case ErrTimeout:
		msg = "Docker 命令执行超时，请稍后重试"
	default:
		if isMissingContainerError(ce) {
			msg = "容器不存在，请重新读取列表"
		} else if ce.Message != "" {
			msg = "Docker 操作失败：" + ce.Message
		} else {
			msg = "Docker 操作失败：未知错误"
		}
	}
	return httpx.NewError(status, msg)
}

func inUseConflict(err error, fallback string) error {
	var ce *CommandError
	if !errors.As(err, &ce) || ce.Kind != ErrConflict {
		return normalizeDockerError(err)
	}
	if strings.Contains(ce.Message, "内置网络") {
		return httpx.Conflict(ce.Message)
	}
	return httpx.Conflict(fallback)
}

func decodeActionPayload(raw any) (ActionPayload, error) {
	if p, ok := raw.(ActionPayload); ok {
		return p, nil
	}
	b, err := json.Marshal(raw)
	if err != nil {
		return ActionPayload{}, errors.New("Docker 动作载荷非法")
	}
	var p ActionPayload
	if err := json.Unmarshal(b, &p); err != nil {
		return ActionPayload{}, errors.New("Docker 动作载荷非法")
	}
	return p, nil
}

func (s *Service) verifyContainer(ctx context.Context, containerID, expectation, fallbackLabel string, successMsg func(string) string) (string, error) {
	ct, err := s.cli.InspectContainer(ctx, containerID)
	if err != nil {
		return "", normalizeDockerError(err)
	}
	if expectation == "removed" {
		if ct == nil {
			label := fallbackLabel
			if label == "" {
				label = containerID
			}
			return "已删除 " + label, nil
		}
		label := ct.Name
		if label == "" {
			label = containerID
		}
		return "", httpx.Internal(fmt.Sprintf("容器 %s 仍然存在，删除未生效", label))
	}
	if ct == nil {
		return "", httpx.Internal(fmt.Sprintf("容器 %s 已不存在，无法确认结果", containerID))
	}
	label := ct.Name
	if label == "" {
		label = containerID
	}
	running := ct.State == "running"
	if expectation == "running" && !running {
		return "", httpx.Internal(fmt.Sprintf("容器 %s 的状态是 %s，未启动成功", label, ct.State))
	}
	if expectation == "stopped" && running {
		return "", httpx.Internal(fmt.Sprintf("容器 %s 仍在运行，停止命令未生效", label))
	}
	if successMsg != nil {
		return successMsg(label), nil
	}
	if expectation == "running" {
		return "已启动 " + label, nil
	}
	return "已停止 " + label, nil
}

func (s *Service) verifyCreated(ctx context.Context, containerID string, fallbackName *string) (ContainerCreated, error) {
	ct, err := s.cli.InspectContainer(ctx, containerID)
	if err != nil {
		return ContainerCreated{}, normalizeDockerError(err)
	}
	fb := containerID
	if fallbackName != nil && *fallbackName != "" {
		fb = *fallbackName
	}
	if ct == nil {
		return ContainerCreated{}, httpx.Internal(fmt.Sprintf("容器 %s 已创建但查不到，请重新读取列表确认", fb))
	}
	name := ct.Name
	if name == "" {
		name = fb
	}
	msg := fmt.Sprintf("容器 %s 已创建，但状态是 %s，请查看日志确认原因", name, ct.State)
	if ct.State == "running" {
		msg = "已创建并启动 " + name
	}
	return ContainerCreated{
		ContainerID: containerID,
		Name:        name,
		Message:     msg,
	}, nil
}

func (s *Service) executeDockerAction(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	p, err := decodeActionPayload(rawPayload)
	if err != nil {
		return tasks.Outcome{}, err
	}
	var zero, one int64 = 0, 1
	report(tasks.Progress{Stage: stageOf(p), Current: &zero, Total: &one})

	force := p.Force != nil && *p.Force

	switch p.Action {
	case "containerStart":
		if err := s.cli.StartContainer(ctx, p.ContainerID); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		msg, err := s.verifyContainer(ctx, p.ContainerID, "running", "", func(l string) string { return "已启动 " + l })
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "containerStop":
		if err := s.cli.StopContainer(ctx, p.ContainerID, force); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		msg, err := s.verifyContainer(ctx, p.ContainerID, "stopped", "", func(l string) string { return "已停止 " + l })
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "containerKill":
		if err := s.cli.KillContainer(ctx, p.ContainerID); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		msg, err := s.verifyContainer(ctx, p.ContainerID, "stopped", "", func(l string) string { return "已终止 " + l })
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "containerRestart":
		if err := s.cli.RestartContainer(ctx, p.ContainerID, force); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		msg, err := s.verifyContainer(ctx, p.ContainerID, "running", "", func(l string) string { return "已重启 " + l })
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "containerRemove":
		before, _ := s.cli.InspectContainer(ctx, p.ContainerID)
		fb := p.ContainerID
		if before != nil && before.Name != "" {
			fb = before.Name
		}
		if err := s.cli.RemoveContainer(ctx, p.ContainerID, force); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		msg, err := s.verifyContainer(ctx, p.ContainerID, "removed", fb, nil)
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "containerCreate":
		if p.Container == nil {
			return tasks.Outcome{}, httpx.BadRequest("缺少容器配置")
		}
		id, err := s.cli.CreateContainer(ctx, *p.Container)
		if err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		created, err := s.verifyCreated(ctx, id, p.Container.Name)
		if err != nil {
			return tasks.Outcome{}, err
		}
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		msg := created.Message
		return tasks.Outcome{Status: tasks.StatusDone, Result: created, Message: &msg}, nil

	case "imagePull":
		tracker := newPullTracker()
		reportPull := func() {
			snap := tracker.snapshot()
			cur := int64(snap.completed)
			tot := int64(snap.layers)
			report(tasks.Progress{
				Stage:   fmt.Sprintf("正在拉取 %s (%d/%d 层)", p.Image, snap.completed, snap.layers),
				Current: &cur,
				Total:   &tot,
			})
		}
		if err := s.cli.PullImage(ctx, p.Image, func(line string) {
			if _, changed := tracker.push(line); changed {
				reportPull()
			}
		}); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		reportPull()
		exists, err := s.cli.ImageExists(ctx, p.Image)
		if err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		if !exists {
			return tasks.Outcome{}, httpx.Internal(fmt.Sprintf("镜像 %s 拉取已结束，但本地查不到该镜像，请重新读取镜像列表确认", p.Image))
		}
		msg := fmt.Sprintf("镜像 %s 拉取完成", p.Image)
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "imageRemove":
		if err := s.cli.RemoveImage(ctx, p.ImageID, force); err != nil {
			var ce *CommandError
			if errors.As(err, &ce) && ce.Kind == ErrConflict {
				return tasks.Outcome{}, httpx.Conflict("该镜像被容器使用中，请先删除相关容器，或显式选择强制删除")
			}
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		exists, err := s.cli.ImageExists(ctx, p.ImageID)
		if err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		if exists {
			return tasks.Outcome{}, httpx.Internal(fmt.Sprintf("镜像 %s 仍然存在，删除未生效", p.ImageID))
		}
		msg := "已删除镜像 " + p.ImageID
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "volumeRemove":
		if err := s.cli.RemoveVolume(ctx, p.Name); err != nil {
			return tasks.Outcome{}, inUseConflict(err, "该卷正被容器使用，请先删除相关容器")
		}
		exists, err := s.cli.VolumeExists(ctx, p.Name)
		if err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		if exists {
			return tasks.Outcome{}, httpx.Internal(fmt.Sprintf("卷 %s 仍然存在，删除未生效", p.Name))
		}
		msg := "已删除卷 " + p.Name
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	case "networkRemove":
		if IsBuiltinNetwork(p.NetworkID) {
			return tasks.Outcome{}, httpx.Conflict("这是 Docker 内置网络，不能删除")
		}
		if err := s.cli.RemoveNetwork(ctx, p.NetworkID); err != nil {
			return tasks.Outcome{}, inUseConflict(err, "该网络仍有容器接入，请先断开")
		}
		exists, err := s.cli.NetworkExists(ctx, p.NetworkID)
		if err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		if exists {
			return tasks.Outcome{}, httpx.Internal(fmt.Sprintf("网络 %s 仍然存在，删除未生效", p.NetworkID))
		}
		msg := "已删除网络 " + p.NetworkID
		report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
		return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil

	default:
		return tasks.Outcome{}, httpx.BadRequest("不支持的 Docker 动作")
	}
}

func (s *Service) verifyColimaRunning(ctx context.Context, expectRunning bool) error {
	status, err := s.cli.GetColimaStatus(ctx)
	if err != nil {
		return normalizeDockerError(err)
	}
	for attempt := 1; attempt < 3 && status.Running != expectRunning; attempt++ {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
		status, err = s.cli.GetColimaStatus(ctx)
		if err != nil {
			return normalizeDockerError(err)
		}
	}
	if status.Running == expectRunning {
		return nil
	}
	if expectRunning {
		return httpx.Internal(fmt.Sprintf("Colima 未能进入运行状态（当前：%s），请重新读取状态确认", status.Status))
	}
	return httpx.Internal(fmt.Sprintf("Colima 未能停止（当前：%s），请重新读取状态确认", status.Status))
}

func (s *Service) executeColimaAction(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var body ColimaActionBody
	if b, ok := rawPayload.(ColimaActionBody); ok {
		body = b
	} else {
		raw, err := json.Marshal(rawPayload)
		if err != nil || json.Unmarshal(raw, &body) != nil {
			return tasks.Outcome{}, httpx.BadRequest("Colima 动作载荷非法")
		}
	}
	var zero, one int64 = 0, 1
	step := func(stage string) {
		report(tasks.Progress{Stage: stage, Current: &zero, Total: &one})
	}

	var msg string
	switch body.Action {
	case "start":
		step("正在启动 Colima 虚拟机")
		if _, err := s.cli.StartColima(ctx); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		step("正在等待 Colima 就绪")
		if err := s.verifyColimaRunning(ctx, true); err != nil {
			return tasks.Outcome{}, err
		}
		msg = "Colima 已启动"
	case "stop":
		step("正在停止 Colima 虚拟机")
		if _, err := s.cli.StopColima(ctx); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		step("正在等待 Colima 停止")
		if err := s.verifyColimaRunning(ctx, false); err != nil {
			return tasks.Outcome{}, err
		}
		msg = "Colima 已停止"
	case "restart":
		step("正在停止 Colima 虚拟机")
		if _, err := s.cli.StopColima(ctx); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		step("正在等待 Colima 停止")
		if err := s.verifyColimaRunning(ctx, false); err != nil {
			return tasks.Outcome{}, err
		}
		step("正在启动 Colima 虚拟机")
		if _, err := s.cli.StartColima(ctx); err != nil {
			return tasks.Outcome{}, normalizeDockerError(err)
		}
		step("正在等待 Colima 就绪")
		if err := s.verifyColimaRunning(ctx, true); err != nil {
			return tasks.Outcome{}, err
		}
		msg = "Colima 已重启"
	default:
		return tasks.Outcome{}, httpx.BadRequest("不支持的 Colima 动作")
	}

	report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
	return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil
}
