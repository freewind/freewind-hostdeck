import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildPermissionMatrixRows,
  type CollectedAppInput,
  PERM_DEFINITIONS,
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
  readonly commandsByPath: Readonly<Record<string, readonly string[]>>
}

describe("Permissions storage & attribution rules", () => {
  it("准确定义 22 项系统权限与不能自行请求的系统级权限集合", () => {
    expect(PERM_DEFINITIONS).toHaveLength(22)
    const manualOnly = PERM_DEFINITIONS.filter((p) => !p.canSelfRequest).map(
      (p) => p.id
    )
    expect(manualOnly).toEqual([
      "fullDisk",
      "inputMonitoring",
      "location",
      "devTools",
      "appManagement",
    ])
  })

  it("按 bundleId → 精确路径 → 包内前缀归属 TCC，跳过无声明无记录应用与噪音外部服务", () => {
    const result = buildPermissionMatrixRows(sample)
    expect(result.tccRecordCount).toBe(4)
    expect(result.outdatedCount).toBe(2)

    // QuietApp 无声明且无 TCC 记录被过滤；com.apple.noise 仅命中小众 Liverpool 被过滤
    expect(result.rows.map((r) => r.name)).toEqual([
      "/opt/homebrew/bin/node",
      "DemoTool",
    ])

    const demo = result.rows.find((r) => r.name === "DemoTool")
    expect(demo?.states.microphone).toBe("allowed")
    expect(demo?.states.fullDisk).toBe("denied")
    expect(demo?.states.camera).toBe("declared")
    expect([...(demo?.outdated ?? [])].sort()).toEqual([
      "fullDisk",
      "microphone",
    ])
    expect(demo?.command).toContain("--daemon")

    const nodeRow = result.rows.find((r) => r.name === "/opt/homebrew/bin/node")
    expect(nodeRow?.isExternal).toBe(true)
    expect(nodeRow?.states.accessibility).toBe("allowed")
  })
})
