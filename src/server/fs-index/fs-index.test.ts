import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { DiskGrowthStore } from "@server/disk-growth/store"
import { searchFiles } from "@server/files/search"
import { afterEach, describe, expect, it } from "vitest"
import { FsIndexReader, readFsIndexHeader, writeFsIndexFile } from "./format"
import { collapseChangedDirs } from "./fsevents"
import { defaultScanConfig, scanWithNodeWalk } from "./scanner"
import { FsIndexStore } from "./store"

const tempDirs: string[] = []

const createTempDir = (prefix: string): string => {
  // macOS 的 /var 是指向 /private/var 的符号链接；文件服务按真实路径解析，测试保持一致
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

const populateSampleTree = (root: string): void => {
  mkdirSync(path.join(root, "src", "server", "files"), { recursive: true })
  mkdirSync(path.join(root, "src", "web"), { recursive: true })
  mkdirSync(path.join(root, "docs"), { recursive: true })
  mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true })

  writeFileSync(
    path.join(root, "src", "server", "files", "search.ts"),
    "export const search = 1\n".repeat(40)
  )
  writeFileSync(
    path.join(root, "src", "server", "files", "freewind-hostdeck.ts"),
    "hello hostdeck\n"
  )
  writeFileSync(
    path.join(root, "src", "web", "DiskGrowthPage.tsx"),
    "export const DiskGrowthPage = () => null\n"
  )
  writeFileSync(path.join(root, "docs", "项目规范.md"), "# 规范\n")
  // node_modules 内部文件：折叠进目录总大小，但不展开进索引明细
  writeFileSync(
    path.join(root, "node_modules", "pkg", "bundle.js"),
    "x".repeat(4096)
  )
}

/** 扫一个临时目录：全程只碰临时目录，不读宿主机真实磁盘与真实索引。 */
const scanDir = (dir: string) =>
  scanWithNodeWalk(
    defaultScanConfig({ root: dir, minFileSize: 0 }),
    dir,
    () => {}
  )

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("fs-index compact binary format (.fsidx)", () => {
  it("按 BFS 规范序读写紧凑索引，支持随机定位、目录遍历与多模式流式搜索", async () => {
    const workDir = createTempDir("fsidx-tree-")
    const idxDir = createTempDir("fsidx-out-")
    populateSampleTree(workDir)

    const scanResult = scanDir(workDir)
    const idxFile = path.join(idxDir, "test.fsidx")
    const header = writeFsIndexFile(idxFile, scanResult.tree, {
      createdAtMs: 1733812800000,
      incomplete: false,
    })

    const rereadHeader = readFsIndexHeader(idxFile)
    expect(rereadHeader.nodeCount).toBe(header.nodeCount)
    expect(rereadHeader.foldedCount).toBe(1)
    expect(rereadHeader.totalSize).toBeGreaterThanOrEqual(4096)

    const reader = new FsIndexReader(idxFile)
    try {
      // 随机路径定位 + 折叠目录总大小
      const nmNode = reader.findNodeByPath(path.join(workDir, "node_modules"))
      expect(nmNode).not.toBeNull()
      expect(nmNode?.folded).toBe(true)
      expect(nmNode?.size).toBe(4096)
      // 折叠目录内部不展开明细
      expect(
        reader.findNodeByPath(
          path.join(workDir, "node_modules", "pkg", "bundle.js")
        )
      ).toBeNull()

      // 直接子项列表：BFS 规范序保证同目录子项按名称字节有序
      const rootChildren = reader.listChildrenByPath(workDir)
      expect(rootChildren.map((c) => c.name)).toEqual([
        "docs",
        "node_modules",
        "src",
      ])

      // Fuzzy 子序列搜索（含驼峰/连字符与中文）
      const fuzzyHit = await reader.search({
        query: "fwhd",
        mode: "fuzzy",
        caseSensitive: false,
        limit: 20,
      })
      expect(fuzzyHit.hits.map((h) => h.name)).toContain("freewind-hostdeck.ts")

      const camelHit = await reader.search({
        query: "dgp",
        mode: "fuzzy",
        caseSensitive: false,
        limit: 20,
      })
      expect(camelHit.hits[0]?.name).toBe("DiskGrowthPage.tsx")

      const cnHit = await reader.search({
        query: "项目",
        mode: "fuzzy",
        caseSensitive: false,
        limit: 20,
      })
      expect(cnHit.hits.map((h) => h.name)).toEqual(["项目规范.md"])

      // 路径片段 + 文件名搜索
      const pathHit = await reader.search({
        query: "files/search",
        mode: "substring",
        caseSensitive: false,
        limit: 20,
      })
      expect(pathHit.hits.map((h) => h.name)).toEqual(["search.ts"])

      // 通配符搜索
      const globHit = await reader.search({
        query: "*.tsx",
        mode: "wildcard",
        caseSensitive: false,
        limit: 20,
      })
      expect(globHit.hits.map((h) => h.name)).toEqual(["DiskGrowthPage.tsx"])

      // 单目录快速路径（maxDepth = 1）：只读直接子项，不下钻
      const shallow = await reader.search({
        query: "search",
        mode: "substring",
        caseSensitive: false,
        rootPath: workDir,
        maxDepth: 1,
        limit: 20,
      })
      expect(shallow.hits).toHaveLength(0)

      // 补丁覆盖区域不返回：excludedPrefixes 排除自身与全部后代
      const excluded = await reader.search({
        query: "DiskGrowthPage",
        mode: "substring",
        caseSensitive: false,
        excludedPrefixes: [path.join(workDir, "src")],
        limit: 20,
      })
      expect(excluded.hits).toHaveLength(0)
    } finally {
      reader.close()
    }
  })
})

