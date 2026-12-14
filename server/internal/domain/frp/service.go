package frp

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
	"hostdeck/server/internal/tasks"
)

const (
	TaskKindSaveConfig    = "frp_config_save"
	TaskKindServiceAction = "frp_service_action"
	TaskRequestIDHeader   = "X-Task-Request-Id"
	defaultLaunchdLabel   = "com.pengli.frpc-xianyu"
	probeTimeout          = 3 * time.Second
)

var (
	reTaskRequestID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)
	reActiveState   = regexp.MustCompile(`(?m)^ActiveState=active$`)
	reMainPID       = regexp.MustCompile(`(?m)^MainPID=(\d+)$`)
)

type Service struct {
	cfg    *config.Config
	runner *tasks.Runner
}

func New(cfg *config.Config, runner *tasks.Runner) *Service {
	s := &Service{cfg: cfg, runner: runner}
	if runner != nil {
		runner.Register(TaskKindSaveConfig, s.executeSaveConfig)
		runner.Register(TaskKindServiceAction, s.executeServiceAction)
	}
	return s
}

func (s *Service) Close() error { return nil }

type effectiveSettings struct {
	serviceName string
	binaryPath  string
	configPath  string
}

func (s *Service) resolveSettings() effectiveSettings {
	var override struct {
		Frp struct {
			ServiceName string `json:"serviceName"`
			BinaryPath  string `json:"binaryPath"`
			ConfigPath  string `json:"configPath"`
		} `json:"frp"`
	}
	if s.cfg != nil && s.cfg.SettingsDatabaseFile != "" {
		if conn, err := db.OpenReadOnly(s.cfg.SettingsDatabaseFile); err == nil {
			var raw sql.NullString
			if err := conn.QueryRow("SELECT config_json FROM server_feature_config WHERE id = 'local'").Scan(&raw); err == nil && raw.Valid {
				_ = json.Unmarshal([]byte(raw.String), &override)
			}
			_ = conn.Close()
		}
	}

	serviceName := strings.TrimSpace(override.Frp.ServiceName)
	if serviceName == "" {
		if runtime.GOOS == "darwin" {
			serviceName = defaultLaunchdLabel
		} else {
			serviceName = "frpc"
		}
	}

	binaryPath := strings.TrimSpace(override.Frp.BinaryPath)
	if binaryPath == "" {
		binaryPath = cli.FindBin("frpc", "/opt/homebrew/bin/frpc", "/usr/local/bin/frpc", "/usr/bin/frpc")
	}

	configPath := strings.TrimSpace(override.Frp.ConfigPath)
	if configPath == "" {
		home, _ := os.UserHomeDir()
		if _, err := os.Stat("/etc/frp/frpc.toml"); err == nil {
			configPath = "/etc/frp/frpc.toml"
		} else if p := filepath.Join(home, ".config", "frp", "frpc.toml"); fileExists(p) {
			configPath = p
		}
	}

	return effectiveSettings{
		serviceName: serviceName,
		binaryPath:  binaryPath,
		configPath:  configPath,
	}
}

func fileExists(p string) bool {
	if p == "" {
		return false
	}
	_, err := os.Stat(p)
	return err == nil
}

func plistPathFor(serviceName string) string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Library", "LaunchAgents", serviceName+".plist")
}

type frpcProgram struct {
	binaryPath  string
	configPath  string
	serviceName string
}

