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
  defaultScanConfig,
  type ScanConfig,
  type ScanProgress,
  type ScanResult,
  scanFileSystem,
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
  scope: "full" | "directory"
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

  const diskStore = new DiskGrowthStore(
    options.databaseFile ?? CACHE_DATABASE_FILE,
    indexStore
  )
  try {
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
