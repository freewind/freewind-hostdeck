package cli

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// DefaultSearchDirs mirrors defaultCliSearchDirs in TS for non-login launchd environments.
func DefaultSearchDirs(homeDir string) []string {
	if homeDir == "" {
		homeDir, _ = os.UserHomeDir()
	}
	return []string{
		filepath.Join(homeDir, ".cargo", "bin"),
		filepath.Join(homeDir, ".local", "bin"),
		filepath.Join(homeDir, "bin"),
		"/opt/homebrew/bin",
		"/opt/homebrew/sbin",
		"/usr/local/bin",
		"/usr/local/sbin",
		"/usr/bin",
		"/bin",
		"/usr/sbin",
		"/sbin",
	}
}

// FindBin locates an external CLI executable, returning "" if not found.
func FindBin(command string, candidates ...string) string {
	for _, c := range candidates {
		c = strings.TrimSpace(c)
		if c != "" {
			if _, err := os.Stat(c); err == nil {
				return c
			}
		}
	}
	trimmed := strings.TrimSpace(command)
	if trimmed == "" {
		return ""
	}
	if strings.ContainsAny(trimmed, "/\\") {
		if _, err := os.Stat(trimmed); err == nil {
			return trimmed
		}
		return ""
	}
	seen := make(map[string]struct{})
	dirs := append(filepath.SplitList(os.Getenv("PATH")), DefaultSearchDirs("")...)
	for _, dir := range dirs {
		if dir == "" {
			continue
		}
		if _, ok := seen[dir]; ok {
			continue
		}
		seen[dir] = struct{}{}
		full := filepath.Join(dir, trimmed)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			return full
		}
	}
	return ""
}

// ResolveBin returns the resolved absolute path or falls back to the trimmed command name.
func ResolveBin(command string, candidates ...string) string {
	if found := FindBin(command, candidates...); found != "" {
		return found
	}
	return strings.TrimSpace(command)
}

type RunResult struct {
	Stdout   string
	Stderr   string
	ExitCode int
}

// Run executes a command with context timeout and returns stdout/stderr.
func Run(ctx context.Context, timeout time.Duration, command string, args ...string) (RunResult, error) {
	if timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	bin := ResolveBin(command)
	cmd := exec.CommandContext(ctx, bin, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	res := RunResult{
		Stdout: stdout.String(),
		Stderr: stderr.String(),
	}
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			res.ExitCode = exitErr.ExitCode()
		} else {
			res.ExitCode = -1
		}
		return res, fmt.Errorf("%s: %w", command, err)
	}
	return res, nil
}

// KillProcessResult matches KillProcessesResponse.results items.
type KillProcessResult struct {
	PID       int    `json:"pid"`
	Succeeded bool   `json:"succeeded"`
	Message   string `json:"message"`
}

// KillProcessesResponse matches KillProcessesResponse schema.
type KillProcessesResponse struct {
	Results []KillProcessResult `json:"results"`
}

// KillProcesses sends SIGTERM (or SIGKILL when force=true) to each PID, protecting PID <= 1 and self.
func KillProcesses(pids []int, force bool) KillProcessesResponse {
	self := os.Getpid()
	sig := syscall.SIGTERM
	if force {
		sig = syscall.SIGKILL
	}
	results := make([]KillProcessResult, 0, len(pids))
	for _, pid := range pids {
		if pid <= 1 || pid == self {
			results = append(results, KillProcessResult{
				PID:       pid,
				Succeeded: false,
				Message:   "该进程受保护，不能结束",
			})
			continue
		}
		if err := syscall.Kill(pid, sig); err != nil {
			results = append(results, KillProcessResult{
				PID:       pid,
				Succeeded: false,
				Message:   err.Error(),
			})
			continue
		}
		results = append(results, KillProcessResult{
			PID:       pid,
			Succeeded: true,
			Message:   "已发送结束信号",
		})
	}
	return KillProcessesResponse{Results: results}
}

// --- launchd helpers ---