func (s *Service) readProgram(ctx context.Context) (frpcProgram, error) {
	settings := s.resolveSettings()
	if settings.configPath != "" && fileExists(settings.configPath) {
		bin := settings.binaryPath
		if bin == "" {
			bin = "frpc"
		}
		return frpcProgram{
			binaryPath:  bin,
			configPath:  settings.configPath,
			serviceName: settings.serviceName,
		}, nil
	}
	plistPath := plistPathFor(settings.serviceName)
	if runtime.GOOS != "darwin" || !fileExists(plistPath) {
		if runtime.GOOS == "darwin" {
			return frpcProgram{}, fmt.Errorf("找不到 launchd 配置：%s", plistPath)
		}
		return frpcProgram{}, errors.New("未配置 frpc 配置文件路径（请在主机设置中填写 frpc.toml 路径）")
	}

	res, err := cli.Run(ctx, 10*time.Second, "/usr/bin/plutil", "-convert", "json", "-o", "-", plistPath)
	if err != nil {
		return frpcProgram{}, err
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(res.Stdout), &parsed); err != nil {
		return frpcProgram{}, err
	}
	rawArgs, _ := parsed["ProgramArguments"].([]any)
	args := make([]string, 0, len(rawArgs))
	for _, a := range rawArgs {
		if str, ok := a.(string); ok {
			args = append(args, str)
		}
	}
	bin := ""
	if len(args) > 0 {
		bin = args[0]
	}
	cfgPath := ""
	for i, a := range args {
		if a == "-c" && i+1 < len(args) {
			cfgPath = args[i+1]
			break
		}
	}
	if bin == "" || cfgPath == "" {
		return frpcProgram{}, fmt.Errorf("%s 缺少 frpc 可执行文件或 -c 配置路径", plistPath)
	}
	return frpcProgram{
		binaryPath:  bin,
		configPath:  cfgPath,
		serviceName: settings.serviceName,
	}, nil
}

type frpcRuntime struct {
	state     string
	pid       *int
	startedAt *int64
}

func readStartedAt(ctx context.Context, pid int) *int64 {
	psBin := "/bin/ps"
	if !fileExists(psBin) {
		psBin = "/usr/bin/ps"
	}
	res, err := cli.Run(ctx, 5*time.Second, psBin, "-o", "lstart=", "-p", strconv.Itoa(pid))
	if err != nil {
		return nil
	}
	trimmed := strings.TrimSpace(res.Stdout)
	for _, layout := range []string{time.ANSIC, "Mon Jan _2 15:04:05 2006"} {
		if t, err := time.ParseInLocation(layout, trimmed, time.Local); err == nil {
			sec := t.Unix()
			return &sec
		}
	}
	return nil
}

func (s *Service) readRuntime(ctx context.Context, serviceName string) frpcRuntime {
	if serviceName == "" {
		serviceName = s.resolveSettings().serviceName
	}
	if runtime.GOOS == "linux" {
		res, err := cli.Run(ctx, 5*time.Second, "systemctl", "show", serviceName, "--property=ActiveState,MainPID")
		if err != nil {
			return frpcRuntime{state: "stopped"}
		}
		state := "stopped"
		if reActiveState.MatchString(res.Stdout) {
			state = "running"
		}
		var pid *int
		var startedAt *int64
		if m := reMainPID.FindStringSubmatch(res.Stdout); len(m) == 2 {
			if v, err := strconv.Atoi(m[1]); err == nil && v > 0 {
				pid = &v
				startedAt = readStartedAt(ctx, v)
			}
		}
		return frpcRuntime{state: state, pid: pid, startedAt: startedAt}
	}

	rt := cli.ReadLaunchdRuntime(ctx, "user", serviceName)
	state := "stopped"
	if rt.Running {
		state = "running"
	}
	var startedAt *int64
	if rt.PID != nil {
		startedAt = readStartedAt(ctx, *rt.PID)
	}
	return frpcRuntime{state: state, pid: rt.PID, startedAt: startedAt}
}

func (s *Service) ReadConfig(ctx context.Context) (ConfigResponse, error) {
	prog, err := s.readProgram(ctx)
	if err != nil {
		return ConfigResponse{}, err
	}
	rawBytes, err := os.ReadFile(prog.configPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ConfigResponse{}, fmt.Errorf("找不到 frpc 配置文件：%s", prog.configPath)
		}
		return ConfigResponse{}, err
	}
	rt := s.readRuntime(ctx, prog.serviceName)
	persisted, err := parseFrpcConfig(string(rawBytes))
	if err != nil {
		return ConfigResponse{}, fmt.Errorf("解析 frpc 配置文件失败（%s）：%w", prog.configPath, err)
	}
	return ConfigResponse{
		Server: Server{
			ServerAddr:   persisted.Server.ServerAddr,
			ServerPort:   persisted.Server.ServerPort,
			AuthMethod:   persisted.Server.AuthMethod,
			AuthToken:    persisted.Server.AuthToken,
			ConfigPath:   prog.configPath,
			BinaryPath:   prog.binaryPath,
			LaunchdLabel: prog.serviceName,
			State:        rt.state,
			PID:          rt.pid,
			StartedAt:    rt.startedAt,
		},
		Proxies:        persisted.Proxies,
		SavedSignature: configSignature(persisted),
	}, nil
}

