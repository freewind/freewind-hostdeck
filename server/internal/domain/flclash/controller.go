package flclash

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"gopkg.in/yaml.v3"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
)

const (
	maxJSONBytes           = 4 * 1024 * 1024
	maxStreamSampleBytes   = 64 * 1024
	maxErrorBodyBytes      = 4096
	maxErrorMessageRunes   = 300
	requestTimeout        = 2500 * time.Millisecond
	providerUpdateTimeout = 20 * time.Second
	configReloadTimeout   = 30 * time.Second
	probeTimeout          = 1200 * time.Millisecond
	targetTTL              = 30 * time.Second
	failureBackoff         = 5 * time.Second
)

type controllerErrorKind string

const (
	errCtrlDisabled  controllerErrorKind = "controller_disabled"
	errNotConfigured controllerErrorKind = "not_configured"
	errUnauthorized  controllerErrorKind = "unauthorized"
	errNotFound      controllerErrorKind = "not_found"
	errRateLimited   controllerErrorKind = "rate_limited"
	errRequestFailed controllerErrorKind = "request_failed"
	errUnavailable   controllerErrorKind = "unavailable"
	errInvalidResp   controllerErrorKind = "invalid_response"
)

type controllerError struct {
	kind    controllerErrorKind
	message string
}

func (e *controllerError) Error() string { return e.message }

type controllerTarget struct {
	baseURL string // e.g. "http://127.0.0.1:9090"
	secret  string
	source  string
}

type effectiveSettings struct {
	dataDir       string
	controllerURL string
	secret        string
}

func detectDefaultDataDir(cfg *config.Config) string {
	if envDir := strings.TrimSpace(os.Getenv("FLCLASH_DATA_DIR")); envDir != "" {
		if abs, err := filepath.Abs(envDir); err == nil {
			return abs
		}
		return envDir
	}
	if cfg != nil && cfg.FlClashDataDir != "" && runtime.GOOS == "darwin" {
		return cfg.FlClashDataDir
	}
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "darwin" {
		return filepath.Join(home, "Library", "Application Support", "com.follow.clash")
	}
	candidates := []string{
		filepath.Join(home, ".config", "mihomo"),
		"/etc/mihomo",
		filepath.Join(home, ".config", "flclash"),
		filepath.Join(home, ".config", "clash"),
	}
	for _, dir := range candidates {
		if _, err := os.Stat(filepath.Join(dir, "config.yaml")); err == nil {
			return dir
		}
	}
	for _, dir := range candidates {
		if _, err := os.Stat(dir); err == nil {
			return dir
		}
	}
	return candidates[0]
}

func (s *Service) resolveSettings() effectiveSettings {
	var override struct {
		FlClash struct {
			DataDir       string `json:"dataDir"`
			ControllerURL string `json:"controllerUrl"`
			Secret        string `json:"secret"`
		} `json:"flclash"`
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
	dataDir := strings.TrimSpace(override.FlClash.DataDir)
	if dataDir != "" {
		if abs, err := filepath.Abs(dataDir); err == nil {
			dataDir = abs
		}
	} else {
		dataDir = detectDefaultDataDir(s.cfg)
	}
	ctrlURL := strings.TrimSpace(override.FlClash.ControllerURL)
	if ctrlURL == "" && s.cfg != nil {
		ctrlURL = strings.TrimSpace(s.cfg.FlClashControllerURL)
	}
	secret := strings.TrimSpace(override.FlClash.Secret)
	if secret == "" && s.cfg != nil {
		secret = strings.TrimSpace(s.cfg.FlClashSecret)
	}
	return effectiveSettings{
		dataDir:       dataDir,
		controllerURL: ctrlURL,
		secret:        secret,
	}
}

func parseYamlRecord(text string) map[string]any {
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(text), &doc); err != nil || doc == nil {
		return map[string]any{}
	}
	return doc
}