describe("FsIndexStore 增量变更与指定目录重建", () => {
  it("支持指定目录补丁重建、单文件增量变更与全盘重建清空补丁", async () => {
    const workDir = createTempDir("fsidx-delta-tree-")
    const idxDir = createTempDir("fsidx-delta-store-")
    populateSampleTree(workDir)

    const store = new FsIndexStore(idxDir)
    const now = Math.floor(Date.now() / 1000)
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 1,
      startedAt: now - 10,
      finishedAt: now,
    })

    // 1. 模拟应用内增量写操作：新增文件 + 删除旧文件
    const addedFile = path.join(workDir, "docs", "new-guide.md")
    const removedFile = path.join(workDir, "docs", "项目规范.md")
    writeFileSync(addedFile, "new guide content 12345")
    unlinkSync(removedFile)
    store.applyFileMutations([addedFile, removedFile])

    const afterMutation = await store.search({
      query: "newguide",
      mode: "fuzzy",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(afterMutation?.hits.map((h) => h.name)).toEqual(["new-guide.md"])

    const deletedLookup = await store.search({
      query: "项目规范",
      mode: "substring",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(deletedLookup?.hits).toHaveLength(0)

    // 2. 模拟外部修改 src/web 后手动触发指定目录重建
    const webDir = path.join(workDir, "src", "web")
    const freshWebFile = path.join(webDir, "CompactIndexPanel.tsx")
    writeFileSync(freshWebFile, "x".repeat(2048))
    store.saveSubtreePatch(scanDir(webDir), {
      startedAt: now + 1,
      builtAt: now + 2,
    })

    expect(store.getStatus().patchCount).toBe(1)
    const patchHit = await store.search({
      query: "cip",
      mode: "fuzzy",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(patchHit?.hits.map((h) => h.name)).toContain("CompactIndexPanel.tsx")

    // 补丁根目录自身也能被搜到：它是比全盘快照更新的独立目录
    const patchRootHit = await store.search({
      query: "web",
      mode: "substring",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(patchRootHit?.hits.map((h) => h.name)).toContain("web")

    // 父目录 src 的索引大小已同步加上新增的 2048 字节
    const sizes = store.getChildDirectorySizes(workDir)
    expect(sizes.get(path.join(workDir, "src"))).toBeGreaterThanOrEqual(2048)

    // 3. 全盘重建后旧补丁与增量清空
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 2,
      startedAt: now + 10,
      finishedAt: now + 20,
    })
    const status = store.getStatus()
    expect(status.baseSnapshotId).toBe(2)
    expect(status.patchCount).toBe(0)
    expect(status.mutationCount).toBe(0)
  })

  it("全盘重建不丢弃扫描期间发生的应用内写操作", async () => {
    const workDir = createTempDir("fsidx-replay-tree-")
    const idxDir = createTempDir("fsidx-replay-store-")
    populateSampleTree(workDir)

    const store = new FsIndexStore(idxDir)
    const now = Math.floor(Date.now() / 1000)
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 1,
      startedAt: now - 20,
      finishedAt: now - 10,
    })

    // 模拟：全盘扫描进行中，应用内又新建了一个文件
    const duringScan = path.join(workDir, "docs", "during-scan.md")
    writeFileSync(duringScan, "created while scanning")
    const scanStartedAt = now - 5
    store.applyFileMutations([duringScan])
    // 扫描完成：startedAt 早于 touched 时间，应重放这个变化
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 2,
      startedAt: scanStartedAt,
      finishedAt: now,
    })

    const hit = await store.search({
      query: "during-scan",
      mode: "substring",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(hit?.hits.map((h) => h.name)).toContain("during-scan.md")
  })

  it("目录体量超出增量预算时登记为待重建，不冒充已知大小", () => {
    const workDir = createTempDir("fsidx-stale-tree-")
    const idxDir = createTempDir("fsidx-stale-store-")
    const bigDir = path.join(workDir, "big")
    mkdirSync(bigDir, { recursive: true })
    for (let i = 0; i < 8; i++) {
      writeFileSync(path.join(bigDir, `file-${i}.bin`), "x".repeat(1024))
    }

    const store = new FsIndexStore(idxDir)
    const now = Math.floor(Date.now() / 1000)
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 1,
      startedAt: now - 10,
      finishedAt: now,
    })
    expect(store.getStatus().staleDirs).toEqual([])

    // 追加文件后触发增量刷新；预算设为 1，目录遍历立即超预算
    writeFileSync(path.join(bigDir, "extra.bin"), "y".repeat(2048))
    store.applyFileMutations([bigDir], { walkBudget: 1 })

    const status = store.getStatus()
    expect(status.staleDirs).toEqual([bigDir])
    // 待重建目录不冒充已知大小：增量层里只登记目录本身，大小为 0
    expect(status.mutationCount).toBeGreaterThan(0)

    // 手动重建该目录后待重建标记消失
    store.saveSubtreePatch(scanDir(bigDir), {
      startedAt: now + 1,
      builtAt: now + 2,
    })
    expect(store.getStatus().staleDirs).toEqual([])
  })
})

