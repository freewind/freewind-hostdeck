import { describe, expect, it } from "vitest"
import {
  closeTabInPane,
  createInitialFinderWorkspace,
  openTabInPane,
  resolveDropAction,
  setSplitMode,
  toggleFavoritePath,
} from "../src/finderWorkspace"

describe("Files Finder workspace spec", () => {
  it("支持多标签页、分屏切换、收藏目录与拖拽自嵌套防护", () => {
    let state = createInitialFinderWorkspace("/Users/demo")
    state = openTabInPane(state, "primary", "tab-docs", "/Users/demo/Documents")
    expect(state.panes.primary.tabs).toHaveLength(2)
    expect(state.panes.primary.activeTabId).toBe("tab-docs")

    state = closeTabInPane(state, "primary", "tab-docs")
    expect(state.panes.primary.tabs).toHaveLength(1)
    expect(state.panes.primary.activeTabId).toBe("tab-1")

    state = setSplitMode(state, "horizontal")
    expect(state.splitMode).toBe("horizontal")

    state = toggleFavoritePath(state, "/Users/demo/Downloads", "下载")
    expect(state.favorites).toHaveLength(1)
    state = toggleFavoritePath(state, "/Users/demo/Downloads")
    expect(state.favorites).toHaveLength(0)

    expect(
      resolveDropAction({
        sourcePaths: ["/Users/demo/folder"],
        destDir: "/Users/demo/folder/sub",
        altKeyCopy: false,
      }).allowed
    ).toBe(false)
    expect(
      resolveDropAction({
        sourcePaths: ["/Users/demo/a.txt"],
        destDir: "/Users/demo/other",
        altKeyCopy: false,
      })
    ).toEqual({ allowed: true, mode: "move", reason: null })
    expect(
      resolveDropAction({
        sourcePaths: ["/Users/demo/a.txt"],
        destDir: "/Users/demo/other",
        altKeyCopy: true,
      })
    ).toEqual({ allowed: true, mode: "copy", reason: null })
  })
})
