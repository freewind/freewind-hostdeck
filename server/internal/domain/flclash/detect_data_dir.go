package flclash

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"hostdeck/server/internal/config"
)

func parseMihomoArgsForDir(args []string) string {
	for i := 0; i < len(args); i++ {
		arg := strings.TrimSpace(args[i])
		switch {
		case arg == "-d" && i+1 < len(args):
			return strings.TrimSpace(args[i+1])
		case strings.HasPrefix(arg, "-d="):
			return strings.TrimSpace(strings.TrimPrefix(arg, "-d="))
		case strings.HasPrefix(arg, "-d") && len(arg) > 2:
			return strings.TrimSpace(arg[2:])
		case arg == "-f" && i+1 < len(args):
			return filepath.Dir(strings.TrimSpace(args[i+1]))
		case strings.HasPrefix(arg, "-f="):
			return filepath.Dir(strings.TrimSpace(strings.TrimPrefix(arg, "-f=")))
		case strings.HasPrefix(arg, "-f") && len(arg) > 2:
			return filepath.Dir(strings.TrimSpace(arg[2:]))
		}
	}
	return ""
}

func detectRunningMihomoDir() string {
	if runtime.GOOS != "linux" {
		return ""
	}
	if entries, err := os.ReadDir("/proc"); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() { continue }
			if _, err := strconv.Atoi(entry.Name()); err != nil { continue }
			raw, err := os.ReadFile(filepath.Join("/proc", entry.Name(), "cmdline"))
			if err != nil || len(raw) == 0 { continue }
			parts := strings.Split(string(raw), string(byte(0)))
			if len(parts) == 0 { continue }
			binName := filepath.Base(strings.TrimSpace(parts[0]))
			if binName != "mihomo" && binName != "clash" && binName != "clash-meta" { continue }
			if dir := parseMihomoArgsForDir(parts[1:]); dir != "" {
				if abs, err := filepath.Abs(dir); err == nil { return abs }
				return dir
			}
		}
	}
	if out, err := exec.Command("pgrep", "-fa", "mihomo").Output(); err == nil {
		for _, line := range strings.Split(string(out), "\n") {
			fields := strings.Fields(line)
			if len(fields) < 2 { continue }
			binName := filepath.Base(fields[1])
			if binName != "mihomo" && binName != "clash" && binName != "clash-meta" { continue }
			if dir := parseMihomoArgsForDir(fields[2:]); dir != "" {
				if abs, err := filepath.Abs(dir); err == nil { return abs }
				return dir
			}
		}
	}
	return ""
}

func detectDefaultDataDir(cfg *config.Config) string {
	if envDir := strings.TrimSpace(os.Getenv("FLCLASH_DATA_DIR")); envDir != "" {
		if abs, err := filepath.Abs(envDir); err == nil { return abs }
		return envDir
	}
	if cfg != nil && cfg.FlClashDataDir != "" && runtime.GOOS == "darwin" { return cfg.FlClashDataDir }
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "darwin" { return filepath.Join(home, "Library", "Application Support", "com.follow.clash") }
	if runningDir := detectRunningMihomoDir(); runningDir != "" { return runningDir }
	candidates := []string{
		filepath.Join(home, ".config", "mihomo"),
		"/etc/mihomo",
		filepath.Join(home, ".config", "flclash"),
		filepath.Join(home, ".config", "clash"),
	}
	for _, dir := range candidates {
		if _, err := os.Stat(filepath.Join(dir, "config.yaml")); err == nil { return dir }
	}
	for _, dir := range candidates {
		if _, err := os.Stat(dir); err == nil { return dir }
	}
	return candidates[0]
}
