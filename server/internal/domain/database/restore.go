package database

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"hostdeck/server/internal/config"
	"hostdeck/server/internal/db"
)

const (
	restoreTotalTimeout     = 30 * time.Minute
	restoreWaitUsersTimeout = 30 * time.Second
)

type RestoreOutcome struct {
	Status         string // "skipped" | "applied" | "failed" | "unknown"
	PlanID         string
	BackupID       string
	SafetyBackupID *string
	Phase          string
	Reason         string
	Message        string
}

type switchDetail struct {
	Old  string
	Kept string
	Temp string
}

func parseSwitchDetail(detail string) *switchDetail {
	// Receipt may have prefix like "切换准备：old=...;kept=...;temp=..."
	if idx := strings.Index(detail, "old="); idx >= 0 {
		detail = detail[idx:]
	}
	parts := make(map[string]string)
	for _, seg := range strings.Split(detail, ";") {
		kv := strings.SplitN(seg, "=", 2)
		if len(kv) == 2 {
			parts[kv[0]] = kv[1]
		}
	}
	if parts["old"] != "" && parts["kept"] != "" && parts["temp"] != "" {
		return &switchDetail{Old: parts["old"], Kept: parts["kept"], Temp: parts["temp"]}
	}
	return nil
}

func findReceiptDetail(receipts []RestorePlanReceipt, phase, contains string) string {
	for i := len(receipts) - 1; i >= 0; i-- {
		if receipts[i].Phase != phase {
			continue
		}
		if strings.Contains(receipts[i].Detail, contains) {
			return receipts[i].Detail
		}
	}
	return ""
}

func decideSwitch(oldPath, keptPath, tempPath string) string {
	oldEx := fileExists(oldPath)
	keptEx := fileExists(keptPath)
	tempEx := fileExists(tempPath)
	if oldEx && tempEx && !keptEx {
		return "continue"
	}
	if !oldEx && tempEx && keptEx {
		return "continue"
	}
	if oldEx && !tempEx && keptEx {
		return "completed"
	}
	return "unverifiable"
}

func markTasksInterruptedInTemp(file string, updatedAtSec int64) int64 {
	conn, err := sql.Open("sqlite3", fmt.Sprintf("file:%s?_busy_timeout=5000", file))
	if err != nil {
		return 0
	}
	defer conn.Close()
	var tbl string
	if err := conn.QueryRow("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'task_record'").Scan(&tbl); err != nil {
		return 0
	}
	res, err := conn.Exec(
		`UPDATE task_record
		 SET status = 'unknown',
		     result = NULL,
		     message = NULL,
		     error = '恢复执行前任务尚未完成，结果未知，不自动重做',
		     finished_at = ?,
		     updated_at = ?
		 WHERE status = 'running'`,
		updatedAtSec, updatedAtSec,
	)
	if err != nil {
		return 0
	}
	n, _ := res.RowsAffected()
	return n
}

func waitForDatabaseUsersExit(mctx db.MaintenanceContext, timeout time.Duration) (bool, db.DatabaseUserScan) {
	started := time.Now()
	for {
		scan := db.ScanDatabaseUsers(mctx)
		if !scan.Unverifiable && len(scan.Active) == 0 {
			return true, scan
		}
		if time.Since(started) >= timeout {
			return false, scan
		}
		time.Sleep(200 * time.Millisecond)
	}
}