describe("作为文件管理与磁盘增长的统一底座", () => {
  it("文件搜索在索引就绪时走紧凑索引，未建索引时自动回退实时扫描", async () => {
    const workDir = createTempDir("fsidx-files-")
    const idxDir = createTempDir("fsidx-files-idx-")
    populateSampleTree(workDir)

    const store = new FsIndexStore(idxDir)
    const liveResult = await searchFiles({
      root: workDir,
      query: "fwhd",
      mode: "fuzzy",
      caseSensitive: false,
      searchContent: false,
      scope: "subtree",
      maxDepth: 5,
      limit: 50,
      indexStore: store,
    })
    expect(liveResult.engine).toBe("live")
    expect(liveResult.matches.map((m) => m.name)).toContain(
      "freewind-hostdeck.ts"
    )

    // 构建统一索引后再次搜索：自动切换为 index 底座
    const now = Math.floor(Date.now() / 1000)
    store.saveFullSnapshot(scanDir(workDir), {
      snapshotId: 1,
      startedAt: now - 5,
      finishedAt: now,
    })

    const indexedResult = await searchFiles({
      root: workDir,
      query: "fwhd",
      mode: "fuzzy",
      caseSensitive: false,
      searchContent: false,
      scope: "subtree",
      maxDepth: 3,
      limit: 50,
      indexStore: store,
    })
    expect(indexedResult.engine).toBe("index")
    expect(indexedResult.matches.map((m) => m.name)).toContain(
      "freewind-hostdeck.ts"
    )
  })

  it("磁盘增长新快照落盘为 .fsidx 而不写 SQLite entry 表，并准确计算跨快照增长与删除清理", async () => {
    const workDir = createTempDir("fsidx-dg-tree-")
    const idxDir = createTempDir("fsidx-dg-idx-")
    const dbDir = createTempDir("fsidx-dg-db-")
    const dbFile = path.join(dbDir, "cache.sqlite3")
    populateSampleTree(workDir)

    const fsIndex = new FsIndexStore(idxDir)
    const diskStore = new DiskGrowthStore(dbFile, fsIndex)
    try {
      const { snapshotId: id1 } = diskStore.insertSnapshot(scanDir(workDir), {
        startedAt: 1000,
        finishedAt: 1005,
        root: workDir,
      })

      // 新增一个小文件与一个大文件后扫第二次：
      // 两者都计入目录大小，但磁盘增长视图只展示达到 1MB 的文件
      writeFileSync(path.join(workDir, "docs", "small.bin"), Buffer.alloc(8192))
      writeFileSync(
        path.join(workDir, "docs", "large.bin"),
        Buffer.alloc(1_572_864)
      )
      const { snapshotId: id2 } = diskStore.insertSnapshot(scanDir(workDir), {
        startedAt: 2000,
        finishedAt: 2005,
        root: workDir,
      })

      // 确认 SQLite entry 表为 0 行，数据全部落在紧凑 .fsidx 文件里
      const rawDb = new DatabaseSync(dbFile)
      const entryRow = rawDb
        .prepare("SELECT count(*) AS count FROM entry")
        .get() as { count: number }
      rawDb.close()
      expect(entryRow.count).toBe(0)
      expect(existsSync(fsIndex.snapshotFilePath(id1))).toBe(true)
      expect(existsSync(fsIndex.snapshotFilePath(id2))).toBe(true)

      // 验证跨快照增长 delta 与分布图 subtree
      const entries = await diskStore.listEntries({
        scanId: id2,
        baselineScanId: id1,
        parent: workDir,
      })
      const docsEntry = entries.find((e) => e.name === "docs")
      expect(docsEntry).toBeDefined()
      expect(docsEntry?.delta).toBe(8192 + 1_572_864)

      const tree = await diskStore.subtree({
        scanId: id2,
        baselineScanId: id1,
        path: workDir,
        depth: 3,
      })
      expect(tree).not.toBeNull()
      expect(tree?.delta).toBe(8192 + 1_572_864)
      const docsBranch = tree?.children.find((c) => c.name === "docs")
      // 大文件可见；小文件被磁盘增长的口径隐藏，目录大小与差值仍包含它
      expect(docsBranch?.children.some((c) => c.name === "large.bin")).toBe(
        true
      )
      expect(docsBranch?.children.some((c) => c.name === "small.bin")).toBe(
        false
      )

      // 删除快照同步删除 .fsidx 文件
      const removed = diskStore.deleteSnapshots([id1])
      expect(removed).toBe(1)
      expect(existsSync(fsIndex.snapshotFilePath(id1))).toBe(false)
    } finally {
      diskStore.close()
    }
  })

  it("支持索引管理页的详情、浏览、设置、增量刷新、合并与删除操作", async () => {
    const tmp = createTempDir("fs-index-mgmt-")
    const workDir = path.join(tmp, "work")
    const indexDir = path.join(tmp, "index")
    mkdirSync(path.join(workDir, "docs"), { recursive: true })
    mkdirSync(path.join(workDir, "sub"), { recursive: true })
    mkdirSync(path.join(workDir, "node_modules/pkg"), { recursive: true })
    writeFileSync(path.join(workDir, "docs/readme.md"), "hello")
    writeFileSync(path.join(workDir, "sub/a.txt"), "12345")
    writeFileSync(path.join(workDir, "node_modules/pkg/index.js"), "0123456789")

    const store = new FsIndexStore(indexDir)
    const baseConfig = defaultScanConfig({ root: workDir })
    baseConfig.useNodeWalkFallback = true
    const baseScan = scanWithNodeWalk(baseConfig, workDir, () => {})
    store.saveFullSnapshot(baseScan, {
      snapshotId: 1,
      startedAt: 100,
      finishedAt: 101,
    })

    // 设置读写
    const initialSettings = store.getSettings()
    expect(initialSettings.statWorkers).toBe(8)
    const savedSettings = store.updateSettings({
      ...initialSettings,
      statWorkers: 4,
      keepSnapshots: 6,
    })
    expect(savedSettings.statWorkers).toBe(4)
    expect(store.getSettings().keepSnapshots).toBe(6)

    // 新增一个目录补丁与增量变更
    writeFileSync(path.join(workDir, "sub/b.txt"), "67890")
    const subConfig = defaultScanConfig({ root: path.join(workDir, "sub") })
    subConfig.useNodeWalkFallback = true
    const subScan = scanWithNodeWalk(
      subConfig,
      path.join(workDir, "sub"),
      () => {}
    )
    const { patch } = store.saveSubtreePatch(subScan, {
      startedAt: 102,
      builtAt: 103,
    })

    const newFile = path.join(workDir, "docs/extra.md")
    writeFileSync(newFile, "extra-data")
    const refreshed = store.refreshPaths({ paths: [newFile] })
    expect(refreshed.processedPaths).toContain(newFile)

    const details = store.getDetails()
    expect(details.snapshots).toHaveLength(1)
    expect(details.patches).toHaveLength(1)
    expect(details.mutations.upsertCount).toBeGreaterThanOrEqual(1)

    // 浏览合成视图与检索
    const dirView = await store.browse({ path: workDir })
    expect(dirView.nodes.some((n) => n.name === "docs")).toBe(true)
    expect(dirView.nodes.find((n) => n.name === "node_modules")?.folded).toBe(
      true
    )

    const searchView = await store.browse({
      path: workDir,
      query: "extra",
      mode: "substring",
    })
    expect(searchView.nodes.some((n) => n.path === newFile)).toBe(true)
    expect(searchView.nodes.find((n) => n.path === newFile)?.source).toBe(
      "delta"
    )

    // 合并补丁与增量到基准快照
    const merged = store.mergeIntoBase()
    expect(merged.snapshotId).toBe(1)
    expect(merged.mergedPatches).toBe(1)
    expect(merged.clearedMutations).toBeGreaterThanOrEqual(1)

    const afterMergeDetails = store.getDetails()
    expect(afterMergeDetails.patches).toHaveLength(0)
    expect(afterMergeDetails.mutations.upsertCount).toBe(0)

    // 合并后仍能查到新文件、补丁文件与折叠目录大小
    const afterSearch = await store.browse({
      path: workDir,
      query: "extra",
      mode: "substring",
    })
    expect(afterSearch.nodes.some((n) => n.path === newFile)).toBe(true)
    const afterDir = await store.browse({ path: workDir })
    expect(afterDir.nodes.find((n) => n.name === "node_modules")?.size).toBe(10)

    // 删除补丁/增量/全部
    const patchScan = scanWithNodeWalk(
      subConfig,
      path.join(workDir, "sub"),
      () => {}
    )
    const { patch: patch2 } = store.saveSubtreePatch(patchScan, {
      startedAt: 104,
      builtAt: 105,
    })
    const delPatch = store.deleteEntry({ target: "patch", patchId: patch2.id })
    expect(delPatch.deletedCount).toBe(1)

    const delAll = store.deleteEntry({ target: "all" })
    expect(delAll.deletedCount).toBe(1)
    expect(store.getStatus().ready).toBe(false)
    expect(patch.id).toBeTruthy()
  })

  it("collectFilesUnder 与 collectFilesUnderAsync 支持后缀批量筛选且在目录增量刷新后不丢失子文件", async () => {
    const dataDir = createTempDir("cm-fsidx-collect-data-")
    const workDir = createTempDir("cm-fsidx-collect-work-")
    mkdirSync(path.join(workDir, "album", "nested"), { recursive: true })
    writeFileSync(path.join(workDir, "album", "a.jpg"), "img-a")
    writeFileSync(path.join(workDir, "album", "nested", "b.PNG"), "img-b")
    writeFileSync(path.join(workDir, "album", "nested", "note.txt"), "txt")

    const store = new FsIndexStore(dataDir)
    const cfg = defaultScanConfig({ root: workDir })
    const snap = scanWithNodeWalk(cfg, workDir, () => {})
    store.saveFullSnapshot(snap, {
      snapshotId: 1,
      startedAt: 100,
      finishedAt: 101,
    })

    // 触发目录级增量刷新：album 会进入 deletedPrefixes 同时写入 upserts
    writeFileSync(path.join(workDir, "album", "nested", "c.webp"), "img-c")
    store.applyFileMutations([path.join(workDir, "album")])

    const syncHits = store.collectFilesUnder(path.join(workDir, "album"), {
      maxDepth: 12,
      limit: 100,
      extensions: ["jpg", "png", "webp"],
    })
    expect(syncHits?.map((f) => f.name).sort()).toEqual([
      "a.jpg",
      "b.PNG",
      "c.webp",
    ])

    const asyncHits = await store.collectFilesUnderAsync(
      path.join(workDir, "album"),
      {
        maxDepth: 12,
        limit: 100,
        extensions: [".jpg", ".png", ".webp"],
      }
    )
    expect(asyncHits?.map((f) => f.name).sort()).toEqual([
      "a.jpg",
      "b.PNG",
      "c.webp",
    ])
  })

  it("collapseChangedDirs 过滤排除路径、折叠目录并合并父子路径，checkIncremental 缺少游标时提示全量重建", async () => {
    const collapsed = collapseChangedDirs(
      [
        "/Users/demo/project/src/",
        "/Users/demo/project/src/nested/",
        "/Users/demo/project/node_modules/pkg/dist/",
        "/System/Volumes/Data",
      ],
      {
        prunePaths: ["/System"],
        foldedNames: ["node_modules", ".git"],
      }
    )
    expect(collapsed).toEqual([
      "/Users/demo/project/src",
      "/Users/demo/project/node_modules",
    ])

    const dataDir = createTempDir("cm-fsidx-inc-check-")
    const store = new FsIndexStore(dataDir)
    const noIdx = await store.checkIncremental()
    expect(noIdx.canIncremental).toBe(false)
    expect(noIdx.reason).toBeTruthy()
  })

  it("httpSearch 支持多根目录 glob、gitignore exclude、仅叶子 fuzzy、无词全量、按路径总长度先排序再 limit 与可配置默认 limit", () => {
    const dataDir = createTempDir("cm-fsidx-http-search-data-")
    const workDir = createTempDir("cm-fsidx-http-search-work-")
    mkdirSync(path.join(workDir, "svc-a", "src", "deep"), { recursive: true })
    mkdirSync(path.join(workDir, "svc-b", "src"), { recursive: true })
    mkdirSync(path.join(workDir, "svc-a", "src", "ignored_dir"), {
      recursive: true,
    })
    mkdirSync(path.join(workDir, "other"), { recursive: true })

    writeFileSync(path.join(workDir, "svc-a", "src", "a.ts"), "1")
    writeFileSync(
      path.join(workDir, "svc-a", "src", "deep", "UserController.ts"),
      "12"
    )
    writeFileSync(path.join(workDir, "svc-a", "src", "debug.log"), "log")
    writeFileSync(path.join(workDir, "svc-a", "src", "keep.log"), "keep")
    writeFileSync(
      path.join(workDir, "svc-a", "src", "ignored_dir", "hidden.ts"),
      "skip"
    )
    writeFileSync(path.join(workDir, "svc-b", "src", "b.ts"), "123")
    writeFileSync(path.join(workDir, "other", "skip.ts"), "other")

    const store = new FsIndexStore(dataDir)
    const cfg = defaultScanConfig({ root: workDir })
    const snap = scanWithNodeWalk(cfg, workDir, () => {})
    store.saveFullSnapshot(snap, {
      snapshotId: 1,
      startedAt: 100,
      finishedAt: 101,
    })

    // 1. 多根目录 + glob + gitignore exclude（含取反）+ 无 keyword 返回全部，默认按 pathLength 升序
    const resAll = store.httpSearch({
      roots: [`${workDir}/svc-*/src`],
      kind: "file",
      exclude: ["ignored_dir/", "*.log", "!keep.log"],
      sortBy: "pathLength",
      sortOrder: "asc",
    })
    expect(resAll.roots.sort()).toEqual([
      path.join(workDir, "svc-a", "src"),
      path.join(workDir, "svc-b", "src"),
    ])
    expect(resAll.items.map((i) => i.name)).toEqual([
      "a.ts",
      "b.ts",
      "keep.log",
      "UserController.ts",
    ])
    expect(resAll.limit).toBe(50)

    // 2. keyword 仅对叶子名 fuzzy 匹配（"svca" 仅在父路径里，不应命中）
    const parentOnly = store.httpSearch({
      roots: [workDir],
      kind: "file",
      keyword: "svca",
    })
    expect(parentOnly.items).toHaveLength(0)

    const leafFuzzy = store.httpSearch({
      roots: [workDir],
      keyword: "usrctl",
    })
    expect(leafFuzzy.items.map((i) => i.name)).toEqual(["UserController.ts"])

    // 3. 先排序再 limit + 可配置 defaultSearchLimit
    store.updateSettings({
      ...store.getSettings(),
      defaultSearchLimit: 2,
    })
    const limited = store.httpSearch({
      roots: [`${workDir}/svc-*/src`],
      kind: "file",
      exclude: ["ignored_dir/", "*.log"],
      sortBy: "pathLength",
      sortOrder: "desc",
    })
    expect(limited.limit).toBe(2)
    expect(limited.totalMatches).toBe(3)
    expect(limited.truncated).toBe(true)
    expect(limited.items.map((i) => i.name)).toEqual([
      "UserController.ts",
      "a.ts",
    ])
  })
})
