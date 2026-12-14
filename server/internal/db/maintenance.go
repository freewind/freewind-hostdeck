package db

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type DatabaseUserRole string

const (
	RoleServer     DatabaseUserRole = "server"
	RoleTaskWorker DatabaseUserRole = "task-worker"
	RoleQuery      DatabaseUserRole = "query"
	RoleMutation   DatabaseUserRole = "mutation"
	RoleValidation DatabaseUserRole = "validation"
)

type DatabaseUserRecord struct {
	PID          int              `json:"pid"`
	PIDStartedAt string           `json:"pidStartedAt"`
	Token        string           `json:"token"`
	Role         DatabaseUserRole `json:"role"`
	RegisteredAt int64            `json:"registeredAt"`
}

type ProcessProbe func(pid int) (string, bool, error)

type MaintenanceContext struct {
	StateDir string
	Probe    ProcessProbe
}

const restoreLockFile = "restore.lock"

// ProbeProcessStartedAt reads `ps -o lstart= -p <pid>` to uniquely identify a running process.
func ProbeProcessStartedAt(pid int) (string, bool, error) {
	cmd := exec.Command("/bin/ps", "-o", "lstart=", "-p", strconv.Itoa(pid))
	out, err := cmd.Output()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return "", false, nil
		}
		return "", false, fmt.Errorf("无法探测进程归属：%w", err)
	}
	text := strings.TrimSpace(string(out))
	if text == "" {
		return "", false, nil
	}
	return text, true, nil
}

func (c MaintenanceContext) probe() ProcessProbe {
	if c.Probe != nil {
		return c.Probe
	}
	return ProbeProcessStartedAt
}

func randomHex8() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

type RegisteredDatabaseUser struct {
	Record     DatabaseUserRecord
	filePath   string
	Unregister func()
}

func RegisterDatabaseUser(role DatabaseUserRole, mctx MaintenanceContext) (*RegisteredDatabaseUser, error) {
	pid := os.Getpid()
	startedAt, alive, err := mctx.probe()(pid)
	if err != nil || !alive {
		return nil, fmt.Errorf("无法登记数据库使用者：进程 %d 的归属无法确认", pid)
	}
	rec := DatabaseUserRecord{
		PID:          pid,
		PIDStartedAt: startedAt,
		Token:        randomHex8(),
		Role:         role,
		RegisteredAt: time.Now().UnixMilli(),
	}
	dir := filepath.Join(mctx.StateDir, "database-users")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	file := filepath.Join(dir, fmt.Sprintf("%d-%s.json", pid, rec.Token))
	data, _ := json.Marshal(rec)
	if err := os.WriteFile(file, append(data, '\n'), 0o600); err != nil {
		return nil, err
	}
	return &RegisteredDatabaseUser{
		Record:   rec,
		filePath: file,
		Unregister: func() {
			_ = os.Remove(file)
		},
	}, nil
}

type DatabaseUserScan struct {
	Active       []DatabaseUserRecord
	Stale        []DatabaseUserRecord
	Unverifiable bool
}

func ScanDatabaseUsers(mctx MaintenanceContext) DatabaseUserScan {
	scan := DatabaseUserScan{}
	dir := filepath.Join(mctx.StateDir, "database-users")
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return scan
		}
		scan.Unverifiable = true
		return scan
	}
	probe := mctx.probe()
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			scan.Unverifiable = true
			continue
		}
		var rec DatabaseUserRecord
		if err := json.Unmarshal(raw, &rec); err != nil || rec.PID <= 0 || rec.PIDStartedAt == "" {
			scan.Unverifiable = true
			continue
		}
		startedAt, alive, err := probe(rec.PID)
		if err != nil {
			scan.Unverifiable = true
			continue
		}
		if alive && startedAt == rec.PIDStartedAt {
			scan.Active = append(scan.Active, rec)
		} else {
			scan.Stale = append(scan.Stale, rec)
		}
	}
	return scan
}

type RestoreLockRecord struct {
	PID          int    `json:"pid"`
	PIDStartedAt string `json:"pidStartedAt"`
	Token        string `json:"token"`
	AcquiredAt   int64  `json:"acquiredAt"`
}

type RestoreLockState struct {
	Record       *RestoreLockRecord
	Corrupt      bool
	HolderAlive  bool
	Unverifiable bool
}

