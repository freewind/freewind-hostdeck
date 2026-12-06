import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildSystemPreferencesUrl,
  collectBatchOutdatedTargets,
  filterPermissionRows,
  formatResetAllWarning,
  isValidBundleId,
  isValidPermId,
} from "../src/protocol"
import {
  buildPermissionMatrixRows,
  type CollectedAppInput,
  type TccAccessRowInput,
} from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)
const sample = JSON.parse(
  readFileSync(path.join(fixturesDir, "permissions-sample.json"), "utf8")
) as {
  readonly collectedApps: readonly CollectedAppInput[]
  readonly tccRows: readonly TccAccessRowInput[]
}

describe("Permissions protocol & guard rules", () => {
  it("校验权限键值、bundleId 与系统设置深链格式", () => {
    expect(isValidPermId("fullDisk")).toBe(true)
    expect(isValidPermId("unknownPerm")).toBe(false)
    expect(isValidBundleId("com.example.demo-app")).toBe(true)
    expect(isValidBundleId("bad bundle id!")).toBe(false)
    expect(buildSystemPreferencesUrl("accessibility")).toBe(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
    )
  })

  it("批量清除失效记录自动跳过完全磁盘访问等无法自行重新申请的权限", () => {
    const { rows } = buildPermissionMatrixRows(sample)
    const targets = collectBatchOutdatedTargets(rows)
    expect(targets).toEqual([
      { perm: "microphone", bundleId: "com.example.demotool" },
    ])

    const demo = rows.find((r) => r.name === "DemoTool")
    expect(demo).toBeDefined()
    if (demo) {
      const warning = formatResetAllWarning(demo)
      expect(warning).toContain("tccutil reset All com.example.demotool")
      expect(warning).toContain("完全磁盘访问")
      expect(warning).toContain("麦克风")
    }

    expect(filterPermissionRows(rows, "homebrew").map((r) => r.name)).toEqual([
      "/opt/homebrew/bin/node",
    ])
  })
})
