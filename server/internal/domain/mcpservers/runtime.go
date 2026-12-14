package mcpservers

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"
	"syscall"
	"time"
)

type RuntimeError struct {
	Code    string
	Message string
}

func (e *RuntimeError) Error() string { return e.Message }

type RuntimeSnapshot struct {
	State       string
	ServerInfo  *ServerInfo
	ConnectedAt *int64
	LastError   *string
}

type CallOutcome struct {
	Status     string
	Content    []ContentBlock
	Error      *string
	DurationMs int64
}

type runtimeEntry struct {
	state         string
	client        mcpClient
	serverInfo    *ServerInfo
	capabilities  *Capabilities
	connectedAt   *int64
	lastError     *string
	logText       string
	logsTruncated bool
	timeout       time.Duration
}

type Runtime struct {
	mu       sync.Mutex
	entries  map[string]*runtimeEntry
	inFlight map[string]bool
}

func NewRuntime() *Runtime {
	return &Runtime{
		entries:  make(map[string]*runtimeEntry),
		inFlight: make(map[string]bool),
	}
}

func timeoutOf(cfg ServerConfig) time.Duration {
	secs := DefaultTimeoutSeconds
	if cfg.TimeoutSeconds != nil && *cfg.TimeoutSeconds > 0 {
		secs = *cfg.TimeoutSeconds
	}
	return time.Duration(secs) * time.Second
}

func describeFailure(err error) string {
	if err == nil {
		return "未知原因"
	}
	var te *TimeoutError
	var ae *AbortError
	var are *AuthRequiredError
	var se *SessionExpiredError
	var he *HTTPError
	var ce *ConnectionClosedError
	var re *RPCError
	switch {
	case errors.As(err, &te):
		return te.Error()
	case errors.As(err, &ae):
		return ae.Error()
	case errors.As(err, &are):
		return are.Error()
	case errors.As(err, &se):
		return se.Error()
	case errors.As(err, &he):
		return he.Error()
	case errors.As(err, &ce):
		return ce.Error()
	case errors.As(err, &re):
		return re.Error()
	case errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ENOENT):
		return "找不到要启动的命令：" + err.Error()
	case errors.Is(err, os.ErrPermission) || errors.Is(err, syscall.EACCES):
		return "没有执行权限：" + err.Error()
	default:
		return err.Error()
	}
}

func (r *Runtime) Snapshot(serverID string) RuntimeSnapshot {
	r.mu.Lock()
	defer r.mu.Unlock()
	e, ok := r.entries[serverID]
	if !ok {
		return RuntimeSnapshot{State: "disconnected"}
	}
	return RuntimeSnapshot{
		State:       e.state,
		ServerInfo:  e.serverInfo,
		ConnectedAt: e.connectedAt,
		LastError:   e.lastError,
	}
}

func (r *Runtime) Capabilities(serverID string) *Capabilities {
	r.mu.Lock()
	defer r.mu.Unlock()
	if e, ok := r.entries[serverID]; ok {
		return e.capabilities
	}
	return nil
}

func (r *Runtime) Logs(serverID string) LogsResponse {
	r.mu.Lock()
	defer r.mu.Unlock()
	e, ok := r.entries[serverID]
	if !ok {
		return LogsResponse{Lines: []string{}, Truncated: false}
	}
	rawLines := strings.Split(strings.ReplaceAll(e.logText, "\r\n", "\n"), "\n")
	all := make([]string, 0, len(rawLines))
	for _, line := range rawLines {
		trimmed := strings.TrimRight(line, " \t\r")
		if trimmed != "" {
			all = append(all, trimmed)
		}
	}
	truncated := e.logsTruncated
	if len(all) > LogLinesLimit {
		all = all[len(all)-LogLinesLimit:]
		truncated = true
	}
	return LogsResponse{Lines: all, Truncated: truncated}
}

func (r *Runtime) appendLog(entry *runtimeEntry, chunk string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	entry.logText += chunk
	if len(entry.logText) > MaxStderrBytes {
		entry.logText = entry.logText[len(entry.logText)-MaxStderrBytes:]
		entry.logsTruncated = true
	}
}

func (r *Runtime) closeEntry(serverID string) {
	r.mu.Lock()
	e, ok := r.entries[serverID]
	if !ok {
		r.mu.Unlock()
		return
	}
	client := e.client
	e.client = nil
	e.state = "disconnected"
	e.connectedAt = nil
	e.serverInfo = nil
	r.mu.Unlock()

	if client != nil {
		_ = client.Close()
	}
}

