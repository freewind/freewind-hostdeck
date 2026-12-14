package database

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"sync"
	"time"

	"hostdeck/server/internal/db"
)

const (
	backupValidationTimeout    = 15 * time.Minute
	backupValidationQueueLimit = 8
	sqliteHeaderSize           = 100
	sqliteMinPageBytes         = 512
)

var (
	sqliteHeaderMagic = []byte("SQLite format 3\x00")
	walMagicA         = []byte{0x82, 0x06, 0x7f, 0x37}
	walMagicB         = []byte{0x83, 0x06, 0x7f, 0x37}
)

type BackupValidationResult struct {
	OK                   bool
	Reason               string
	SizeBytes            int64
	TableCount           *int
	StructureSignature   *string
	RestoreBlockedReason *string
}

func probeSqliteFile(file string) (int64, string) {
	info, err := os.Stat(file)
	if err != nil {
		return 0, "读不到上传的临时文件"
	}
	sizeBytes := info.Size()
	if sizeBytes < sqliteHeaderSize {
		return 0, "文件太小，不是 SQLite 数据库"
	}
	if sizeBytes%sqliteMinPageBytes != 0 {
		return 0, "文件长度不是页大小的整数倍，可能是拼接或截断的文件"
	}
	f, err := os.Open(file)
	if err != nil {
		return 0, "无法读取上传的临时文件"
	}
	defer f.Close()
	header := make([]byte, sqliteHeaderSize)
	n, err := io.ReadFull(f, header)
	if err != nil || n < sqliteHeaderSize {
		return 0, "文件头不完整，不是 SQLite 数据库"
	}
	if !bytes.Equal(header[:len(sqliteHeaderMagic)], sqliteHeaderMagic) {
		if bytes.Equal(header[:4], walMagicA) || bytes.Equal(header[:4], walMagicB) {
			return 0, "这是 WAL 日志文件，不是独立数据库，请提供完整的库文件"
		}
		return 0, "文件头不是 SQLite 格式，可能是压缩包或其他文件"
	}
	if header[18] == 2 || header[19] == 2 {
		return 0, "文件是 WAL 模式库，缺少配套的 -wal 内容，无法独立验证数据是否完整"
	}
	return sizeBytes, ""
}

func validateBackupFileSync(ctx context.Context, file string) BackupValidationResult {
	sizeBytes, reason := probeSqliteFile(file)
	if reason != "" {
		return BackupValidationResult{OK: false, Reason: reason}
	}
	if err := ctx.Err(); err != nil {
		return BackupValidationResult{OK: false, Reason: "备份校验已超时或取消", SizeBytes: sizeBytes}
	}

	inspection := inspectBackupContent(file)
	if !inspection.Integrity.OK {
		return BackupValidationResult{
			OK:        false,
			Reason:    "完整性校验未通过：" + inspection.Integrity.Reason,
			SizeBytes: sizeBytes,
		}
	}

	conn, err := db.OpenReadOnly(file)
	if err != nil {
		return BackupValidationResult{
			OK:        false,
			Reason:    truncateStr("无法独立验证："+err.Error(), 160),
			SizeBytes: sizeBytes,
		}
	}
	defer conn.Close()

	rows, err := conn.QueryContext(ctx, "SELECT * FROM pragma_foreign_key_check() LIMIT 1")
	if err != nil {
		return BackupValidationResult{
			OK:        false,
			Reason:    truncateStr("无法独立验证："+err.Error(), 160),
			SizeBytes: sizeBytes,
		}
	}
	defer rows.Close()
	if rows.Next() {
		cols, _ := rows.Columns()
		vals := make([]any, len(cols))
		dests := make([]any, len(cols))
		for i := range vals {
			dests[i] = &vals[i]
		}
		_ = rows.Scan(dests...)
		tbl := ""
		if len(vals) > 0 && vals[0] != nil {
			tbl = fmt.Sprint(vals[0])
		}
		return BackupValidationResult{
			OK:        false,
			Reason:    fmt.Sprintf("外键一致性校验未通过（涉及表 %s）", tbl),
			SizeBytes: sizeBytes,
		}
	}

	return BackupValidationResult{
		OK:                   true,
		SizeBytes:            sizeBytes,
		TableCount:           inspection.TableCount,
		StructureSignature:   inspection.StructureSignature,
		RestoreBlockedReason: inspection.RestoreBlockedReason,
	}
}

// validationGate enforces max concurrency = 1 and max queue = 8 in-process.
type validationGate struct {
	mu      sync.Mutex
	running int
	queued  int
	closed  bool
	sem     chan struct{}
}

func newValidationGate() *validationGate {
	return &validationGate{
		sem: make(chan struct{}, 1),
	}
}

func (g *validationGate) Validate(ctx context.Context, stateDir, file string) (BackupValidationResult, error) {
	if err := db.AssertRestoreBarrierOpen(db.MaintenanceContext{StateDir: stateDir}); err != nil {
		return BackupValidationResult{}, err
	}
	g.mu.Lock()
	if g.closed {
		g.mu.Unlock()
		return BackupValidationResult{}, fmt.Errorf("备份校验运行器已关闭")
	}
	if g.running >= 1 && g.queued >= backupValidationQueueLimit {
		g.mu.Unlock()
		return BackupValidationResult{}, fmt.Errorf("备份校验排队已满（上限 %d），请稍后重试", backupValidationQueueLimit)
	}
	g.queued++
	g.mu.Unlock()

	select {
	case g.sem <- struct{}{}:
		g.mu.Lock()
		g.queued--
		g.running++
		g.mu.Unlock()
	case <-ctx.Done():
		g.mu.Lock()
		g.queued--
		g.mu.Unlock()
		return BackupValidationResult{}, ctx.Err()
	}

	defer func() {
		g.mu.Lock()
		g.running--
		g.mu.Unlock()
		<-g.sem
	}()

	valCtx, cancel := context.WithTimeout(ctx, backupValidationTimeout)
	defer cancel()
	return validateBackupFileSync(valCtx, file), nil
}

func (g *validationGate) Close() {
	g.mu.Lock()
	g.closed = true
	g.mu.Unlock()
}