func (s *Service) SaveConfig(ctx context.Context, input ConfigInput) (string, error) {
	prog, err := s.readProgram(ctx)
	if err != nil {
		return "", err
	}
	origBytes, err := os.ReadFile(prog.configPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", fmt.Errorf("找不到 frpc 配置文件：%s", prog.configPath)
		}
		return "", err
	}
	serialized, err := serializeFrpcToml(input, string(origBytes))
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(prog.configPath, []byte(serialized), 0o644); err != nil {
		return "", err
	}
	return fmt.Sprintf("已写入 %s（%d 条隧道）", prog.configPath, len(input.Proxies)), nil
}

func (s *Service) ProbeProxy(body ProbeBody) ProbeResponse {
	address := net.JoinHostPort(body.ServerAddr, strconv.Itoa(body.RemotePort))
	startedAt := time.Now()
	conn, err := net.DialTimeout("tcp", address, probeTimeout)
	if err != nil {
		msg := fmt.Sprintf("%s %s", address, err.Error())
		var netErr net.Error
		if errors.As(err, &netErr) && netErr.Timeout() {
			msg = fmt.Sprintf("%s 连接超时（%d 秒）", address, int(probeTimeout.Seconds()))
		}
		return ProbeResponse{
			Reachable: false,
			LatencyMs: 0,
			Message:   msg,
			CheckedAt: time.Now().Unix(),
		}
	}
	_ = conn.Close()
	return ProbeResponse{
		Reachable: true,
		LatencyMs: time.Since(startedAt).Milliseconds(),
		Message:   address + " 可连接",
		CheckedAt: time.Now().Unix(),
	}
}

func (s *Service) ControlService(ctx context.Context, action string) (string, error) {
	label := s.resolveSettings().serviceName
	if runtime.GOOS == "linux" {
		if _, err := cli.Run(ctx, 15*time.Second, "systemctl", "--user", action, label); err != nil {
			return "", err
		}
		switch action {
		case "start":
			return fmt.Sprintf("已启动 FRP 服务（%s）", label), nil
		case "stop":
			return fmt.Sprintf("已停止 FRP 服务（%s）", label), nil
		default:
			return fmt.Sprintf("已重启 FRP 服务（%s）", label), nil
		}
	}

	plistPath := plistPathFor(label)
	if !fileExists(plistPath) {
		return "", httpx.NotFound("找不到服务 plist 文件：" + plistPath)
	}
	target := cli.LaunchdTarget("user")
	serviceTarget := target + "/" + label
	rt := cli.ReadLaunchdRuntime(ctx, "user", label)

	switch action {
	case "start":
		if !rt.Loaded {
			if _, err := cli.RunLaunchctl(ctx, "bootstrap", target, plistPath); err != nil {
				return "", err
			}
		}
		if _, err := cli.RunLaunchctl(ctx, "enable", serviceTarget); err != nil {
			return "", err
		}
		if _, err := cli.RunLaunchctl(ctx, "kickstart", serviceTarget); err != nil {
			return "", err
		}
		return fmt.Sprintf("已启动 FRP 服务（%s）", label), nil

	case "stop":
		if !rt.Loaded {
			return fmt.Sprintf("FRP 服务当前未运行（%s）", label), nil
		}
		if _, err := cli.RunLaunchctl(ctx, "bootout", target, plistPath); err != nil {
			return "", err
		}
		return fmt.Sprintf("已停止 FRP 服务（%s）", label), nil

	case "restart":
		if !rt.Loaded {
			if _, err := cli.RunLaunchctl(ctx, "bootstrap", target, plistPath); err != nil {
				return "", err
			}
			if _, err := cli.RunLaunchctl(ctx, "enable", serviceTarget); err != nil {
				return "", err
			}
			if _, err := cli.RunLaunchctl(ctx, "kickstart", serviceTarget); err != nil {
				return "", err
			}
		} else {
			if _, err := cli.RunLaunchctl(ctx, "kickstart", "-k", serviceTarget); err != nil {
				return "", err
			}
		}
		return fmt.Sprintf("已重启 FRP 服务（%s）", label), nil

	default:
		return "", httpx.BadRequest("不支持的 FRP 服务动作")
	}
}

