import { existsSync } from "node:fs"
import { PublicOperationError } from "@server/common/public-error"
import { DiskGrowthStore } from "@server/disk-growth/store"
import { CACHE_DATABASE_FILE, FS_INDEX_DIR } from "@server/env"
import { resolveExistingDirectory } from "@server/files/service"
import {
  type FsIndexRebuildResult,
  TASK_KINDS,
  type TaskProgress,
} from "@shared/api-contract"
import { FsIndexRebuildBodySchema } from "@shared/api-contract/schemas/fs-index"
import { readFsIndexSettings } from "./config"
import {
  collapseChangedDirs,
  getCurrentFsEventsCursor,
  queryFsEventsSince,
} from "./fsevents"
import {
  defaultScanConfig,
  type ScanConfig,
  type ScanProgress,
  type ScanResult,
  scanFileSystem,
  scanWithNodeWalk,
} from "./scanner"
import { FsIndexStore } from "./store"

export const FS_INDEX_REBUILD_KIND = TASK_KINDS.fsIndexRebuild

export const FsIndexRebuildPayloadSchema = FsIndexRebuildBodySchema

const toTaskProgress = (progress: ScanProgress): TaskProgress => ({
  done: progress.files,
  // 文件总数无法预先得知：总量为 null，不伪造百分比
  total: null,
  bytesDone: progress.bytes,
  bytesTotal: null,
  stage: `${progress.stage}（${progress.dirs} 个目录）`,
  currentTarget: progress.currentTarget,
})

export type FsIndexRebuildOutcome = {
  result: FsIndexRebuildResult
  message: string
  incomplete: boolean
}

const describeScope = (result: ScanResult): string =>
  `${result.dirCount} 个目录、${result.fileCount} 个文件`

const incompleteSuffix = (result: ScanResult): string =>
  result.incomplete ? "；部分内容无法读取，结果可能不完整" : ""

/**
 * 后台执行器：全盘或指定目录重建统一索引。
 *
 * - 全盘：扫描 "/"，生成磁盘增长快照（SQLite 汇总行 + `.fsidx` 明细）并成为
 *   文件搜索的新基准；必须有 fd，不回退到 Node.js 遍历。
 * - 指定目录：经文件根与符号链接校验后只扫该目录，提交为子树补丁。
 */