func ReadRestoreLock(mctx MaintenanceContext) RestoreLockState {
	var state RestoreLockState
	file := filepath.Join(mctx.StateDir, restoreLockFile)
	raw, err := os.ReadFile(file)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return state
		}
		state.Corrupt = true
		return state
	}
	var rec RestoreLockRecord
	if err := json.Unmarshal(raw, &rec); err != nil || rec.PID <= 0 || rec.PIDStartedAt == "" || rec.Token == "" {
		state.Corrupt = true
		return state
	}
	state.Record = &rec
	startedAt, alive, err := mctx.probe()(rec.PID)
	if err != nil {
		state.Unverifiable = true
		return state
	}
	state.HolderAlive = alive && startedAt == rec.PIDStartedAt
	return state
}

func AcquireRestoreLock(mctx MaintenanceContext) (*RestoreLockRecord, error) {
	if err := os.MkdirAll(mctx.StateDir, 0o700); err != nil {
		return nil, err
	}
	startedAt, alive, err := mctx.probe()(os.Getpid())
	if err != nil || !alive {
		return nil, errors.New("无法取得恢复锁：本进程归属无法确认")
	}
	rec := RestoreLockRecord{
		PID:          os.Getpid(),
		PIDStartedAt: startedAt,
		Token:        randomHex8(),
		AcquiredAt:   time.Now().UnixMilli(),
	}
	file := filepath.Join(mctx.StateDir, restoreLockFile)
	payload, _ := json.Marshal(rec)
	payload = append(payload, '\n')

	for attempt := 0; attempt < 3; attempt++ {
		f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err == nil {
			_, werr := f.Write(payload)
			_ = f.Close()
			if werr != nil {
				return nil, fmt.Errorf("无法写入恢复锁：%w", werr)
			}
			return &rec, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, fmt.Errorf("无法写入恢复锁：%w", err)
		}
		state := ReadRestoreLock(mctx)
		if state.Corrupt {
			return nil, errors.New("恢复锁已损坏，无法确认持有者；不清理锁，请人工检查")
		}
		if state.Unverifiable {
			return nil, errors.New("恢复锁持有者归属无法验证；不清理锁，等待下次启动重试")
		}
		if state.HolderAlive && state.Record != nil {
			return nil, fmt.Errorf("恢复锁正被进程 %d 持有；不重复取得，稍后重试", state.Record.PID)
		}
		_ = os.Remove(file)
	}
	return nil, errors.New("无法取得恢复锁：多次竞争未成功，稍后重试")
}

func ReleaseRestoreLock(rec *RestoreLockRecord, mctx MaintenanceContext) {
	if rec == nil {
		return
	}
	file := filepath.Join(mctx.StateDir, restoreLockFile)
	raw, err := os.ReadFile(file)
	if err != nil {
		return
	}
	var current RestoreLockRecord
	if err := json.Unmarshal(raw, &current); err != nil || current.Token != rec.Token {
		return
	}
	_ = os.Remove(file)
}

func AssertRestoreBarrierOpen(mctx MaintenanceContext) error {
	state := ReadRestoreLock(mctx)
	if state.Record == nil && !state.Corrupt {
		return nil
	}
	if state.Corrupt {
		return errors.New("恢复锁已损坏，数据库暂不可用；请人工检查维护状态目录")
	}
	pidStr := "未知"
	if state.Record != nil {
		pidStr = strconv.Itoa(state.Record.PID)
	}
	return fmt.Errorf("数据库正在恢复（锁持有进程 %s），请稍后重试", pidStr)
}

func RunStartupMaintenanceBarrier[T any](
	mctx MaintenanceContext,
	hasPendingWork func() bool,
	executeRestore func() (T, error),
	waitTimeout time.Duration,
) (*T, error) {
	if !hasPendingWork() {
		return nil, nil
	}
	if waitTimeout <= 0 {
		waitTimeout = 30 * time.Second
	}
	started := time.Now()
	for {
		scan := ScanDatabaseUsers(mctx)
		if !scan.Unverifiable && len(scan.Active) == 0 {
			if waited := time.Since(started); waited > 0 {
				log.Printf("[hostdeck] 已等待 %d 毫秒，数据库使用者全部退出，开始执行恢复", waited.Milliseconds())
			}
			res, err := executeRestore()
			if err != nil {
				return nil, err
			}
			return &res, nil
		}
		if time.Since(started) >= waitTimeout {
			reason := fmt.Sprintf("仍有 %d 个数据库使用者在运行", len(scan.Active))
			if scan.Unverifiable {
				reason = "无法证明数据库使用者已全部退出"
			}
			log.Printf("[hostdeck] 暂不执行数据库恢复：%s，等待 %d 毫秒后放弃本次恢复，计划留待下次启动", reason, time.Since(started).Milliseconds())
			return nil, nil
		}
		time.Sleep(200 * time.Millisecond)
	}
}
