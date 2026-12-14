package database

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"

	"hostdeck/server/internal/config"
)

const (
	restorePlanFileName = "restore-plan.json"
	receiptLimit        = 20
)

type RestorePlanReceipt struct {
	Phase  string `json:"phase"`
	At     int64  `json:"at"`
	Detail string `json:"detail"`
}

type RestorePlanRecord struct {
	ID                string               `json:"id"`
	RequestID         *string              `json:"requestId"`
	BackupID          string               `json:"backupId"`
	BackupFileName    string               `json:"backupFileName"`
	ExpectedSignature string               `json:"expectedSignature"`
	BackupIdentity    *BackupFileIdentity  `json:"backupIdentity"`
	BackupCurrent     bool                 `json:"backupCurrent"`
	Status            string               `json:"status"`
	Phase             string               `json:"phase"`
	Message           string               `json:"message"`
	UnknownReason     *string              `json:"unknownReason"`
	CreatedAt         int64                `json:"createdAt"`
	UpdatedAt         int64                `json:"updatedAt"`
	Receipts          []RestorePlanReceipt `json:"receipts"`
}

type restorePlanFile struct {
	Version int                `json:"version"`
	Plan    *RestorePlanRecord `json:"plan"`
}

var restorePlanTransitions = map[string][]string{
	"planning":  {"pending", "failed", "unknown"},
	"pending":   {"applying", "cancelled", "unknown"},
	"applying":  {"applied", "failed", "unknown"},
	"applied":   {},
	"failed":    {},
	"cancelled": {},
	"unknown":   {},
}

func canTransitionRestorePlan(from, to string) bool {
	allowed, ok := restorePlanTransitions[from]
	if !ok {
		return false
	}
	for _, s := range allowed {
		if s == to {
			return true
		}
	}
	return false
}

func isActiveRestoreStatus(status string) bool {
	return status == "planning" || status == "pending" || status == "applying"
}

func restorePlanPath(stateDir string) string {
	return filepath.Join(stateDir, restorePlanFileName)
}

type RestorePlanRead struct {
	Plan    *RestorePlanRecord
	Corrupt bool
}

