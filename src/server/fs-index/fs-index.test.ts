import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { DiskGrowthSettingsStore } from "@server/disk-growth/settings"
import { DiskGrowthStore } from "@server/disk-growth/store"
import { runScanTask } from "@server/disk-growth/task"
import { searchFiles } from "@server/files/search"
import { getChildDirectorySizes } from "@server/files/service"
import { afterEach, describe, expect, it } from "vitest"
import {
  applyFsIndexPatchBestEffort,
  type CliUpdateProgress,
  FreewindFsIndexClient,
} from "./client"
import { runFsIndexRebuildTask } from "./task"

const tempDirs: string[] = []

const createTempDir = (prefix: string): string => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("FreewindFsIndexClient (real CLI with temp --data-dir)", () => {
  it("supports config, full update with progress, status, browse, search, searchStream, and clean", async () => {
    const dataDir = createTempDir("hostdeck-fsidx-data-")
    const rootDir = createTempDir("hostdeck-fsidx-root-")

    mkdirSync(path.join(rootDir, "src", "components"), { recursive: true })
    mkdirSync(path.join(rootDir, "docs"), { recursive: true })
    writeFileSync(path.join(rootDir, "README.md"), "# Hello World\n")
    writeFileSync(
      path.join(rootDir, "src", "index.ts"),
      "export const answer = 42\n"
    )
    writeFileSync(
      path.join(rootDir, "src", "components", "Button.tsx"),
      "export const Button = () => null\n"
    )
    writeFileSync(path.join(rootDir, "docs", "guide.txt"), "a".repeat(4096))

    const client = new FreewindFsIndexClient({ dataDir })

    // 1. 初始状态未就绪
    const initialStatus = await client.status()
    expect(initialStatus.ready).toBe(false)

    // 2. 配置读写与 config check 校验
    const updatedCfg = await client.updateConfig({
      roots: [rootDir],
      exclude: "# test exclude\n*.log\n",
      fold: ["node_modules", ".git"],
      workers: 2,
      default_search_limit: 100,
    })
    expect(updatedCfg.roots).toEqual([rootDir])
    expect(updatedCfg.workers).toBe(2)
    expect(updatedCfg.default_search_limit).toBe(100)

    const fetchedCfg = await client.getConfig()
    expect(fetchedCfg.roots).toEqual([rootDir])

    // 3. 全量更新并验证 stderr JSONL 实时进度
    const progressEvents: CliUpdateProgress[] = []
    const updateRes = await client.update({
      full: true,
      onProgress: (p) => progressEvents.push(p),
    })
    expect(updateRes.mode).toBe("full")
    expect(updateRes.file_count).toBe(4)
    expect(updateRes.dir_count).toBeGreaterThanOrEqual(4)
    expect(progressEvents.length).toBeGreaterThan(0)
    expect(progressEvents.some((p) => p.phase === "done")).toBe(true)

    // 4. status 就绪
    const readyStatus = await client.status()
    expect(readyStatus.ready).toBe(true)
    expect(readyStatus.file_count).toBe(4)
    expect(readyStatus.total_size).toBeGreaterThanOrEqual(4096)

    // 5. browse & getChildDirectorySizes
    const browseRes = await client.browse({
      path: rootDir,
      sort: "size",
      order: "desc",
    })
    expect(browseRes.items.map((i) => i.name)).toContain("docs")
    expect(browseRes.items.map((i) => i.name)).toContain("src")

    const childSizes = await getChildDirectorySizes(rootDir, client)
    expect(childSizes.get(path.join(rootDir, "docs"))).toBe(4096)

    // 6. search & searchStream
    const searchRes = await client.search({
      keyword: "Button",
      roots: [rootDir],
      mode: "substring",
      kind: "file",
    })
    expect(searchRes.items.length).toBe(1)
    expect(searchRes.items[0]?.name).toBe("Button.tsx")
    expect(searchRes.debug).toBeDefined()

    const streamed: string[] = []
    const streamRes = await client.searchStream({
      roots: [rootDir],
      kind: "file",
      ext: ["ts", "tsx"],
      limit: 0,
      onItem: (item) => {
        streamed.push(item.name)
      },
    })
    expect(streamRes.count).toBe(2)
    expect(streamed.sort()).toEqual(["Button.tsx", "index.ts"])

    // 7. files/search.ts 走索引引擎
    const fileSearchRes = await searchFiles({
      root: rootDir,
      query: "guide",
      mode: "substring",
      caseSensitive: false,
      searchContent: false,
      scope: "subtree",
      maxDepth: 5,
      limit: 20,
      fsIndex: client,
    })
    expect(fileSearchRes.engine).toBe("index")
    expect(fileSearchRes.matches.map((m) => m.name)).toEqual(["guide.txt"])

    // 8. runFsIndexRebuildTask 后台任务适配
    const reportedStages: string[] = []
    const taskOutcome = await runFsIndexRebuildTask({
      scope: "directory",
      path: path.join(rootDir, "docs"),
      client,
      report: (p) => reportedStages.push(p.stage),
    })
    expect(taskOutcome.result.scope).toBe("directory")
    expect(reportedStages.length).toBeGreaterThan(0)

    // 8.1 runFsIndexRebuildTask 支持一次更新多个目录
    mkdirSync(path.join(rootDir, "extra-a"), { recursive: true })
    mkdirSync(path.join(rootDir, "extra-b"), { recursive: true })
    writeFileSync(
      path.join(rootDir, "extra-a", "multi_a.ts"),
      "export const a = 1\n"
    )
    writeFileSync(path.join(rootDir, "extra-b", "multi_b.md"), "# b\n")
    const multiDirOutcome = await runFsIndexRebuildTask({
      scope: "directory",
      paths: [path.join(rootDir, "extra-a"), path.join(rootDir, "extra-b")],
      client,
      report: () => {},
    })
    expect(multiDirOutcome.result.scope).toBe("directory")
    expect(multiDirOutcome.message).toContain("已更新 2 个目录")
    const extraSearch = await client.search({
      keyword: "multi_",
      mode: "substring",
      kind: "file",
      limit: 10,
    })
    expect(extraSearch.items.map((i) => i.name).sort()).toEqual([
      "multi_a.ts",
      "multi_b.md",
    ])

    // 8.5 patch 直接更新索引（零扫盘）并联动祖先目录聚合大小
    const patchRes = await client.patch([
      { op: "delete", path: path.join(rootDir, "docs", "guide.txt") },
      {
        op: "move",
        from: path.join(rootDir, "src", "components"),
        to: path.join(rootDir, "docs", "components"),
      },
      {
        op: "upsert",
        path: path.join(rootDir, "docs", "notes.md"),
        kind: "file",
        size: 512,
        mtime_ms: Date.now(),
      },
    ])
    expect(patchRes.applied).toBe(3)
    const sizesAfterPatch = await getChildDirectorySizes(rootDir, client)
    expect(sizesAfterPatch.get(path.join(rootDir, "docs"))).toBe(
      512 + "export const Button = () => null\n".length
    )

    // 8.6 attrsSet / attrsGet / search(--with-attrs, --where) / attrsDelete 端到端验证
    const readmePath = path.join(rootDir, "README.md")
    const setAttrRes = await client.attrsSet([
      {
        path: readmePath,
        attrs: { tags: ["red", "blue"], duration_sec: 120 },
      },
    ])
    expect(setAttrRes.written).toBe(1)
    const gotAttrs = await client.attrsGet([readmePath])
    expect(gotAttrs[0]?.status).toBe("ok")
    expect(gotAttrs[0]?.attrs?.tags).toEqual(["red", "blue"])

    const taggedSearch = await client.search({
      whereAttr: ["tags~red"],
      withAttrs: true,
    })
    expect(taggedSearch.items.map((i) => i.name)).toEqual(["README.md"])
    expect(taggedSearch.items[0]?.attrs?.duration_sec).toBe(120)

    const delAttrRes = await client.attrsDelete([readmePath], {
      keys: ["tags"],
    })
    expect(delAttrRes.updated).toBe(1)

    await applyFsIndexPatchBestEffort(
      [{ op: "delete", path: path.join(rootDir, "docs") }],
      client
    )
    const afterDeleteDocs = await client.browse({ path: rootDir })
    expect(afterDeleteDocs.items.map((i) => i.name)).not.toContain("docs")

    // 9. clean 清空索引后，searchFiles 自动回退到 live 引擎
    const cleanRes = await client.clean()
    expect(cleanRes.removed).toBe(true)
    expect((await client.status()).ready).toBe(false)

    const liveFallback = await searchFiles({
      root: rootDir,
      query: "guide",
      mode: "substring",
      caseSensitive: false,
      searchContent: false,
      scope: "subtree",
      maxDepth: 5,
      limit: 20,
      fsIndex: client,
    })
    expect(liveFallback.engine).toBe("live")
    expect(liveFallback.matches.map((m) => m.name)).toEqual(["guide.txt"])
  })

  it("disk-growth stores thresholded entries in SQLite and respects minEntrySizeMb setting", async () => {
    const dataDir = createTempDir("hostdeck-dg-fsidx-")
    const rootDir = createTempDir("hostdeck-dg-root-")
    const dbDir = createTempDir("hostdeck-dg-db-")
    const cacheDb = path.join(dbDir, "cache.sqlite3")
    const settingsDb = path.join(dbDir, "settings.sqlite3")

    mkdirSync(path.join(rootDir, "big"), { recursive: true })
    mkdirSync(path.join(rootDir, "small"), { recursive: true })
    // 2 MB 文件与 1 KB 文件
    writeFileSync(
      path.join(rootDir, "big", "blob.bin"),
      Buffer.alloc(2 * 1024 * 1024)
    )
    writeFileSync(path.join(rootDir, "small", "tiny.txt"), "tiny")

    const client = new FreewindFsIndexClient({ dataDir })
    await client.updateConfig({
      roots: [rootDir],
      exclude: "",
      fold: [],
      workers: 2,
      default_search_limit: 50,
    })

    // 验证默认阈值为 100 MB 且可持久化修改
    const settingsStore = new DiskGrowthSettingsStore(settingsDb)
    expect(settingsStore.getSettings().minEntrySizeMb).toBe(100)
    expect(
      settingsStore.updateSettings({ minEntrySizeMb: 1 }).minEntrySizeMb
    ).toBe(1)
    settingsStore.close()

    // 第一次定时扫描：阈值 1 MB，仅收录 >= 1 MB 的条目
    const scan1 = await runScanTask({
      root: rootDir,
      savedBy: "scheduled",
      fsIndex: client,
      databaseFile: cacheDb,
      settingsDatabaseFile: settingsDb,
      report: () => {},
    })
    expect(scan1.result.saved).toBe(true)
    expect(scan1.result.snapshotId).toBeGreaterThan(0)

    // 再追加 1 MB 文件，执行第二次定时扫描验证差值计算
    writeFileSync(
      path.join(rootDir, "big", "blob2.bin"),
      Buffer.alloc(1 * 1024 * 1024)
    )
    await client.update({ full: true })
    const scan2 = await runScanTask({
      root: rootDir,
      savedBy: "scheduled",
      fsIndex: client,
      databaseFile: cacheDb,
      settingsDatabaseFile: settingsDb,
      report: () => {},
    })
    expect(scan2.result.saved).toBe(true)

    const dgStore = new DiskGrowthStore(cacheDb)
    try {
      const snapshots = dgStore.listSnapshots()
      expect(snapshots.length).toBe(2)
      const latest = snapshots[0]
      const prev = snapshots[1]
      if (!latest || !prev) throw new Error("expected 2 snapshots")
      const latestId = latest.id
      const prevId = prev.id

      const rootChildren = await dgStore.listEntries({
        scanId: latestId,
        baselineScanId: prevId,
        parent: rootDir,
      })
      // small 目录（< 1 MB）不应入库，big 目录（3 MB，增长 +1 MB）应入库
      expect(rootChildren.map((e) => e.name)).toEqual(["big"])
      expect(rootChildren[0]?.delta).toBe(1 * 1024 * 1024)

      const tree = await dgStore.subtree({
        scanId: latestId,
        baselineScanId: prevId,
        path: rootDir,
        depth: 3,
      })
      expect(tree).not.toBeNull()
      expect(tree?.children.map((c) => c.name)).toEqual(["big"])

      expect(dgStore.deleteSnapshots([prevId])).toBe(1)
      expect(dgStore.listSnapshots().length).toBe(1)
    } finally {
      dgStore.close()
    }
  })
})
