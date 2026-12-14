package docker

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"hostdeck/server/internal/httpx"
)

const (
	TaskKindDockerAction = "docker_action"
	TaskKindColimaAction = "docker_colima_action"
	TaskRequestIDHeader  = "X-Task-Request-Id"
)

var (
	reContainerID    = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)
	reSafeIdentifier = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
	reImageReference = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/:@-]*$`)
	reEnvName        = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	reTaskRequestID  = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
)

func validateTaskRequestID(r *http.Request) (string, error) {
	id := strings.TrimSpace(r.Header.Get(TaskRequestIDHeader))
	if !reTaskRequestID.MatchString(id) {
		return "", httpx.BadRequest("请求标识不合法：需要 16-64 位字母、数字、下划线或连字符")
	}
	return id, nil
}

type PortMapping struct {
	HostIP        string `json:"hostIp"`
	HostPort      *int   `json:"hostPort"`
	ContainerPort int    `json:"containerPort"`
	Protocol      string `json:"protocol"`
}

type Mount struct {
	Type        string `json:"type"`
	Source      string `json:"source"`
	Destination string `json:"destination"`
	ReadOnly    bool   `json:"readOnly"`
}

type Container struct {
	ID        string        `json:"id"`
	Name      string        `json:"name"`
	Image     string        `json:"image"`
	Command   string        `json:"command"`
	State     string        `json:"state"`
	Status    string        `json:"status"`
	CreatedAt int64         `json:"createdAt"`
	StartedAt *int64        `json:"startedAt"`
	Ports     []PortMapping `json:"ports"`
	Mounts    []Mount       `json:"mounts"`
}

type SkippedContainer struct {
	ID     string `json:"id"`
	Reason string `json:"reason"`
}

type ContainersResponse struct {
	Containers []Container        `json:"containers"`
	Skipped    []SkippedContainer `json:"skipped"`
}

type ContainerCreated struct {
	ContainerID string `json:"containerId"`
	Name        string `json:"name"`
	Message     string `json:"message"`
}

type ColimaStatus struct {
	Installed   bool    `json:"installed"`
	Running     bool    `json:"running"`
	Status      string  `json:"status"`
	Runtime     *string `json:"runtime"`
	Arch        *string `json:"arch"`
	CPUs        *int    `json:"cpus"`
	MemoryBytes *int64  `json:"memoryBytes"`
	DiskBytes   *int64  `json:"diskBytes"`
	CheckedAt   int64   `json:"checkedAt"`
}

type OverviewContainers struct {
	Total   int `json:"total"`
	Running int `json:"running"`
	Paused  int `json:"paused"`
	Stopped int `json:"stopped"`
}

type OverviewImages struct {
	Total     int   `json:"total"`
	SizeBytes int64 `json:"sizeBytes"`
}

type OverviewCount struct {
	Total int `json:"total"`
}

type Overview struct {
	Available  bool               `json:"available"`
	Version    *string            `json:"version"`
	Colima     ColimaStatus       `json:"colima"`
	Containers OverviewContainers `json:"containers"`
	Images     OverviewImages     `json:"images"`
	Volumes    OverviewCount      `json:"volumes"`
	Networks   OverviewCount      `json:"networks"`
	CheckedAt  int64              `json:"checkedAt"`
}

type Image struct {
	ID         string `json:"id"`
	Repository string `json:"repository"`
	Tag        string `json:"tag"`
	SizeBytes  int64  `json:"sizeBytes"`
	CreatedAt  int64  `json:"createdAt"`
	Containers int    `json:"containers"`
}

type ImagesResponse struct {
	Images []Image `json:"images"`
}

type Volume struct {
	Name       string `json:"name"`
	Driver     string `json:"driver"`
	Mountpoint string `json:"mountpoint"`
	CreatedAt  *int64 `json:"createdAt"`
	SizeBytes  *int64 `json:"sizeBytes"`
	InUse      bool   `json:"inUse"`
}

type VolumesResponse struct {
	Volumes []Volume `json:"volumes"`
}

type Network struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Driver     string `json:"driver"`
	Scope      string `json:"scope"`
	Internal   bool   `json:"internal"`
	Containers int    `json:"containers"`
	Builtin    bool   `json:"builtin"`
}

type NetworksResponse struct {
	Networks []Network `json:"networks"`
}

type ContainerLogsResponse struct {
	ContainerID string   `json:"containerId"`
	Lines       []string `json:"lines"`
	Truncated   bool     `json:"truncated"`
	FetchedAt   int64    `json:"fetchedAt"`
}

type CreatePortInput struct {
	HostPort      int    `json:"hostPort"`
	ContainerPort int    `json:"containerPort"`
	Protocol      string `json:"protocol"`
}

type CreateEnvInput struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type CreateVolumeInput struct {
	Source      string `json:"source"`
	Destination string `json:"destination"`
}

type ContainerCreateBody struct {
	Image         string              `json:"image"`
	Name          *string             `json:"name,omitempty"`
	Command       []string            `json:"command,omitempty"`
	Ports         []CreatePortInput   `json:"ports,omitempty"`
	Env           []CreateEnvInput    `json:"env,omitempty"`
	Volumes       []CreateVolumeInput `json:"volumes,omitempty"`
	RestartPolicy *string             `json:"restartPolicy,omitempty"`
}

func (b *ContainerCreateBody) Validate() error {
	if len(b.Image) == 0 || len(b.Image) > 255 || !reImageReference.MatchString(b.Image) {
		return httpx.BadRequest("镜像引用包含非法字符")
	}
	if b.Name != nil {
		if len(*b.Name) == 0 || len(*b.Name) > 255 || !reSafeIdentifier.MatchString(*b.Name) {
			return httpx.BadRequest("容器名包含非法字符")
		}
	}
	if len(b.Command) > 64 {
		return httpx.BadRequest("启动命令参数过多")
	}
	for _, c := range b.Command {
		if len(c) == 0 || len(c) > 1024 {
			return httpx.BadRequest("启动命令参数不合法")
		}
	}
	if len(b.Ports) > 32 {
		return httpx.BadRequest("端口映射过多")
	}
	for _, p := range b.Ports {
		if p.HostPort < 1 || p.HostPort > 65535 || p.ContainerPort < 1 || p.ContainerPort > 65535 {
			return httpx.BadRequest("端口范围必须为 1-65535")
		}
		if p.Protocol != "tcp" && p.Protocol != "udp" {
			return httpx.BadRequest("端口协议只支持 tcp 或 udp")
		}
	}
	if len(b.Env) > 64 {
		return httpx.BadRequest("环境变量过多")
	}
	for _, e := range b.Env {
		if len(e.Name) == 0 || len(e.Name) > 255 {
			return httpx.BadRequest("环境变量名不合法")
		}
	}
	if len(b.Volumes) > 32 {
		return httpx.BadRequest("挂载卷过多")
	}
	for _, v := range b.Volumes {
		if len(v.Source) == 0 || len(v.Source) > 1024 || len(v.Destination) == 0 || len(v.Destination) > 1024 {
			return httpx.BadRequest("挂载路径不合法")
		}
	}
	if b.RestartPolicy != nil {
		switch *b.RestartPolicy {
		case "no", "always", "unless-stopped", "on-failure":
		default:
			return httpx.BadRequest(fmt.Sprintf("不支持的重启策略：%s", *b.RestartPolicy))
		}
	}
	return nil
}

type ContainerActionBody struct {
	ContainerID string `json:"containerId"`
	Action      string `json:"action"`
	Force       *bool  `json:"force,omitempty"`
}

type ContainerDeleteBody struct {
	ContainerID string `json:"containerId"`
	Force       *bool  `json:"force,omitempty"`
}

type ImagePullBody struct {
	Image string `json:"image"`
}

type ImageDeleteBody struct {
	ImageID string `json:"imageId"`
	Force   *bool  `json:"force,omitempty"`
}

type VolumeDeleteBody struct {
	Name string `json:"name"`
}

type NetworkDeleteBody struct {
	NetworkID string `json:"networkId"`
}

type ColimaActionBody struct {
	Action string `json:"action"`
}
