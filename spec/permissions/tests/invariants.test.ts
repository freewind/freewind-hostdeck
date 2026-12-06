import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import {
  createPermissionsStore,
  transitionPermissions,
} from "../src/permissionsMachine"
import { type AuthState, PERM_IDS, type PermId } from "../src/storage"
import type { PermissionsEvent } from "../src/types"
import { derivePermissionsView } from "../src/view"

const emptyStates = (): Record<PermId, AuthState> => {
  const map: Partial<Record<PermId, AuthState>> = {}
  for (const id of PERM_IDS) map[id] = "none"
  return map as Record<PermId, AuthState>
}

const checkInvariants = (store: ReturnType<typeof createPermissionsStore>) => {
  const state = store.getState()
  const view = derivePermissionsView(state)

  // 1. 仅允许同时存在一个打开的弹窗
  const openModals = [
    view.AppDetailDialog.open,
    view.ResetSingleConfirmDialog.open,
    view.ResetAllConfirmDialog.open,
    view.BatchClearOutdatedConfirmDialog.open,
  ].filter(Boolean).length
  expect(openModals).toBeLessThanOrEqual(1)

  // 2. 非法权限（fullDisk）绝不能进入单格确认重置弹窗
  if (view.ResetSingleConfirmDialog.open) {
    expect(view.ResetSingleConfirmDialog.perm).not.toBe("fullDisk")
  }

  // 3. 过滤可见行数绝不超过总行数
  expect(view.PermissionsToolbar.visibleApps).toBeLessThanOrEqual(
    view.PermissionsToolbar.totalApps
  )
}

describe("Permissions state machine invariants", () => {
  it("确定性随机事件流保持全部不变量且无意义事件保持引用不变", () => {
    const store = createPermissionsStore()
    const nextInt = createSeededRng(2026120702)
    const sampleStates = emptyStates()
    sampleStates.accessibility = "allowed"
    sampleStates.fullDisk = "allowed"

    const pool: readonly PermissionsEvent[] = [
      {
        type: "LOAD_OK",
        response: {
          tccAccess: "granted",
          tccRecordCount: 2,
          outdatedCount: 1,
          helperAvailable: true,
          scannedAt: 1000,
          rows: [
            {
              id: "com.example.app",
              path: "/Applications/App.app",
              displayPath: "/Applications/App.app",
              name: "App",
              bundleId: "com.example.app",
              declared: [],
              states: sampleStates,
              outdated: ["accessibility", "fullDisk"],
              isExternal: false,
              command: null,
              commandLine: "/Applications/App.app",
            },
          ],
        },
      },
      { type: "LOAD_START" },
      { type: "SET_QUERY", query: "app" },
      { type: "SET_QUERY", query: "" },
      { type: "TOGGLE_SHOW_PATH" },
      { type: "OPEN_APP_DETAIL", rowId: "com.example.app" },
      {
        type: "OPEN_RESET_SINGLE",
        rowId: "com.example.app",
        perm: "fullDisk",
      },
      {
        type: "OPEN_RESET_SINGLE",
        rowId: "com.example.app",
        perm: "accessibility",
      },
      { type: "OPEN_RESET_ALL", rowId: "com.example.app" },
      { type: "OPEN_BATCH_OUTDATED" },
      { type: "CONFIRM_ACTION" },
      {
        type: "RESET_SINGLE_OK",
        rowId: "com.example.app",
        perm: "accessibility",
        message: "ok",
      },
      { type: "ACTION_ERR", message: "err" },
      { type: "CLOSE_OVERLAY" },
    ]

    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    const current = store.getState()
    expect(
      transitionPermissions(current, {
        type: "SET_QUERY",
        query: current.query,
      })
    ).toBe(current)
  })
})
