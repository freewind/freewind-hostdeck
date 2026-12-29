import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { NotificationStore } from "./store"

describe("NotificationStore", () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("creates, counts unread, marks read, and clears notifications", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-notif-"))
    dirs.push(dir)
    const store = new NotificationStore(path.join(dir, "test.db"))

    const first = store.create({
      level: "error",
      source: "android-qq",
      title: "真机 QQ 校验失败",
      message: "标题不匹配",
      detail: "期望 A 实际 B",
    })
    store.create({
      level: "warn",
      source: "group-stage",
      title: "等待确认",
      message: "手动节点",
    })

    expect(store.list().unreadCount).toBe(2)
    store.markRead(first.id)
    expect(store.list().unreadCount).toBe(1)

    expect(store.clear("read")).toBe(1)
    expect(store.list().items).toHaveLength(1)

    store.markAllRead()
    expect(store.list().unreadCount).toBe(0)
    expect(store.clear("all")).toBe(1)
    expect(store.list().items).toHaveLength(0)
  })
})