func readRestorePlan(stateDir string) RestorePlanRead {
	file := restorePlanPath(stateDir)
	text, ok := readTextFileIfExists(file)
	if !ok {
		entries, err := os.ReadDir(stateDir)
		if err == nil {
			prefix := restorePlanFileName + ".corrupt-"
			for _, e := range entries {
				if strings.HasPrefix(e.Name(), prefix) {
					return RestorePlanRead{Corrupt: true}
				}
			}
		}
		return RestorePlanRead{}
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal([]byte(text), &raw); err != nil {
		moveFileAside(file, "corrupt")
		return RestorePlanRead{Corrupt: true}
	}
	planRaw, hasPlan := raw["plan"]
	if !hasPlan {
		moveFileAside(file, "corrupt")
		return RestorePlanRead{Corrupt: true}
	}
	if strings.TrimSpace(string(planRaw)) == "null" {
		return RestorePlanRead{}
	}
	var rec RestorePlanRecord
	if err := json.Unmarshal(planRaw, &rec); err != nil {
		moveFileAside(file, "corrupt")
		return RestorePlanRead{Corrupt: true}
	}
	if rec.ID == "" || rec.BackupID == "" || rec.BackupFileName == "" || rec.ExpectedSignature == "" || rec.Message == "" {
		moveFileAside(file, "corrupt")
		return RestorePlanRead{Corrupt: true}
	}
	if _, ok := restorePlanTransitions[rec.Status]; !ok {
		moveFileAside(file, "corrupt")
		return RestorePlanRead{Corrupt: true}
	}
	if rec.Receipts == nil {
		rec.Receipts = make([]RestorePlanReceipt, 0)
	}
	return RestorePlanRead{Plan: &rec}
}

func writeRestorePlan(stateDir string, plan *RestorePlanRecord) error {
	payload := restorePlanFile{Version: 1, Plan: plan}
	b, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(restorePlanPath(stateDir), append(b, '\n'), backupFileMode)
}

func appendReceipt(plan *RestorePlanRecord, phase, detail string) []RestorePlanReceipt {
	next := append(append([]RestorePlanReceipt(nil), plan.Receipts...), RestorePlanReceipt{
		Phase:  phase,
		At:     time.Now().UnixMilli(),
		Detail: detail,
	})
	if len(next) > receiptLimit {
		next = next[len(next)-receiptLimit:]
	}
	return next
}

func transitionRestorePlan(stateDir, to, phase, message string, unknownReason *string) (*RestorePlanRecord, error) {
	read := readRestorePlan(stateDir)
	if read.Plan == nil {
		return nil, newBackupError("backup_not_found", "没有可更新的恢复计划")
	}
	plan := *read.Plan
	if plan.Status != to && !canTransitionRestorePlan(plan.Status, to) {
		return nil, newBackupError("backup_invalid", "恢复计划状态不能从 "+plan.Status+" 变为 "+to)
	}
	if phase == "" {
		phase = plan.Phase
	}
	msg := truncateStr(message, 300)
	var ur *string
	if to == "unknown" {
		r := "结果未知，需重新读取确认"
		if unknownReason != nil && *unknownReason != "" {
			r = *unknownReason
		}
		r = truncateStr(r, 200)
		ur = &r
	}
	receipts := plan.Receipts
	if phase != plan.Phase || msg != plan.Message {
		receipts = appendReceipt(&plan, phase, msg)
	}
	updated := plan
	updated.Status = to
	updated.Phase = phase
	updated.Message = msg
	updated.UnknownReason = ur
	updated.UpdatedAt = time.Now().UnixMilli()
	updated.Receipts = receipts
	if err := writeRestorePlan(stateDir, &updated); err != nil {
		return nil, err
	}
	return &updated, nil
}

type verifyRestoreSourceResult struct {
	OK           bool
	Entry        *BackupManifestEntry
	File         string
	SizeBytes    int64
	Code         string
	Reason       string
	Unverifiable bool
}

func verifyRestoreSource(backupDir, backupID, expectedSignature string) verifyRestoreSourceResult {
	entry := findEntry(loadManifest(backupDir), backupID)
	if entry == nil || entry.Status != "published" {
		return verifyRestoreSourceResult{Code: "backup_not_found", Reason: "备份不存在或尚未完成发布"}
	}
	if entry.ContentSignature != expectedSignature {
		return verifyRestoreSourceResult{Code: "signature_mismatch", Reason: "备份内容签名与计划不一致，可能已被替换"}
	}
	file, err := backupFilePathOf(backupDir, entry.FileName)
	if err != nil {
		return verifyRestoreSourceResult{Code: "backup_invalid", Reason: err.Error()}
	}
	current, err := assertBackupFileInDirectory(backupDir, file)
	if err != nil {
		return verifyRestoreSourceResult{Code: "backup_invalid", Reason: err.Error()}
	}
	if entry.Identity == nil || !sameFileIdentity(*entry.Identity, current) {
		return verifyRestoreSourceResult{Code: "backup_invalid", Reason: "备份文件在发布后被改动，拒绝用于恢复"}
	}
	inspection := inspectBackupContent(file)
	if !inspection.Integrity.OK {
		return verifyRestoreSourceResult{Code: "backup_invalid", Reason: "备份完整性校验未通过：" + inspection.Integrity.Reason}
	}
	if inspection.RestoreBlockedReason != nil {
		return verifyRestoreSourceResult{Code: "unsupported_format", Reason: *inspection.RestoreBlockedReason}
	}
	if inspection.StructureSignature == nil {
		return verifyRestoreSourceResult{Code: "backup_invalid", Reason: "无法读取备份结构，无法判断与当前安装的兼容性", Unverifiable: true}
	}
	return verifyRestoreSourceResult{
		OK:        true,
		Entry:     entry,
		File:      file,
		SizeBytes: current.Size,
	}
}

func newPlanID() string {
	b := make([]byte, 9)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func submitRestorePlan(cfg *config.Config, backupID, expectedSignature string, backupCurrent bool, requestID *string) (*RestorePlanRecord, error) {
	read := readRestorePlan(cfg.DatabaseBackupStateDir)
	existing := read.Plan
	if existing != nil && isActiveRestoreStatus(existing.Status) {
		if requestID != nil && existing.RequestID != nil && *existing.RequestID == *requestID {
			return existing, nil
		}
		msg := "已有恢复计划在等待执行，请先取消或等它完成"
		if existing.Status == "applying" {
			msg = "恢复正在执行中，不能重复提交"
		}
		return nil, newBackupError("restore_plan_pending", msg)
	}
	if existing != nil && requestID != nil && existing.RequestID != nil && *existing.RequestID == *requestID {
		return nil, newBackupError("restore_plan_pending", "该请求的恢复计划已"+existing.Status+"，不能重复提交")
	}

	listed := findEntry(loadManifest(cfg.DatabaseBackupDir), backupID)
	if listed == nil || listed.Status != "published" {
		return nil, newBackupError("backup_not_found", "备份不存在或尚未完成发布")
	}

	now := time.Now().UnixMilli()
	plan := RestorePlanRecord{
		ID:                newPlanID(),
		RequestID:         requestID,
		BackupID:          backupID,
		BackupFileName:    listed.FileName,
		ExpectedSignature: expectedSignature,
		BackupIdentity:    nil,
		BackupCurrent:     backupCurrent,
		Status:            "planning",
		Phase:             "accepted",
		Message:           "计划已受理，正在校验来源",
		UnknownReason:     nil,
		CreatedAt:         now,
		UpdatedAt:         now,
		Receipts:          []RestorePlanReceipt{{Phase: "accepted", At: now, Detail: "计划已受理，正在校验来源"}},
	}
	if err := writeRestorePlan(cfg.DatabaseBackupStateDir, &plan); err != nil {
		return nil, err
	}

	v := verifyRestoreSource(cfg.DatabaseBackupDir, backupID, expectedSignature)
	if !v.OK {
		removeFileIfExists(restorePlanPath(cfg.DatabaseBackupStateDir))
		if v.Unverifiable {
			return nil, newBackupError("backup_invalid", "无法确认来源可用，未建立恢复计划："+v.Reason)
		}
		return nil, newBackupError(v.Code, v.Reason)
	}

	pending := plan
	pending.BackupFileName = v.Entry.FileName
	pending.BackupIdentity = v.Entry.Identity
	pending.Status = "pending"
	pending.Phase = "accepted"
	pending.Message = "计划已创建，等待重启生效"
	pending.UpdatedAt = time.Now().UnixMilli()
	pending.Receipts = appendReceipt(&plan, "accepted", "来源校验通过，计划等待重启生效")
	if err := writeRestorePlan(cfg.DatabaseBackupStateDir, &pending); err != nil {
		return nil, err
	}
	return &pending, nil
}

func cancelRestorePlan(stateDir string) (*RestorePlanRecord, error) {
	read := readRestorePlan(stateDir)
	if read.Plan == nil {
		return nil, newBackupError("backup_not_found", "没有待取消的恢复计划")
	}
	if read.Plan.Status != "pending" {
		msg := "计划状态为 " + read.Plan.Status + "，仅等待执行的计划可以取消"
		if read.Plan.Status == "applying" {
			msg = "恢复正在执行，不能取消"
		}
		return nil, newBackupError("restore_not_cancellable", msg)
	}
	return transitionRestorePlan(stateDir, "cancelled", "", "计划已取消，重启不再执行恢复", nil)
}

// HasPendingRestoreWork reports whether startup restore maintenance must run
// before opening any business database connections.
func HasPendingRestoreWork(cfg *config.Config) bool {
	read := readRestorePlan(cfg.DatabaseBackupStateDir)
	if read.Corrupt {
		return true
	}
	return read.Plan != nil && isActiveRestoreStatus(read.Plan.Status)
}

func referencedBackupIDs(stateDir string) map[string]struct{} {
	read := readRestorePlan(stateDir)
	if read.Plan == nil || !isActiveRestoreStatus(read.Plan.Status) {
		return nil
	}
	return map[string]struct{}{read.Plan.BackupID: {}}
}

func toContractRestorePlan(plan *RestorePlanRecord) RestorePlan {
	status := plan.Status
	if status == "planning" || status == "pending" {
		status = "planned"
	}
	return RestorePlan{
		ID:             plan.ID,
		BackupID:       plan.BackupID,
		BackupFileName: plan.BackupFileName,
		Status:         status,
		CreatedAt:      plan.CreatedAt,
		UpdatedAt:      plan.UpdatedAt,
		Message:        plan.Message,
		UnknownReason:  plan.UnknownReason,
	}
}
