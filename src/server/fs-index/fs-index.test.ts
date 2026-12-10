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
import {
  FsIndexReader,
  readFsIndexHeader,
  writeFsIndexFile,
} from "./format"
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

    const scanResult = scanWithNodeWalk(
      defaultScanConfig({ root: workDir, minFileSize: 0 }),
      workDir,
      () => {}
    )
    const idxFile = path.join(idxDir, "test.fsidx")
    const header = writeFsIndexFile(idxFile, {
      rootPath: workDir,
      entries: scanResult.entries,
      dirCount: scanResult.dirCount,
      fileCount: scanResult.fileCount,
      foldedCount: scanResult.foldedCount,
      totalSize: scanResult.totalSize,
      incomplete: false,
      createdAtMs: 1733812800000,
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

      // 直接子项列表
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

      // 单目录快速路径（maxDepth = 1）
      const shallow = await reader.search({
        query: "search",
        mode: "substring",
        caseSensitive: false,
        rootPath: workDir,
        maxDepth: 1,
        limit: 20,
      })
      expect(shallow.hits).toHaveLength(0)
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
    const initialScan = scanWithNodeWalk(
      defaultScanConfig({ root: workDir, minFileSize: 0 }),
      workDir,
      () => {}
    )
    const now = Math.floor(Date.now() / 1000)
    store.saveFullSnapshot(initialScan, {
      snapshotId: 1,
      startedAt: now - 10,
      finishedAt: now,
      rootPath: workDir,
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
    const subtreeScan = scanWithNodeWalk(
      defaultScanConfig({ root: webDir, minFileSize: 0 }),
      webDir,
      () => {}
    )
    store.saveSubtreePatch(subtreeScan)

    expect(store.getStatus().patchCount).toBe(1)
    const patchHit = await store.search({
      query: "cip",
      mode: "fuzzy",
      caseSensitive: false,
      rootPath: workDir,
      limit: 20,
    })
    expect(patchHit?.hits.map((h) => h.name)).toContain("CompactIndexPanel.tsx")

    // 父目录 src 的索引大小已同步加上新增的 2048 字节
    const sizes = store.getDirectorySizes([path.join(workDir, "src")])
    expect(sizes.get(path.join(workDir, "src"))).toBeGreaterThanOrEqual(2048)

    // 3. 全盘重建后旧补丁与增量清空
    const fullScan2 = scanWithNodeWalk(
      defaultScanConfig({ root: workDir, minFileSize: 0 }),
      workDir,
      () => {}
    )
    store.saveFullSnapshot(fullScan2, {
      snapshotId: 2,
      startedAt: now + 10,
      finishedAt: now + 20,
      rootPath: workDir,
    })
    const status = store.getStatus()
    expect(status.baseSnapshotId).toBe(2)
    expect(status.patchCount).toBe(0)
    expect(status.mutationCount).toBe(0)
  })
})

describe("作为文件管理与磁盘增长的统一底座", () => {
  it("文件搜索在索引就绪时走紧凑索引，未建索引时自动回退实时扫描", async () => {
    const workDir = createTempDir("fsidx-files-")
    const idxDir = createTempDir("fsidx-files-idx-")
    populateSampleTree(workDir)

    const emptyStore = new FsIndexStore(idxDir)
    const liveResult = await searchFiles({
      root: workDir,
      query: "fwhd",
      mode: "fuzzy",
      caseSensitive: false,
      searchContent: false,
      scope: "subtree",
      maxDepth: 5,
      limit: 50,
      indexStore: emptyStore,
    })
    expect(liveResult.engine).toBe("live")
    expect(liveResult.matches.map((m) => m.name)).toContain(
      "freewind-hostdeck.ts"
    )

    // 构建统一索引后再次搜索：自动切换为 index 底座，且同时命中目录与文件
    const scan = scanWithNodeWalk(
      defaultScanConfig({ root: workDir, minFileSize: 0 }),
      workDir,
      () => {}
    )
    const now = Math.floor(Date.now() / 1000)
    emptyStore.saveFullSnapshot(scan, {
      snapshotId: 1,
      startedAt: now - 5,
      finishedAt: now,
      rootPath: workDir,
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
      indexStore: emptyStore,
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
      const scan1 = scanWithNodeWalk(
        defaultScanConfig({ root: workDir, minFileSize: 0 }),
        workDir,
        () => {}
      )
      const id1 = diskStore.insertSnapshot(scan1, {
        startedAt: 1000,
        finishedAt: 1005,
        root: workDir,
      })

      // 新增一个 8192 字节的文件后扫第二次
      writeFileSync(path.join(workDir, "docs", "big.bin"), Buffer.alloc(8192))
      const scan2 = scanWithNodeWalk(
        defaultScanConfig({ root: workDir, minFileSize: 0 }),
        workDir,
        () => {}
      )
      const id2 = diskStore.insertSnapshot(scan2, {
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
      expect(docsEntry?.delta).toBe(8192)

      const tree = await diskStore.subtree({
        scanId: id2,
        baselineScanId: id1,
        path: workDir,
        depth: 3,
      })
      expect(tree).not.toBeNull()
      expect(tree?.delta).toBe(8192)
      const docsBranch = tree?.children.find((c) => c.name === "docs")
      expect(docsBranch?.children.some((c) => c.name === "big.bin")).toBe(true)

      // 删除快照同步删除 .fsidx 文件
      const removed = diskStore.deleteSnapshots([id1])
      expect(removed).toBe(1)
      expect(existsSync(fsIndex.snapshotFilePath(id1))).toBe(false)
    } finally {
      diskStore.close()
    }
  })
})