func (r *Runtime) Connect(cfg ServerConfig) (RuntimeSnapshot, *Capabilities, error) {
	if !cfg.Enabled {
		return RuntimeSnapshot{}, nil, &RuntimeError{
			Code:    "disabled",
			Message: fmt.Sprintf("服务器「%s」已停用，不能连接。", cfg.Name),
		}
	}

	r.mu.Lock()
	if existing, ok := r.entries[cfg.ID]; ok {
		if existing.state == "connecting" {
			r.mu.Unlock()
			return RuntimeSnapshot{}, nil, &RuntimeError{
				Code:    "already_connecting",
				Message: fmt.Sprintf("服务器「%s」正在连接中。", cfg.Name),
			}
		}
		if existing.state == "connected" && existing.client != nil {
			snap := RuntimeSnapshot{
				State:       existing.state,
				ServerInfo:  existing.serverInfo,
				ConnectedAt: existing.connectedAt,
				LastError:   existing.lastError,
			}
			caps := existing.capabilities
			r.mu.Unlock()
			return snap, caps, nil
		}
	}
	r.mu.Unlock()

	r.closeEntry(cfg.ID)

	entry := &runtimeEntry{
		state:   "connecting",
		timeout: timeoutOf(cfg),
	}
	r.mu.Lock()
	r.entries[cfg.ID] = entry
	r.mu.Unlock()

	var client mcpClient
	var err error
	if cfg.Transport == "stdio" {
		client, err = newStdioClient(
			cfg,
			func(chunk string) { r.appendLog(entry, chunk) },
			func() {
				r.mu.Lock()
				defer r.mu.Unlock()
				if entry.client == nil {
					return
				}
				entry.client = nil
				entry.state = "failed"
				entry.connectedAt = nil
				entry.serverInfo = nil
				msg := "连接已断开：服务端进程退出或网络中断。"
				entry.lastError = &msg
			},
		)
	} else {
		client = newHTTPClient(cfg)
	}

	if err != nil {
		msg := describeFailure(err)
		r.mu.Lock()
		entry.state = "failed"
		entry.lastError = &msg
		r.mu.Unlock()
		return r.Snapshot(cfg.ID), nil, nil
	}

	r.mu.Lock()
	entry.client = client
	r.mu.Unlock()

	initTimeout := ConnectTimeout
	if entry.timeout < initTimeout {
		initTimeout = entry.timeout
	}

	listOptional := func(label, method, field string) []any {
		res, reqErr := client.Request(method, map[string]any{}, entry.timeout)
		if reqErr != nil {
			var rpcErr *RPCError
			if errors.As(reqErr, &rpcErr) && rpcErr.Code == -32601 {
				return nil
			}
			log.Printf("[hostdeck] 读取 %s 失败：%s", label, describeFailure(reqErr))
			return nil
		}
		arr, _ := res[field].([]any)
		return arr
	}

	serverInfo, initErr := client.Initialize(initTimeout)
	if initErr != nil {
		r.failConnect(entry, client, initErr)
		return r.Snapshot(cfg.ID), nil, nil
	}

	toolsRes, toolsErr := client.Request("tools/list", map[string]any{}, entry.timeout)
	if toolsErr != nil {
		r.failConnect(entry, client, toolsErr)
		return r.Snapshot(cfg.ID), nil, nil
	}
	rawTools, _ := toolsRes["tools"].([]any)
	rawResources := listOptional("资源清单", "resources/list", "resources")
	rawTemplates := listOptional("资源模板清单", "resources/templates/list", "resourceTemplates")
	rawPrompts := listOptional("提示词清单", "prompts/list", "prompts")

	now := time.Now().UnixMilli()
	caps := normalizeCapabilities(rawTools, rawResources, rawTemplates, rawPrompts, now)
	si := serverInfo

	r.mu.Lock()
	entry.capabilities = &caps
	entry.serverInfo = &si
	entry.state = "connected"
	entry.connectedAt = &now
	entry.lastError = nil
	r.mu.Unlock()

	return r.Snapshot(cfg.ID), &caps, nil
}

func (r *Runtime) failConnect(entry *runtimeEntry, client mcpClient, err error) {
	msg := describeFailure(err)
	r.mu.Lock()
	entry.client = nil
	entry.state = "failed"
	entry.connectedAt = nil
	entry.serverInfo = nil
	entry.lastError = &msg
	r.mu.Unlock()
	_ = client.Close()
}

func (r *Runtime) Disconnect(serverID string) RuntimeSnapshot {
	r.closeEntry(serverID)
	return r.Snapshot(serverID)
}

func (r *Runtime) claim(key string) (func(), error) {
	r.mu.Lock()
	if r.inFlight[key] {
		r.mu.Unlock()
		return nil, &RuntimeError{
			Code:    "duplicate_call",
			Message: "同一次调用还在进行中，请等它返回后再试。",
		}
	}
	r.inFlight[key] = true
	r.mu.Unlock()
	return func() {
		r.mu.Lock()
		delete(r.inFlight, key)
		r.mu.Unlock()
	}, nil
}

func (r *Runtime) requireConnected(serverID string) (mcpClient, time.Duration, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	e, ok := r.entries[serverID]
	if !ok || e.state != "connected" || e.client == nil {
		return nil, 0, &RuntimeError{
			Code:    "not_connected",
			Message: "服务器未连接，无法调用；请先连接后再试。",
		}
	}
	return e.client, e.timeout, nil
}

