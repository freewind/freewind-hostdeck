package config

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

// Config holds all resolved runtime paths and environment settings.
// Values follow the exact same precedence as the original TS env.ts:
// process env > .env file > default paths relative to PROJECT_ROOT / HOME.
type Config struct {
	ProjectRoot              string
	WebDistDir               string
	DataDir                  string
	ModelsDir                string
	SettingsDatabaseFile     string
	CacheDatabaseFile        string
	PiAgentDir               string
	FlClashDataDir           string
	FlClashRuleSetsDir       string
	FileRoot                 string
	CaddyConfigFile          string
	CaddyBinary              string
	CaddyAdminURL            string
	CaddyLaunchdLabel        string
	CaddyBackupDir           string
	DatabaseBackupDir        string
	DatabaseBackupStateDir   string
	FlClashControllerURL     string
	FlClashSecret            string
	FlClashAutoDiscover      string
	MihomoTrafficURL         string
	ASRModel                 string
}

var (
	envOnce sync.Once
)

// FindProjectRoot walks upward from start until a directory containing package.json is found.
func FindProjectRoot(start string) (string, error) {
	dir, err := filepath.Abs(start)
	if err != nil {
		return "", err
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "package.json")); err == nil {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", errors.New("[hostdeck] 未向上找到 package.json，项目根定位失败")
		}
		dir = parent
	}
}

// LoadDotEnv loads KEY=VALUE pairs from <projectRoot>/.env without overriding existing process env vars.
func LoadDotEnv(projectRoot string) {
	envOnce.Do(func() {
		envFile := filepath.Join(projectRoot, ".env")
		f, err := os.Open(envFile)
		if err != nil {
			return
		}
		defer f.Close()

		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			line = strings.TrimPrefix(line, "export ")
			idx := strings.IndexByte(line, '=')
			if idx <= 0 {
				continue
			}
			key := strings.TrimSpace(line[:idx])
			val := strings.TrimSpace(line[idx+1:])
			if len(val) >= 2 && ((val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'')) {
				val = val[1 : len(val)-1]
			}
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, val)
			}
		}
	})
}

// Default ports compiled in so the single binary can run standalone without package.json.
var (
	DefaultDevPort  = 51509
	DefaultProdPort = 51510
)

// Load resolves Config using current working directory (or executable directory) to locate PROJECT_ROOT.
// If no package.json exists (standalone single-binary deployment), falls back to cwd.
func Load() (*Config, error) {
	cwd, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	root, err := FindProjectRoot(cwd)
	if err != nil {
		if exe, exeErr := os.Executable(); exeErr == nil {
			root, err = FindProjectRoot(filepath.Dir(exe))
		}
		if err != nil {
			root = cwd
		}
	}
	LoadDotEnv(root)
	return FromRoot(root), nil
}

// FromRoot builds Config anchored at an explicit projectRoot (handy for tests).
func FromRoot(root string) *Config {
	home, _ := os.UserHomeDir()
	dataDir := filepath.Join(root, "data")

	absOr := func(envKey, fallback string) string {
		if v := strings.TrimSpace(os.Getenv(envKey)); v != "" {
			if abs, err := filepath.Abs(v); err == nil {
				return abs
			}
			return v
		}
		abs, err := filepath.Abs(fallback)
		if err != nil {
			return fallback
		}
		return abs
	}

	envOr := func(envKey, fallback string) string {
		if v := os.Getenv(envKey); v != "" {
			return v
		}
		return fallback
	}

	return &Config{
		ProjectRoot:            root,
		WebDistDir:             filepath.Join(root, "dist"),
		DataDir:                dataDir,
		ModelsDir:              filepath.Join(dataDir, "models"),
		SettingsDatabaseFile:   absOr("HOSTDECK_SETTINGS_DB_FILE", filepath.Join(dataDir, "settings.sqlite3")),
		CacheDatabaseFile:      absOr("HOSTDECK_CACHE_DB_FILE", filepath.Join(dataDir, "cache.sqlite3")),
		PiAgentDir:             absOr("PI_CODING_AGENT_DIR", filepath.Join(home, ".pi", "agent")),
		FlClashDataDir:         absOr("FLCLASH_DATA_DIR", filepath.Join(home, "Library", "Application Support", "com.follow.clash")),
		FlClashRuleSetsDir:     absOr("FLCLASH_RULE_SETS_DIR", filepath.Join(dataDir, "flclash", "rule-sets")),
		FileRoot:               absOr("FILE_ROOT", "/"),
		CaddyConfigFile:        absOr("CADDY_CONFIG_FILE", filepath.Join(home, ".config", "caddy", "Caddyfile")),
		CaddyBinary:            absOr("CADDY_BINARY", filepath.Join(home, "bin", "caddy")),
		CaddyAdminURL:          envOr("CADDY_ADMIN_URL", "http://127.0.0.1:2019"),
		CaddyLaunchdLabel:      "com.freewind.caddy",
		CaddyBackupDir:         filepath.Join(dataDir, "caddy-backups"),
		DatabaseBackupDir:      absOr("HOSTDECK_BACKUP_DIR", filepath.Join(dataDir, "database-backups")),
		DatabaseBackupStateDir: absOr("HOSTDECK_BACKUP_STATE_DIR", filepath.Join(dataDir, "database-backup-state")),
		FlClashControllerURL:   os.Getenv("FLCLASH_CONTROLLER_URL"),
		FlClashSecret:          os.Getenv("FLCLASH_SECRET"),
		FlClashAutoDiscover:    os.Getenv("FLCLASH_AUTO_DISCOVER"),
		MihomoTrafficURL:       os.Getenv("MIHOMO_TRAFFIC_URL"),
		ASRModel:               os.Getenv("ASR_MODEL"),
	}
}

type packageJSON struct {
	Ports map[string]int `json:"ports"`
}

// ResolveConfiguredPorts reads ports.dev and ports.prod from package.json,
// falling back to compiled-in defaults when running as a standalone binary without package.json.
func ResolveConfiguredPorts(projectRoot string) (devPort, prodPort int, err error) {
	raw, err := os.ReadFile(filepath.Join(projectRoot, "package.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return DefaultDevPort, DefaultProdPort, nil
		}
		return 0, 0, fmt.Errorf("[hostdeck] 读取 package.json 失败: %w", err)
	}
	var pkg packageJSON
	if err := json.Unmarshal(raw, &pkg); err != nil {
		return 0, 0, fmt.Errorf("[hostdeck] 解析 package.json 失败: %w", err)
	}
	devPort = pkg.Ports["dev"]
	prodPort = pkg.Ports["prod"]
	if devPort <= 0 {
		return 0, 0, errors.New("[hostdeck] package.json 缺少合法的 ports.dev")
	}
	if prodPort <= 0 {
		return 0, 0, errors.New("[hostdeck] package.json 缺少合法的 ports.prod")
	}
	return devPort, prodPort, nil
}

// ResolveServerPort returns APP_PORT if set, otherwise package.json ports[mode].
func ResolveServerPort(projectRoot, mode string) (int, error) {
	if mode == "" {
		mode = "prod"
	}
	if raw, ok := os.LookupEnv("APP_PORT"); ok {
		p, err := strconv.Atoi(strings.TrimSpace(raw))
		if err != nil || p < 0 {
			return 0, fmt.Errorf("[hostdeck] APP_PORT 非法：%s", raw)
		}
		return p, nil
	}
	devPort, prodPort, err := ResolveConfiguredPorts(projectRoot)
	if err != nil {
		return 0, err
	}
	if mode == "dev" {
		return devPort, nil
	}
	return prodPort, nil
}
