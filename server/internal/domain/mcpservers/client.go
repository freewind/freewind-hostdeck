package mcpservers

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"hostdeck/server/internal/cli"
)

// Typed protocol errors mirroring pi-mcp error classes for consistent Chinese descriptions.

type TimeoutError struct {
	TimeoutMs int64
}

func (e *TimeoutError) Error() string {
	return fmt.Sprintf("等待超过 %d 毫秒仍未完成。", e.TimeoutMs)
}

type AbortError struct{}

func (e *AbortError) Error() string { return "请求已被取消。" }

type AuthRequiredError struct {
	Status int
}

func (e *AuthRequiredError) Error() string {
	return fmt.Sprintf("服务端要求先完成授权（HTTP %d）。", e.Status)
}

type SessionExpiredError struct{}

func (e *SessionExpiredError) Error() string { return "远程会话已过期，需要重新连接。" }

type HTTPError struct {
	Status  int
	Message string
}

func (e *HTTPError) Error() string {
	if e.Message != "" {
		return fmt.Sprintf("服务端返回 HTTP %d：%s", e.Status, e.Message)
	}
	return fmt.Sprintf("服务端返回 HTTP %d", e.Status)
}

type ConnectionClosedError struct{}

func (e *ConnectionClosedError) Error() string { return "连接已关闭（服务端进程退出或网络中断）。" }

type RPCError struct {
	Code    int
	Message string
}

func (e *RPCError) Error() string {
	return fmt.Sprintf("服务端返回错误 %d：%s", e.Code, e.Message)
}

type rpcRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      *int64 `json:"id,omitempty"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

// mcpClient is the common interface implemented by stdioClient and httpClient.
type mcpClient interface {
	Initialize(timeout time.Duration) (ServerInfo, error)
	Request(method string, params any, timeout time.Duration) (map[string]any, error)
	Close() error
}

// --- Stdio JSON-RPC 2.0 Client ---

type stdioClient struct {
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	writeMu sync.Mutex

	nextID    atomic.Int64
	pendingMu sync.Mutex
	pending   map[int64]chan rpcResponse

	closedMu sync.Mutex
	closed   bool
	onClose  func()
}

func newStdioClient(cfg ServerConfig, onStderr func(string), onClose func()) (*stdioClient, error) {
	bin := cli.ResolveBin(cfg.Command)
	cmd := exec.Command(bin, cfg.Args...)
	if cfg.Cwd != nil && *cfg.Cwd != "" {
		cmd.Dir = *cfg.Cwd
	}
	env := append([]string{}, os.Environ()...)
	for _, kv := range cfg.Env {
		if k := strings.TrimSpace(kv.Key); k != "" {
			env = append(env, k+"="+kv.Value)
		}
	}
	cmd.Env = env
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		_ = stdin.Close()
		return nil, err
	}

	if err := cmd.Start(); err != nil {
		return nil, err
	}

	c := &stdioClient{
		cmd:     cmd,
		stdin:   stdin,
		pending: make(map[int64]chan rpcResponse),
		onClose: onClose,
	}

	// Read stderr continuously into ring buffer callback.
	go func() {
		buf := make([]byte, 4096)
		for {
			n, err := stderr.Read(buf)
			if n > 0 && onStderr != nil {
				onStderr(string(buf[:n]))
			}
			if err != nil {
				return
			}
		}
	}()

	// Read newline-delimited JSON-RPC messages from stdout.
	go c.readLoop(stdout)

	return c, nil
}

func (c *stdioClient) readLoop(stdout io.Reader) {
	reader := bufio.NewReaderSize(stdout, 64*1024)
	for {
		line, err := readBoundedLine(reader, MaxMessageBytes)
		if len(line) > 0 {
			trimmed := bytes.TrimSpace(line)
			if len(trimmed) > 0 {
				var resp rpcResponse
				if uErr := json.Unmarshal(trimmed, &resp); uErr == nil && len(resp.ID) > 0 {
					var id int64
					if idErr := json.Unmarshal(resp.ID, &id); idErr == nil {
						c.pendingMu.Lock()
						ch, ok := c.pending[id]
						if ok {
							delete(c.pending, id)
						}
						c.pendingMu.Unlock()
						if ok {
							ch <- resp
						}
					}
				}
			}
		}
		if err != nil {
			break
		}
	}

	_ = c.cmd.Wait()
	c.failAllPending()
	c.closedMu.Lock()
	wasClosed := c.closed
	c.closed = true
	cb := c.onClose
	c.closedMu.Unlock()
	if !wasClosed && cb != nil {
		cb()
	}
}

func readBoundedLine(r *bufio.Reader, maxBytes int) ([]byte, error) {
	var buf []byte
	for {
		part, isPrefix, err := r.ReadLine()
		if len(part) > 0 {
			if len(buf)+len(part) <= maxBytes {
				buf = append(buf, part...)
			}
		}
		if err != nil {
			return buf, err
		}
		if !isPrefix {
			return buf, nil
		}
	}
}

func (c *stdioClient) failAllPending() {
	c.pendingMu.Lock()
	defer c.pendingMu.Unlock()
	for id, ch := range c.pending {
		close(ch)
		delete(c.pending, id)
	}
}

func (c *stdioClient) writeMessage(msg rpcRequest) error {
	b, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	b = append(b, '\n')
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_, err = c.stdin.Write(b)
	return err
}

func (c *stdioClient) Request(method string, params any, timeout time.Duration) (map[string]any, error) {
	id := c.nextID.Add(1)
	ch := make(chan rpcResponse, 1)

	c.closedMu.Lock()
	if c.closed {
		c.closedMu.Unlock()
		return nil, &ConnectionClosedError{}
	}
	c.pendingMu.Lock()
	c.pending[id] = ch
	c.pendingMu.Unlock()
	c.closedMu.Unlock()

	if err := c.writeMessage(rpcRequest{
		JSONRPC: "2.0",
		ID:      &id,
		Method:  method,
		Params:  params,
	}); err != nil {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, &ConnectionClosedError{}
	}

	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case resp, ok := <-ch:
		if !ok {
			return nil, &ConnectionClosedError{}
		}
		return decodeRPCResult(resp)
	case <-timer.C:
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, &TimeoutError{TimeoutMs: timeout.Milliseconds()}
	}
}

func (c *stdioClient) Notify(method string, params any) error {
	return c.writeMessage(rpcRequest{
		JSONRPC: "2.0",
		Method:  method,
		Params:  params,
	})
}

func (c *stdioClient) Initialize(timeout time.Duration) (ServerInfo, error) {
	res, err := c.Request("initialize", map[string]any{
		"protocolVersion": ProtocolVersion,
		"capabilities":    map[string]any{},
		"clientInfo": map[string]any{
			"name":    ClientName,
			"version": ClientVersion,
		},
	}, timeout)
	if err != nil {
		return ServerInfo{}, err
	}
	_ = c.Notify("notifications/initialized", map[string]any{})
	return parseServerInfo(res), nil
}

func (c *stdioClient) Close() error {
	c.closedMu.Lock()
	if c.closed {
		c.closedMu.Unlock()
		return nil
	}
	c.closed = true
	c.closedMu.Unlock()

	c.failAllPending()
	_ = c.stdin.Close()

	if c.cmd.Process != nil {
		pgid := -c.cmd.Process.Pid
		_ = syscall.Kill(pgid, syscall.SIGTERM)
		done := make(chan struct{})
		go func() {
			_, _ = c.cmd.Process.Wait()
			close(done)
		}()
		select {
		case <-done:
		case <-time.After(CloseTimeout):
			_ = syscall.Kill(pgid, syscall.SIGKILL)
		}
	}
	return nil
}

// --- Streamable HTTP / SSE JSON-RPC 2.0 Client ---

type httpClient struct {
	url       string
	headers   map[string]string
	client    *http.Client
	nextID    atomic.Int64
	sessionMu sync.RWMutex
	sessionID string
}

func newHTTPClient(cfg ServerConfig) *httpClient {
	hdrs := make(map[string]string)
	for _, kv := range cfg.Headers {
		if k := strings.TrimSpace(kv.Key); k != "" {
			hdrs[k] = kv.Value
		}
	}
	return &httpClient{
		url:     cfg.URL,
		headers: hdrs,
		client:  &http.Client{},
	}
}

func (c *httpClient) post(ctx context.Context, payload rpcRequest) (*http.Response, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	for k, v := range c.headers {
		req.Header.Set(k, v)
	}
	c.sessionMu.RLock()
	sid := c.sessionID
	c.sessionMu.RUnlock()
	if sid != "" {
		req.Header.Set("Mcp-Session-Id", sid)
	}
	return c.client.Do(req)
}

func (c *httpClient) Request(method string, params any, timeout time.Duration) (map[string]any, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	id := c.nextID.Add(1)
	resp, err := c.post(ctx, rpcRequest{
		JSONRPC: "2.0",
		ID:      &id,
		Method:  method,
		Params:  params,
	})
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || ctx.Err() == context.DeadlineExceeded {
			return nil, &TimeoutError{TimeoutMs: timeout.Milliseconds()}
		}
		if errors.Is(err, context.Canceled) {
			return nil, &AbortError{}
		}
		return nil, err
	}
	defer resp.Body.Close()

	if newSid := resp.Header.Get("Mcp-Session-Id"); newSid != "" {
		c.sessionMu.Lock()
		c.sessionID = newSid
		c.sessionMu.Unlock()
	}

	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, &AuthRequiredError{Status: resp.StatusCode}
	}
	if resp.StatusCode == http.StatusNotFound {
		c.sessionMu.RLock()
		hasSid := c.sessionID != ""
		c.sessionMu.RUnlock()
		if hasSid {
			return nil, &SessionExpiredError{}
		}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		return nil, &HTTPError{Status: resp.StatusCode, Message: strings.TrimSpace(string(errBody))}
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/event-stream") {
		return parseSSEResponse(resp.Body, id, timeout)
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxMessageBytes))
	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			return nil, &TimeoutError{TimeoutMs: timeout.Milliseconds()}
		}
		return nil, err
	}
	var rpcResp rpcResponse
	if err := json.Unmarshal(data, &rpcResp); err != nil {
		return nil, fmt.Errorf("解析 MCP 响应失败：%w", err)
	}
	return decodeRPCResult(rpcResp)
}

func parseSSEResponse(body io.Reader, expectedID int64, timeout time.Duration) (map[string]any, error) {
	scanner := bufio.NewScanner(io.LimitReader(body, MaxMessageBytes))
	scanner.Buffer(make([]byte, 64*1024), MaxMessageBytes)
	var dataLines []string

	tryFlush := func() (map[string]any, bool, error) {
		if len(dataLines) == 0 {
			return nil, false, nil
		}
		joined := strings.TrimSpace(strings.Join(dataLines, "\n"))
		dataLines = nil
		if joined == "" {
			return nil, false, nil
		}
		var rpcResp rpcResponse
		if err := json.Unmarshal([]byte(joined), &rpcResp); err != nil {
			return nil, false, nil
		}
		if len(rpcResp.ID) == 0 {
			return nil, false, nil
		}
		var id int64
		if err := json.Unmarshal(rpcResp.ID, &id); err != nil || id != expectedID {
			return nil, false, nil
		}
		res, err := decodeRPCResult(rpcResp)
		return res, true, err
	}

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			if res, matched, err := tryFlush(); matched {
				return res, err
			}
			continue
		}
		if strings.HasPrefix(line, "data:") {
			dataLines = append(dataLines, strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	if res, matched, err := tryFlush(); matched {
		return res, err
	}
	if err := scanner.Err(); err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &TimeoutError{TimeoutMs: timeout.Milliseconds()}
		}
		return nil, err
	}
	return nil, &ConnectionClosedError{}
}

func (c *httpClient) Initialize(timeout time.Duration) (ServerInfo, error) {
	res, err := c.Request("initialize", map[string]any{
		"protocolVersion": ProtocolVersion,
		"capabilities":    map[string]any{},
		"clientInfo": map[string]any{
			"name":    ClientName,
			"version": ClientVersion,
		},
	}, timeout)
	if err != nil {
		return ServerInfo{}, err
	}
	// Best-effort initialized notification.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if resp, err := c.post(ctx, rpcRequest{
		JSONRPC: "2.0",
		Method:  "notifications/initialized",
		Params:  map[string]any{},
	}); err == nil {
		_ = resp.Body.Close()
	}
	return parseServerInfo(res), nil
}

func (c *httpClient) Close() error {
	c.sessionMu.RLock()
	sid := c.sessionID
	c.sessionMu.RUnlock()
	if sid == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, c.url, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Mcp-Session-Id", sid)
	for k, v := range c.headers {
		req.Header.Set(k, v)
	}
	if resp, err := c.client.Do(req); err == nil {
		_ = resp.Body.Close()
	}
	return nil
}

func decodeRPCResult(resp rpcResponse) (map[string]any, error) {
	if resp.Error != nil {
		return nil, &RPCError{Code: resp.Error.Code, Message: resp.Error.Message}
	}
	if len(resp.Result) == 0 {
		return map[string]any{}, nil
	}
	var out map[string]any
	if err := json.Unmarshal(resp.Result, &out); err != nil {
		return map[string]any{}, nil
	}
	return out, nil
}

func parseServerInfo(res map[string]any) ServerInfo {
	si := asMap(res["serverInfo"])
	return ServerInfo{
		Name:            asString(si["name"], ""),
		Version:         asString(si["version"], ""),
		ProtocolVersion: asString(res["protocolVersion"], ProtocolVersion),
	}
}
