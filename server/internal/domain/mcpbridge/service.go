package mcpbridge

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

const (
	defaultPort        = 7341
	defaultSkillsDir   = "~/.agents/skills"
	perfReadTailBytes  = 128 * 1024
)

var defaultInstructionFilePaths = []string{"~/.gemini/GEMINI.md", "GEMINI.md"}

type ToolSwitches struct {
	RunCommand     bool `json:"run_command"`
	ReadFile       bool `json:"read_file"`
	EditFile       bool `json:"edit_file"`
	ListDirectory  bool `json:"list_directory"`
	WriteFile      bool `json:"write_file"`
	DisplayMessage bool `json:"DisplayMessage"`
}

type ToolSwitchesPatch struct {
	RunCommand     *bool `json:"run_command,omitempty"`
	ReadFile       *bool `json:"read_file,omitempty"`
	EditFile       *bool `json:"edit_file,omitempty"`
	ListDirectory  *bool `json:"list_directory,omitempty"`
	WriteFile      *bool `json:"write_file,omitempty"`
	DisplayMessage *bool `json:"DisplayMessage,omitempty"`
}

// UpstreamConfig represents either a stdio or HTTP upstream MCP server entry.
type UpstreamConfig struct {
	// Stdio fields
	Command string            `json:"command,omitempty"`
	Args    []string          `json:"args,omitempty"`
	Env     map[string]string `json:"env,omitempty"`
	Cwd     string            `json:"cwd,omitempty"`
	// HTTP fields
	URL     string            `json:"url,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	// Shared
	Disabled bool `json:"disabled,omitempty"`
}

type BridgeConfig struct {
	Port                 int                       `json:"port"`
	Token                string                    `json:"token"`
	WorkDir              string                    `json:"workDir"`
	SkillsDir            string                    `json:"skillsDir"`
	InstructionFiles     bool                      `json:"instructionFiles"`
	InstructionFilePaths []string                  `json:"instructionFilePaths"`
	CustomInstructions   string                    `json:"customInstructions"`
	Tools                ToolSwitches              `json:"tools"`
	McpServers           map[string]UpstreamConfig `json:"mcpServers"`
}

type ConfigUpdate struct {
	Port                 *int                      `json:"port,omitempty"`
	WorkDir              *string                   `json:"workDir,omitempty"`
	SkillsDir            *string                   `json:"skillsDir,omitempty"`
	InstructionFiles     *bool                     `json:"instructionFiles,omitempty"`
	InstructionFilePaths *[]string                 `json:"instructionFilePaths,omitempty"`
	CustomInstructions   *string                   `json:"customInstructions,omitempty"`
	Tools                *ToolSwitchesPatch        `json:"tools,omitempty"`
	McpServers           map[string]map[string]any `json:"mcpServers,omitempty"`
}

type StateResponse struct {
	Config     BridgeConfig `json:"config"`
	ConfigPath string       `json:"configPath"`
	Running    bool         `json:"running"`
}

type PerfLogResponse struct {
	Path      string `json:"path"`
	Content   string `json:"content"`
	SizeBytes int64  `json:"sizeBytes"`
}

func DefaultConfigPath() string {
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "windows" {
		base := os.Getenv("APPDATA")
		if base == "" {
			base = filepath.Join(home, "AppData", "Roaming")
		}
		return filepath.Join(base, "local-mcp-bridge-server", "config.json")
	}
	base := os.Getenv("XDG_CONFIG_HOME")
	if base == "" {
		base = filepath.Join(home, ".config")
	}
	return filepath.Join(base, "local-mcp-bridge-server", "config.json")
}

type Service struct {
	mu          sync.Mutex
	configPath  string
	perfLogPath string
}

func NewService(configPath, perfLogPath string) *Service {
	if configPath == "" {
		configPath = DefaultConfigPath()
	}
	if perfLogPath == "" {
		perfLogPath = filepath.Join(filepath.Dir(configPath), "perf.log")
	}
	return &Service{
		configPath:  configPath,
		perfLogPath: perfLogPath,
	}
}

func (s *Service) Close() error {
	return nil
}

func generateToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func isPortListening(port int) bool {
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 150*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func sanitizeTools(raw any) ToolSwitches {
	res := ToolSwitches{
		RunCommand:     true,
		ReadFile:       true,
		EditFile:       true,
		ListDirectory:  true,
		WriteFile:      true,
		DisplayMessage: true,
	}
	m, ok := raw.(map[string]any)
	if !ok {
		return res
	}
	boolNotFalse := func(key string) bool {
		v, exists := m[key]
		if !exists {
			return true
		}
		b, ok := v.(bool)
		if !ok {
			return true
		}
		return b
	}
	res.RunCommand = boolNotFalse("run_command")
	res.ReadFile = boolNotFalse("read_file")
	res.EditFile = boolNotFalse("edit_file")
	res.ListDirectory = boolNotFalse("list_directory")
	res.WriteFile = boolNotFalse("write_file")
	res.DisplayMessage = boolNotFalse("DisplayMessage")
	return res
}

func sanitizeServers(raw any) map[string]UpstreamConfig {
	out := make(map[string]UpstreamConfig)
	m, ok := raw.(map[string]any)
	if !ok {
		return out
	}
	for rawName, val := range m {
		name := strings.TrimSpace(rawName)
		if name == "" {
			continue
		}
		rec, ok := val.(map[string]any)
		if !ok {
			continue
		}
		disabled, _ := rec["disabled"].(bool)
		if urlStr, ok := rec["url"].(string); ok && strings.TrimSpace(urlStr) != "" {
			entry := UpstreamConfig{
				URL:      strings.TrimSpace(urlStr),
				Disabled: disabled,
			}
			if hdrRaw, ok := rec["headers"].(map[string]any); ok {
				hdrs := make(map[string]string)
				for k, v := range hdrRaw {
					if sv, ok := v.(string); ok {
						hdrs[k] = sv
					}
				}
				if len(hdrs) > 0 {
					entry.Headers = hdrs
				}
			}
			out[name] = entry
		} else if cmdStr, ok := rec["command"].(string); ok && strings.TrimSpace(cmdStr) != "" {
			entry := UpstreamConfig{
				Command:  strings.TrimSpace(cmdStr),
				Disabled: disabled,
			}
			if argsRaw, ok := rec["args"].([]any); ok {
				var args []string
				for _, item := range argsRaw {
					if sv, ok := item.(string); ok {
						args = append(args, sv)
					}
				}
				if len(args) > 0 {
					entry.Args = args
				}
			}
			if envRaw, ok := rec["env"].(map[string]any); ok {
				env := make(map[string]string)
				for k, v := range envRaw {
					if sv, ok := v.(string); ok {
						env[k] = sv
					}
				}
				if len(env) > 0 {
					entry.Env = env
				}
			}
			if cwdStr, ok := rec["cwd"].(string); ok && strings.TrimSpace(cwdStr) != "" {
				entry.Cwd = strings.TrimSpace(cwdStr)
			}
			out[name] = entry
		}
	}
	return out
}

func (s *Service) readRawAndConfig() (map[string]any, BridgeConfig, error) {
	raw := make(map[string]any)
	existed := false
	if data, err := os.ReadFile(s.configPath); err == nil {
		existed = true
		var parsed any
		if err := json.Unmarshal(data, &parsed); err != nil {
			return nil, BridgeConfig{}, fmt.Errorf("解析 MCP Bridge 配置失败: %w", err)
		}
		if m, ok := parsed.(map[string]any); ok {
			raw = m
		}
	} else if !os.IsNotExist(err) {
		return nil, BridgeConfig{}, err
	}

	tokenStr, ok := raw["token"].(string)
	keepToken := ok && len(tokenStr) >= 16
	token := tokenStr
	if !keepToken {
		token = generateToken()
	}

	port := defaultPort
	if pFloat, ok := raw["port"].(float64); ok {
		pInt := int(pFloat)
		if float64(pInt) == pFloat && pInt >= 1 && pInt <= 65535 {
			port = pInt
		}
	}

	workDir := ""
	if wd, ok := raw["workDir"].(string); ok {
		workDir = strings.TrimSpace(wd)
	}

	skillsDir := defaultSkillsDir
	if sd, ok := raw["skillsDir"].(string); ok && strings.TrimSpace(sd) != "" {
		skillsDir = strings.TrimSpace(sd)
	}

	instructionFiles := true
	if v, exists := raw["instructionFiles"]; exists {
		if b, ok := v.(bool); ok {
			instructionFiles = b
		}
	}

	var instructionFilePaths []string
	if arr, ok := raw["instructionFilePaths"].([]any); ok {
		instructionFilePaths = make([]string, 0, len(arr))
		for _, item := range arr {
			if sv, ok := item.(string); ok {
				trimmed := strings.TrimSpace(sv)
				if trimmed != "" {
					instructionFilePaths = append(instructionFilePaths, trimmed)
				}
			}
		}
	} else {
		instructionFilePaths = append([]string{}, defaultInstructionFilePaths...)
	}

	customInstructions := ""
	if ci, ok := raw["customInstructions"].(string); ok {
		customInstructions = ci
	}

	cfg := BridgeConfig{
		Port:                 port,
		Token:                token,
		WorkDir:              workDir,
		SkillsDir:            skillsDir,
		InstructionFiles:     instructionFiles,
		InstructionFilePaths: instructionFilePaths,
		CustomInstructions:   customInstructions,
		Tools:                sanitizeTools(raw["tools"]),
		McpServers:           sanitizeServers(raw["mcpServers"]),
	}

	if !existed || !keepToken {
		if err := s.writeConfig(raw, cfg); err != nil {
			return nil, BridgeConfig{}, err
		}
	}
	return raw, cfg, nil
}

func (s *Service) writeConfig(raw map[string]any, cfg BridgeConfig) error {
	if err := os.MkdirAll(filepath.Dir(s.configPath), 0o755); err != nil {
		return err
	}
	next := make(map[string]any, len(raw)+10)
	for k, v := range raw {
		next[k] = v
	}
	next["port"] = cfg.Port
	next["token"] = cfg.Token
	next["tools"] = cfg.Tools
	next["skillsDir"] = cfg.SkillsDir
	next["instructionFiles"] = cfg.InstructionFiles
	next["instructionFilePaths"] = cfg.InstructionFilePaths
	next["customInstructions"] = cfg.CustomInstructions
	next["mcpServers"] = cfg.McpServers
	if wd := strings.TrimSpace(cfg.WorkDir); wd != "" {
		next["workDir"] = wd
	} else {
		delete(next, "workDir")
	}
	data, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	if err := os.WriteFile(s.configPath, data, 0o600); err != nil {
		return err
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(s.configPath, 0o600)
	}
	return nil
}

func (s *Service) GetState() (StateResponse, error) {
	s.mu.Lock()
	_, cfg, err := s.readRawAndConfig()
	s.mu.Unlock()
	if err != nil {
		return StateResponse{}, err
	}
	return StateResponse{
		Config:     cfg,
		ConfigPath: s.configPath,
		Running:    isPortListening(cfg.Port),
	}, nil
}

func (s *Service) UpdateConfig(patch ConfigUpdate) (StateResponse, error) {
	s.mu.Lock()
	raw, current, err := s.readRawAndConfig()
	if err != nil {
		s.mu.Unlock()
		return StateResponse{}, err
	}

	next := current
	if patch.Port != nil {
		next.Port = *patch.Port
	}
	if patch.WorkDir != nil {
		next.WorkDir = strings.TrimSpace(*patch.WorkDir)
	}
	if patch.SkillsDir != nil {
		sd := strings.TrimSpace(*patch.SkillsDir)
		if sd == "" {
			sd = defaultSkillsDir
		}
		next.SkillsDir = sd
	}
	if patch.InstructionFiles != nil {
		next.InstructionFiles = *patch.InstructionFiles
	}
	if patch.InstructionFilePaths != nil {
		cleaned := make([]string, 0, len(*patch.InstructionFilePaths))
		for _, item := range *patch.InstructionFilePaths {
			if t := strings.TrimSpace(item); t != "" {
				cleaned = append(cleaned, t)
			}
		}
		next.InstructionFilePaths = cleaned
	}
	if patch.CustomInstructions != nil {
		next.CustomInstructions = *patch.CustomInstructions
	}
	if patch.Tools != nil {
		if patch.Tools.RunCommand != nil {
			next.Tools.RunCommand = *patch.Tools.RunCommand
		}
		if patch.Tools.ReadFile != nil {
			next.Tools.ReadFile = *patch.Tools.ReadFile
		}
		if patch.Tools.EditFile != nil {
			next.Tools.EditFile = *patch.Tools.EditFile
		}
		if patch.Tools.ListDirectory != nil {
			next.Tools.ListDirectory = *patch.Tools.ListDirectory
		}
		if patch.Tools.WriteFile != nil {
			next.Tools.WriteFile = *patch.Tools.WriteFile
		}
		if patch.Tools.DisplayMessage != nil {
			next.Tools.DisplayMessage = *patch.Tools.DisplayMessage
		}
	}
	if patch.McpServers != nil {
		asAny := make(map[string]any, len(patch.McpServers))
		for k, v := range patch.McpServers {
			asAny[k] = v
		}
		next.McpServers = sanitizeServers(asAny)
	}

	err = s.writeConfig(raw, next)
	s.mu.Unlock()
	if err != nil {
		return StateResponse{}, err
	}
	return StateResponse{
		Config:     next,
		ConfigPath: s.configPath,
		Running:    isPortListening(next.Port),
	}, nil
}

func (s *Service) RotateToken() (StateResponse, error) {
	s.mu.Lock()
	raw, current, err := s.readRawAndConfig()
	if err != nil {
		s.mu.Unlock()
		return StateResponse{}, err
	}
	next := current
	next.Token = generateToken()
	err = s.writeConfig(raw, next)
	s.mu.Unlock()
	if err != nil {
		return StateResponse{}, err
	}
	return StateResponse{
		Config:     next,
		ConfigPath: s.configPath,
		Running:    isPortListening(next.Port),
	}, nil
}

func (s *Service) GetPerfLog() (PerfLogResponse, error) {
	info, err := os.Stat(s.perfLogPath)
	if err != nil {
		if os.IsNotExist(err) {
			return PerfLogResponse{Path: s.perfLogPath, Content: "", SizeBytes: 0}, nil
		}
		return PerfLogResponse{}, err
	}
	data, err := os.ReadFile(s.perfLogPath)
	if err != nil {
		return PerfLogResponse{}, err
	}
	content := string(data)
	if len(data) > perfReadTailBytes {
		content = string(data[len(data)-perfReadTailBytes:])
	}
	return PerfLogResponse{
		Path:      s.perfLogPath,
		Content:   content,
		SizeBytes: info.Size(),
	}, nil
}

func (s *Service) ClearPerfLog() error {
	if err := os.Remove(s.perfLogPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}