// RunPendingRestore executes a pending or interrupted restore plan at startup
// before any business database connections are opened.
func RunPendingRestore(cfg *config.Config) (*RestoreOutcome, error) {
	stateDir := cfg.DatabaseBackupStateDir
	backupDir := cfg.DatabaseBackupDir
	databaseFile := cfg.SettingsDatabaseFile
	mctx := db.MaintenanceContext{StateDir: stateDir}

	read := readRestorePlan(stateDir)
	if read.Corrupt {
		msg := "恢复计划文件损坏，无法判定恢复进度，已停下报告"
		log.Printf("[hostdeck] %s；不执行恢复，也不清理计划文件", msg)
		return &RestoreOutcome{Status: "unknown", Phase: "accepted", Message: msg}, nil
	}
	plan := read.Plan
	if plan == nil {
		return &RestoreOutcome{Status: "skipped", Reason: "没有待执行的恢复计划"}, nil
	}
	switch plan.Status {
	case "applied", "failed", "cancelled", "unknown":
		return &RestoreOutcome{Status: "skipped", Reason: "计划已" + plan.Status + "，不重复执行"}, nil
	case "planning":
		msg := "计划创建过程中断，来源未完成校验"
		_, _ = transitionRestorePlan(stateDir, "unknown", "", msg, &msg)
		return &RestoreOutcome{Status: "unknown", PlanID: plan.ID, Phase: "accepted", Message: msg}, nil
	}

	ctx, cancel := context.WithTimeout(context.Background(), restoreTotalTimeout)
	defer cancel()

	planID := plan.ID
	tempFile := filepath.Join(filepath.Dir(databaseFile), ".restore-"+planID+".tmp")
	currentPhase := "accepted"
	var lock *db.RestoreLockRecord

	defer func() {
		if lock != nil {
			db.ReleaseRestoreLock(lock, mctx)
		}
		if currentPhase != "switching" && currentPhase != "verify" && fileExists(tempFile) {
			removeFileIfExists(tempFile)
		}
	}()

	finishUnknown := func(phase, msg string) (*RestoreOutcome, error) {
		ur := truncateStr(msg, 200)
		_, _ = transitionRestorePlan(stateDir, "unknown", phase, msg, &ur)
		return &RestoreOutcome{Status: "unknown", PlanID: planID, Phase: phase, Message: msg}, nil
	}
	finishFailed := func(phase, msg string) (*RestoreOutcome, error) {
		_, _ = transitionRestorePlan(stateDir, "failed", phase, msg, nil)
		return &RestoreOutcome{Status: "failed", PlanID: planID, Phase: phase, Message: msg}, nil
	}
	setStage := func(phase, msg string) error {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("恢复全程超过时限，已停止；旧库与安全备份保持原状")
		}
		currentPhase = phase
		_, err := transitionRestorePlan(stateDir, "applying", phase, msg, nil)
		return err
	}

	if plan.Status == "pending" {
		if _, err := transitionRestorePlan(stateDir, "applying", "accepted", "恢复开始执行", nil); err != nil {
			return finishFailed("accepted", "恢复失败："+err.Error())
		}
	}

	resumingSwitch := plan.Phase == "switching" || plan.Phase == "verify"
	var safetyBackupID *string

	// 1. Exclusive lock
	if err := setStage("acquire_lock", "取得跨进程排他恢复锁"); err != nil {
		return finishFailed(currentPhase, "恢复失败："+err.Error())
	}
	var err error
	lock, err = db.AcquireRestoreLock(mctx)
	if err != nil {
		return finishFailed("acquire_lock", "恢复失败："+err.Error())
	}

	// 2. Re-verify source
	if err := setStage("accepted", "核验恢复来源"); err != nil {
		return finishFailed(currentPhase, "恢复失败："+err.Error())
	}
	v := verifyRestoreSource(backupDir, plan.BackupID, plan.ExpectedSignature)
	if !v.OK {
		if v.Unverifiable {
			return finishUnknown("accepted", v.Reason)
		}
		return finishFailed("accepted", v.Reason)
	}
	if plan.BackupIdentity != nil && (v.Entry.Identity == nil || !sameFileIdentity(*plan.BackupIdentity, *v.Entry.Identity)) {
		return finishFailed("accepted", "备份文件与计划提交时的身份不一致，拒绝恢复")
	}

	if !resumingSwitch {
		_, _, sourceBytes, err := readSourceSize(v.File)
		if err != nil {
			return finishFailed("accepted", "读取来源备份大小失败："+err.Error())
		}
		var safetyNeeded int64
		if plan.BackupCurrent {
			if id := currentFileIdentity(databaseFile); id != nil {
				safetyNeeded = requiredBytesFor(id.Size)
			}
		}
		tempNeeded := requiredBytesFor(sourceBytes)
		avail, err := freeBytesAt(filepath.Dir(databaseFile))
		if err != nil {
			return finishFailed("accepted", "检查磁盘空间失败："+err.Error())
		}
		if avail < safetyNeeded+tempNeeded {
			return finishFailed("accepted", fmt.Sprintf("恢复空间不足：需要约 %s（安全备份与恢复临时库），可用 %s", formatBytes(safetyNeeded+tempNeeded), formatBytes(avail)))
		}

		// 3. Safety backup
		if plan.BackupCurrent {
			if err := setStage("safety_backup", "把当前库备份为恢复前安全备份"); err != nil {
				return finishFailed(currentPhase, "恢复失败："+err.Error())
			}
			bs := NewBackupService(cfg, nil)
			created, err := bs.Create(ctx, "pre_restore", nil)
			if err != nil {
				return finishFailed("safety_backup", "安全备份失败："+err.Error())
			}
			sid := created.Backup.ID
			safetyBackupID = &sid
			_, _ = transitionRestorePlan(stateDir, "applying", "safety_backup", "安全备份已生成："+created.Backup.FileName, nil)
		} else {
			if err := setStage("safety_backup", "按计划跳过恢复前安全备份"); err != nil {
				return finishFailed(currentPhase, "恢复失败："+err.Error())
			}
		}

		// 4. Prepare temp DB
		if err := setStage("prepare", "生成并校验恢复临时库"); err != nil {
			return finishFailed(currentPhase, "恢复失败："+err.Error())
		}
		needBuild := true
		if fileExists(tempFile) {
			ins := inspectBackupContent(tempFile)
			if ins.Integrity.OK && ins.StructureSignature != nil && *ins.StructureSignature == v.Entry.StructureSignature {
				needBuild = false
			} else {
				removeFileIfExists(tempFile)
			}
		}
		if needBuild {
			if err := os.MkdirAll(filepath.Dir(tempFile), 0o755); err != nil {
				return finishFailed("prepare", "恢复失败："+err.Error())
			}
			removeFileIfExists(tempFile)
			if err := runNativeBackup(ctx, v.File, tempFile, "生成恢复临时库", nil); err != nil {
				return finishFailed("prepare", "生成恢复临时库失败："+err.Error())
			}
			if err := makeSelfContained(tempFile); err != nil {
				return finishFailed("prepare", "整理恢复临时库失败："+err.Error())
			}
		}

		tempIns := inspectBackupContent(tempFile)
		if !tempIns.Integrity.OK {
			return finishFailed("prepare", "恢复临时库完整性校验未通过："+tempIns.Integrity.Reason)
		}
		if tempIns.RestoreBlockedReason != nil {
			return finishUnknown("prepare", "无法确认恢复临时库与当前安装兼容："+*tempIns.RestoreBlockedReason)
		}
		if tempIns.StructureSignature == nil || *tempIns.StructureSignature != v.Entry.StructureSignature {
			return finishFailed("prepare", "恢复临时库的结构与来源备份不一致，拒绝切换")
		}
		if n := markTasksInterruptedInTemp(tempFile, time.Now().Unix()); n > 0 {
			log.Printf("[hostdeck] 恢复临时库中 %d 个运行任务已标为结果未知，不自动重做", n)
		}
	}

	// 5. Verify no active database users
	if err := setStage("verify_users", "确认数据库使用者已全部退出"); err != nil {
		return finishFailed(currentPhase, "恢复失败："+err.Error())
	}
	okUsers, scan := waitForDatabaseUsersExit(mctx, restoreWaitUsersTimeout)
	if !okUsers {
		reason := fmt.Sprintf("仍有 %d 个数据库使用者在运行", len(scan.Active))
		if scan.Unverifiable {
			reason = "无法证明数据库使用者已全部退出"
		}
		return finishFailed("verify_users", reason+"；未切换数据库，旧库保持原状")
	}

	// 6. Atomic switch
	if err := setStage("switching", "留存旧库并切换到恢复库"); err != nil {
		return finishUnknown("switching", "恢复在 switching 阶段异常停下："+err.Error())
	}
	recordedSwitch := findReceiptDetail(plan.Receipts, "switching", "old=")
	var kept string
	if parsed := parseSwitchDetail(recordedSwitch); parsed != nil {
		kept = parsed.Kept
	} else {
		stamp := time.Now().UTC().Format("20060102T150405000Z")
		kept = databaseFile + ".pre-restore-" + stamp
	}
	detail := fmt.Sprintf("old=%s;kept=%s;temp=%s", databaseFile, kept, tempFile)
	_, _ = transitionRestorePlan(stateDir, "applying", "switching", "切换准备："+detail, nil)

	oldWal := databaseFile + "-wal"
	oldShm := databaseFile + "-shm"
	keptWal := kept + "-wal"
	keptShm := kept + "-shm"

	decision := decideSwitch(databaseFile, kept, tempFile)
	if decision == "unverifiable" {
		return finishUnknown("switching", "切换阶段的文件组合无法解释，已停下报告；请人工核对旧库与恢复临时库")
	}
	if decision == "continue" {
		if fileExists(oldWal) {
			if err := os.Rename(oldWal, keptWal); err != nil {
				return finishUnknown("switching", "移动旧 WAL 失败："+err.Error())
			}
		}
		if fileExists(oldShm) {
			if err := os.Rename(oldShm, keptShm); err != nil {
				return finishUnknown("switching", "移动旧 SHM 失败："+err.Error())
			}
		}
		if fileExists(databaseFile) {
			if err := os.Rename(databaseFile, kept); err != nil {
				return finishUnknown("switching", "留存旧主库失败："+err.Error())
			}
		}
		if fileExists(tempFile) {
			if err := os.Rename(tempFile, databaseFile); err != nil {
				return finishUnknown("switching", "切换新主库失败："+err.Error())
			}
		}
	}
	if fileExists(oldWal) || fileExists(oldShm) {
		return finishUnknown("switching", "切换后仍存在与新主库同名的旧 WAL/SHM，为避免污染已停下报告")
	}

	// 7. Verify new DB (rollback if invalid)
	if err := setStage("verify", "核实恢复结果"); err != nil {
		return finishUnknown("verify", "恢复在 verify 阶段异常停下："+err.Error())
	}
	if !fileExists(databaseFile) {
		return finishUnknown("verify", "切换后主库文件缺失，无法核实；旧库留存与安全备份均在，请人工处理")
	}
	rollbackToKept := func() error {
		removeFileIfExists(databaseFile)
		if fileExists(kept) {
			if err := os.Rename(kept, databaseFile); err != nil {
				return err
			}
		}
		if fileExists(keptWal) {
			if err := os.Rename(keptWal, oldWal); err != nil {
				return err
			}
		}
		if fileExists(keptShm) {
			if err := os.Rename(keptShm, oldShm); err != nil {
				return err
			}
		}
		return nil
	}

	finalIns := inspectBackupContent(databaseFile)
	if !finalIns.Integrity.OK {
		if rerr := rollbackToKept(); rerr != nil {
			return finishUnknown("verify", "新库校验失败且回退未完成："+rerr.Error())
		}
		return finishFailed("verify", "恢复后的数据库校验未通过，已回退到原库："+finalIns.Integrity.Reason)
	}
	if finalIns.StructureSignature == nil || *finalIns.StructureSignature != v.Entry.StructureSignature {
		if rerr := rollbackToKept(); rerr != nil {
			return finishUnknown("verify", "恢复结果与来源结构不一致且回退未完成："+rerr.Error())
		}
		return finishFailed("verify", "恢复后的数据库结构与来源不一致，已回退到原库")
	}

	// 8. Persist applied receipt
	contentSig, err := computeContentSignature(databaseFile, nil)
	if err != nil {
		return finishUnknown("verify", "计算新库签名失败："+err.Error())
	}
	msg := fmt.Sprintf("恢复已完成并复验通过（finalSignature=%s）：当前库与 %s 一致", contentSig, plan.BackupFileName)
	if safetyBackupID != nil {
		msg += fmt.Sprintf("，原库已备份为安全备份 %s", *safetyBackupID)
	}
	applied, err := transitionRestorePlan(stateDir, "applied", "completed", msg, nil)
	if err != nil {
		return finishUnknown("verify", "持久化恢复完成状态失败："+err.Error())
	}
	log.Printf("[hostdeck] 恢复数据已应用并复验通过：计划 %s，当前库签名 %s；启动迁移通过后才算整体完成", applied.ID, truncateStr(contentSig, 16))
	return &RestoreOutcome{
		Status:         "applied",
		PlanID:         planID,
		BackupID:       plan.BackupID,
		SafetyBackupID: safetyBackupID,
		Message:        applied.Message,
	}, nil
}
