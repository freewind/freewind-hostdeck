package mcpservers

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/httpx"
)

type Service struct {
	store   *Store
	runtime *Runtime
}

func NewService(cfg *config.Config) (*Service, error) {
	store, err := NewStore(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	return &Service{
		store:   store,
		runtime: NewRuntime(),
	}, nil
}

func (s *Service) Close() error {
	if s == nil {
		return nil
	}
	if s.runtime != nil {
		s.runtime.Shutdown()
	}
	if s.store != nil {
		return s.store.Close()
	}
	return nil
}

func sanitizeInput(raw ServerInputRaw) (ServerInput, error) {
	enabled := true
	if raw.Enabled != nil {
		enabled = *raw.Enabled
	}
	if raw.Transport != "stdio" && raw.Transport != "http" {
		return ServerInput{}, httpx.BadRequest("不支持的传输方式：" + raw.Transport)
	}
	if raw.TimeoutSeconds != nil && (*raw.TimeoutSeconds < MinTimeoutSeconds || *raw.TimeoutSeconds > MaxTimeoutSeconds) {
		return ServerInput{}, httpx.BadRequest("超时时间必须在 1 到 3600 秒之间。")
	}

	name := strings.TrimSpace(raw.Name)
	description := strings.TrimSpace(raw.Description)
	command := strings.TrimSpace(raw.Command)
	urlStr := strings.TrimSpace(raw.URL)
	var cwd *string
	if raw.Cwd != nil {
		t := strings.TrimSpace(*raw.Cwd)
		cwd = &t
	}

	hasNul := func(s string) bool { return strings.ContainsRune(s, '\x00') }
	if hasNul(name) || hasNul(description) || hasNul(command) || hasNul(urlStr) || (cwd != nil && hasNul(*cwd)) {
		return ServerInput{}, httpx.BadRequest("配置里包含非法字符，无法保存。")
	}
	for _, a := range raw.Args {
		if hasNul(a) {
			return ServerInput{}, httpx.BadRequest("配置里包含非法字符，无法保存。")
		}
	}
	for _, kv := range raw.Env {
		if hasNul(kv.Key) || hasNul(kv.Value) {
			return ServerInput{}, httpx.BadRequest("配置里包含非法字符，无法保存。")
		}
	}
	for _, kv := range raw.Headers {
		if hasNul(kv.Key) || hasNul(kv.Value) {
			return ServerInput{}, httpx.BadRequest("配置里包含非法字符，无法保存。")
		}
	}
	for _, tag := range raw.Tags {
		if hasNul(tag) {
			return ServerInput{}, httpx.BadRequest("配置里包含非法字符，无法保存。")
		}
	}

	if name == "" || len([]rune(name)) > 60 {
		return ServerInput{}, httpx.BadRequest("请填写服务器名称。")
	}

	if raw.Transport == "stdio" {
		if command == "" {
			return ServerInput{}, httpx.BadRequest("stdio 服务器必须填写启动命令。")
		}
		if cwd != nil && *cwd != "" && !strings.HasPrefix(*cwd, "/") {
			return ServerInput{}, httpx.BadRequest("工作目录必须是绝对路径。")
		}
	} else {
		if urlStr == "" {
			return ServerInput{}, httpx.BadRequest("远程服务器必须填写服务地址。")
		}
		if !strings.HasPrefix(urlStr, "http://") && !strings.HasPrefix(urlStr, "https://") {
			return ServerInput{}, httpx.BadRequest("服务地址必须以 http:// 或 https:// 开头。")
		}
	}

	cleanRows := func(items []KeyValue) []KeyValue {
		out := make([]KeyValue, 0, len(items))
		for _, item := range items {
			k := strings.TrimSpace(item.Key)
			if k != "" {
				out = append(out, KeyValue{Key: k, Value: item.Value})
			}
		}
		return out
	}

	args := []string{}
	env := []KeyValue{}
	headers := []KeyValue{}
	var finalCwd *string
	finalCmd := ""
	finalURL := ""

	if raw.Transport == "stdio" {
		finalCmd = command
		args = make([]string, 0, len(raw.Args))
		for _, a := range raw.Args {
			args = append(args, strings.TrimSpace(a))
		}
		if cwd != nil && *cwd != "" {
			finalCwd = cwd
		}
		env = cleanRows(raw.Env)
	} else {
		finalURL = urlStr
		headers = cleanRows(raw.Headers)
	}

	tags := make([]string, 0, len(raw.Tags))
	for _, tag := range raw.Tags {
		if t := strings.TrimSpace(tag); t != "" {
			tags = append(tags, t)
		}
	}

	return ServerInput{
		Name:           name,
		Description:    description,
		Transport:      raw.Transport,
		Command:        finalCmd,
		Args:           args,
		Cwd:            finalCwd,
		Env:            env,
		URL:            finalURL,
		Headers:        headers,
		Enabled:        enabled,
		Tags:           tags,
		TimeoutSeconds: raw.TimeoutSeconds,
	}, nil
}

func targetChanged(before ServerConfig, after ServerInput) bool {
	if before.Transport != after.Transport || before.Command != after.Command || before.URL != after.URL {
		return true
	}
	ba, _ := json.Marshal(before.Args)
	aa, _ := json.Marshal(after.Args)
	return string(ba) != string(aa)
}

func (s *Service) requireConfig(id string) (ServerConfig, error) {
	cfg, err := s.store.FindConfig(id)
	if err != nil {
		return ServerConfig{}, err
	}
	if cfg == nil {
		return ServerConfig{}, httpx.NotFound("这台服务器不存在，可能已经被删除。")
	}
	return *cfg, nil
}

func (s *Service) capabilitiesOf(id string) *Capabilities {
	if s.runtime.Snapshot(id).State == "connected" {
		if live := s.runtime.Capabilities(id); live != nil {
			return live
		}
	}
	return s.store.ReadCapabilities(id)
}

func (s *Service) toServer(cfg ServerConfig) Server {
	snap := s.runtime.Snapshot(cfg.ID)
	return Server{
		Config: cfg,
		Status: ServerStatus{
			State:       snap.State,
			ConnectedAt: snap.ConnectedAt,
			LastError:   snap.LastError,
		},
		ServerInfo:   snap.ServerInfo,
		Capabilities: s.capabilitiesOf(cfg.ID),
	}
}

func (s *Service) requireConnected(cfg ServerConfig) error {
	if s.runtime.Snapshot(cfg.ID).State != "connected" {
		return httpx.Conflict(fmt.Sprintf("服务器「%s」未连接，无法调用；请先连接后再试。", cfg.Name))
	}
	return nil
}

func mapRuntimeErr(err error) error {
	var re *RuntimeError
	if errors.As(err, &re) {
		return httpx.Conflict(re.Message)
	}
	return err
}

func (s *Service) recordCall(cfg ServerConfig, kind, name string, request any, startedAt int64, outcome CallOutcome) (CallRecord, error) {
	rec := CallRecord{
		ID:         uuid.NewString(),
		ServerID:   cfg.ID,
		ServerName: cfg.Name,
		Kind:       kind,
		Name:       name,
		Status:     outcome.Status,
		StartedAt:  startedAt,
		DurationMs: outcome.DurationMs,
		Request:    request,
		Content:    outcome.Content,
		Error:      outcome.Error,
	}
	if rec.Content == nil {
		rec.Content = []ContentBlock{}
	}
	if err := s.store.InsertCall(rec); err != nil {
		return CallRecord{}, err
	}
	s.store.PruneCalls(cfg.ID)
	return rec, nil
}

func (s *Service) ListServers() (ServersResponse, error) {
	configs, err := s.store.ListConfigs()
	if err != nil {
		return ServersResponse{}, err
	}
	servers := make([]Server, 0, len(configs))
	for _, cfg := range configs {
		servers = append(servers, s.toServer(cfg))
	}
	return ServersResponse{
		Servers: servers,
		ReadAt:  time.Now().UnixMilli(),
	}, nil
}

func (s *Service) ListCalls(serverID string, limit int) (CallsResponse, error) {
	if limit <= 0 {
		limit = CallsDefaultLimit
	}
	if limit > CallsMaxLimit {
		limit = CallsMaxLimit
	}
	calls, err := s.store.ListCalls(serverID, limit)
	if err != nil {
		return CallsResponse{}, err
	}
	return CallsResponse{Calls: calls, Limit: limit}, nil
}

func (s *Service) CreateServer(raw ServerInputRaw) (Server, error) {
	clean, err := sanitizeInput(raw)
	if err != nil {
		return Server{}, err
	}
	dup, err := s.store.FindConfigByName(clean.Name, "")
	if err != nil {
		return Server{}, err
	}
	if dup != nil {
		return Server{}, httpx.Conflict(fmt.Sprintf("已经有一台叫「%s」的服务器。", clean.Name))
	}
	cfg, err := s.store.CreateConfig(clean)
	if err != nil {
		return Server{}, err
	}
	return s.toServer(cfg), nil
}

func (s *Service) UpdateServer(id string, raw ServerInputRaw) (Server, error) {
	before, err := s.requireConfig(id)
	if err != nil {
		return Server{}, err
	}
	clean, err := sanitizeInput(raw)
	if err != nil {
		return Server{}, err
	}
	dup, err := s.store.FindConfigByName(clean.Name, id)
	if err != nil {
		return Server{}, err
	}
	if dup != nil {
		return Server{}, httpx.Conflict(fmt.Sprintf("已经有一台叫「%s」的服务器。", clean.Name))
	}
	updated, err := s.store.UpdateConfig(id, clean)
	if err != nil {
		return Server{}, err
	}
	if updated == nil {
		return Server{}, httpx.NotFound("这台服务器不存在，可能已经被删除。")
	}
	if targetChanged(before, clean) {
		s.runtime.Disconnect(id)
		s.store.ClearCapabilities(id)
	}
	return s.toServer(*updated), nil
}

func (s *Service) DeleteServer(id string) error {
	if _, err := s.requireConfig(id); err != nil {
		return err
	}
	s.runtime.Disconnect(id)
	deleted, err := s.store.DeleteConfig(id)
	if err != nil {
		return err
	}
	if !deleted {
		return httpx.NotFound("这台服务器不存在，可能已经被删除。")
	}
	return nil
}

func (s *Service) ConnectServer(id string) (Server, error) {
	cfg, err := s.requireConfig(id)
	if err != nil {
		return Server{}, err
	}
	snap, caps, err := s.runtime.Connect(cfg)
	if err != nil {
		return Server{}, mapRuntimeErr(err)
	}
	if snap.State == "connected" && caps != nil {
		s.store.SaveCapabilities(id, *caps)
	}
	if latest, err := s.store.FindConfig(id); err == nil && latest != nil {
		cfg = *latest
	}
	return s.toServer(cfg), nil
}

func (s *Service) DisconnectServer(id string) (Server, error) {
	cfg, err := s.requireConfig(id)
	if err != nil {
		return Server{}, err
	}
	s.runtime.Disconnect(id)
	return s.toServer(cfg), nil
}

func (s *Service) GetCapabilities(id string) (CapabilitiesResponse, error) {
	if _, err := s.requireConfig(id); err != nil {
		return CapabilitiesResponse{}, err
	}
	connected := s.runtime.Snapshot(id).State == "connected"
	return CapabilitiesResponse{
		Capabilities: s.capabilitiesOf(id),
		Stale:        !connected,
		Connected:    connected,
	}, nil
}

func (s *Service) GetLogs(id string) (LogsResponse, error) {
	if _, err := s.requireConfig(id); err != nil {
		return LogsResponse{}, err
	}
	return s.runtime.Logs(id), nil
}

func (s *Service) CallTool(id string, in ToolCallInput) (CallRecord, error) {
	if in.ToolName == "" || len(in.ToolName) > 256 {
		return CallRecord{}, httpx.BadRequest("工具名称无效。")
	}
	cfg, err := s.requireConfig(id)
	if err != nil {
		return CallRecord{}, err
	}
	if err := s.requireConnected(cfg); err != nil {
		return CallRecord{}, err
	}
	caps := s.capabilitiesOf(id)
	var tool *Tool
	if caps != nil {
		for i := range caps.Tools {
			if caps.Tools[i].Name == in.ToolName {
				tool = &caps.Tools[i]
				break
			}
		}
	}
	if tool == nil {
		return CallRecord{}, httpx.NotFound(fmt.Sprintf("服务器「%s」没有声明工具「%s」；能力清单可能已过期，请重新连接后再试。", cfg.Name, in.ToolName))
	}
	if tool.Annotations.Destructive && !in.AcknowledgedRisk {
		return CallRecord{}, httpx.Conflict(fmt.Sprintf("工具「%s」可能改动外部状态，需要显式确认后才能执行。", tool.Name))
	}
	if in.Args == nil {
		in.Args = map[string]any{}
	}
	startedAt := time.Now().UnixMilli()
	outcome, err := s.runtime.CallTool(id, tool.Name, in.Args)
	if err != nil {
		return CallRecord{}, mapRuntimeErr(err)
	}
	return s.recordCall(cfg, "tool", tool.Name, in.Args, startedAt, outcome)
}

func (s *Service) ReadResource(id string, in ResourceReadInput) (CallRecord, error) {
	if in.URI == "" || len(in.URI) > 4096 {
		return CallRecord{}, httpx.BadRequest("资源 URI 无效。")
	}
	cfg, err := s.requireConfig(id)
	if err != nil {
		return CallRecord{}, err
	}
	if err := s.requireConnected(cfg); err != nil {
		return CallRecord{}, err
	}
	caps := s.capabilitiesOf(id)
	declaredName := ""
	if caps != nil {
		for _, res := range caps.Resources {
			if res.URI == in.URI {
				declaredName = res.Name
				break
			}
		}
		if declaredName == "" {
			for _, tpl := range caps.ResourceTemplates {
				prefix := strings.SplitN(tpl.URITemplate, "{", 2)[0]
				if strings.HasPrefix(in.URI, prefix) {
					declaredName = tpl.Name
					break
				}
			}
		}
	}
	if declaredName == "" {
		return CallRecord{}, httpx.NotFound(fmt.Sprintf("服务器「%s」没有声明资源「%s」；能力清单可能已过期，请重新连接后再试。", cfg.Name, in.URI))
	}
	startedAt := time.Now().UnixMilli()
	outcome, err := s.runtime.ReadResource(id, in.URI)
	if err != nil {
		return CallRecord{}, mapRuntimeErr(err)
	}
	return s.recordCall(cfg, "resource", declaredName, map[string]any{"uri": in.URI}, startedAt, outcome)
}

func (s *Service) GetPrompt(id string, in PromptGetInput) (CallRecord, error) {
	if in.Name == "" || len(in.Name) > 256 {
		return CallRecord{}, httpx.BadRequest("提示词名称无效。")
	}
	cfg, err := s.requireConfig(id)
	if err != nil {
		return CallRecord{}, err
	}
	if err := s.requireConnected(cfg); err != nil {
		return CallRecord{}, err
	}
	caps := s.capabilitiesOf(id)
	declaredName := ""
	if caps != nil {
		for _, p := range caps.Prompts {
			if p.Name == in.Name {
				declaredName = p.Name
				break
			}
		}
	}
	if declaredName == "" {
		return CallRecord{}, httpx.NotFound(fmt.Sprintf("服务器「%s」没有声明提示词「%s」；能力清单可能已过期，请重新连接后再试。", cfg.Name, in.Name))
	}
	if in.Args == nil {
		in.Args = map[string]any{}
	}
	startedAt := time.Now().UnixMilli()
	outcome, err := s.runtime.GetPrompt(id, in.Name, in.Args)
	if err != nil {
		return CallRecord{}, mapRuntimeErr(err)
	}
	return s.recordCall(cfg, "prompt", declaredName, in.Args, startedAt, outcome)
}
