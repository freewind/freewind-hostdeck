import { CACHE_DATABASE_FILE, SETTINGS_DATABASE_FILE } from "@server/env"
import {
  type FreewindFsIndexClient,
  getFsIndexClient,
  triggerDirectoryRefreshBestEffort,
} from "@server/fs-index/client"
import { cliProgressToTaskProgress } from "@server/fs-index/task"
import {
  type ScanTaskResult,
  TASK_KINDS,
  type TaskProgress,
} from "@shared/api-contract"
import {
  fileRevealTaskTarget,
  fileTaskTarget,
  scanTaskTarget,
} from "@shared/task-targets"
import { z } from "zod"
import { moveToTrash, revealInFinder } from "./file-actions.ts"
import { readDiskGrowthSettings } from "./settings"
import {
  DiskGrowthStore,
  KEEP_SNAPSHOTS,
  parentOfEntryPath,
  type SnapshotEntryInput,
} from "./store"

export const SCAN_KIND = TASK_KINDS.diskScan

/** 每日自动扫描与手动扫描共用同一把锁（scanTaskTarget("/")）。 */
export { scanTaskTarget }

export const DISCARD_KIND = TASK_KINDS.diskSnapshotDelete
export const REVEAL_KIND = TASK_KINDS.diskEntryReveal
export const TRASH_KIND = TASK_KINDS.diskEntryTrash

/** 访达与废纸篓只接受一个绝对路径，不接受命令或参数。 */
export const EntryPathPayloadSchema = z.object({
  path: z.string().min(1),
})

export const entryTaskTarget = (paths: string[]): string =>
  fileTaskTarget(paths)

export const revealEntryTarget = (target: string): string =>
  fileRevealTaskTarget(target)

export const runRevealEntryTask = async (options: {
  path: string
  report: (progress: TaskProgress) => void
}): Promise<{ result: { message: string }; message: string }> => {
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "打开访达",
    currentTarget: options.path,
  })
  const message = await revealInFinder(options.path)
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: null,
  })
  return { result: { message }, message }
}

export const runTrashEntryTask = async (options: {
  path: string
  report: (progress: TaskProgress) => void
}): Promise<{ result: { message: string }; message: string }> => {
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "移到废纸篓",
    currentTarget: options.path,
  })
  const message = await moveToTrash(options.path)
  triggerDirectoryRefreshBestEffort([options.path])
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: null,
  })
  return { result: { message }, message }
}

export const DeleteSnapshotsPayloadSchema = z.object({
  scanIds: z.array(z.number().int().positive()).min(1).max(200),
})

/**
 * 删除若干份快照：明细与快照在同一事务里删掉，避免留下孤儿明细。
 * 进度按真实处理的份数上报。
 */
export const runDeleteScansTask = async (options: {
  scanIds: number[]
  report: (progress: TaskProgress) => void
  databaseFile?: string
}): Promise<{ result: { removed: number }; message: string }> => {
  const store = new DiskGrowthStore(options.databaseFile ?? CACHE_DATABASE_FILE)
  try {
    options.report({
      done: 0,
      total: options.scanIds.length,
      bytesDone: null,
      bytesTotal: null,
      stage: "删除快照",
      currentTarget: null,
    })
    const removed = store.deleteSnapshots(options.scanIds)
    options.report({
      done: options.scanIds.length,
      total: options.scanIds.length,
      bytesDone: null,
      bytesTotal: null,
      stage: "完成",
      currentTarget: null,
    })
    return {
      result: { removed },
      message:
        removed === 0 ? "指定的快照已不存在" : `已删除 ${removed} 份快照`,
    }
  } finally {
    store.close()
  }
}

export const ScanPayloadSchema = z.object({
  root: z.string().min(1),
  savedBy: z.enum(["scheduled", "manual"]).default("scheduled"),
})

export type ScanOutcome = {
  result: ScanTaskResult
  message: string
  incomplete: boolean
}

/**
 * 执行一次磁盘增长扫描：
 * 1. 调用 `freewind-fs-index update --progress --json` 更新全盘索引并透传实时进度；
 * 2. 读取当前配置的 `minEntrySizeMb`（默认 100 MB），流式调用 `freewind-fs-index search --min-size <bytes> --limit 0 --jsonl`；
 * 3. 定时扫描将所有达到阈值的目录和文件在单个 SQLite 事务中写入 `disk-growth` 自己的 `scan` 与 `entry` 表。
 */
