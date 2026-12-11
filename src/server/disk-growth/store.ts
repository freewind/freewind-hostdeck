import { mkdirSync, statSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { GrowthEntry, ScanSnapshot, TreeNode } from "@shared/api-contract"

/** SQLite 的 auto_vacuum=INCREMENTAL 取值。 */
const AUTO_VACUUM_MODE_INCREMENTAL = 2
/**
 * 首次把老库切到 incremental vacuum 时允许 VACUUM 的体积上限。
 * 更大的库跳过，避免首次访问卡在整库重写上，留给一次手动维护。
 */
const AUTO_VACUUM_MAX_BYTES = 256 * 1024 * 1024

/**
 * 快照保留策略：只留最新与上一份。增长对比的基线永远取前一份，历史趋势看 scan
 * 表的汇总列，多留的完整文件树只是重复占空间。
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

export type SnapshotEntryInput = {
  path: string
  parent: string
  kind: "dir" | "file"
  size: number
  folded: boolean
}

export const parentOfEntryPath = (entryPath: string): string => {
  if (entryPath === "/") return ""
  const parent = path.posix.dirname(entryPath)
  return parent === "." ? "" : parent
}

/**
 * 磁盘增长快照存储（纯 SQLite）：
 * - `scan` 表存快照汇总；
 * - `entry` 表存达到配置体积阈值（默认 100 MB）的目录和文件。
 */
export class DiskGrowthStore {
  private readonly db: DatabaseSync

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true })
    // 后台执行器可能与父进程同时写这份库，这里给出有界等待而不是立刻失败。
    this.db = new DatabaseSync(file, { timeout: 5000 })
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
    this.db.exec("DROP INDEX IF EXISTS idx_entry_scan_path")
  }

  /**
   * 在单个 SQLite 事务内写入一份快照的汇总行与所有达到阈值的条目。
   */
  insertSnapshotEntries(options: {
    startedAt: number
    finishedAt: number
    root: string
    totalSize: number
    dirCount: number
    fileCount: number
    errorCount: number
    foldedCount: number
    entries: readonly SnapshotEntryInput[]
  }): { snapshotId: number } {
    this.db.exec("BEGIN IMMEDIATE")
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
          Math.round(options.totalSize),
          options.dirCount,
          options.fileCount,
          options.errorCount,
          options.foldedCount
        )
      const snapshotId = Number(inserted.lastInsertRowid)

      const insertEntry = this.db.prepare(
        `INSERT INTO entry (scan_id, path, parent, kind, size, folded)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      for (const entry of options.entries) {
        insertEntry.run(
          snapshotId,
          entry.path,
          entry.parent,
          entry.kind,
          Math.round(entry.size),
          entry.folded ? 1 : 0
        )
      }

      this.db.exec("COMMIT")
      return { snapshotId }
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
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
      finishedAt: row.finished_at === null ? null : Number(row.finished_at),
      totalSize: Number(row.total_size),
      dirCount: Number(row.dir_count),
      fileCount: Number(row.file_count),
      errorCount: Number(row.error_count),
      foldedCount: Number(row.folded_count),
    }))
  }

  previousScanId(scanId: number): number | null {
    const row = this.db
      .prepare(`SELECT id FROM scan WHERE id < ? ORDER BY id DESC LIMIT 1`)
      .get(scanId) as { id: number } | undefined
    return row ? Number(row.id) : null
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
    const row = this.db
      .prepare(
        `SELECT e.path, e.kind, e.size, e.size - COALESCE(p.size, 0) AS delta, e.folded
         FROM entry e LEFT JOIN entry p ON p.scan_id = ? AND p.parent = e.parent AND p.path = e.path
         WHERE e.scan_id = ? AND e.parent = ? AND e.path = ? LIMIT 1`
      )
      .get(
        options.previousScanId ?? -1,
        options.scanId,
        parentOfEntryPath(options.path),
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

  /** 删除指定快照：明细与汇总行在同一事务里清理。 */
  deleteSnapshots(ids: number[]): number {
    if (ids.length === 0) return 0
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