type ServiceRuntime struct {
	Loaded       bool
	Running      bool
	PID          *int
	LastExitCode *int
	PlistPath    *string
}

func LaunchdTarget(domain string) string {
	if domain == "system" {
		return "system"
	}
	return fmt.Sprintf("gui/%d", os.Getuid())
}

func firstMeaningfulLine(text string) string {
	for _, raw := range strings.Split(text, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "command failed:") {
			continue
		}
		if strings.HasPrefix(strings.ToLower(line), "launchctl:") {
			line = strings.TrimSpace(line[len("launchctl:"):])
		}
		if line != "" {
			return line
		}
	}
	return ""
}

func RunLaunchctl(ctx context.Context, args ...string) (string, error) {
	res, err := Run(ctx, 10*time.Second, "/bin/launchctl", args...)
	if err != nil {
		if line := firstMeaningfulLine(res.Stderr); line != "" {
			return "", errors.New(line)
		}
		if line := firstMeaningfulLine(res.Stdout); line != "" {
			return "", errors.New(line)
		}
		return "", err
	}
	return res.Stdout, nil
}

var (
	reLaunchdPath     = regexp.MustCompile(`(?m)^\s*path = (.+)$`)
	reLaunchdRunning  = regexp.MustCompile(`(?m)^\s*state = running$`)
	reLaunchdPID      = regexp.MustCompile(`(?m)^\s*pid = (\d+)$`)
	reLaunchdExitCode = regexp.MustCompile(`(?m)^\s*last exit code = (-?\d+)$`)
	reLaunchdDisabled = regexp.MustCompile(`"([^"]+)" => (disabled|enabled)`)
)

func ParseLaunchdRuntime(text string) ServiceRuntime {
	rt := ServiceRuntime{
		Loaded:  true,
		Running: reLaunchdRunning.MatchString(text),
	}
	if m := reLaunchdPID.FindStringSubmatch(text); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			rt.PID = &v
		}
	}
	if m := reLaunchdExitCode.FindStringSubmatch(text); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			rt.LastExitCode = &v
		}
	}
	if m := reLaunchdPath.FindStringSubmatch(text); len(m) == 2 {
		if p := strings.TrimSpace(m[1]); p != "" {
			rt.PlistPath = &p
		}
	}
	return rt
}

func ReadLaunchdRuntime(ctx context.Context, domain, label string) ServiceRuntime {
	out, err := RunLaunchctl(ctx, "print", LaunchdTarget(domain)+"/"+label)
	if err != nil {
		return ServiceRuntime{}
	}
	return ParseLaunchdRuntime(out)
}

func ReadLaunchdDisabledMap(ctx context.Context, domain string) map[string]bool {
	m := make(map[string]bool)
	out, err := RunLaunchctl(ctx, "print-disabled", LaunchdTarget(domain))
	if err != nil {
		return m
	}
	for _, match := range reLaunchdDisabled.FindAllStringSubmatch(out, -1) {
		if len(match) == 3 {
			m[match[1]] = match[2] == "disabled"
		}
	}
	return m
}

// --- file actions ---

func ResolveTrashDir(override string) string {
	if v := strings.TrimSpace(override); v != "" {
		abs, _ := filepath.Abs(v)
		return abs
	}
	if v := strings.TrimSpace(os.Getenv("HOSTDECK_TRASH_DIR")); v != "" {
		abs, _ := filepath.Abs(v)
		return abs
	}
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "linux" {
		return filepath.Join(home, ".local", "share", "Trash", "files")
	}
	return filepath.Join(home, ".Trash")
}

func RevealInFinder(ctx context.Context, target string) (string, error) {
	if !filepath.IsAbs(target) {
		return "", errors.New("路径必须是绝对路径")
	}
	if _, err := os.Stat(target); err != nil {
		return "", fmt.Errorf("路径不存在：%s", target)
	}
	if runtime.GOOS != "darwin" {
		return "", errors.New("当前系统不是 macOS，不支持在访达中显示")
	}
	if _, err := Run(ctx, 10*time.Second, "/usr/bin/open", "-R", target); err != nil {
		return "", err
	}
	return "已在访达中显示：" + target, nil
}

