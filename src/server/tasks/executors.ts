import {
  CADDY_APPLY_KIND,
  CADDY_SERVICE_KIND,
  runCaddyApplyTask,
  runCaddyServiceTask,
} from "@server/caddy/task"
import {
  CLEANUP_EXECUTE_KIND,
  runCleanupExecuteTask,
} from "@server/cleanup/task"
import { PublicOperationError } from "@server/common/public-error"
import {
  DATABASE_BACKUP_CREATE_KIND,
  runDatabaseBackupCreateTask,
} from "@server/database/backups/task"
import {
  COLIMA_ACTION_KIND,
  runColimaActionTask,
} from "@server/docker/colima-task"
import { DOCKER_ACTION_KIND, runDockerActionTask } from "@server/docker/task"
import { runCrossHostTransferTask } from "@server/files/cross-host-transfer"
import {
  FILE_COPY_KIND,
  FILE_CREATE_KIND,
  FILE_CROSS_HOST_TRANSFER_KIND,
  FILE_DELETE_KIND,
  FILE_MOVE_KIND,
  FILE_RENAME_KIND,
  FILE_WRITE_KIND,
  CreatePayloadSchema as FileCreatePayloadSchema,
  CrossHostTransferPayloadSchema as FileCrossHostTransferPayloadSchema,
  DeletePayloadSchema as FileDeletePayloadSchema,
  RenamePayloadSchema as FileRenamePayloadSchema,
  TransferPayloadSchema as FileTransferPayloadSchema,
  WriteContentPayloadSchema as FileWritePayloadSchema,
  runCopyTask,
  runCreateTask,
  runDeleteTask,
  runMoveTask,
  runRenameTask,
  runWriteContentTask,
} from "@server/files/task"
import {
  FRP_SAVE_KIND,
  FRP_SERVICE_KIND,
  runFrpServiceTask,
  runSaveFrpTask,
} from "@server/frp/task"
import {
  FS_INDEX_REBUILD_KIND,
  FsIndexRebuildPayloadSchema,
  runFsIndexRebuildTask,
} from "@server/fs-index/task"
import {
  MEDIA_VIDEO_SAMPLES_KIND,
  MediaVideoSamplesPayloadSchema,
  runMediaVideoSamplesTask,
} from "@server/media/video-samples"
import {
  piBenchmarkErrorMessage,
  runPiBenchmarkTask,
} from "@server/pi/benchmark"
import { runPiLab } from "@server/pi/lab"
import {
  PI_DAEMON_SERVICE_KIND,
  runPiDaemonServiceTask,
} from "@server/pi-daemon/task"
import {
  runServiceActionTask,
  SERVICE_ACTION_KIND,
} from "@server/system-services/task"
import {
  runDeleteSnapshotsTask,
  runMergeSnapshotsTask,
  runSaveSnapshotTask,
  TRAFFIC_DELETE_KIND,
  TRAFFIC_MERGE_KIND,
  TRAFFIC_SAVE_KIND,
  DeletePayloadSchema as TrafficDeletePayloadSchema,
  MergePayloadSchema as TrafficMergePayloadSchema,
  SavePayloadSchema as TrafficSavePayloadSchema,
} from "@server/traffic/task"
import { TASK_KINDS, type TaskProgress } from "@shared/api-contract"
import { PiBenchmarkTaskPayloadSchema } from "@shared/api-contract/schemas/pi"

export type TaskExecutorOutcome = {
  result: unknown
  message?: string | null
  error?: string | null
  status?: "done" | "partial" | "unknown"
}

export type TaskExecutorContext = {
  /** 上报真实进度：只统计已经确认完成的处理动作。 */
  report: (progress: TaskProgress) => void
}

/**
 * 子进程侧的任务实现。父进程只按 kind 在前述注册表里查表，
 * 载荷不能指定模块、命令或 shell 片段。
 */
export type TaskExecutor = {
  kind: string
  run: (
    payload: unknown,
    context: TaskExecutorContext
  ) => Promise<TaskExecutorOutcome>
}

