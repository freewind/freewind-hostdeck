import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  isFeatureSupportedOnPlatform,
  normalizeMenuLayout,
  recordRecentFeature,
  removeRecentFeature,
  resolveFeaturePlatform,
} from "@shared/features"
import { describe, expect, it } from "vitest"
import { GlobalMenuLayoutStore } from "./menu-layout"

describe("global menu layout", () => {
  it("normalizeMenuLayout 去重、剔除非法键，并且不限制数量", () => {
    const layout = normalizeMenuLayout({
      recent: [
        "overview",
        "files",
        "overview",
        "unknown-key",
        "docker",
        "media",
        "processes",
        "traffic",
        "downloads",
        "pi",
        "gemini",
        "network",
        "android",
      ],
      updatedAt: 12345,
    })

    expect(layout.recent).toEqual([
      "overview",
      "files",
      "docker",
      "media",
      "processes",
      "traffic",
      "downloads",
      "pi",
      "gemini",
      "network",
      "android",
    ])
    expect(layout.updatedAt).toBe(12345)
  })

  it("recordRecentFeature 将使用项置顶且去重，removeRecentFeature 移除指定项", () => {
    const afterVisit = recordRecentFeature(
      ["overview", "files", "media"],
      "media"
    )
    expect(afterVisit).toEqual(["media", "overview", "files"])

    const afterNew = recordRecentFeature(afterVisit, "docker")
    expect(afterNew).toEqual(["docker", "media", "overview", "files"])

    const afterRemove = removeRecentFeature(afterNew, "media")
    expect(afterRemove).toEqual(["docker", "overview", "files"])
  })

  it("按平台类型（host / android）区分功能可见性", () => {
    expect(resolveFeaturePlatform("android")).toBe("android")
    expect(resolveFeaturePlatform("darwin")).toBe("host")
    expect(resolveFeaturePlatform("linux")).toBe("host")
    expect(resolveFeaturePlatform(null)).toBe("host")

    expect(isFeatureSupportedOnPlatform("overview", "android")).toBe(true)
    expect(isFeatureSupportedOnPlatform("files", "android")).toBe(true)
    expect(isFeatureSupportedOnPlatform("android", "android")).toBe(true)
    expect(isFeatureSupportedOnPlatform("android", "host")).toBe(true)
    expect(isFeatureSupportedOnPlatform("docker", "android")).toBe(false)
    expect(isFeatureSupportedOnPlatform("docker", "host")).toBe(true)
  })

  it("GlobalMenuLayoutStore 支持持久化读取与更新", () => {
    const store = new GlobalMenuLayoutStore(":memory:")
    try {
      const initial = store.getLayout()
      expect(initial.recent).toEqual([])

      const saved = store.saveLayout({
        recent: ["android", "files", "overview"],
        updatedAt: 99999,
      })
      expect(saved.recent).toEqual(["android", "files", "overview"])
      expect(store.getLayout().recent).toEqual(["android", "files", "overview"])
      expect(store.getLayout().updatedAt).toBe(99999)
    } finally {
      store.close()
    }
  })

  it("GlobalMenuLayoutStore 自动迁移旧版 pinned_json / other_json 表结构", () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-menu-"))
    const dbFile = path.join(tmpDir, "settings.sqlite3")
    try {
      const legacyDb = new DatabaseSync(dbFile)
      legacyDb.exec(`
        CREATE TABLE global_menu_layout (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          pinned_json TEXT NOT NULL,
          other_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `)
      legacyDb
        .prepare(
          "INSERT INTO global_menu_layout (id, pinned_json, other_json, updated_at) VALUES (1, ?, ?, ?)"
        )
        .run(
          JSON.stringify(["files", "media", "bad-key", "files"]),
          JSON.stringify(["docker", "hosts"]),
          54321
        )
      legacyDb.close()

      const migrated = new GlobalMenuLayoutStore(dbFile)
      try {
        expect(migrated.getLayout()).toEqual({
          recent: ["files", "media"],
          updatedAt: 54321,
        })
      } finally {
        migrated.close()
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
