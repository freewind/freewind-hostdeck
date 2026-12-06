import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildIcicleBlocks,
  computeMergePlan,
  computeSpanDays,
  DEFAULT_SORT_BY_VIEW,
  describeManualScanResult,
  type GrowthEntry,
  ICICLE_LAYOUT,
  parseDeleteScanIds,
  resolveSelectionRange,
  type ScanSnapshot,
  scanTaskTarget,
  sortGrowthEntries,
  type TreeNode,
  validateTrashTarget,
} from "../src/protocol"
import {
  DEFAULT_FOLDED_DIR_NAMES,
  DEFAULT_PRUNE_PATHS,
  DISK_GROWTH_DB_CONFIG,
  DISK_GROWTH_SCAN_POLICY,
  DISK_GROWTH_SCHEMA_DDL,
  DISK_GROWTH_TASK_STORAGE,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/snapshots-sample.json"
)

type SnapshotsFixture = {
  readonly snapshots: readonly ScanSnapshot[]
  readonly entries: readonly GrowthEntry[]
  readonly subtree: TreeNode
  readonly trashPathCases: readonly {
    readonly target: string
    readonly trashDir: string
    readonly ok: boolean
    readonly code: "PATH_NOT_ABSOLUTE" | "ALREADY_IN_TRASH" | null
  }[]
}

describe("Disk Growth storage & protocol contracts", () => {
  it("校验数据库 Schema、折叠/剪枝集与任务锁常量", () => {
    expect(DISK_GROWTH_DB_CONFIG.keepSnapshots).toBe(2)
    expect(DISK_GROWTH_DB_CONFIG.autoVacuumMaxBytes).toBe(256 * 1024 * 1024)
    expect(DISK_GROWTH_DB_CONFIG.pragmas).toContain(
      "PRAGMA auto_vacuum = INCREMENTAL"
    )

    const ddl = DISK_GROWTH_SCHEMA_DDL.join("\n")
    expect(ddl).toContain("CREATE TABLE IF NOT EXISTS scan")
    expect(ddl).toContain("CREATE TABLE IF NOT EXISTS entry")
    expect(ddl).toContain("idx_entry_scan_parent")
    expect(ddl).toContain("DROP INDEX IF EXISTS idx_entry_scan_path")

    expect(DISK_GROWTH_SCAN_POLICY.scanRoot).toBe("/")
    expect(DISK_GROWTH_SCAN_POLICY.minFileSizeBytes).toBe(1_048_576)
    expect(DISK_GROWTH_SCAN_POLICY.icicleMaxDepth).toBe(4)
    expect(DEFAULT_FOLDED_DIR_NAMES).toContain("node_modules")
    expect(DEFAULT_PRUNE_PATHS).toContain("/System")
    expect(DISK_GROWTH_TASK_STORAGE.targets.trashLockTarget).toBe(
      "files:mutations"
    )
    expect(scanTaskTarget("/")).toBe("scan:/")
    expect(DEFAULT_SORT_BY_VIEW).toEqual({
      growth: "delta",
      size: "size",
      icicle: "size",
    })
  })

  it("校验连续快照区间推导、合并计划与时间跨度计算", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as SnapshotsFixture
    const { snapshots } = fixture

    // 空选择或失效选择回退到最新 + 次新基线
    expect(resolveSelectionRange(snapshots, [])).toEqual({
      ids: [40],
      scanId: 40,
      baselineScanId: 30,
    })
    expect(resolveSelectionRange(snapshots, [999])).toEqual({
      ids: [40],
      scanId: 40,
      baselineScanId: 30,
    })

    // 选端点 [10, 30] 自动补全连续区间 [30, 20, 10] 并以更早一份未选中项 10 之后的 null 作基线
    expect(resolveSelectionRange(snapshots, [10, 30])).toEqual({
      ids: [30, 20, 10],
      scanId: 30,
      baselineScanId: null,
    })
    expect(resolveSelectionRange(snapshots, [40, 20])).toEqual({
      ids: [40, 30, 20],
      scanId: 40,
      baselineScanId: 10,
    })

    expect(computeMergePlan(snapshots, [40])).toBeNull()
    expect(computeMergePlan(snapshots, [30, 10])).toEqual({
      keepId: 30,
      deleteIds: [20, 10],
    })

    expect(computeSpanDays(snapshots, 40, 20)).toBe(2)
    expect(computeSpanDays(snapshots, 40, null)).toBe(1)
  })

  it("校验排序、删除 ID 解析、分布图布局与废纸篓路径边界", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as SnapshotsFixture

    const byDeltaDesc = sortGrowthEntries(fixture.entries, "delta", true)
    expect(byDeltaDesc.map((entry) => entry.name)).toEqual([
      "Caches",
      "installer.dmg",
      "node_modules",
    ])
    const bySizeDesc = sortGrowthEntries(fixture.entries, "size", true)
    expect(bySizeDesc.map((entry) => entry.name)).toEqual([
      "installer.dmg",
      "Caches",
      "node_modules",
    ])

    expect(parseDeleteScanIds("10, 20, -1, 0, abc, 30")).toEqual([10, 20, 30])
    const many = Array.from({ length: 250 }, (_, idx) => String(idx + 1)).join(
      ","
    )
    expect(parseDeleteScanIds(many).length).toBe(200)

    const blocks = buildIcicleBlocks(fixture.subtree)
    expect(blocks[0]?.width).toBe(ICICLE_LAYOUT.viewWidth)
    // /tiny 仅 1px 宽（< minWidth=2），应被过滤掉
    expect(blocks.some((block) => block.path === "/tiny")).toBe(false)
    // 超过 maxDepth=4 的 depth=5 节点不应展开
    expect(
      blocks.some(
        (block) => block.path === "/Users/demo/Library/Caches/ignored-depth-5"
      )
    ).toBe(false)
    expect(
      blocks.every(
        (block) =>
          block.depth <= ICICLE_LAYOUT.maxDepth &&
          (block.depth === 0 || block.width >= ICICLE_LAYOUT.minWidth)
      )
    ).toBe(true)

    for (const item of fixture.trashPathCases) {
      const checked = validateTrashTarget(item.target, item.trashDir)
      expect(checked.ok).toBe(item.ok)
      if (!checked.ok) {
        expect(checked.code).toBe(item.code)
      }
    }

    expect(
      describeManualScanResult({
        snapshotId: null,
        saved: false,
        baselineSnapshotId: null,
        deltaTotalSize: null,
        deltaFileCount: null,
        fileCount: 10,
        dirCount: 2,
        totalSize: 100,
      })
    ).toBe("扫描完成，暂无历史快照可对比")
  })
})
