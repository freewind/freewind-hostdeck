import { describe, expect, it } from "vitest"
import { createSidebarStore, deriveSidebarView } from "../src/sidebarMachine"
import { clampSidebarWidth } from "../src/storage"

describe("Sidebar spec", () => {
  it("宽度 clamp 与搜索自动展开命中分组、清空恢复折叠态", () => {
    expect(clampSidebarWidth(120)).toBe(200)
    expect(clampSidebarWidth(600)).toBe(400)

    const store = createSidebarStore()
    const initial = deriveSidebarView(store.getState())
    expect(initial.groups.find((g) => g.id === "pinned")?.expanded).toBe(true)
    expect(initial.groups.find((g) => g.id === "system")?.expanded).toBe(false)

    store.dispatch({ type: "SET_SEARCH", query: "权限" })
    const searching = deriveSidebarView(store.getState())
    expect(searching.searchActive).toBe(true)
    expect(searching.matchCount).toBe(1)
    expect(searching.groups).toHaveLength(1)
    expect(searching.groups[0]?.id).toBe("system")
    expect(searching.groups[0]?.expanded).toBe(true)

    store.dispatch({ type: "CLEAR_SEARCH" })
    const restored = deriveSidebarView(store.getState())
    expect(restored.groups.find((g) => g.id === "system")?.expanded).toBe(false)
  })
})
