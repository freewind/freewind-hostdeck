package permissions

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
)

const swiftcPath = "/usr/bin/swiftc"

type csreqVerifyInput struct {
	Key         string `json:"key"`
	Path        string `json:"path"`
	CsreqBase64 string `json:"csreqBase64"`
}

type helperManager struct {
	sourcePath string
	binaryPath string

	compileMu sync.Mutex

	dragMu        sync.Mutex
	activeDragPID int
}

func newHelperManager(projectRoot, dataDir string) *helperManager {
	return &helperManager{
		sourcePath: filepath.Join(projectRoot, "server", "internal", "domain", "permissions", "helper", "permission-helper.swift"),
		binaryPath: filepath.Join(dataDir, "bin", "permission-helper"),
	}
}

func (h *helperManager) isBinaryUpToDate() bool {
	srcInfo, err1 := os.Stat(h.sourcePath)
	binInfo, err2 := os.Stat(h.binaryPath)
	if err1 != nil || err2 != nil {
		return false
	}
	return !binInfo.ModTime().Before(srcInfo.ModTime())
}

func (h *helperManager) isAvailable() bool {
	if runtime.GOOS != "darwin" {
		return false
	}
	if _, err := os.Stat(h.binaryPath); err == nil {
		return true
	}
	_, errSrc := os.Stat(h.sourcePath)
	_, errSwift := os.Stat(swiftcPath)
	return errSrc == nil && errSwift == nil
}

func (h *helperManager) ensureBinary(ctx context.Context) string {
	if runtime.GOOS != "darwin" {
		return ""
	}
	if h.isBinaryUpToDate() {
		return h.binaryPath
	}
	if _, err := os.Stat(h.sourcePath); err != nil {
		return ""
	}
	if _, err := os.Stat(swiftcPath); err != nil {
		return ""
	}

	h.compileMu.Lock()
	defer h.compileMu.Unlock()

	if h.isBinaryUpToDate() {
		return h.binaryPath
	}
	if err := os.MkdirAll(filepath.Dir(h.binaryPath), 0o755); err != nil {
		return ""
	}
	cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cctx, swiftcPath, "-O", h.sourcePath, "-o", h.binaryPath)
	if out, err := cmd.CombinedOutput(); err != nil {
		log.Printf("[hostdeck] 编译 permission-helper 失败，将回退到 Finder 定位: %v (%s)", err, string(out))
		return ""
	}
	if _, err := os.Stat(h.binaryPath); err == nil {
		return h.binaryPath
	}
	return ""
}

func (h *helperManager) verifyCsreqOutdatedKeys(ctx context.Context, items []csreqVerifyInput) map[string]struct{} {
	out := make(map[string]struct{})
	if len(items) == 0 {
		return out
	}
	binary := h.ensureBinary(ctx)
	if binary == "" {
		return out
	}
	payload, err := json.Marshal(items)
	if err != nil {
		return out
	}
	cctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(cctx, binary, "--verify-csreq")
	cmd.Stdin = bytes.NewReader(payload)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		return out
	}
	var keys []string
	if err := json.Unmarshal(stdout.Bytes(), &keys); err != nil {
		return out
	}
	for _, k := range keys {
		out[k] = struct{}{}
	}
	return out
}

func (h *helperManager) launchDragHelper(ctx context.Context, targetPath, name, permTitle string) bool {
	binary := h.ensureBinary(ctx)
	if binary == "" {
		return false
	}
	h.dragMu.Lock()
	if h.activeDragPID > 0 {
		_ = syscall.Kill(h.activeDragPID, syscall.SIGTERM)
		h.activeDragPID = 0
	}
	h.dragMu.Unlock()

	cmd := exec.Command(binary, "--drag", "--path", targetPath, "--name", name, "--perm", permTitle)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		log.Printf("[hostdeck] 启动悬浮拖拽助手失败: %v", err)
		return false
	}
	h.dragMu.Lock()
	h.activeDragPID = cmd.Process.Pid
	h.dragMu.Unlock()
	go func() {
		_ = cmd.Wait()
	}()
	return true
}
