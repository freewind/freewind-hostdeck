import { mkdirSync, statSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { type FsIndexStore, getFsIndexStore } from "@server/fs-index/store"
import type { GrowthEntry, ScanSnapshot, TreeNode } from "@shared/api-contract"
import type { ScanResult } from "./scanner"

/** SQLite 的 auto_vacuum=INCREMENTAL 取值。 */
const AUTO_VACUUM_MODE_INCREMENTAL = 2
/**
 * 首次把老库切到 incremental vacuum 时允许 VACUUM 的体积上限。
 * 更大的库跳过，避免首次访问卡在整库重写上，留给一次手动维护。
 */
const AUTO_VACUUM_MAX_BYTES = 256 * 1024 * 1024

/**
 * 磁盘增长视图只展示达到该大小的文件（目录总是展示）：
 * 统一索引收录全部文件以支撑文件名搜索，这里保持原先聚焦大项的口径。
 */
export const GROWTH_MIN_FILE_SIZE = 1_048_576

/**
 * 快照保留策略：只留最新与上一份。增长对比的基线永远取前一份，历史趋势看 scan
 * 表的汇总列，多留的完整文件树只是重复占空间。
 *
 * 放在 store 而不是 task：定时扫描与统一索引重建都要按同一份策略裁剪，
 * 而两个 task 模块不能互相引用。
 */
export const KEEP_SNAPSHOTS = 2

const DEFAULT_ENTRY_LIMIT = 2000

type EntryQueryRow = {
  path: string
  kind: string
  size: number
  delta: number
  folded: number
}

const legacyParentOf = (entryPath: string): string => {
  if (entryPath === "/") return ""
  const parent = path.posix.dirname(entryPath)
  return parent === "." ? "" : parent
}

/**
 * 磁盘增长快照存储：
 * - SQLite `scan` 表是快照清单的唯一来源，只存汇总行；
 * - 新快照的明细落在统一紧凑索引 `.fsidx`（同一份数据也是文件搜索的基准）；
 * - 迁移前写在 SQLite `entry` 表里的旧快照继续可读，随保留策略自然淘汰。
 */
export class DiskGrowthStore {
  private readonly db: DatabaseSync
  private readonly fsIndex: FsIndexStore

  constructor(file: string, fsIndex?: FsIndexStore) {
    mkdirSync(path.dirname(file), { recursive: true })
    this.fsIndex = fsIndex ?? getFsIndexStore()
    // 后台执行器可能与父进程同时写这份库，这里给出有界等待而不是立刻失败。
    this.db = new DatabaseSync(file, { timeout: 5000 })
    // 删掉的快照要能把页真正还给磁盘：auto_vacuum 必须在库还没有数据页时设置，
    // 老库改完要 VACUUM 一次才生效。
    this.db.exec("PRAGMA auto_vacuum = INCREMENTAL")
    this.enableIncrementalVacuum(file)
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA synchronous = NORMAL")
    this.migrate()
  }

  private enableIncrementalVacuum(file: string): void {
    const row = this.db.prepare("PRAGMA auto_vacuum").get() as
      | { auto_vacuum: number }
      | undefined
    if (row?.auto_vacuum === AUTO_VACUUM_MODE_INCREMENTAL) return
    if (statSync(file).size > AUTO_VACUUM_MAX_BYTES) return
    this.db.exec("VACUUM")
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS scan (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at REAL NOT NULL,
        finished_at REAL,
        root TEXT NOT NULL,
        total_size INTEGER NOT NULL DEFAULT 0,
        dir_count INTEGER NOT NULL DEFAULT 0,
        file_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        folded_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS entry (
        scan_id INTEGER NOT NULL,
        path TEXT NOT NULL,
        parent TEXT NOT NULL,
        kind TEXT NOT NULL,
        size INTEGER NOT NULL,
        folded INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_entry_scan_parent ON entry(scan_id, parent);
    `)
    // 关键词搜索已改走紧凑索引，这个按 path 的索引只白占空间。
    this.db.exec("DROP INDEX IF EXISTS idx_entry_scan_path")
  }

  /**
   * 写入一份新快照：先把明细暂存成 `.fsidx`，再写 SQLite 汇总行取得 id，
   * 最后提交索引文件。任一步失败都回滚另一侧，不留下没有明细的快照。
   */
  insertSnapshot(
    result: ScanResult,
    options: { startedAt: number; finishedAt: number; root: string }
  ): { snapshotId: number; indexSizeBytes: number } {
    const staged = this.fsIndex.stageIndexFile(
      result,
      options.finishedAt * 1000
    )
    let snapshotId: number
    try {
      const inserted = this.db
        .prepare(
          `INSERT INTO scan (started_at, finished_at, root, total_size, dir_count, file_count, error_count, folded_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          options.startedAt,
          options.finishedAt,
          options.root,
          Math.round(result.totalSize),
          result.dirCount,
          result.fileCount,
          // 记录本次扫描是否碰到不可读项：不完整的结果不能当成完整的全盘结果。
          result.incomplete ? 1 : 0,
          result.foldedCount
        )
      snapshotId = Number(inserted.lastInsertRowid)
    } catch (error) {
      this.fsIndex.discardStaged(staged)
      throw error
    }
    try {
      this.fsIndex.commitFullSnapshot(staged, {
        snapshotId,
        startedAt: options.startedAt,
        finishedAt: options.finishedAt,
        result,
      })
    } catch (error) {
      this.fsIndex.discardStaged(staged)
      this.db.prepare("DELETE FROM scan WHERE id = ?").run(snapshotId)
      throw error
    }
    return { snapshotId, indexSizeBytes: staged.header.fileSizeBytes }
  }

  /** 关闭连接：后台执行器完成任务后必须释放，避免多个进程长期占用同一份库。 */
  close(): void {
    this.db.close()
  }

  listSnapshots(): ScanSnapshot[] {
    const rows = this.db
      .prepare(
        `SELECT id, started_at, finished_at, total_size, dir_count, file_count, error_count, folded_count
         FROM scan ORDER BY started_at DESC`
      )
      .all() as Record<string, number | null>[]
    return rows.map((row) => ({
      id: Number(row.id),
      startedAt: Number(row.started_at),
      finishedAt: row.finished_at == null ? null : Number(row.finished_at),
      totalSize: Number(row.total_size),
      dirCount: Number(row.dir_count),
      fileCount: Number(row.file_count),
      errorCount: Number(row.error_count),
      foldedCount: Number(row.folded_count),
    }))
  }

  previousScanId(beforeId: number): number | null {
    const row = this.db
      .prepare(
        `SELECT id FROM scan WHERE id < ? ORDER BY started_at DESC LIMIT 1`
      )
      .get(beforeId) as { id: number } | undefined
    return row ? Number(row.id) : null
  }

  /** 迁移前的 SQLite 快照里某条路径的大小（只在基线是旧快照时使用）。 */
  private legacySizeLookup(
    scanId: number | null
  ): ((entryPath: string) => number) | undefined {
    if (scanId === null || this.fsIndex.hasSnapshot(scanId)) return undefined
    const statement = this.db.prepare(
      `SELECT size FROM entry WHERE scan_id = ? AND parent = ? AND path = ? LIMIT 1`
    )
    return (entryPath) => {
      const row = statement.get(scanId, legacyParentOf(entryPath), entryPath) as
        | { size: number }
        | undefined
      return row ? Number(row.size) : 0
    }
  }

  async listEntries(options: {
    scanId: number
    /** 差值基线；不传则用 scanId 的前一份快照。 */
    baselineScanId?: number | null
    parent: string
    keyword?: string
    limit?: number
  }): Promise<GrowthEntry[]> {
    const baselineId =
      options.baselineScanId !== undefined
        ? options.baselineScanId
        : this.previousScanId(options.scanId)
    const limit = options.limit ?? DEFAULT_ENTRY_LIMIT

    const fromIndex = await this.fsIndex.listSnapshotEntries({
      scanId: options.scanId,
      baselineScanId: baselineId,
      parent: options.parent,
      keyword: options.keyword,
      limit,
      minFileSize: GROWTH_MIN_FILE_SIZE,
      legacyBaselineSize: this.legacySizeLookup(baselineId),
    })
    if (fromIndex !== null) return fromIndex

    // 迁移前的旧快照：JOIN 带上 parent，才能命中 (scan_id, parent) 索引
    const keyword = options.keyword?.trim()
    const sql = keyword
      ? `SELECT e.path, e.kind, e.size, e.size - COALESCE(p.size, 0) AS delta, e.folded
         FROM entry e LEFT JOIN entry p ON p.scan_id = ? AND p.parent = e.parent AND p.path = e.path
         WHERE e.scan_id = ? AND e.path LIKE ?
         ORDER BY delta DESC LIMIT ?`
      : `SELECT e.path, e.kind, e.size, e.size - COALESCE(p.size, 0) AS delta, e.folded
         FROM entry e LEFT JOIN entry p ON p.scan_id = ? AND p.parent = e.parent AND p.path = e.path
         WHERE e.scan_id = ? AND e.parent = ?
         ORDER BY delta DESC LIMIT ?`
    const rows = this.db
      .prepare(sql)
      .all(
        baselineId ?? -1,
        options.scanId,
        keyword ? `%${keyword}%` : options.parent,
        limit
      ) as EntryQueryRow[]
    return rows.map(toGrowthEntry)
  }

  getEntry(options: {
    scanId: number
    previousScanId: number | null
    path: string
  }): GrowthEntry | null {
    if (this.fsIndex.hasSnapshot(options.scanId)) {
      return this.fsIndex.getSnapshotEntry({
        scanId: options.scanId,
        baselineScanId: options.previousScanId,
        path: options.path,
        legacyBaselineSize: this.legacySizeLookup(options.previousScanId),
      })
    }
    const row = this.db
      .prepare(
        `SELECT e.path, e.kind, e.size, e.size - COALESCE(p.size, 0) AS delta, e.folded
         FROM entry e LEFT JOIN entry p ON p.scan_id = ? AND p.parent = e.parent AND p.path = e.path
         WHERE e.scan_id = ? AND e.parent = ? AND e.path = ? LIMIT 1`
      )
      .get(
        options.previousScanId ?? -1,
        options.scanId,
        legacyParentOf(options.path),
        options.path
      ) as EntryQueryRow | undefined
    return row ? toGrowthEntry(row) : null
  }

  /** 按层取子树，供分布图一次性拿到前几层。 */
  async subtree(options: {
    scanId: number
    baselineScanId: number | null
    path: string
    depth: number
  }): Promise<TreeNode | null> {
    if (this.fsIndex.hasSnapshot(options.scanId)) {
      return this.fsIndex.getSnapshotSubtree({
        ...options,
        minFileSize: GROWTH_MIN_FILE_SIZE,
        legacyBaselineSize: this.legacySizeLookup(options.baselineScanId),
      })
    }
    const build = async (
      target: string,
      remaining: number
    ): Promise<TreeNode | null> => {
      const entry = this.getEntry({
        scanId: options.scanId,
        previousScanId: options.baselineScanId,
        path: target,
      })
      if (!entry) return null
      const children: TreeNode[] = []
      if (remaining > 1) {
        const list = await this.listEntries({
          scanId: options.scanId,
          baselineScanId: options.baselineScanId,
          parent: target,
          limit: 400,
        })
        for (const child of list) {
          const built = await build(child.path, remaining - 1)
          if (built) children.push(built)
        }
      }
      return { ...entry, children }
    }
    return build(options.path, options.depth)
  }

  /** 删除指定快照：`.fsidx` 文件、旧明细与汇总行一起清理。 */
  deleteSnapshots(ids: number[]): number {
    if (ids.length === 0) return 0
    this.fsIndex.deleteSnapshots(ids)
    const placeholders = ids.map(() => "?").join(", ")
    this.db.exec("BEGIN IMMEDIATE")
    try {
      this.db
        .prepare(`DELETE FROM entry WHERE scan_id IN (${placeholders})`)
        .run(...ids)
      const removed = this.db
        .prepare(`DELETE FROM scan WHERE id IN (${placeholders})`)
        .run(...ids)
      this.db.exec("COMMIT")
      return Number(removed.changes ?? 0)
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  /** 只保留最近 keep 份快照。 */
  pruneSnapshots(keep: number): void {
    if (keep <= 0) return
    const dropIds = this.listSnapshots()
      .slice(keep)
      .map((item) => item.id)
    if (dropIds.length === 0) return
    this.deleteSnapshots(dropIds)
    // 旧快照的 entry 明细是库体积的大头，删完立刻回收。
    this.db.exec("PRAGMA incremental_vacuum")
  }
}

const toGrowthEntry = (row: EntryQueryRow): GrowthEntry => ({
  path: row.path,
  name: row.path.split("/").filter(Boolean).pop() ?? row.path,
  kind: row.kind === "dir" ? "dir" : "file",
  size: Number(row.size),
  delta: Number(row.delta),
  folded: Number(row.folded) !== 0,
})
