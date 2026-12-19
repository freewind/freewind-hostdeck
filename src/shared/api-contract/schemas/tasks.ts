import { z } from "zod"
import { CaddyApplyResultSchema } from "./caddy"
import { CleanupExecuteResultSchema } from "./cleanup"
import { ActionResponseSchema } from "./common"
import { DatabaseBackupCreatedSchema } from "./database-backups"
import { FileBatchResultSchema } from "./files"
import { FsIndexRebuildResultSchema } from "./fs-index"
import { MediaVideoSamplesResultSchema } from "./media"
import { PiBenchmarkResultSchema } from "./pi"
import { PiLabResultSchema } from "./pi-lab"
import {
  SnapshotMutationResultSchema,
  SnapshotSaveResultSchema,
} from "./traffic"

/**
 * 任务进度必须来自真实处理事件：done/bytesDone 是已经确认完成的数量，
 * total/bytesTotal 在无法预先知道时为 null，前端不得据此伪造百分比。
 */
export const TaskProgressSchema = z.object({
  done: z.number().int().min(0),
  total: z.number().int().min(0).nullable(),
  bytesDone: z.number().min(0).nullable(),
  bytesTotal: z.number().min(0).nullable(),
  /** 当前阶段的简短描述，例如「统计文件」「复制中」。 */
  stage: z.string(),
  /** 最后处理的目标路径或进程；可空。 */
  currentTarget: z.string().nullable(),
})

/**
 * running：仍在执行；done：全部完成；partial：部分完成（有失败或跳过项）；
 * failed：未完成且没有可用结果；unknown：无法核实（服务中断、结果丢失）。
 */
export const TaskStatusSchema = z.enum([
  "running",
  "done",
  "partial",
  "failed",
  "cancelled",
  "unknown",
])

/**
 * 任务种类的唯一来源：契约里的字面量、服务端提交用的常量、前端按种类登记的
 * 完成处理都取自这里，避免两边各写一份字符串。
 */
export const TASK_KINDS = {
  fsIndexRebuild: "fs_index_rebuild",
  fileCopy: "file_copy",
  fileDelete: "file_delete",
  fileMove: "file_move",
  fileCrossHostTransfer: "file_cross_host_transfer",
  fileCreate: "file_create",
  fileRename: "file_rename",
  fileWriteContent: "file_write_content",
  frpConfigSave: "frp_config_save",
  frpServiceAction: "frp_service_action",
  piDaemonServiceAction: "pi_daemon_service_action",
  serviceAction: "service_action",
  // 容器/镜像/卷/网络的写操作共用一种 kind；Colima 动作（任务 9）另定
  dockerAction: "docker_action",
  // Colima 虚拟机动作：与容器/镜像/卷/网络的 docker_action 分开，作用域也不同
  dockerColimaAction: "docker_colima_action",
  piBenchmark: "pi_benchmark",
  piLab: "pi_lab",
  trafficSnapshotSave: "traffic_snapshot_save",
  trafficSnapshotMerge: "traffic_snapshot_merge",
  trafficSnapshotDelete: "traffic_snapshot_delete",
  caddyConfigApply: "caddy_config_apply",
  caddyServiceAction: "caddy_service_action",
  // 数据库备份：读整库、耗时远超响应阈值，靠任务中心查询进度
  databaseBackupCreate: "database_backup_create",
  // 媒体库目录视频样图生成：按目录递归整理并调用 ffmpeg 截帧
  mediaVideoSamples: "media_video_samples",
  // 空间清理：后台批量永久删除或移到废纸篓
  cleanupExecute: "cleanup_execute",
} as const

const taskBase = {
  id: z.string().min(1),
  /** 客户端请求标识；执行前登记，断网后据此核实。为 NULL 表示不是由客户端请求发起（如每日定时扫描）。 */
  requestId: z.string().nullable(),
  /** 任务作用域，用于同目标冲突判断；形式由各域决定。 */
  target: z.string(),
  status: TaskStatusSchema,
  progress: TaskProgressSchema.nullable(),
  /** 完成或部分完成时的可读说明。 */
  message: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  /** 最近一次进度更新时间，用于判断数据新鲜度。 */
  updatedAt: z.number(),
}

export const FsIndexRebuildTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fsIndexRebuild),
  result: FsIndexRebuildResultSchema.nullable(),
})

export const FileCopyTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileCopy),
  result: FileBatchResultSchema.nullable(),
})

export const FileDeleteTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileDelete),
  result: FileBatchResultSchema.nullable(),
})

export const FileMoveTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileMove),
  result: FileBatchResultSchema.nullable(),
})

export const FileCrossHostTransferTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileCrossHostTransfer),
  result: FileBatchResultSchema.nullable(),
})

export const TrafficSnapshotSaveTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.trafficSnapshotSave),
  result: SnapshotSaveResultSchema.nullable(),
})

export const TrafficSnapshotMergeTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.trafficSnapshotMerge),
  result: SnapshotMutationResultSchema.nullable(),
})

export const TrafficSnapshotDeleteTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.trafficSnapshotDelete),
  result: SnapshotMutationResultSchema.nullable(),
})

/**
 * 只有消息的已完成动作（新建、改名、保存内容、保存 FRP 配置）：
 * 结果复用公共 ActionResponseSchema，不新造结构。
 */
export const FileCreateTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileCreate),
  result: ActionResponseSchema.nullable(),
})

export const FileRenameTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileRename),
  result: ActionResponseSchema.nullable(),
})

export const FileWriteContentTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.fileWriteContent),
  result: ActionResponseSchema.nullable(),
})

export const FrpConfigSaveTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.frpConfigSave),
  result: ActionResponseSchema.nullable(),
})

export const FrpServiceActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.frpServiceAction),
  result: ActionResponseSchema.nullable(),
})

/** pi-daemon 服务控制：启动、停止或重启 pi-daemon 进程。 */
export const PiDaemonServiceActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.piDaemonServiceAction),
  result: ActionResponseSchema.nullable(),
})

export const ServiceActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.serviceAction),
  result: ActionResponseSchema.nullable(),
})

/** Docker 容器/镜像/卷/网络动作同样只返回可读消息，不新造结果结构。 */
export const DockerActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.dockerAction),
  result: ActionResponseSchema.nullable(),
})

/** 模型测速任务：结果只保留脱敏指标摘要。 */
export const PiLabTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.piLab),
  result: PiLabResultSchema.nullable(),
})

export const PiBenchmarkTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.piBenchmark),
  result: PiBenchmarkResultSchema.nullable(),
})

/** Colima 动作同样只返回可读消息。 */
export const DockerColimaActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.dockerColimaAction),
  result: ActionResponseSchema.nullable(),
})

/** Caddy 应用：结果带版本号与核实标记，页面据此判断是否真生效。 */
export const CaddyConfigApplyTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.caddyConfigApply),
  result: CaddyApplyResultSchema.nullable(),
})

/** Caddy 服务控制：启动、停止或重启 Caddy 进程。 */
export const CaddyServiceActionTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.caddyServiceAction),
  result: ActionResponseSchema.nullable(),
})

/** 数据库备份：结果带新备份的元信息，页面据此直接展示，不用再去猜文件名。 */
export const DatabaseBackupCreateTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.databaseBackupCreate),
  result: DatabaseBackupCreatedSchema.nullable(),
})

/** 媒体库视频样图生成：递归整理多视频目录并按等分时间点生成 PNG 样图。 */
export const MediaVideoSamplesTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.mediaVideoSamples),
  result: MediaVideoSamplesResultSchema.nullable(),
})

/** 空间清理任务：返回实际释放空间、完成项、失败项与跳过项。 */
export const CleanupExecuteTaskSchema = z.object({
  ...taskBase,
  kind: z.literal(TASK_KINDS.cleanupExecute),
  result: CleanupExecuteResultSchema.nullable(),
})

/** 每种任务的结果结构由 discriminated union 固定，禁止用任意 JSON 承载结果。 */
export const TaskRecordSchema = z.discriminatedUnion("kind", [
  FsIndexRebuildTaskSchema,
  FileCopyTaskSchema,
  FileDeleteTaskSchema,
  FileMoveTaskSchema,
  FileCrossHostTransferTaskSchema,
  FileCreateTaskSchema,
  FileRenameTaskSchema,
  FileWriteContentTaskSchema,
  FrpConfigSaveTaskSchema,
  FrpServiceActionTaskSchema,
  PiDaemonServiceActionTaskSchema,
  ServiceActionTaskSchema,
  DockerActionTaskSchema,
  DockerColimaActionTaskSchema,
  PiBenchmarkTaskSchema,
  PiLabTaskSchema,
  TrafficSnapshotSaveTaskSchema,
  TrafficSnapshotMergeTaskSchema,
  TrafficSnapshotDeleteTaskSchema,
  CaddyConfigApplyTaskSchema,
  CaddyServiceActionTaskSchema,
  DatabaseBackupCreateTaskSchema,
  MediaVideoSamplesTaskSchema,
  CleanupExecuteTaskSchema,
])

export type TaskRecord = z.infer<typeof TaskRecordSchema>
export type TaskKind = TaskRecord["kind"]

/** active 只看未终结任务；all 兼顾近期已终结任务，供恢复时核实。 */
export const TaskListQuerySchema = z.object({
  requestId: z.string().min(1).max(64).optional(),
  status: z.enum(["active", "all"]).default("active"),
  /** 逗号分隔的任务种类过滤。 */
  kinds: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export const TaskListResponseSchema = z.object({
  tasks: z.array(TaskRecordSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
})

export const TaskIdPathParamsSchema = z.object({
  id: z.string().min(1),
})
