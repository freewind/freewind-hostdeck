import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createFilesStore } from "../src/filesMachine"
import type { FilesEvent } from "../src/types"
import { deriveFilesView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createFilesStore>) => {
  const state = store.getState()
  const view = deriveFilesView(state)

  // 1. 互斥弹窗不变量：同一时刻最多一个写操作弹窗打开
  const openModalCount = [
    view.EntryNameModal.open,
    view.DeleteEntriesConfirmModal.open,
    view.TransferEntriesModal.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 桌面端不挂载手机目录抽屉，移动端不展示桌面侧栏树
  if (state.isDesktop) {
    expect(view.MobileDirectoryTreeSheet.open).toBe(false)
    expect(view.MobileTreeDrawerTrigger.visible).toBe(false)
    expect(view.DesktopDirectoryTreePanel.visible).toBe(true)
  } else {
    expect(view.DesktopDirectoryTreePanel.visible).toBe(false)
    expect(view.MobileTreeDrawerTrigger.visible).toBe(true)
  }

  // 3. 提交中的任何弹窗都不可直接关闭，且工具栏进入 busy
  if (state.overlay.kind !== "none" && state.overlay.submitting) {
    expect(view.ToolbarActions.busy).toBe(true)
    expect(view.ToolbarActions.canCreate).toBe(false)
    expect(view.ToolbarActions.canDelete).toBe(false)
    if (view.EntryNameModal.open) {
      expect(view.EntryNameModal.canDismiss).toBe(false)
    }
    if (view.DeleteEntriesConfirmModal.open) {
      expect(view.DeleteEntriesConfirmModal.canDismiss).toBe(false)
    }
    if (view.TransferEntriesModal.open) {
      expect(view.TransferEntriesModal.canDismiss).toBe(false)
    }
  }

  // 4. 移动/复制弹窗的目标等于当前目录时，确认按钮必须禁用
  if (
    state.overlay.kind === "transfer" &&
    state.overlay.destPath === state.currentPath
  ) {
    expect(view.TransferEntriesModal.canSubmit).toBe(false)
  }

  // 5. 同一个 uploadKey 不能同时处于 activeUploads 与 unresolvedUploads
  for (const key of state.activeUploads) {
    expect(state.unresolvedUploads).not.toContain(key)
  }
}

describe("Files state machine invariants", () => {
  it("无意义事件保持原状态引用不变", () => {
    const store = createFilesStore({
      isDesktop: true,
      rootPath: "/Users/demo",
      currentPath: "/Users/demo",
    })
    const before = store.getState()
    expect(store.dispatch({ type: "OPEN_MOBILE_TREE" })).toBe(before)
    expect(store.dispatch({ type: "GO_TO_PARENT" })).toBe(before)
    expect(store.dispatch({ type: "SUBMIT_SEARCH" })).toBe(before)
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
  })

  it("确定性伪随机事件流每步保持全部不变量且收尾不卡死", () => {
    const entries = [
      {
        name: "docs",
        path: "/Users/demo/docs",
        kind: "dir" as const,
        size: 0,
        modified: 100,
      },
      {
        name: "a.txt",
        path: "/Users/demo/a.txt",
        kind: "file" as const,
        size: 128,
        modified: 200,
      },
    ]
    const store = createFilesStore({
      isDesktop: true,
      rootPath: "/Users/demo",
      currentPath: "/Users/demo",
      entries,
    })

    const pool: readonly FilesEvent[] = [
      { type: "SET_VIEWPORT", isDesktop: false },
      { type: "SET_VIEWPORT", isDesktop: true },
      { type: "OPEN_MOBILE_TREE" },
      { type: "CLOSE_MOBILE_TREE" },
      { type: "SELECT_ONLY", path: "/Users/demo/a.txt" },
      { type: "TOGGLE_SELECTED", path: "/Users/demo/docs", checked: true },
      { type: "CLEAR_SELECTION" },
      { type: "OPEN_CREATE_MODAL", entryKind: "mkdir" },
      { type: "OPEN_RENAME_MODAL" },
      { type: "OPEN_DELETE_MODAL" },
      { type: "OPEN_TRANSFER_MODAL", mode: "move" },
      { type: "SET_ENTRY_NAME", name: "next.txt" },
      { type: "SET_TRANSFER_DEST", destPath: "/Users/demo/docs" },
      { type: "SUBMIT_OVERLAY" },
      { type: "OVERLAY_ERR", message: "conflict" },
      { type: "OVERLAY_ACCEPTED", taskId: "task-1" },
      { type: "CLOSE_OVERLAY" },
      { type: "SET_SEARCH_QUERY", query: "a" },
      { type: "SUBMIT_SEARCH" },
      { type: "CLEAR_SEARCH" },
      {
        type: "START_UPLOAD",
        targetPath: "/Users/demo",
        relativePath: "up.bin",
      },
      {
        type: "UPLOAD_UNKNOWN",
        targetPath: "/Users/demo",
        relativePath: "up.bin",
      },
      {
        type: "RESOLVE_UNKNOWN_UPLOAD",
        targetPath: "/Users/demo",
        relativePath: "up.bin",
      },
    ]

    const nextInt = createSeededRng(101)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "OVERLAY_ERR", message: "cancelled" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    checkInvariants(store)
  })
})