export const runFsIndexRebuildTask = async (options: {
  scope: "full" | "directory" | "incremental"
  path?: string
  report: (progress: TaskProgress) => void
  scan?: (
    config: ScanConfig,
    onProgress: (progress: ScanProgress) => void
  ) => Promise<ScanResult>
  indexDir?: string
  databaseFile?: string
}): Promise<FsIndexRebuildOutcome> => {
  const indexStore = new FsIndexStore(options.indexDir ?? FS_INDEX_DIR)
  const settings = readFsIndexSettings(indexStore.dir)
  const scan = options.scan ?? scanFileSystem
  const startedAt = Date.now() / 1000
  const onProgress = (progress: ScanProgress): void =>
    options.report(toTaskProgress(progress))

  if (options.scope === "directory") {
    const targetDir = await resolveExistingDirectory(options.path ?? "")
    const config = defaultScanConfig({ root: targetDir })
    config.prunePaths = new Set(settings.prunePaths)
    config.foldedNames = new Set(settings.foldedNames)
    config.statWorkers = settings.statWorkers
    config.useNodeWalkFallback = true
    const result = await scan(config, onProgress)
    options.report({
      done: result.fileCount,
      total: null,
      bytesDone: result.totalSize,
      bytesTotal: null,
      stage: "写入目录索引",
      currentTarget: targetDir,
    })
    const { header } = indexStore.saveSubtreePatch(result, {
      startedAt,
      builtAt: Date.now() / 1000,
    })
    return {
      result: {
        scope: "directory",
        rootPath: targetDir,
        snapshotId: null,
        dirCount: result.dirCount,
        fileCount: result.fileCount,
        foldedCount: result.foldedCount,
        totalSize: Math.round(result.totalSize),
        indexSizeBytes: header.fileSizeBytes,
        incomplete: result.incomplete,
      },
      message: `已重建目录索引 ${targetDir}（${describeScope(result)}）${incompleteSuffix(result)}`,
      incomplete: result.incomplete,
    }
  }

  if (options.scope === "incremental") {
    const statusBefore = indexStore.getStatus()
    const cursor = indexStore.getFseventsCursor()
    if (
      !statusBefore.ready ||
      statusBefore.baseSnapshotId === null ||
      !cursor
    ) {
      throw new PublicOperationError(
        409,
        "当前基准快照未记录 FSEvents 游标，请先执行一次全量重建"
      )
    }
    options.report({
      done: 0,
      total: null,
      bytesDone: 0,
      bytesTotal: null,
      stage: "读取系统 FSEvents 变更记录",
      currentTarget: "/",
    })
    const ev = await queryFsEventsSince(
      cursor.volumeUuid,
      cursor.lastEventId,
      indexStore.dir
    )
    if (!ev.supported || ev.mustFullRebuild) {
      throw new PublicOperationError(
        409,
        ev.reason ?? "系统事件历史已截断或失效，需要执行全量重建"
      )
    }
    const changedDirs = collapseChangedDirs(ev.changedDirs, settings)
    if (changedDirs.includes("/")) {
      throw new PublicOperationError(409, "根目录发生变更，需要执行全量重建")
    }

    let processed = 0
    for (const dir of changedDirs) {
      processed += 1
      options.report({
        done: processed,
        total: changedDirs.length,
        bytesDone: 0,
        bytesTotal: null,
        stage: `增量扫描变更目录（${processed}/${changedDirs.length}）`,
        currentTarget: dir,
      })
      indexStore.applyFileMutations([dir])
      if (existsSync(dir) && indexStore.getStatus().staleDirs.includes(dir)) {
        const config = defaultScanConfig({ root: dir })
        config.prunePaths = new Set(settings.prunePaths)
        config.foldedNames = new Set(settings.foldedNames)
        config.statWorkers = settings.statWorkers
        config.useNodeWalkFallback = true
        const dirStarted = Date.now() / 1000
        let dirRes: ScanResult
        try {
          dirRes = await scan(config, onProgress)
        } catch {
          dirRes = scanWithNodeWalk(config, dir, () => {})
        }
        indexStore.saveSubtreePatch(dirRes, {
          startedAt: dirStarted,
          builtAt: Date.now() / 1000,
        })
      }
    }

    const afterScan = indexStore.getStatus()
    if (afterScan.patchCount > 0 || afterScan.mutationCount > 0) {
      options.report({
        done: changedDirs.length,
        total: changedDirs.length || null,
        bytesDone: afterScan.totalSize,
        bytesTotal: null,
        stage: "合并增量变更到基准快照",
        currentTarget: "/",
      })
      indexStore.mergeIntoBase()
    }

    indexStore.setFseventsCursor({
      volumeUuid: ev.volumeUuid,
      lastEventId: ev.currentEventId,
      updatedAt: Date.now() / 1000,
    })
    const finalStatus = indexStore.getStatus()
    return {
      result: {
        scope: "incremental",
        rootPath: "/",
        snapshotId: finalStatus.baseSnapshotId,
        dirCount: finalStatus.dirCount,
        fileCount: finalStatus.fileCount,
        foldedCount: finalStatus.foldedCount,
        totalSize: finalStatus.totalSize,
        indexSizeBytes: finalStatus.indexSizeBytes,
        incomplete: finalStatus.incomplete,
        changedDirs: changedDirs.length,
      },
      message:
        changedDirs.length > 0
          ? `已完成全盘增量扫描（更新 ${changedDirs.length} 个变动目录）`
          : "全盘索引已是最新，无目录变动",
      incomplete: finalStatus.incomplete,
    }
  }

  const diskStore = new DiskGrowthStore(
    options.databaseFile ?? CACHE_DATABASE_FILE,
    indexStore
  )
  try {
    const preScanCursor = await getCurrentFsEventsCursor(indexStore.dir)
    const fullConfig = defaultScanConfig({ root: "/" })
    fullConfig.prunePaths = new Set(settings.prunePaths)
    fullConfig.foldedNames = new Set(settings.foldedNames)
    fullConfig.statWorkers = settings.statWorkers
    const result = await scan(fullConfig, onProgress)
    options.report({
      done: result.fileCount,
      total: null,
      bytesDone: result.totalSize,
      bytesTotal: null,
      stage: "写入全盘索引",
      currentTarget: "/",
    })
    const { snapshotId, indexSizeBytes } = diskStore.insertSnapshot(result, {
      startedAt,
      finishedAt: Date.now() / 1000,
      root: "/",
    })
    diskStore.pruneSnapshots(settings.keepSnapshots)
    if (preScanCursor) {
      indexStore.setFseventsCursor(preScanCursor)
    }
    return {
      result: {
        scope: "full",
        rootPath: "/",
        snapshotId,
        dirCount: result.dirCount,
        fileCount: result.fileCount,
        foldedCount: result.foldedCount,
        totalSize: Math.round(result.totalSize),
        indexSizeBytes,
        incomplete: result.incomplete,
      },
      message: `已重建全盘索引 #${snapshotId}（${describeScope(result)}）${incompleteSuffix(result)}`,
      incomplete: result.incomplete,
    }
  } finally {
    diskStore.close()
  }
}
