import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createDatabaseStore } from "../src/databaseMachine"
import type { DatabaseBackupSummary } from "../src/protocol"
import type { DatabaseEvent } from "../src/types"
import { deriveDatabaseView } from "../src/view"

const sampleBackup: DatabaseBackupSummary = {
  id: "bk_inv001",
  fileName: "snapshots-20261012T093405123Z-bk_inv001.sqlite3",
  createdAt: 1791797645123,
  sizeBytes: 4096,
  source: "manual",
  integrity: { ok: true },
  contentSignature: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
  tableCount: 4,
  rowCount: 10,
  originalFileName: null,
  restoreBlockedReason: null,
}

const checkInvariants = (store: ReturnType<typeof createDatabaseStore>) => {
  const state = store.getState()
  const view = deriveDatabaseView(state)

  // 1. 互斥弹窗不变量：同一时刻最多打开一个弹窗
  const openModalCount = [
    view.RecordFormDialog.open,
    view.DeleteRecordsDialog.open,
    view.BackupImportDialog.open,
    view.DeleteBackupsDialog.open,
    view.RestorePlanDialog.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 选中表必须在表列表中（或为 null）
  if (state.activeTable !== null) {
    expect(state.tableNames).toContain(state.activeTable)
  }

  // 3. 当前页勾选记录必须全部在当前可见记录中
  for (const fp of state.checkedRecordFingerprints) {
    expect(state.visibleRecordFingerprints).toContain(fp)
  }

  // 4. 提交中或导入中的弹窗不可关闭
  if (view.RecordFormDialog.submitting) {
    expect(view.RecordFormDialog.canDismiss).toBe(false)
  }
  if (view.DeleteRecordsDialog.submitting) {
    expect(view.DeleteRecordsDialog.canDismiss).toBe(false)
  }
  if (view.BackupImportDialog.importing) {
    expect(view.BackupImportDialog.canDismiss).toBe(false)
  }
  if (view.DeleteBackupsDialog.submitting) {
    expect(view.DeleteBackupsDialog.canDismiss).toBe(false)
  }
  if (view.RestorePlanDialog.submitting) {
    expect(view.RestorePlanDialog.canDismiss).toBe(false)
  }

  // 5. 离线时新增记录按钮必须禁用
  if (!state.online) {
    expect(view.InsertRecordButton.disabled).toBe(true)
  }

  // 6. 已核实只允许在 applied 计划下成立
  if (state.restoreState.verified) {
    expect(state.restoreState.plan?.status).toBe("applied")
  }
}

describe("Database state machine invariants", () => {
  it("确定性伪随机事件流每步保持不变量且无意义事件引用不变", () => {
    const store = createDatabaseStore({
      tableNames: ["mcp_servers", "audit_logs"],
      activeTable: "mcp_servers",
      tableSchemaSignature: "sig-1",
      tableCapabilities: [
        { operation: "read", allowed: true },
        { operation: "insert", allowed: true },
        { operation: "update", allowed: true },
        { operation: "delete", allowed: true },
      ],
      visibleRecordFingerprints: ["id=integer:1", "id=integer:2"],
      backups: [sampleBackup],
    })

    // 无意义事件原样返回引用
    const beforeNoop = store.getState()
    const afterNoop = store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(afterNoop).toBe(beforeNoop)

    const pool: readonly DatabaseEvent[] = [
      { type: "SELECT_TAB", tab: "data" },
      { type: "SELECT_TAB", tab: "backups" },
      { type: "SET_ONLINE", online: true },
      { type: "SET_ONLINE", online: false },
      { type: "SET_DESKTOP", isDesktop: true },
      { type: "SET_DESKTOP", isDesktop: false },
      { type: "SELECT_DATABASE", database: "settings" },
      { type: "SELECT_DATABASE", database: "cache" },
      { type: "SYNC_TABLES", tableNames: ["mcp_servers", "audit_logs"] },
      { type: "SELECT_TABLE", table: "mcp_servers" },
      {
        type: "SYNC_TABLE_DETAIL",
        table: "mcp_servers",
        signature: "sig-1",
        capabilities: [
          { operation: "read", allowed: true },
          { operation: "insert", allowed: true },
          { operation: "update", allowed: true },
          { operation: "delete", allowed: true },
        ],
      },
      {
        type: "SYNC_VISIBLE_RECORDS",
        fingerprints: ["id=integer:1", "id=integer:2"],
      },
      {
        type: "TOGGLE_RECORD_CHECKED",
        fingerprint: "id=integer:1",
        checked: true,
      },
      { type: "OPEN_INSERT_RECORD" },
      { type: "OPEN_EDIT_RECORD", recordFingerprint: "id=integer:1" },
      { type: "SET_RECORD_DRAFT_DIRTY", dirty: true },
      { type: "SET_RECORD_DRAFT_DIRTY", dirty: false },
      {
        type: "OPEN_DELETE_RECORDS",
        targets: [
          {
            key: [{ column: "id", value: { type: "integer", value: "1" } }],
            expectedSignature: "sig-row-1",
          },
        ],
      },
      { type: "SUBMIT_DATA_MUTATION" },
      { type: "DATA_MUTATION_OK", closeDetails: true },
      { type: "DATA_MUTATION_ERR", message: "conflict" },
      { type: "DATA_MUTATION_UNKNOWN" },
      { type: "DISMISS_DATA_UNKNOWN" },
      { type: "SYNC_BACKUPS", backups: [sampleBackup] },
      { type: "SELECT_ALL_BACKUPS" },
      { type: "OPEN_IMPORT_BACKUP" },
      { type: "START_IMPORT_BACKUP" },
      { type: "FINISH_IMPORT_BACKUP", ok: true },
      { type: "OPEN_DELETE_BACKUPS" },
      { type: "CONFIRM_DELETE_BACKUPS" },
      { type: "DELETE_BACKUPS_ERR", message: "failed" },
      { type: "OPEN_RESTORE_PLAN", backupId: sampleBackup.id },
      { type: "CONFIRM_RESTORE_PLAN" },
      { type: "RESTORE_PLAN_OK" },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(101)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 清理收尾
    store.dispatch({ type: "DATA_MUTATION_ERR", message: "end" })
    store.dispatch({ type: "FINISH_IMPORT_BACKUP", ok: false })
    store.dispatch({ type: "DELETE_BACKUPS_ERR", message: "end" })
    store.dispatch({ type: "RESTORE_PLAN_ERR", code: null, message: "end" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    checkInvariants(store)
  })
})
