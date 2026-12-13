import path from "node:path"
import { applyFsIndexPatchBestEffort } from "@server/fs-index/client"
import { type FileBatchResult, TASK_KINDS } from "@shared/api-contract"
import { FileBatchResultSchema } from "@shared/api-contract/schemas/files"
import {
  fileDirectoryTarget,
  fileMutationLockTarget,
  fileTaskTarget,
} from "@shared/task-targets"
import { z } from "zod"
import {
  copyEntries,
  createDirectory,
  createFile,
  deleteEntries,
  type FileBatchOutcome,
  type FileOperationProgress,
  moveEntries,
  renameEntry,
  resolveExistingDirectory,
  writeFileContent,
} from "./service"

export const FILE_COPY_KIND = TASK_KINDS.fileCopy
export const FILE_DELETE_KIND = TASK_KINDS.fileDelete
export const FILE_MOVE_KIND = TASK_KINDS.fileMove
export const FILE_CREATE_KIND = TASK_KINDS.fileCreate
export const FILE_RENAME_KIND = TASK_KINDS.fileRename
export const FILE_WRITE_KIND = TASK_KINDS.fileWriteContent

/** 文件写操作共用域级互斥键，覆盖不同路径表示的重叠目标。 */
export { fileDirectoryTarget, fileMutationLockTarget, fileTaskTarget }

/**
 * 执行器入参：只接受路径与目标目录，不接受模块、命令或 shell 片段。
 * 路径安全由 service 的既有校验负责（范围、符号链接、目标变化）。
 */
export const DeletePayloadSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(64),
  permanent: z.boolean().default(false),
})
export const TransferPayloadSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(64),
  destPath: z.string().min(1),
})

const toResult = (outcome: FileBatchOutcome): FileBatchResult =>
  FileBatchResultSchema.parse(outcome)

/** 新建（目录或文件）执行器载荷。 */
export const CreatePayloadSchema = z.object({
  kind: z.enum(["dir", "file"]),
  parentPath: z.string(),
  name: z.string().min(1),
})

export const RenamePayloadSchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1),
})

export const WriteContentPayloadSchema = z.object({
  path: z.string().min(1),
  content: z.string().max(2 * 1024 * 1024),
})