func MoveToTrashWithDest(target, trashDirOverride string) (string, string, error) {
	if !filepath.IsAbs(target) {
		return "", "", errors.New("路径必须是绝对路径")
	}
	info, err := os.Lstat(target)
	if err != nil {
		return "", "", fmt.Errorf("路径不存在：%s", target)
	}
	trashDir := ResolveTrashDir(trashDirOverride)
	if target == trashDir || strings.HasPrefix(target, trashDir+string(os.PathSeparator)) {
		return "", "", errors.New("该路径已在废纸篓中")
	}
	if err := os.MkdirAll(trashDir, 0o755); err != nil {
		return "", "", err
	}
	baseName := filepath.Base(target)
	dest := filepath.Join(trashDir, baseName)
	if _, err := os.Lstat(dest); err == nil {
		b := make([]byte, 2)
		_, _ = rand.Read(b)
		stamp := time.Now().UTC().Format("20060102150405")
		dest = filepath.Join(trashDir, fmt.Sprintf("%s-%s-%s", stamp, hex.EncodeToString(b), baseName))
	}
	if err := os.Rename(target, dest); err != nil {
		if errors.Is(err, syscall.EXDEV) {
			if err := copyPathRecursive(target, dest); err != nil {
				return "", "", err
			}
			if err := os.RemoveAll(target); err != nil {
				return "", "", err
			}
		} else {
			return "", "", err
		}
	}
	suffix := ""
	if info.IsDir() {
		suffix = "（目录）"
	}
	return dest, fmt.Sprintf("已移到废纸篓：%s%s", target, suffix), nil
}

func MoveToTrash(target, trashDirOverride string) (string, error) {
	_, msg, err := MoveToTrashWithDest(target, trashDirOverride)
	return msg, err
}

func RestoreFromTrash(trashPath, sourcePath, trashDirOverride string) error {
	if !filepath.IsAbs(trashPath) || !filepath.IsAbs(sourcePath) {
		return errors.New("路径必须是绝对路径")
	}
	trashDir := ResolveTrashDir(trashDirOverride)
	cleanTrash := filepath.Clean(trashPath)
	cleanSource := filepath.Clean(sourcePath)
	if !strings.HasPrefix(cleanTrash, trashDir+string(os.PathSeparator)) {
		return errors.New("源路径不在废纸篓中")
	}
	if cleanSource == trashDir || strings.HasPrefix(cleanSource, trashDir+string(os.PathSeparator)) {
		return errors.New("目标路径不能位于废纸篓中")
	}
	if _, err := os.Lstat(cleanTrash); err != nil {
		return fmt.Errorf("废纸篓中未找到文件：%s", cleanTrash)
	}
	if _, err := os.Lstat(cleanSource); err == nil {
		return fmt.Errorf("目标路径已存在：%s", cleanSource)
	}
	if err := os.MkdirAll(filepath.Dir(cleanSource), 0o755); err != nil {
		return err
	}
	if err := os.Rename(cleanTrash, cleanSource); err != nil {
		if errors.Is(err, syscall.EXDEV) {
			if err := copyPathRecursive(cleanTrash, cleanSource); err != nil {
				return err
			}
			return os.RemoveAll(cleanTrash)
		}
		return err
	}
	return nil
}

func copyPathRecursive(src, dst string) error {
	info, err := os.Lstat(src)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		link, err := os.Readlink(src)
		if err != nil {
			return err
		}
		return os.Symlink(link, dst)
	}
	if info.IsDir() {
		if err := os.MkdirAll(dst, info.Mode().Perm()); err != nil {
			return err
		}
		entries, err := os.ReadDir(src)
		if err != nil {
			return err
		}
		for _, e := range entries {
			if err := copyPathRecursive(filepath.Join(src, e.Name()), filepath.Join(dst, e.Name())); err != nil {
				return err
			}
		}
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, info.Mode().Perm())
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}
