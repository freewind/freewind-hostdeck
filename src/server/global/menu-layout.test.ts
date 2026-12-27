import { FEATURE_KEYS, normalizeMenuLayout } from "@shared/features"
import { describe, expect, it } from "vitest"
import { GlobalMenuLayoutStore } from "./menu-layout"

describe("global menu layout", () => {
  it("normalizeMenuLayout 去重、剔除非法键，并把未归类的新功能自动补进不常用末尾", () => {
    const layout = normalizeMenuLayout({
      pinned: ["overview", "overview", "unknown-key", "files"],
      other: ["files", "hosts"],
      updatedAt: 12345,
    })

    expect(layout.pinned).toEqual(["overview", "files"])
    expect(layout.other[0]).toBe("hosts")
    expect(layout.pinned.length + layout.other.length).toBe(FEATURE_KEYS.length)
    expect(new Set([...layout.pinned, ...layout.other]).size).toBe(
      FEATURE_KEYS.length
    )
    expect(layout.updatedAt).toBe(12345)
  })

  it("GlobalMenuLayoutStore 支持持久化读取与更新", () => {
    const store = new GlobalMenuLayoutStore(":memory:")
    try {
      const initial = store.getLayout()
      expect(initial.pinned).toContain("overview")
      expect(initial.pinned.length + initial.other.length).toBe(
        FEATURE_KEYS.length
      )

      const saved = store.saveLayout({
        pinned: ["overview", "android", "files"],
        other: ["processes", "hosts"],
        updatedAt: 99999,
      })
      expect(saved.pinned).toEqual(["overview", "android", "files"])
      expect(store.getLayout().pinned).toEqual(["overview", "android", "files"])
      expect(store.getLayout().updatedAt).toBe(99999)
    } finally {
      store.close()
    }
  })
})
