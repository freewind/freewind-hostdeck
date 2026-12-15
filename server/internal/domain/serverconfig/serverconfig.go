package serverconfig

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"hostdeck/server/internal/cli"
	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
	"hostdeck/server/internal/httpx"
)

const localRowID = "local"

const schemaSQL = `
CREATE TABLE IF NOT EXISTS server_feature_config (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`

// FeatureKeys mirrors src/shared/features.ts FEATURE_KEYS in exact order.
var FeatureKeys = []string{
	"overview",
	"files",
	"fs-index",
	"processes",
	"traffic",
	"ports",
	"media",
	"pi",
	"gemini",
	"ai-topics",
	"ai-call",
	"mcp-servers",
	"mcp-bridge",
	"frp",
	"caddy",
	"flclash",
	"mihomo-traffic",
	"system-services",
	"docker",
	"database",
	"hardware",
	"permissions",
	"certificates",
	"hosts",
}

var FeatureLabels = map[string]string{
	"overview":        "概览",
	"files":           "文件管理",
	"fs-index":        "文件索引",
	"processes":       "进程管理",
	"traffic":         "流量监控",
	"ports":           "端口管理",
	"media":           "媒体库",
	"pi":              "Pi Agent",
	"gemini":          "Gemini",
	"ai-topics":       "AI 话题",
	"ai-call":         "AI 通话",
	"mcp-servers":     "MCP Servers",
	"mcp-bridge":      "MCP Bridge",
	"frp":             "FRP 内网穿透",
	"caddy":           "Caddy 网关",
	"flclash":         "Mihomo/FLClash",
	"mihomo-traffic":  "Mihomo 流量分析",
	"system-services": "系统服务",
	"docker":          "Docker",
	"database":        "数据库",
	"hardware":        "硬件",
	"permissions":     "权限矩阵",
	"certificates":    "本机证书",
	"hosts":           "主机设置",
}

var alwaysEnabledFeatures = map[string]bool{
	"overview": true,
	"hosts":    true,
}

var validFeatureKeys = func() map[string]bool {
	m := make(map[string]bool, len(FeatureKeys))
	for _, k := range FeatureKeys {
		m[k] = true
	}
	return m
}()

type ServerFlClashConfig struct {
	Enabled       *bool  `json:"enabled"`
	DataDir       string `json:"dataDir"`
	ControllerURL string `json:"controllerUrl"`
	Secret        string `json:"secret"`
}

type ServerMihomoTrafficConfig struct {
	Enabled    *bool  `json:"enabled"`
	ServiceURL string `json:"serviceUrl"`
}

type ServerFrpConfig struct {
	Enabled     *bool  `json:"enabled"`
	ServiceName string `json:"serviceName"`
	BinaryPath  string `json:"binaryPath"`
	ConfigPath  string `json:"configPath"`
}

type ServerCaddyConfig struct {
	Enabled     *bool  `json:"enabled"`
	ServiceName string `json:"serviceName"`
	BinaryPath  string `json:"binaryPath"`
	ConfigFile  string `json:"configFile"`
	AdminURL    string `json:"adminUrl"`
}

type ServerFilesConfig struct {
	RootPath    string `json:"rootPath"`
	DefaultPath string `json:"defaultPath"`
}

type ServerPiConfig struct {
	AgentDir string `json:"agentDir"`
}

type ServerConfigSettings struct {
	DisabledFeatures []string            `json:"disabledFeatures"`
	FlClash          ServerFlClashConfig       `json:"flclash"`
	MihomoTraffic    ServerMihomoTrafficConfig `json:"mihomoTraffic"`
	Frp              ServerFrpConfig     `json:"frp"`
	Caddy            ServerCaddyConfig   `json:"caddy"`
	Files            ServerFilesConfig   `json:"files"`
	Pi               ServerPiConfig      `json:"pi"`
}

type FeatureCapability struct {
	Key       string  `json:"key"`
	Label     string  `json:"label"`
	Available bool    `json:"available"`
	Enabled   bool    `json:"enabled"`
	Reason    *string `json:"reason"`
}