/** 文件操作进度映射到任务进度；总量不预先统计，因此 total 为 null。 */
const toTaskProgressOf = (progress: {
  done: number
  total: number | null
  bytesDone: number
  stage: string
  currentTarget: string | null
}): TaskProgress => ({
  done: progress.done,
  total: progress.total,
  bytesDone: progress.bytesDone,
  bytesTotal: null,
  stage: progress.stage,
  currentTarget: progress.currentTarget,
})

export type TaskExecutorRegistry = {
  get: (kind: string) => TaskExecutor | null
  kinds: () => string[]
}

export const createExecutorRegistry = (
  executors: TaskExecutor[]
): TaskExecutorRegistry => {
  const map = new Map(executors.map((executor) => [executor.kind, executor]))
  return {
    get: (kind) => map.get(kind) ?? null,
    kinds: () => [...map.keys()],
  }
}

/**
 * 各域的实现按接入顺序登记在这里；未登记的 kind 直接报错。
 * 载荷必须先按该种类自己的 schema 校验，再交给实现。
 */
export const taskExecutors: TaskExecutor[] = [
  {
    kind: TASK_KINDS.piLab,
    run: async (payload) => {
      const outcome = await runPiLab(payload)
      // 参数类失败是被拦下来的，不是执行后失败：带上状态码让前端看到原因。
      if (outcome.status === "failed")
        throw new PublicOperationError(400, outcome.message)
      return {
        result: outcome,
        message: outcome.message,
        error: outcome.status === "unknown" ? outcome.message : null,
        status:
          outcome.status === "unknown"
            ? "unknown"
            : outcome.status === "partial"
              ? "partial"
              : "done",
      }
    },
  },
  {
    kind: TASK_KINDS.piBenchmark,
    run: async (payload, context) => {
      const parsed = PiBenchmarkTaskPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("Pi 测速任务载荷无效")
      const outcome = await runPiBenchmarkTask(parsed.data, {
        report: context.report,
      })
      if (outcome.status === "failed" || outcome.status === "running") {
        throw new Error(piBenchmarkErrorMessage("provider_error"))
      }
      return {
        result: outcome,
        message: outcome.message,
        error: outcome.status === "unknown" ? outcome.message : null,
        status: outcome.status,
      }
    },
  },
  {
    kind: FS_INDEX_REBUILD_KIND,
    run: async (payload, context) => {
      const parsed = FsIndexRebuildPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("索引重建任务载荷非法")
      const outcome = await runFsIndexRebuildTask({
        scope: parsed.data.scope,
        path: parsed.data.path,
        paths: parsed.data.paths,
        report: context.report,
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.incomplete ? "partial" : "done",
      }
    },
  },
  {
    kind: SERVICE_ACTION_KIND,
    run: async (payload, context) => {
      const outcome = await runServiceActionTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: DOCKER_ACTION_KIND,
    run: async (payload, context) => {
      // 载荷在这里再校验一次：非法载荷不会发出任何 docker 命令。
      const outcome = await runDockerActionTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: COLIMA_ACTION_KIND,
    run: async (payload, context) => {
      // Colima 动作会停掉整台虚拟机，载荷在这里再校验一次
      const outcome = await runColimaActionTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FILE_CREATE_KIND,
    run: async (payload, context) => {
      const parsed = FileCreatePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("新建条目载荷非法")
      const outcome = await runCreateTask({
        kind: parsed.data.kind,
        parentPath: parsed.data.parentPath,
        name: parsed.data.name,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FILE_RENAME_KIND,
    run: async (payload, context) => {
      const parsed = FileRenamePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("重命名载荷非法")
      const outcome = await runRenameTask({
        path: parsed.data.path,
        name: parsed.data.name,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FILE_WRITE_KIND,
    run: async (payload, context) => {
      const parsed = FileWritePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("保存内容载荷非法")
      const outcome = await runWriteContentTask({
        path: parsed.data.path,
        content: parsed.data.content,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FRP_SAVE_KIND,
    run: async (payload, context) => {
      const outcome = await runSaveFrpTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FRP_SERVICE_KIND,
    run: async (payload, context) => {
      const outcome = await runFrpServiceTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: PI_DAEMON_SERVICE_KIND,
    run: async (payload, context) => {
      const outcome = await runPiDaemonServiceTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: CADDY_APPLY_KIND,
    run: async (payload, context) => {
      // 载荷在这层校验：非法载荷不会发出任何 caddy 命令、也不写文件。
      const outcome = await runCaddyApplyTask({
        payload,
        report: context.report,
      })
      // 核实不到运行配置就是未知，不能当成成功，也不能让上层自动重做。
      if (outcome.status === "unknown") {
        return {
          result: outcome.result,
          message: outcome.message,
          error: outcome.error,
          status: "unknown",
        }
      }
      if (outcome.status === "failed") throw new Error(outcome.message)
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: CADDY_SERVICE_KIND,
    run: async (payload, context) => {
      const outcome = await runCaddyServiceTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: FILE_DELETE_KIND,
    run: async (payload, context) => {
      const parsed = FileDeletePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("删除文件载荷非法")
      const outcome = await runDeleteTask({
        paths: parsed.data.paths,
        permanent: parsed.data.permanent,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
  {
    kind: FILE_COPY_KIND,
    run: async (payload, context) => {
      const parsed = FileTransferPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("复制文件载荷非法")
      const outcome = await runCopyTask({
        paths: parsed.data.paths,
        destPath: parsed.data.destPath,
        conflictPolicy: parsed.data.conflictPolicy,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
  {
    kind: FILE_MOVE_KIND,
    run: async (payload, context) => {
      const parsed = FileTransferPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("移动文件载荷非法")
      const outcome = await runMoveTask({
        paths: parsed.data.paths,
        destPath: parsed.data.destPath,
        conflictPolicy: parsed.data.conflictPolicy,
        report: (progress) => context.report(toTaskProgressOf(progress)),
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
  {
    kind: FILE_CROSS_HOST_TRANSFER_KIND,
    run: async (payload, context) => {
      const parsed = FileCrossHostTransferPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("跨主机文件传输载荷非法")
      const outcome = await runCrossHostTransferTask({
        payload: parsed.data,
        report: context.report,
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
  {
    kind: TRAFFIC_SAVE_KIND,
    run: async (payload, context) => {
      const parsed = TrafficSavePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("保存快照载荷非法")
      const outcome = await runSaveSnapshotTask({
        savedBy: parsed.data.savedBy,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: TRAFFIC_MERGE_KIND,
    run: async (payload, context) => {
      const parsed = TrafficMergePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("合并快照载荷非法")
      const outcome = await runMergeSnapshotsTask({
        ids: parsed.data.ids,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: TRAFFIC_DELETE_KIND,
    run: async (payload, context) => {
      const parsed = TrafficDeletePayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("删除快照载荷非法")
      const outcome = await runDeleteSnapshotsTask({
        ids: parsed.data.ids,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: DATABASE_BACKUP_CREATE_KIND,
    run: async (payload, context) => {
      // 载荷在这层校验：非法载荷不会打开源库、也不会往备份目录写任何东西。
      const outcome = await runDatabaseBackupCreateTask({
        payload,
        report: context.report,
      })
      return { result: outcome.result, message: outcome.message }
    },
  },
  {
    kind: MEDIA_VIDEO_SAMPLES_KIND,
    run: async (payload, context) => {
      const parsed = MediaVideoSamplesPayloadSchema.safeParse(payload)
      if (!parsed.success) throw new Error("视频样图生成任务载荷非法")
      const outcome = await runMediaVideoSamplesTask({
        dirPath: parsed.data.dirPath,
        count: parsed.data.count,
        maxWidth: parsed.data.maxWidth ?? null,
        jobs: parsed.data.jobs,
        overwrite: parsed.data.overwrite,
        report: context.report,
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
  {
    kind: CLEANUP_EXECUTE_KIND,
    run: async (payload, context) => {
      const outcome = await runCleanupExecuteTask({
        payload,
        report: context.report,
      })
      return {
        result: outcome.result,
        message: outcome.message,
        status: outcome.partial ? "partial" : "done",
      }
    },
  },
]