export const runCreateTask = async (options: {
  kind: "dir" | "file"
  parentPath: string
  name: string
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: { message: string }; message: string }> => {
  options.report({
    done: 0,
    total: 1,
    bytesDone: 0,
    stage: options.kind === "dir" ? "新建文件夹" : "新建文件",
    currentTarget: null,
  })
  const createdPath =
    options.kind === "dir"
      ? await createDirectory(options.parentPath, options.name)
      : await createFile(options.parentPath, options.name)
  options.report({
    done: 1,
    total: 1,
    bytesDone: 0,
    stage: "同步文件索引",
    currentTarget: createdPath,
  })
  await applyFsIndexPatchBestEffort([
    {
      op: "upsert",
      path: createdPath,
      kind: options.kind,
      size: 0,
      mtime_ms: Date.now(),
    },
  ])
  options.report({
    done: 1,
    total: 1,
    bytesDone: 0,
    stage: "完成",
    currentTarget: null,
  })
  const message =
    options.kind === "dir"
      ? `已新建文件夹：${options.name}`
      : `已新建文件：${options.name}`
  return { result: { message }, message }
}

export const runRenameTask = async (options: {
  path: string
  name: string
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: { message: string }; message: string }> => {
  options.report({
    done: 0,
    total: 1,
    bytesDone: 0,
    stage: "重命名",
    currentTarget: options.path,
  })
  const { from, to } = await renameEntry(options.path, options.name)
  options.report({
    done: 1,
    total: 1,
    bytesDone: 0,
    stage: "同步文件索引",
    currentTarget: to,
  })
  await applyFsIndexPatchBestEffort([{ op: "move", from, to }])
  options.report({
    done: 1,
    total: 1,
    bytesDone: 0,
    stage: "完成",
    currentTarget: null,
  })
  return {
    result: { message: `已重命名为：${options.name}` },
    message: `已重命名为：${options.name}`,
  }
}

export const runWriteContentTask = async (options: {
  path: string
  content: string
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: { message: string }; message: string }> => {
  const bytes = Buffer.byteLength(options.content, "utf8")
  options.report({
    done: 0,
    total: 1,
    bytesDone: 0,
    stage: "保存内容",
    currentTarget: options.path,
  })
  const written = await writeFileContent(options.path, options.content)
  options.report({
    done: 1,
    total: 1,
    bytesDone: bytes,
    stage: "同步文件索引",
    currentTarget: written.path,
  })
  await applyFsIndexPatchBestEffort([
    {
      op: "upsert",
      path: written.path,
      kind: "file",
      size: written.size,
      mtime_ms: Date.now(),
    },
  ])
  options.report({
    done: 1,
    total: 1,
    bytesDone: bytes,
    stage: "完成",
    currentTarget: null,
  })
  return { result: { message: "文件已保存" }, message: "文件已保存" }
}

const toReport =
  (report: (progress: FileOperationProgress) => void) =>
  (progress: FileOperationProgress): void =>
    report(progress)

export const runDeleteTask = async (options: {
  paths: string[]
  permanent?: boolean
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: FileBatchResult; message: string; partial: boolean }> => {
  const permanent = options.permanent === true
  const verb = permanent ? "永久删除" : "回收"
  const outcome = await deleteEntries(options.paths, {
    permanent,
    report: toReport(options.report),
  })
  // 若目标已不存在于磁盘（例如历史已删但索引尚存的残留条目），也同步从索引中清理
  const missingPaths = outcome.failed
    .filter((item) => item.message === "路径不存在")
    .map((item) => item.path)
  const pathsToPrune = [...outcome.completed, ...missingPaths]
  if (pathsToPrune.length > 0) {
    options.report({
      done: outcome.completed.length,
      total: options.paths.length,
      bytesDone: outcome.bytes ?? 0,
      stage: "同步文件索引",
      currentTarget: pathsToPrune[0] ?? null,
    })
    await applyFsIndexPatchBestEffort(
      pathsToPrune.map((p) => ({ op: "delete" as const, path: p }))
    )
  }
  return {
    result: toResult(outcome),
    message:
      outcome.failed.length === 0 && (outcome.partial?.length ?? 0) === 0
        ? `已${verb} ${outcome.completed.length} 项`
        : `已${verb} ${outcome.completed.length} 项，${outcome.failed.length + (outcome.partial?.length ?? 0)} 项需要核实`,
    partial: outcome.failed.length > 0 || (outcome.partial?.length ?? 0) > 0,
  }
}

export const runCopyTask = async (options: {
  paths: string[]
  destPath: string
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: FileBatchResult; message: string; partial: boolean }> => {
  const outcome = await copyEntries(options.paths, options.destPath, {
    report: toReport(options.report),
  })
  if (outcome.completed.length > 0) {
    const resolvedDest = await resolveExistingDirectory(options.destPath).catch(
      () => options.destPath
    )
    options.report({
      done: outcome.completed.length,
      total: options.paths.length,
      bytesDone: outcome.bytes ?? 0,
      stage: "同步文件索引",
      currentTarget: resolvedDest,
    })
    await applyFsIndexPatchBestEffort(
      outcome.completed.map((src) => ({
        op: "copy" as const,
        from: src,
        to: path.join(resolvedDest, path.basename(src)),
      }))
    )
  }
  return {
    result: toResult(outcome),
    message:
      outcome.failed.length === 0 && (outcome.partial?.length ?? 0) === 0
        ? `已复制 ${outcome.completed.length} 项`
        : `已复制 ${outcome.completed.length} 项，${outcome.failed.length + (outcome.partial?.length ?? 0)} 项需要核实`,
    partial: outcome.failed.length > 0 || (outcome.partial?.length ?? 0) > 0,
  }
}

export const runMoveTask = async (options: {
  paths: string[]
  destPath: string
  report: (progress: FileOperationProgress) => void
}): Promise<{ result: FileBatchResult; message: string; partial: boolean }> => {
  const outcome = await moveEntries(options.paths, options.destPath, {
    report: toReport(options.report),
  })
  if (outcome.completed.length > 0) {
    const resolvedDest = await resolveExistingDirectory(options.destPath).catch(
      () => options.destPath
    )
    options.report({
      done: outcome.completed.length,
      total: options.paths.length,
      bytesDone: outcome.bytes ?? 0,
      stage: "同步文件索引",
      currentTarget: resolvedDest,
    })
    await applyFsIndexPatchBestEffort(
      outcome.completed.map((src) => ({
        op: "move" as const,
        from: src,
        to: path.join(resolvedDest, path.basename(src)),
      }))
    )
  }
  return {
    result: toResult(outcome),
    message:
      outcome.failed.length === 0 && (outcome.partial?.length ?? 0) === 0
        ? `已移动 ${outcome.completed.length} 项`
        : `已移动 ${outcome.completed.length} 项，${outcome.failed.length + (outcome.partial?.length ?? 0)} 项需要核实`,
    partial: outcome.failed.length > 0 || (outcome.partial?.length ?? 0) > 0,
  }
}