type ServerConfigResponse struct {
	Platform string               `json:"platform"`
	OSLabel  string               `json:"osLabel"`
	Hostname string               `json:"hostname"`
	HomeDir  string               `json:"homeDir"`
	Features []FeatureCapability  `json:"features"`
	Config   ServerConfigSettings `json:"config"`
}

type EffectiveFlClashSettings struct {
	DataDir       string
	ControllerURL string
	Secret        string
}

type EffectiveCaddySettings struct {
	ConfigFile  string
	BinaryPath  string
	AdminURL    string
	ServiceName string
}

type EffectiveFrpSettings struct {
	ServiceName string
	BinaryPath  string
	ConfigPath  string
}

type EffectiveFilesSettings struct {
	RootPath    string
	DefaultPath string
}

func DefaultServerConfig() ServerConfigSettings {
	return ServerConfigSettings{
		DisabledFeatures: []string{},
	}
}

func validateAndNormalize(in ServerConfigSettings) (ServerConfigSettings, error) {
	checkLen := func(val string, maxLen int, field string) (string, error) {
		trimmed := strings.TrimSpace(val)
		if len([]rune(trimmed)) > maxLen {
			return "", httpx.BadRequest(fmt.Sprintf("%s 长度不能超过 %d 个字符", field, maxLen))
		}
		return trimmed, nil
	}

	var err error
	if in.FlClash.DataDir, err = checkLen(in.FlClash.DataDir, 512, "flclash.dataDir"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.FlClash.ControllerURL, err = checkLen(in.FlClash.ControllerURL, 512, "flclash.controllerUrl"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.FlClash.Secret, err = checkLen(in.FlClash.Secret, 512, "flclash.secret"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.MihomoTraffic.ServiceURL, err = checkLen(in.MihomoTraffic.ServiceURL, 512, "mihomoTraffic.serviceUrl"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Frp.ServiceName, err = checkLen(in.Frp.ServiceName, 256, "frp.serviceName"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Frp.BinaryPath, err = checkLen(in.Frp.BinaryPath, 512, "frp.binaryPath"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Frp.ConfigPath, err = checkLen(in.Frp.ConfigPath, 512, "frp.configPath"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Caddy.ServiceName, err = checkLen(in.Caddy.ServiceName, 256, "caddy.serviceName"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Caddy.BinaryPath, err = checkLen(in.Caddy.BinaryPath, 512, "caddy.binaryPath"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Caddy.ConfigFile, err = checkLen(in.Caddy.ConfigFile, 512, "caddy.configFile"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Caddy.AdminURL, err = checkLen(in.Caddy.AdminURL, 512, "caddy.adminUrl"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Files.RootPath, err = checkLen(in.Files.RootPath, 512, "files.rootPath"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Files.DefaultPath, err = checkLen(in.Files.DefaultPath, 512, "files.defaultPath"); err != nil {
		return ServerConfigSettings{}, err
	}
	if in.Pi.AgentDir, err = checkLen(in.Pi.AgentDir, 512, "pi.agentDir"); err != nil {
		return ServerConfigSettings{}, err
	}

	seen := make(map[string]bool)
	disabled := make([]string, 0, len(in.DisabledFeatures))
	for _, k := range in.DisabledFeatures {
		if !validFeatureKeys[k] {
			return ServerConfigSettings{}, httpx.BadRequest("未知功能标识：" + k)
		}
		if alwaysEnabledFeatures[k] || seen[k] {
			continue
		}
		seen[k] = true
		disabled = append(disabled, k)
	}
	in.DisabledFeatures = disabled
	return in, nil
}

type Service struct {
	cfg *config.Config
	db  *sql.DB
}

// NewService opens settings.sqlite3 and ensures server_feature_config exists.
func NewService(cfg *config.Config) (*Service, error) {
	conn, err := db.Open(cfg.SettingsDatabaseFile)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(schemaSQL); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return &Service{cfg: cfg, db: conn}, nil
}

func (s *Service) Close() error {
	if s.db != nil {
		return s.db.Close()
	}
	return nil
}

func (s *Service) GetConfig() ServerConfigSettings {
	var rawJSON string
	err := s.db.QueryRow("SELECT config_json FROM server_feature_config WHERE id = ?", localRowID).Scan(&rawJSON)
	if err != nil {
		return DefaultServerConfig()
	}

	var rawMap map[string]any
	if err := json.Unmarshal([]byte(rawJSON), &rawMap); err != nil {
		return DefaultServerConfig()
	}

	if rawList, ok := rawMap["disabledFeatures"].([]any); ok {
		legacy := make(map[string]bool)
		var cleaned []string
		seen := make(map[string]bool)
		for _, item := range rawList {
			str, ok := item.(string)
			if !ok {
				continue
			}
			legacy[str] = true
			if validFeatureKeys[str] && !seen[str] {
				seen[str] = true
				cleaned = append(cleaned, str)
			}
		}
		if legacy["photos"] && legacy["videos"] && legacy["music"] && !seen["media"] {
			cleaned = append(cleaned, "media")
		}
		rawMap["disabledFeatures"] = cleaned
	}

	reEncoded, err := json.Marshal(rawMap)
	if err != nil {
		return DefaultServerConfig()
	}
	parsed := DefaultServerConfig()
	if err := json.Unmarshal(reEncoded, &parsed); err != nil {
		return DefaultServerConfig()
	}
	normalized, err := validateAndNormalize(parsed)
	if err != nil {
		return DefaultServerConfig()
	}
	return normalized
}

func (s *Service) UpdateConfig(input ServerConfigSettings) (ServerConfigSettings, error) {
	normalized, err := validateAndNormalize(input)
	if err != nil {
		return ServerConfigSettings{}, err
	}
	payload, err := json.Marshal(normalized)
	if err != nil {
		return ServerConfigSettings{}, err
	}
	now := time.Now().UnixMilli()
	_, err = s.db.Exec(
		`INSERT INTO server_feature_config (id, config_json, updated_at)
		 VALUES (?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   config_json = excluded.config_json,
		   updated_at = excluded.updated_at`,
		localRowID, string(payload), now,
	)
	if err != nil {
		return ServerConfigSettings{}, err
	}
	return normalized, nil
}

func existsPath(p string) bool {
	if p == "" {
		return false
	}
	_, err := os.Stat(p)
	return err == nil
}

func absPath(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		return p
	}
	return abs
}

var rePrettyName = regexp.MustCompile(`(?m)^PRETTY_NAME=(?:"([^"]+)"|(\S+))`)

func resolveOSLabel(platform string) string {
	if platform == "linux" {
		if raw, err := os.ReadFile("/etc/os-release"); err == nil {
			if m := rePrettyName.FindSubmatch(raw); len(m) >= 3 {
				if len(m[1]) > 0 {
					return string(m[1])
				}
				if len(m[2]) > 0 {
					return string(m[2])
				}
			}
		}
		return "Linux"
	}
	if platform == "darwin" {
		return "macOS"
	}
	return platform
}

func detectDefaultFlClashDataDir(platform, home string) string {
	if v := strings.TrimSpace(os.Getenv("FLCLASH_DATA_DIR")); v != "" {
		return absPath(v)
	}
	if platform == "darwin" {
		return filepath.Join(home, "Library", "Application Support", "com.follow.clash")
	}
	candidates := []string{
		filepath.Join(home, ".config", "mihomo"),
		"/etc/mihomo",
		filepath.Join(home, ".config", "flclash"),
		filepath.Join(home, ".config", "clash"),
	}
	for _, dir := range candidates {
		if existsPath(filepath.Join(dir, "config.yaml")) {
			return dir
		}
	}
	for _, dir := range candidates {
		if existsPath(dir) {
			return dir
		}
	}
	return candidates[0]
}

func (s *Service) ResolveEffectiveFlClashSettings() EffectiveFlClashSettings {
	return s.resolveEffectiveFlClash(s.GetConfig())
}

func (s *Service) resolveEffectiveFlClash(cfg ServerConfigSettings) EffectiveFlClashSettings {
	home, _ := os.UserHomeDir()
	dataDir := strings.TrimSpace(cfg.FlClash.DataDir)
	if dataDir != "" {
		dataDir = absPath(dataDir)
	} else {
		dataDir = detectDefaultFlClashDataDir(runtime.GOOS, home)
	}
	ctrlURL := strings.TrimSpace(cfg.FlClash.ControllerURL)
	if ctrlURL == "" {
		ctrlURL = strings.TrimSpace(s.cfg.FlClashControllerURL)
	}
	secret := strings.TrimSpace(cfg.FlClash.Secret)
	if secret == "" {
		secret = strings.TrimSpace(s.cfg.FlClashSecret)
	}
	return EffectiveFlClashSettings{
		DataDir:       dataDir,
		ControllerURL: ctrlURL,
		Secret:        secret,
	}
}

func (s *Service) ResolveEffectiveCaddySettings() EffectiveCaddySettings {
	return s.resolveEffectiveCaddy(s.GetConfig())
}

func (s *Service) resolveEffectiveCaddy(cfg ServerConfigSettings) EffectiveCaddySettings {
	home, _ := os.UserHomeDir()
	detectedBin := cli.FindBin(
		"caddy",
		"/usr/bin/caddy",
		"/usr/local/bin/caddy",
		"/opt/homebrew/bin/caddy",
		filepath.Join(home, "bin", "caddy"),
	)
	detectedConfig := s.cfg.CaddyConfigFile
	if !existsPath(detectedConfig) && existsPath("/etc/caddy/Caddyfile") {
		detectedConfig = "/etc/caddy/Caddyfile"
	}

	configFile := strings.TrimSpace(cfg.Caddy.ConfigFile)
	if configFile != "" {
		configFile = absPath(configFile)
	} else {
		configFile = detectedConfig
	}
	binaryPath := strings.TrimSpace(cfg.Caddy.BinaryPath)
	if binaryPath != "" {
		binaryPath = absPath(binaryPath)
	} else if detectedBin != "" {
		binaryPath = detectedBin
	} else {
		binaryPath = s.cfg.CaddyBinary
	}
	adminURL := strings.TrimSpace(cfg.Caddy.AdminURL)
	if adminURL == "" {
		adminURL = s.cfg.CaddyAdminURL
	}
	serviceName := strings.TrimSpace(cfg.Caddy.ServiceName)
	if serviceName == "" {
		if runtime.GOOS == "darwin" {
			serviceName = s.cfg.CaddyLaunchdLabel
		} else {
			serviceName = "caddy"
		}
	}
	return EffectiveCaddySettings{
		ConfigFile:  configFile,
		BinaryPath:  binaryPath,
		AdminURL:    adminURL,
		ServiceName: serviceName,
	}
}

func (s *Service) ResolveEffectiveFrpSettings() EffectiveFrpSettings {
	return s.resolveEffectiveFrp(s.GetConfig())
}

func (s *Service) resolveEffectiveFrp(cfg ServerConfigSettings) EffectiveFrpSettings {
	home, _ := os.UserHomeDir()
	detectedBin := cli.FindBin("frpc", "/opt/homebrew/bin/frpc", "/usr/local/bin/frpc", "/usr/bin/frpc")
	detectedConfig := ""
	if existsPath("/etc/frp/frpc.toml") {
		detectedConfig = "/etc/frp/frpc.toml"
	} else if p := filepath.Join(home, ".config", "frp", "frpc.toml"); existsPath(p) {
		detectedConfig = p
	}
	serviceName := strings.TrimSpace(cfg.Frp.ServiceName)
	if serviceName == "" {
		if runtime.GOOS == "darwin" {
			serviceName = "com.pengli.frpc-xianyu"
		} else {
			serviceName = "frpc"
		}
	}
	binaryPath := strings.TrimSpace(cfg.Frp.BinaryPath)
	if binaryPath == "" {
		binaryPath = detectedBin
	}
	configPath := strings.TrimSpace(cfg.Frp.ConfigPath)
	if configPath == "" {
		configPath = detectedConfig
	}
	return EffectiveFrpSettings{
		ServiceName: serviceName,
		BinaryPath:  binaryPath,
		ConfigPath:  configPath,
	}
}

func (s *Service) ResolveEffectiveFilesSettings() EffectiveFilesSettings {
	cfg := s.GetConfig()
	rootPath := strings.TrimSpace(cfg.Files.RootPath)
	if rootPath != "" {
		rootPath = absPath(rootPath)
	} else {
		rootPath = s.cfg.FileRoot
	}
	defaultPath := strings.TrimSpace(cfg.Files.DefaultPath)
	if defaultPath != "" {
		defaultPath = absPath(defaultPath)
	}
	return EffectiveFilesSettings{
		RootPath:    rootPath,
		DefaultPath: defaultPath,
	}
}

func (s *Service) ResolveEffectivePiAgentDir() string {
	cfg := s.GetConfig()
	if v := strings.TrimSpace(cfg.Pi.AgentDir); v != "" {
		return absPath(v)
	}
	return s.cfg.PiAgentDir
}

func (s *Service) ResolveMihomoTrafficURL(cfg ServerConfigSettings) (url string, configured bool) {
	if v := strings.TrimRight(strings.TrimSpace(cfg.MihomoTraffic.ServiceURL), "/"); v != "" {
		return v, true
	}
	if s.cfg != nil {
		if v := strings.TrimRight(strings.TrimSpace(s.cfg.MihomoTrafficURL), "/"); v != "" {
			return v, true
		}
	}
	return "http://127.0.0.1:9091", false
}

type probeResult struct {
	available       bool
	reason          *string
	explicitEnabled *bool
}

func strPtr(s string) *string { return &s }

func (s *Service) probeFeature(key string, cfg ServerConfigSettings, platform string) probeResult {
	switch key {
	case "permissions":
		if platform == "darwin" {
			return probeResult{available: true}
		}
		return probeResult{available: false, reason: strPtr("仅支持 macOS（依赖系统 TCC 权限数据库）")}
	case "certificates":
		if platform == "darwin" {
			return probeResult{available: true}
		}
		return probeResult{available: false, reason: strPtr("仅支持 macOS（依赖系统钥匙串）")}
	case "traffic":
		if platform == "darwin" {
			return probeResult{available: true}
		}
		return probeResult{available: false, reason: strPtr("Linux 暂不支持进程级流量采样（可在概览查看网卡实时速率）")}
	case "docker":
		if cli.FindBin("docker", "/usr/local/bin/docker", "/opt/homebrew/bin/docker", "/usr/bin/docker") != "" {
			return probeResult{available: true}
		}
		return probeResult{available: false, reason: strPtr("当前主机未检测到 docker 命令")}
	case "flclash":
		eff := s.resolveEffectiveFlClash(cfg)
		hasConfig := existsPath(filepath.Join(eff.DataDir, "config.yaml"))
		available := eff.ControllerURL != "" || hasConfig
		var reason *string
		if !available {
			reason = strPtr(fmt.Sprintf("未检测到代理配置文件（%s）或控制器地址", filepath.Join(eff.DataDir, "config.yaml")))
		}
		return probeResult{available: available, explicitEnabled: cfg.FlClash.Enabled, reason: reason}
	case "frp":
		eff := s.resolveEffectiveFrp(cfg)
		home, _ := os.UserHomeDir()
		macPlist := filepath.Join(home, "Library", "LaunchAgents", eff.ServiceName+".plist")
		hasMacPlist := platform == "darwin" && existsPath(macPlist)
		hasConfigFile := eff.ConfigPath != "" && existsPath(eff.ConfigPath)
		available := hasMacPlist || hasConfigFile
		var reason *string
		if !available {
			reason = strPtr("未检测到 frpc 服务配置或配置文件")
		}
		return probeResult{available: available, explicitEnabled: cfg.Frp.Enabled, reason: reason}
	case "caddy":
		eff := s.resolveEffectiveCaddy(cfg)
		available := existsPath(eff.ConfigFile) || existsPath(eff.BinaryPath)
		var reason *string
		if !available {
			reason = strPtr("未检测到 Caddy 可执行文件或 Caddyfile")
		}
		return probeResult{available: available, explicitEnabled: cfg.Caddy.Enabled, reason: reason}
	case "mihomo-traffic":
		return probeResult{available: true, explicitEnabled: cfg.MihomoTraffic.Enabled}
	default:
		return probeResult{available: true}
	}
}

func (s *Service) BuildResponse() ServerConfigResponse {
	platform := runtime.GOOS
	cfg := s.GetConfig()
	disabledSet := make(map[string]bool, len(cfg.DisabledFeatures))
	for _, k := range cfg.DisabledFeatures {
		disabledSet[k] = true
	}

	features := make([]FeatureCapability, 0, len(FeatureKeys))
	for _, key := range FeatureKeys {
		probed := s.probeFeature(key, cfg, platform)
		label := FeatureLabels[key]
		if alwaysEnabledFeatures[key] {
			features = append(features, FeatureCapability{
				Key:       key,
				Label:     label,
				Available: true,
				Enabled:   true,
				Reason:    nil,
			})
			continue
		}
		if disabledSet[key] || (probed.explicitEnabled != nil && !*probed.explicitEnabled) {
			features = append(features, FeatureCapability{
				Key:       key,
				Label:     label,
				Available: probed.available,
				Enabled:   false,
				Reason:    strPtr("已在当前主机配置中关闭"),
			})
			continue
		}
		platformSupports := platform == "darwin" || (key != "permissions" && key != "traffic")
		if probed.explicitEnabled != nil && *probed.explicitEnabled && platformSupports {
			features = append(features, FeatureCapability{
				Key:       key,
				Label:     label,
				Available: probed.available,
				Enabled:   true,
				Reason:    probed.reason,
			})
			continue
		}
		features = append(features, FeatureCapability{
			Key:       key,
			Label:     label,
			Available: probed.available,
			Enabled:   probed.available,
			Reason:    probed.reason,
		})
	}

	hostname, _ := os.Hostname()
	homeDir, _ := os.UserHomeDir()
	return ServerConfigResponse{
		Platform: platform,
		OSLabel:  resolveOSLabel(platform),
		Hostname: hostname,
		HomeDir:  homeDir,
		Features: features,
		Config:   cfg,
	}
}

// RegisterRoutes mounts GET and PUT /api/server-config.
// onUpdated (optional) is invoked after a successful PUT (e.g. to reset FlClash controller cache).
func RegisterRoutes(mux *http.ServeMux, svc *Service, onUpdated func()) {
	mux.HandleFunc("GET /api/server-config", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, svc.BuildResponse())
	})

	mux.HandleFunc("PUT /api/server-config", func(w http.ResponseWriter, r *http.Request) {
		body := DefaultServerConfig()
		if err := httpx.DecodeJSON(r, &body); err != nil {
			httpx.WriteError(w, err)
			return
		}
		if _, err := svc.UpdateConfig(body); err != nil {
			var pub *httpx.PublicError
			if errors.As(err, &pub) && pub.Status == http.StatusBadRequest {
				httpx.WriteError(w, pub)
				return
			}
			httpx.WriteJSON(w, http.StatusInternalServerError, httpx.ErrorBody{Message: err.Error()})
			return
		}
		if onUpdated != nil {
			onUpdated()
		}
		httpx.WriteJSON(w, http.StatusOK, svc.BuildResponse())
	})
}
