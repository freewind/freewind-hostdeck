package docker

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

type Service struct {
	cli    *CLI
	runner *tasks.Runner
}

func New(runner *tasks.Runner) *Service {
	s := &Service{
		cli:    NewCLI(),
		runner: runner,
	}
	if runner != nil {
		runner.Register(TaskKindDockerAction, s.executeDockerAction)
		runner.Register(TaskKindColimaAction, s.executeColimaAction)
	}
	return s
}

func (s *Service) Close() error { return nil }

func unavailableColima(err error, checkedAt int64) ColimaStatus {
	var ce *CommandError
	notInstalled := errors.As(err, &ce) && ce.Kind == ErrNotInstalled
	status := "colima 状态未知"
	if notInstalled {
		status = "未安装 colima"
	}
	return ColimaStatus{
		Installed: !notInstalled,
		Running:   false,
		Status:    status,
		CheckedAt: checkedAt,
	}
}

func (s *Service) GetColimaStatus(ctx context.Context) (ColimaStatus, error) {
	if runtime.GOOS == "linux" {
		rt := "docker"
		return ColimaStatus{
			Installed: false,
			Running:   false,
			Status:    "Linux 原生 Docker（无需 Colima）",
			Runtime:   &rt,
			CheckedAt: time.Now().UnixMilli(),
		}, nil
	}
	v, err := s.cli.cachedLoad("docker:colima-status", ttlColima, func() (any, error) {
		return s.cli.GetColimaStatus(ctx)
	})
	if err != nil {
		return ColimaStatus{}, err
	}
	return v.(ColimaStatus), nil
}