func parseLoopbackTCP(raw, secret, source string) *controllerTarget {
	text := strings.TrimSpace(raw)
	if text == "" {
		return nil
	}
	if !strings.HasPrefix(text, "http://") {
		text = "http://" + text
	}
	u, err := url.Parse(text)
	if err != nil {
		return nil
	}
	if u.Scheme != "http" || u.User != nil {
		return nil
	}
	host := u.Hostname()
	if host != "127.0.0.1" && host != "::1" {
		return nil
	}
	if u.Port() == "" {
		return nil
	}
	return &controllerTarget{
		baseURL: fmt.Sprintf("%s://%s", u.Scheme, u.Host),
		secret:  secret,
		source:  source,
	}
}

type controllerClient struct {
	svc *Service

	mu          sync.Mutex
	cached      *controllerTarget
	cachedAt    time.Time
	lastErr     *controllerError
	lastErrAt   time.Time
	httpClient  *http.Client
}

func newControllerClient(svc *Service) *controllerClient {
	return &controllerClient{
		svc: svc,
		httpClient: &http.Client{
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (c *controllerClient) reset() {
	c.mu.Lock()
	c.cached = nil
	c.lastErr = nil
	c.mu.Unlock()
}

func (c *controllerClient) resolveTarget(ctx context.Context) (*controllerTarget, error) {
	settings := c.svc.resolveSettings()
	if settings.controllerURL != "" {
		t := parseLoopbackTCP(settings.controllerURL, settings.secret, "env")
		if t == nil {
			return nil, &controllerError{
				kind:    errNotConfigured,
				message: "FLCLASH_CONTROLLER_URL 必须是本机回环 HTTP 地址（http://127.0.0.1:<端口> 或 http://[::1]:<端口>）",
			}
		}
		return t, nil
	}

	now := time.Now()
	c.mu.Lock()
	if c.cached != nil && now.Sub(c.cachedAt) < targetTTL {
		t := c.cached
		c.mu.Unlock()
		return t, nil
	}
	if c.lastErr != nil && now.Sub(c.lastErrAt) < failureBackoff {
		err := c.lastErr
		c.mu.Unlock()
		return nil, err
	}
	c.mu.Unlock()

	fail := func(kind controllerErrorKind, msg string) (*controllerTarget, error) {
		ce := &controllerError{kind: kind, message: msg}
		c.mu.Lock()
		c.lastErr = ce
		c.lastErrAt = time.Now()
		c.mu.Unlock()
		return nil, ce
	}

	if c.svc.cfg != nil && c.svc.cfg.FlClashAutoDiscover == "0" {
		return fail(errNotConfigured, "代理控制接口自动发现已关闭，且未配置 Controller URL")
	}

	configFile := filepath.Join(settings.dataDir, "config.yaml")
	rawBytes, err := os.ReadFile(configFile)
	if err != nil {
		return fail(errNotConfigured, fmt.Sprintf("找不到 FlClash / Mihomo 运行时配置：%s（请先启动代理服务）", configFile))
	}
	var doc map[string]any
	if err := yaml.Unmarshal(rawBytes, &doc); err != nil {
		return fail(errNotConfigured, fmt.Sprintf("解析 FlClash / Mihomo 配置文件失败（%s）：%s", configFile, err.Error()))
	}

	rawCtrl := ""
	if v, ok := doc["external-controller"].(string); ok {
		rawCtrl = strings.TrimSpace(v)
	}
	if rawCtrl == "" {
		return fail(errCtrlDisabled, fmt.Sprintf("外部控制器未开启（%s）；请在 FlClash 设置或该配置文件中开启 external-controller", configFile))
	}

	norm := rawCtrl
	if strings.HasPrefix(norm, "0.0.0.0:") {
		norm = "127.0.0.1:" + strings.TrimPrefix(norm, "0.0.0.0:")
	} else if strings.HasPrefix(norm, "[::]:") {
		norm = "[::1]:" + strings.TrimPrefix(norm, "[::]:")
	}
	secret := ""
	if v, ok := doc["secret"].(string); ok {
		secret = strings.TrimSpace(v)
	}
	if settings.secret != "" {
		secret = settings.secret
	}
	cand := parseLoopbackTCP(norm, secret, "runtime_config")
	if cand == nil {
		return fail(errNotConfigured, fmt.Sprintf("%s 中的 external-controller 不是本机可连接地址：%s", configFile, rawCtrl))
	}

	// Probe /version
	payload, perr := c.doRequest(ctx, cand, http.MethodGet, "/version", nil, probeTimeout, false, false)
	if perr == nil {
		if m, ok := payload.(map[string]any); ok {
			_, hasVer := m["version"].(string)
			_, hasMeta := m["meta"].(bool)
			if hasVer && hasMeta {
				c.mu.Lock()
				c.cached = cand
				c.cachedAt = time.Now()
				c.lastErr = nil
				c.mu.Unlock()
				return cand, nil
			}
		}
	} else {
		var ce *controllerError
		if errors.As(perr, &ce) && ce.kind == errUnauthorized {
			c.mu.Lock()
			c.cached = cand
			c.cachedAt = time.Now()
			c.lastErr = nil
			c.mu.Unlock()
			return cand, nil
		}
	}

	return fail(errUnavailable, fmt.Sprintf("FlClash / Mihomo 控制接口暂不可达（%s），请确认代理核心正在运行", cand.baseURL))
}

func (c *controllerClient) doRequest(
	ctx context.Context,
	target *controllerTarget,
	method, endpointPath string,
	body any,
	timeout time.Duration,
	streamFirstObject bool,
	allowEmpty bool,
) (any, error) {
	if timeout <= 0 {
		timeout = requestTimeout
	}
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		bodyReader = bytes.NewReader(b)
	}

	fullURL := target.baseURL + "/" + strings.TrimPrefix(endpointPath, "/")
	req, err := http.NewRequestWithContext(reqCtx, method, fullURL, bodyReader)
	if err != nil {
		return nil, &controllerError{kind: errUnavailable, message: "代理控制接口暂不可达"}
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if target.secret != "" {
		req.Header.Set("Authorization", "Bearer "+target.secret)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if errors.Is(reqCtx.Err(), context.DeadlineExceeded) {
			return nil, &controllerError{kind: errUnavailable, message: "代理控制接口响应超时"}
		}
		return nil, &controllerError{kind: errUnavailable, message: "代理控制接口暂不可达"}
	}
	defer resp.Body.Close()

	switch {
	case resp.StatusCode == 401 || resp.StatusCode == 403:
		return nil, &controllerError{kind: errUnauthorized, message: "代理控制接口认证失败"}
	case resp.StatusCode == 404:
		return nil, &controllerError{kind: errNotFound, message: "代理控制接口没有这个路径或目标不存在"}
	case resp.StatusCode == 429:
		return nil, &controllerError{kind: errRateLimited, message: "代理控制接口请求过于频繁，请稍后重试"}
	case resp.StatusCode < 200 || resp.StatusCode >= 300:
		msg := fmt.Sprintf("代理控制接口返回错误（HTTP %d）", resp.StatusCode)
		if detail := readControllerErrorDetail(resp.Body); detail != "" {
			msg += "：" + detail
		}
		return nil, &controllerError{kind: errRequestFailed, message: msg}
	}
	if resp.StatusCode == http.StatusNoContent {
		return nil, nil
	}

	if streamFirstObject {
		return readFirstJSONObject(resp.Body)
	}

	limited := io.LimitReader(resp.Body, maxJSONBytes+1)
	raw, err := io.ReadAll(limited)
	if err != nil {
		if errors.Is(reqCtx.Err(), context.DeadlineExceeded) {
			return nil, &controllerError{kind: errUnavailable, message: "代理控制接口响应超时"}
		}
		return nil, &controllerError{kind: errInvalidResp, message: "读取 FlClash 响应失败"}
	}
	if len(raw) > maxJSONBytes {
		return nil, &controllerError{kind: errInvalidResp, message: "FlClash 返回内容超出大小限制"}
	}
	if len(bytes.TrimSpace(raw)) == 0 {
		if allowEmpty {
			return nil, nil
		}
		return nil, &controllerError{kind: errInvalidResp, message: "FlClash 返回了空响应"}
	}
	var parsed any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, &controllerError{kind: errInvalidResp, message: "FlClash 返回了无效 JSON"}
	}
	return parsed, nil
}

func readControllerErrorDetail(body io.Reader) string {
	raw, err := io.ReadAll(io.LimitReader(body, maxErrorBodyBytes))
	if err != nil || len(bytes.TrimSpace(raw)) == 0 {
		return ""
	}
	var payload struct {
		Message string `json:"message"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return ""
	}
	msg := strings.TrimSpace(payload.Message)
	if msg == "" {
		return ""
	}
	runes := []rune(msg)
	if len(runes) > maxErrorMessageRunes {
		return string(runes[:maxErrorMessageRunes])
	}
	return msg
}

func readFirstJSONObject(r io.Reader) (any, error) {
	br := bufio.NewReaderSize(io.LimitReader(r, maxStreamSampleBytes), 4096)
	var buf bytes.Buffer
	depth := 0
	inString := false
	escaped := false
	started := false

	for {
		b, err := br.ReadByte()
		if err != nil {
			return nil, &controllerError{kind: errInvalidResp, message: "FlClash 未返回完整流量样本"}
		}
		if !started {
			if b == '{' {
				started = true
				depth = 1
				buf.WriteByte(b)
			}
			continue
		}
		buf.WriteByte(b)
		if buf.Len() > maxStreamSampleBytes {
			return nil, &controllerError{kind: errInvalidResp, message: "FlClash 流量样本超出大小限制"}
		}
		if inString {
			if escaped {
				escaped = false
			} else if b == '\\' {
				escaped = true
			} else if b == '"' {
				inString = false
			}
			continue
		}
		switch b {
		case '"':
			inString = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				var parsed any
				if jerr := json.Unmarshal(buf.Bytes(), &parsed); jerr != nil {
					return nil, &controllerError{kind: errInvalidResp, message: "FlClash 返回了无效流量样本"}
				}
				return parsed, nil
			}
		}
	}
}

func (c *controllerClient) requestRead(ctx context.Context, endpoint string) (any, string, error) {
	target, err := c.resolveTarget(ctx)
	if err != nil {
		return nil, "", err
	}
	val, err := c.doRequest(ctx, target, http.MethodGet, "/"+endpoint, nil, 0, endpoint == "traffic", false)
	if err != nil {
		var ce *controllerError
		if errors.As(err, &ce) && ce.kind == errUnavailable {
			c.reset()
		}
		return nil, "", err
	}
	return val, target.baseURL, nil
}

func (c *controllerClient) requestWrite(ctx context.Context, method, path string, body any, timeout time.Duration, allowEmpty bool) (any, error) {
	target, err := c.resolveTarget(ctx)
	if err != nil {
		return nil, err
	}
	val, err := c.doRequest(ctx, target, method, path, body, timeout, false, allowEmpty)
	if err != nil {
		var ce *controllerError
		if errors.As(err, &ce) && ce.kind == errUnavailable {
			c.reset()
		}
		return nil, err
	}
	return val, nil
}

func (c *controllerClient) updateProvider(ctx context.Context, providerName string) error {
	path := "/providers/proxies/" + url.PathEscape(providerName)
	_, err := c.requestWrite(ctx, http.MethodPut, path, nil, providerUpdateTimeout, true)
	return err
}

func (c *controllerClient) reloadConfigs(ctx context.Context, configPath string) error {
	_, err := c.requestWrite(
		ctx,
		http.MethodPut,
		"/configs?force=true",
		map[string]string{"path": configPath, "payload": ""},
		configReloadTimeout,
		true,
	)
	return err
}