func outcomeOf(err error, startedAt time.Time) CallOutcome {
	var te *TimeoutError
	var ae *AbortError
	isTimeout := errors.As(err, &te) || errors.As(err, &ae)
	status := "protocol-error"
	errMsg := describeFailure(err)
	if isTimeout {
		status = "timeout-unknown"
		errMsg = errMsg + "结果未知：服务端可能仍在执行，需要重新读取目标或查询任务状态核实，不能直接重试。"
	}
	return CallOutcome{
		Status:     status,
		Content:    []ContentBlock{},
		Error:      &errMsg,
		DurationMs: time.Since(startedAt).Milliseconds(),
	}
}

func claimKey(parts ...string) string {
	return strings.Join(parts, ":")
}

func truncateArgKey(args map[string]any) string {
	b, _ := json.Marshal(args)
	if len(b) > 512 {
		b = b[:512]
	}
	return string(b)
}

func (r *Runtime) CallTool(serverID, toolName string, args map[string]any) (CallOutcome, error) {
	client, timeout, err := r.requireConnected(serverID)
	if err != nil {
		return CallOutcome{}, err
	}
	release, err := r.claim(claimKey(serverID, "tool", toolName, truncateArgKey(args)))
	if err != nil {
		return CallOutcome{}, err
	}
	defer release()

	started := time.Now()
	if args == nil {
		args = map[string]any{}
	}
	res, reqErr := client.Request("tools/call", map[string]any{
		"name":      toolName,
		"arguments": args,
	}, timeout)
	if reqErr != nil {
		return outcomeOf(reqErr, started), nil
	}
	content, isErr := normalizeCallToolResult(res, MaxRecordBytes)
	status := "ok"
	var errPtr *string
	if isErr {
		status = "tool-error"
		msg := "工具报告失败（返回结果里 isError 为真）。"
		errPtr = &msg
	}
	return CallOutcome{
		Status:     status,
		Content:    content,
		Error:      errPtr,
		DurationMs: time.Since(started).Milliseconds(),
	}, nil
}

func (r *Runtime) ReadResource(serverID, uri string) (CallOutcome, error) {
	client, timeout, err := r.requireConnected(serverID)
	if err != nil {
		return CallOutcome{}, err
	}
	release, err := r.claim(claimKey(serverID, "resource", uri))
	if err != nil {
		return CallOutcome{}, err
	}
	defer release()

	started := time.Now()
	res, reqErr := client.Request("resources/read", map[string]any{"uri": uri}, timeout)
	if reqErr != nil {
		return outcomeOf(reqErr, started), nil
	}
	return CallOutcome{
		Status:     "ok",
		Content:    normalizeReadResourceResult(res, MaxRecordBytes),
		Error:      nil,
		DurationMs: time.Since(started).Milliseconds(),
	}, nil
}

func (r *Runtime) GetPrompt(serverID, name string, args map[string]any) (CallOutcome, error) {
	client, timeout, err := r.requireConnected(serverID)
	if err != nil {
		return CallOutcome{}, err
	}
	release, err := r.claim(claimKey(serverID, "prompt", name, truncateArgKey(args)))
	if err != nil {
		return CallOutcome{}, err
	}
	defer release()

	started := time.Now()
	if args == nil {
		args = map[string]any{}
	}
	res, reqErr := client.Request("prompts/get", map[string]any{
		"name":      name,
		"arguments": args,
	}, timeout)
	if reqErr != nil {
		return outcomeOf(reqErr, started), nil
	}

	var lines []string
	if desc := asString(res["description"], ""); desc != "" {
		lines = append(lines, desc, "")
	}
	if msgs, ok := res["messages"].([]any); ok {
		for _, rawMsg := range msgs {
			rec := asMap(rawMsg)
			role := "unknown"
			if rec != nil {
				role = asString(rec["role"], "unknown")
			}
			var text string
			if rec != nil {
				switch cv := rec["content"].(type) {
				case string:
					text = cv
				case map[string]any:
					if t, ok := cv["text"].(string); ok {
						text = t
					} else {
						b, _ := json.Marshal(cv)
						text = string(b)
					}
				case nil:
					text = ""
				default:
					text = fmt.Sprint(cv)
				}
			}
			lines = append(lines, fmt.Sprintf("[%s]", role), text, "")
		}
	}
	joined := strings.TrimSpace(strings.Join(lines, "\n"))
	if joined == "" {
		joined = "服务端返回了空的提示词。"
	}
	return CallOutcome{
		Status:     "ok",
		Content:    []ContentBlock{{Type: "text", Text: joined}},
		Error:      nil,
		DurationMs: time.Since(started).Milliseconds(),
	}, nil
}

func (r *Runtime) Shutdown() {
	r.mu.Lock()
	ids := make([]string, 0, len(r.entries))
	for id := range r.entries {
		ids = append(ids, id)
	}
	r.mu.Unlock()
	for _, id := range ids {
		r.closeEntry(id)
	}
}