func (s *Service) GetOverview(ctx context.Context) Overview {
	checkedAt := time.Now().UnixMilli()
	colima, err := s.GetColimaStatus(ctx)
	if err != nil {
		colima = unavailableColima(err, checkedAt)
	}

	var (
		info       DockerInfo
		containers []Container
		images     []Image
		volumes    []Volume
		networks   []Network
		diskUsage  map[string]int64
		infoErr    error
		ctErr      error
		imgErr     error
		volErr     error
		netErr     error
		wg         sync.WaitGroup
	)
	wg.Add(6)
	go func() { defer wg.Done(); info, infoErr = s.cli.GetInfo(ctx) }()
	go func() { defer wg.Done(); containers, ctErr = s.cli.ListContainers(ctx) }()
	go func() { defer wg.Done(); images, imgErr = s.cli.ListImages(ctx) }()
	go func() { defer wg.Done(); volumes, volErr = s.cli.ListVolumes(ctx) }()
	go func() { defer wg.Done(); networks, netErr = s.cli.ListNetworks(ctx) }()
	go func() { defer wg.Done(); diskUsage, _ = s.cli.GetDiskUsage(ctx) }()
	wg.Wait()

	if infoErr != nil || ctErr != nil || imgErr != nil || volErr != nil || netErr != nil {
		return Overview{
			Available: false,
			Version:   nil,
			Colima:    colima,
			CheckedAt: checkedAt,
		}
	}

	running, paused := 0, 0
	for _, ct := range containers {
		switch ct.State {
		case "running":
			running++
		case "paused":
			paused++
		}
	}
	stopped := len(containers) - running - paused
	if stopped < 0 {
		stopped = 0
	}

	var imgSize int64
	if sz, ok := diskUsage["Images"]; ok {
		imgSize = sz
	} else {
		for _, img := range images {
			imgSize += img.SizeBytes
		}
	}

	var version *string
	if info.ServerVersion != "" {
		v := info.ServerVersion
		version = &v
	}

	return Overview{
		Available: true,
		Version:   version,
		Colima:    colima,
		Containers: OverviewContainers{
			Total:   len(containers),
			Running: running,
			Paused:  paused,
			Stopped: stopped,
		},
		Images: OverviewImages{
			Total:     len(images),
			SizeBytes: imgSize,
		},
		Volumes:   OverviewCount{Total: len(volumes)},
		Networks:  OverviewCount{Total: len(networks)},
		CheckedAt: checkedAt,
	}
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/docker/overview", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, s.GetOverview(r.Context()))
	})

	mux.HandleFunc("GET /api/docker/containers", func(w http.ResponseWriter, r *http.Request) {
		containers, err := s.cli.ListContainers(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		if containers == nil {
			containers = make([]Container, 0)
		}
		httpx.WriteJSON(w, http.StatusOK, ContainersResponse{
			Containers: containers,
			Skipped:    make([]SkippedContainer, 0),
		})
	})

	mux.HandleFunc("GET /api/docker/containers/logs", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		cid := strings.TrimSpace(q.Get("containerId"))
		if len(cid) == 0 || len(cid) > 128 || !reContainerID.MatchString(cid) {
			httpx.WriteError(w, httpx.BadRequest("容器标识包含非法字符"))
			return
		}
		tail := 200
		if rawTail := strings.TrimSpace(q.Get("tail")); rawTail != "" {
			v, err := strconv.Atoi(rawTail)
			if err != nil || v < 1 || v > 2000 {
				httpx.WriteError(w, httpx.BadRequest("tail 必须为 1-2000 的整数"))
				return
			}
			tail = v
		}
		var since *int64
		if rawSince := strings.TrimSpace(q.Get("since")); rawSince != "" {
			v, err := strconv.ParseInt(rawSince, 10, 64)
			if err != nil || v < 0 {
				httpx.WriteError(w, httpx.BadRequest("since 必须为非负整数"))
				return
			}
			since = &v
		}
		res, err := s.cli.GetContainerLogs(r.Context(), cid, tail, since)
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, res)
	})

	mux.HandleFunc("GET /api/docker/images", func(w http.ResponseWriter, r *http.Request) {
		images, err := s.cli.ListImages(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		if images == nil {
			images = make([]Image, 0)
		}
		httpx.WriteJSON(w, http.StatusOK, ImagesResponse{Images: images})
	})

	mux.HandleFunc("GET /api/docker/volumes", func(w http.ResponseWriter, r *http.Request) {
		volumes, err := s.cli.ListVolumes(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		if volumes == nil {
			volumes = make([]Volume, 0)
		}
		httpx.WriteJSON(w, http.StatusOK, VolumesResponse{Volumes: volumes})
	})

	mux.HandleFunc("GET /api/docker/networks", func(w http.ResponseWriter, r *http.Request) {
		networks, err := s.cli.ListNetworks(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		if networks == nil {
			networks = make([]Network, 0)
		}
		httpx.WriteJSON(w, http.StatusOK, NetworksResponse{Networks: networks})
	})

	mux.HandleFunc("GET /api/docker/colima", func(w http.ResponseWriter, r *http.Request) {
		status, err := s.GetColimaStatus(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, normalizeDockerError(err))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, status)
	})

	mux.HandleFunc("POST /api/docker/containers", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ContainerCreateBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if err := body.Validate(); err != nil {
			httpx.WriteError(w, err)
			return
		}
		s.cli.MarkWritePending()
		exists, err := s.cli.ImageExists(r.Context(), body.Image)
		if err != nil {
			httpx.WriteError(w, normalizeDockerError(err))
			return
		}
		if !exists {
			httpx.WriteJSON(w, http.StatusConflict, map[string]any{
				"message":         "本地没有该镜像，请先在镜像页拉取",
				"executionStatus": "not_started",
			})
			return
		}
		if body.Name != nil {
			ct, err := s.cli.InspectContainer(r.Context(), *body.Name)
			if err != nil {
				httpx.WriteError(w, normalizeDockerError(err))
				return
			}
			if ct != nil {
				httpx.WriteJSON(w, http.StatusConflict, map[string]any{
					"message":         fmt.Sprintf("容器名 %s 已被占用，请换一个名字", *body.Name),
					"executionStatus": "not_started",
				})
				return
			}
		}
		payload := ActionPayload{Action: "containerCreate", Container: &body}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusCreated, nil)
	})

	mux.HandleFunc("POST /api/docker/containers/action", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ContainerActionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.ContainerID) == 0 || len(body.ContainerID) > 128 || !reContainerID.MatchString(body.ContainerID) {
			httpx.WriteError(w, httpx.BadRequest("容器标识包含非法字符"))
			return
		}
		var actionName string
		switch body.Action {
		case "start":
			actionName = "containerStart"
		case "stop":
			actionName = "containerStop"
		case "restart":
			actionName = "containerRestart"
		case "kill":
			actionName = "containerKill"
		default:
			httpx.WriteError(w, httpx.BadRequest("不支持的容器动作"))
			return
		}
		s.cli.MarkWritePending()
		ct, err := s.cli.InspectContainer(r.Context(), body.ContainerID)
		if err != nil {
			httpx.WriteError(w, normalizeDockerError(err))
			return
		}
		if ct == nil {
			httpx.WriteError(w, httpx.NotFound("容器不存在，请重新读取列表"))
			return
		}
		payload := ActionPayload{Action: actionName, ContainerID: body.ContainerID}
		if actionName == "containerStop" || actionName == "containerRestart" {
			payload.Force = body.Force
		}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("DELETE /api/docker/container", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ContainerDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.ContainerID) == 0 || len(body.ContainerID) > 128 || !reContainerID.MatchString(body.ContainerID) {
			httpx.WriteError(w, httpx.BadRequest("容器标识包含非法字符"))
			return
		}
		s.cli.MarkWritePending()
		ct, err := s.cli.InspectContainer(r.Context(), body.ContainerID)
		if err != nil {
			httpx.WriteError(w, normalizeDockerError(err))
			return
		}
		if ct == nil {
			httpx.WriteError(w, httpx.NotFound("容器不存在，请重新读取列表"))
			return
		}
		force := body.Force != nil && *body.Force
		if ct.State == "running" && !force {
			httpx.WriteJSON(w, http.StatusConflict, map[string]any{
				"message":         "容器正在运行，请先停止容器，或显式选择强制删除",
				"executionStatus": "not_started",
			})
			return
		}
		payload := ActionPayload{Action: "containerRemove", ContainerID: body.ContainerID, Force: body.Force}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("POST /api/docker/images/pull", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ImagePullBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Image) == 0 || len(body.Image) > 255 || !reImageReference.MatchString(body.Image) {
			httpx.WriteError(w, httpx.BadRequest("镜像引用包含非法字符"))
			return
		}
		s.cli.MarkWritePending()
		payload := ActionPayload{Action: "imagePull", Image: body.Image}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("DELETE /api/docker/image", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ImageDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.ImageID) == 0 || len(body.ImageID) > 255 || !reImageReference.MatchString(body.ImageID) {
			httpx.WriteError(w, httpx.BadRequest("镜像引用包含非法字符"))
			return
		}
		s.cli.MarkWritePending()
		payload := ActionPayload{Action: "imageRemove", ImageID: body.ImageID, Force: body.Force}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("DELETE /api/docker/volume", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body VolumeDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.Name) == 0 || len(body.Name) > 255 || !reSafeIdentifier.MatchString(body.Name) {
			httpx.WriteError(w, httpx.BadRequest("标识包含非法字符"))
			return
		}
		s.cli.MarkWritePending()
		payload := ActionPayload{Action: "volumeRemove", Name: body.Name}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("DELETE /api/docker/network", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body NetworkDeleteBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if len(body.NetworkID) == 0 || len(body.NetworkID) > 128 || !reSafeIdentifier.MatchString(body.NetworkID) {
			httpx.WriteError(w, httpx.BadRequest("标识包含非法字符"))
			return
		}
		s.cli.MarkWritePending()
		payload := ActionPayload{Action: "networkRemove", NetworkID: body.NetworkID}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindDockerAction,
			Target:    actionTargetOf(payload),
			Payload:   payload,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("POST /api/docker/colima/action", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ColimaActionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Action != "start" && body.Action != "stop" && body.Action != "restart" {
			httpx.WriteError(w, httpx.BadRequest("不支持的 Colima 动作"))
			return
		}
		s.cli.MarkWritePending()
		status, err := s.GetColimaStatus(r.Context())
		if err != nil {
			httpx.WriteError(w, normalizeDockerError(err))
			return
		}
		if body.Action == "start" && status.Running {
			httpx.WriteJSON(w, http.StatusConflict, map[string]any{
				"message":         "Colima 已在运行",
				"executionStatus": "not_started",
			})
			return
		}
		if body.Action != "start" && !status.Running {
			httpx.WriteJSON(w, http.StatusConflict, map[string]any{
				"message":         "Colima 未在运行",
				"executionStatus": "not_started",
			})
			return
		}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindColimaAction,
			Target:    "docker:colima",
			Payload:   body,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})
}