export const runScanTask = async (options: {
  root: string
  /** 定时扫描落库成快照；手动扫描只与最新快照对比，不写库。 */
  savedBy: "scheduled" | "manual"
  report: (progress: TaskProgress) => void
  fsIndex?: FreewindFsIndexClient
  minEntrySizeMb?: number
  databaseFile?: string
  settingsDatabaseFile?: string
  signal?: AbortSignal
}): Promise<ScanOutcome> => {
  const client = options.fsIndex ?? getFsIndexClient()
  const store = new DiskGrowthStore(options.databaseFile ?? CACHE_DATABASE_FILE)
  const startedAt = Date.now() / 1000

  try {
    options.report({
      done: 0,
      total: null,
      bytesDone: 0,
      bytesTotal: null,
      stage: "更新文件索引",
      currentTarget: options.root,
    })

    const updateRes = await client.update({
      signal: options.signal,
      onProgress: (p) => {
        options.report(cliProgressToTaskProgress(p))
      },
    })

    const incomplete = updateRes.skipped_count > 0
    const scope = `${updateRes.dir_count} 个目录、${updateRes.file_count} 个文件`
    const incompleteSuffix = incomplete
      ? `；跳过 ${updateRes.skipped_count} 个无权限路径，结果可能不完整`
      : ""

    // 手动扫描只做对比：不写库，避免挤掉定时快照、破坏对比基线。
    if (options.savedBy === "manual") {
      const baseline = store.listSnapshots()[0] ?? null
      return {
        result: {
          snapshotId: null,
          saved: false,
          baselineSnapshotId: baseline?.id ?? null,
          deltaTotalSize: baseline
            ? Math.round(updateRes.total_size) - baseline.totalSize
            : null,
          deltaFileCount: baseline
            ? updateRes.file_count - baseline.fileCount
            : null,
          fileCount: updateRes.file_count,
          dirCount: updateRes.dir_count,
          totalSize: Math.round(updateRes.total_size),
        },
        message: baseline
          ? `已扫描 ${scope}，与快照 #${baseline.id} 对比，未保存${incompleteSuffix}`
          : `已扫描 ${scope}，暂无历史快照可对比，未保存${incompleteSuffix}`,
        incomplete,
      }
    }

    const minEntrySizeMb =
      options.minEntrySizeMb ??
      readDiskGrowthSettings(
        options.settingsDatabaseFile ?? SETTINGS_DATABASE_FILE
      ).minEntrySizeMb
    const minSizeBytes = minEntrySizeMb * 1024 * 1024

    options.report({
      done: 0,
      total: null,
      bytesDone: updateRes.total_size,
      bytesTotal: null,
      stage: `筛选 ≥ ${minEntrySizeMb} MB 条目`,
      currentTarget: options.root,
    })

    const entries: SnapshotEntryInput[] = []
    let hasRootEntry = false
    await client.searchStream({
      minSize: minSizeBytes,
      limit: 0,
      signal: options.signal,
      onItem: (item) => {
        if (item.path === options.root) hasRootEntry = true
        entries.push({
          path: item.path,
          parent: parentOfEntryPath(item.path),
          kind: item.kind,
          size: item.size,
          folded: item.folded,
        })
      },
    })

    // 确保根节点存在，供前端 TreeBranch(path="") 与分布图从根展开
    if (!hasRootEntry) {
      entries.unshift({
        path: options.root,
        parent: parentOfEntryPath(options.root),
        kind: "dir",
        size: updateRes.total_size,
        folded: false,
      })
    }

    options.report({
      done: entries.length,
      total: entries.length,
      bytesDone: updateRes.total_size,
      bytesTotal: updateRes.total_size,
      stage: "写入快照",
      currentTarget: null,
    })

    const { snapshotId } = store.insertSnapshotEntries({
      startedAt,
      finishedAt: Date.now() / 1000,
      root: options.root,
      totalSize: updateRes.total_size,
      dirCount: updateRes.dir_count,
      fileCount: updateRes.file_count,
      errorCount: updateRes.skipped_count,
      foldedCount: updateRes.folded_count,
      entries,
    })
    store.pruneSnapshots(KEEP_SNAPSHOTS)

    return {
      result: {
        snapshotId,
        saved: true,
        baselineSnapshotId: null,
        deltaTotalSize: null,
        deltaFileCount: null,
        fileCount: updateRes.file_count,
        dirCount: updateRes.dir_count,
        totalSize: Math.round(updateRes.total_size),
      },
      message: incomplete
        ? `已生成快照 #${snapshotId}（${scope}，收录 ${entries.length} 条 ≥ ${minEntrySizeMb} MB 记录）${incompleteSuffix}`
        : `已生成快照 #${snapshotId}（${scope}，收录 ${entries.length} 条 ≥ ${minEntrySizeMb} MB 记录）`,
      incomplete,
    }
  } finally {
    store.close()
  }
}