func (s *Service) executeSaveConfig(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var input ConfigInput
	if v, ok := rawPayload.(ConfigInput); ok {
		input = v
	} else {
		b, err := json.Marshal(rawPayload)
		if err != nil || json.Unmarshal(b, &input) != nil {
			return tasks.Outcome{}, httpx.BadRequest("FRP 配置载荷非法")
		}
	}
	var zero, one int64 = 0, 1
	report(tasks.Progress{Stage: "写入配置", Current: &zero, Total: &one})
	msg, err := s.SaveConfig(ctx, input)
	if err != nil {
		return tasks.Outcome{}, err
	}
	report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
	return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil
}

func (s *Service) executeServiceAction(ctx context.Context, rawPayload any, report func(tasks.Progress)) (tasks.Outcome, error) {
	var body ServiceActionBody
	if v, ok := rawPayload.(ServiceActionBody); ok {
		body = v
	} else {
		b, err := json.Marshal(rawPayload)
		if err != nil || json.Unmarshal(b, &body) != nil {
			return tasks.Outcome{}, httpx.BadRequest("FRP 服务动作载荷非法")
		}
	}
	stage := "正在重启 FRP 服务"
	if body.Action == "start" {
		stage = "正在启动 FRP 服务"
	} else if body.Action == "stop" {
		stage = "正在停止 FRP 服务"
	}
	var zero, one int64 = 0, 1
	report(tasks.Progress{Stage: stage, Current: &zero, Total: &one})
	msg, err := s.ControlService(ctx, body.Action)
	if err != nil {
		return tasks.Outcome{}, err
	}
	report(tasks.Progress{Stage: "完成", Current: &one, Total: &one})
	return tasks.Outcome{Status: tasks.StatusDone, Result: httpx.ActionResponse{Message: msg}, Message: &msg}, nil
}

func validateTaskRequestID(r *http.Request) (string, error) {
	id := strings.TrimSpace(r.Header.Get(TaskRequestIDHeader))
	if !reTaskRequestID.MatchString(id) {
		return "", httpx.BadRequest("请求标识不合法：需要 16-64 位字母、数字、下划线或连字符")
	}
	return id, nil
}

func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/frp/config", func(w http.ResponseWriter, r *http.Request) {
		cfg, err := s.ReadConfig(r.Context())
		if err != nil {
			httpx.WriteCommonError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, cfg)
	})

	mux.HandleFunc("PUT /api/frp/config", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ConfigInput
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		for _, p := range body.Proxies {
			if !isValidProxyType(p.Type) {
				httpx.WriteError(w, httpx.BadRequest("不支持的隧道类型："+p.Type))
				return
			}
		}
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:      TaskKindSaveConfig,
			Target:    "frp:config",
			Payload:   body,
			RequestID: reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})

	mux.HandleFunc("POST /api/frp/probe", func(w http.ResponseWriter, r *http.Request) {
		var body ProbeBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if strings.TrimSpace(body.ServerAddr) == "" || body.RemotePort < 1 || body.RemotePort > 65535 {
			httpx.WriteError(w, httpx.BadRequest("serverAddr 不能为空且 remotePort 必须为 1-65535"))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, s.ProbeProxy(body))
	})

	mux.HandleFunc("POST /api/frp/service", func(w http.ResponseWriter, r *http.Request) {
		reqID, err := validateTaskRequestID(r)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		var body ServiceActionBody
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if body.Action != "start" && body.Action != "stop" && body.Action != "restart" {
			httpx.WriteError(w, httpx.BadRequest("不支持的 FRP 服务动作"))
			return
		}
		target := "service:user/" + s.resolveSettings().serviceName
		res := s.runner.Submit(tasks.SubmitRequest{
			Kind:       TaskKindServiceAction,
			Target:     target,
			LockTarget: target,
			Payload:    body,
			RequestID:  reqID,
		})
		tasks.RespondOutcome(w, res, http.StatusOK, nil)
	})
}
