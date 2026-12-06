/**
 * Tasks 模块前后端边界协议、任务种类/目标构造、HTTP 映射、防重放判定与 Worker 协议（SSOT）。
 *
 * 事实依据：
 * - src/shared/api-contract/schemas/tasks.ts & schemas/common.ts & routes/tasks.ts
 * - src/shared/task-targets.ts
 * - src/server/common/tasks/response.ts & worker-protocol.ts & store.ts
 * - src/server/tasks/handlers.ts
 * - src/web/features/tasks/labels.ts & TaskCard.tsx & completion.ts
 * - src/web/hooks/use-task-action.ts
 */

import type { TaskStatus, UnixSeconds } from "./storage"

export const TASK_API_PATHS = {
  list: "/api/tasks",
  detail: "/api/tasks/:id",
} as const

export const TASK_REQUEST_ID_HEADER = "x-task-request-id" as const

export const TASK_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/
export const TASK_KIND_FILTER_PATTERN = /^[a-z][a-z0-9_]{0,39}$/

/** 全部 21 种真实任务种类（对齐 src/shared/api-contract/schemas/tasks.ts）。 */
export const TASK_KINDS = {
  diskScan: "disk_scan",
  diskSnapshotDelete: "disk_snapshot_delete",
  fileCopy: "file_copy",
  fileDelete: "file_delete",
  fileMove: "file_move",
  fileCreate: "file_create",
  fileRename: "file_rename",
  fileWriteContent: "file_write_content",
  frpConfigSave: "frp_config_save",
  serviceAction: "service_action",
  dockerAction: "docker_action",
  dockerColimaAction: "docker_colima_action",
  piBenchmark: "pi_benchmark",
  piLab: "pi_lab",
  diskEntryReveal: "disk_entry_reveal",
  diskEntryTrash: "disk_entry_trash",
  trafficSnapshotSave: "traffic_snapshot_save",
  trafficSnapshotMerge: "traffic_snapshot_merge",
  trafficSnapshotDelete: "traffic_snapshot_delete",
  caddyConfigApply: "caddy_config_apply",
  databaseBackupCreate: "database_backup_create",
} as const

export type TaskKind = (typeof TASK_KINDS)[keyof typeof TASK_KINDS]

export const TASK_KIND_LABELS: Readonly<Record<TaskKind, string>> = {
  [TASK_KINDS.diskScan]: "磁盘扫描",
  [TASK_KINDS.diskSnapshotDelete]: "删除快照",
  [TASK_KINDS.fileCopy]: "复制文件",
  [TASK_KINDS.fileDelete]: "删除文件",
  [TASK_KINDS.fileMove]: "移动文件",
  [TASK_KINDS.fileCreate]: "创建文件或目录",
  [TASK_KINDS.fileRename]: "重命名文件",
  [TASK_KINDS.fileWriteContent]: "保存文件内容",
  [TASK_KINDS.frpConfigSave]: "保存 FRP 配置",
  [TASK_KINDS.serviceAction]: "系统服务操作",
  [TASK_KINDS.dockerAction]: "Docker 操作",
  [TASK_KINDS.dockerColimaAction]: "Colima 操作",
  [TASK_KINDS.piBenchmark]: "Pi 模型测速",
  [TASK_KINDS.piLab]: "Pi 测试台",
  [TASK_KINDS.diskEntryReveal]: "在访达中定位",
  [TASK_KINDS.diskEntryTrash]: "移到废纸篓",
  [TASK_KINDS.trafficSnapshotSave]: "保存流量快照",
  [TASK_KINDS.trafficSnapshotMerge]: "合并流量快照",
  [TASK_KINDS.trafficSnapshotDelete]: "删除流量快照",
  [TASK_KINDS.caddyConfigApply]: "应用 Caddy 配置",
  [TASK_KINDS.databaseBackupCreate]: "创建数据库备份",
}

export const TASK_STATUS_LABELS: Readonly<Record<TaskStatus, string>> = {
  running: "进行中",
  done: "已完成",
  partial: "部分完成",
  failed: "失败",
  unknown: "结果未知",
}

/** 未登记的任务种类直接返回原始标识，绝不猜测含义。 */
export const taskKindLabel = (kind: string): string =>
  Object.hasOwn(TASK_KIND_LABELS, kind)
    ? TASK_KIND_LABELS[kind as TaskKind]
    : kind

export const taskStatusLabel = (status: TaskStatus): string =>
  TASK_STATUS_LABELS[status]

export const isTaskTerminal = (status: TaskStatus): boolean =>
  status !== "running"

/* ---------- DTO 定义 ---------- */

export type TaskProgressDto = {
  readonly done: number
  readonly total: number | null
  readonly bytesDone: number | null
  readonly bytesTotal: number | null
  readonly stage: string
  readonly currentTarget: string | null
}

export type TaskAcceptedDto = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: UnixSeconds
}

export type TaskExecutionErrorStatus = "not_started" | "failed" | "unknown"

export type TaskApiErrorDto = {
  readonly message: string
  readonly executionStatus?: TaskExecutionErrorStatus
}

export type TaskRecordDto = {
  readonly id: string
  readonly requestId: string | null
  readonly kind: TaskKind
  readonly target: string
  readonly status: TaskStatus
  readonly progress: TaskProgressDto | null
  readonly message: string | null
  readonly error: string | null
  readonly result: Readonly<Record<string, unknown>> | null
  readonly startedAt: UnixSeconds
  readonly finishedAt: UnixSeconds | null
  readonly updatedAt: UnixSeconds
}

export type TaskListQueryDto = {
  readonly requestId?: string
  readonly status?: "active" | "all"
  readonly kinds?: string
  readonly page?: number
  readonly pageSize?: number
}

export type TaskListResponseDto = {
  readonly tasks: readonly TaskRecordDto[]
  readonly page: number
  readonly pageSize: number
  readonly total: number
}

/* ---------- 作用域与冲突锁构造（唯一来源对齐 src/shared/task-targets.ts） ---------- */

export const scanTaskTarget = (root: string): string => `scan:${root}`

export const fileDirectoryTarget = (parentPath: string): string =>
  `files:dir:${encodeURIComponent(parentPath)}`

export const fileTaskTarget = (paths: readonly string[]): string =>
  `files:${[...paths].sort().map(encodeURIComponent).join("|")}`

export const fileMutationLockTarget = (): string => "files:mutations"

export const fileRevealTaskTarget = (target: string): string =>
  `files:reveal:${encodeURIComponent(target)}`

export const serviceTaskTarget = (domain: string, label: string): string =>
  `service:${domain}/${label}`

export const trafficSnapshotTaskTarget = (): string => "traffic:snapshots"
export const frpConfigTaskTarget = (): string => "frp:config"
export const caddyConfigTaskTarget = (): string => "caddy:config"

export const dockerContainerTaskTarget = (id: string): string =>
  `docker:container:${id}`

export const dockerImageTaskTarget = (ref: string): string =>
  `docker:image:${ref}`

export const dockerVolumeTaskTarget = (name: string): string =>
  `docker:volume:${name}`

export const dockerNetworkTaskTarget = (id: string): string =>
  `docker:network:${id}`

export const dockerColimaTaskTarget = (): string => "docker:colima"
export const databaseBackupTaskTarget = (): string => "database:backup"

/* ---------- 同构校验与载荷规整 ---------- */

export const isValidTaskRequestId = (value: string): boolean =>
  TASK_REQUEST_ID_PATTERN.test(value)

/** 规范化 JSON 字符串（按键字典序排列），用于服务端计算 SHA-256 载荷指纹。 */
export const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)
  )
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`
}

/** 同一请求标识只有 kind / target / lockTarget / requestFingerprint 全一致才允许复用。 */
export const isSameTaskRequest = (
  existing: {
    readonly kind: string
    readonly target: string
    readonly lockTarget: string
    readonly requestFingerprint: string | null
  },
  incoming: {
    readonly kind: string
    readonly target: string
    readonly lockTarget: string
    readonly requestFingerprint: string
  }
): boolean =>
  existing.kind === incoming.kind &&
  existing.target === incoming.target &&
  existing.lockTarget === incoming.lockTarget &&
  existing.requestFingerprint === incoming.requestFingerprint

/**
 * 解析 GET /api/tasks?kinds= 过滤参数：
 * 若传了 kinds 但无一合法，必须返回 "empty_mismatch"（返回空数组），绝不退化成不过滤。
 */
export type ParsedKindFilter =
  | { readonly mode: "unfiltered" }
  | { readonly mode: "empty_mismatch" }
  | { readonly mode: "filtered"; readonly kinds: readonly string[] }

export const parseKindFilter = (
  kindsParam: string | undefined
): ParsedKindFilter => {
  if (!kindsParam) return { mode: "unfiltered" }
  const kinds = kindsParam
    .split(",")
    .map((item) => item.trim())
    .filter((item) => TASK_KIND_FILTER_PATTERN.test(item))
  if (kinds.length === 0) return { mode: "empty_mismatch" }
  return { mode: "filtered", kinds }
}

/* ---------- 服务端提交结果 -> HTTP 映射（对齐 server/common/tasks/response.ts） ---------- */

export type TaskSubmitOutcome<TBody = unknown> =
  | {
      readonly kind: "completed"
      readonly status: 200 | 201
      readonly body: TBody
    }
  | { readonly kind: "accepted"; readonly body: TaskAcceptedDto }
  | { readonly kind: "conflict"; readonly message: string }
  | {
      readonly kind: "failed"
      readonly message: string
      readonly httpStatus?: number
    }
  | { readonly kind: "unknown"; readonly message: string }

export type TaskHttpResponse<TBody, TStatus extends 200 | 201> =
  | { readonly status: TStatus; readonly body: TBody }
  | { readonly status: 202; readonly body: TaskAcceptedDto }
  | {
      readonly status: 409
      readonly body: {
        readonly message: string
        readonly executionStatus: "not_started" | "unknown"
      }
    }
  | {
      readonly status: 400 | 403 | 404 | 409 | 500
      readonly body: {
        readonly message: string
        readonly executionStatus: "failed"
      }
    }

export const toTaskHttpResponse = <TBody, TStatus extends 200 | 201>(
  outcome: TaskSubmitOutcome<TBody>,
  completedStatus: TStatus
): TaskHttpResponse<TBody, TStatus> => {
  switch (outcome.kind) {
    case "completed":
      return completedStatus === 201
        ? { status: 201 as TStatus, body: outcome.body }
        : { status: 200 as TStatus, body: outcome.body }
    case "accepted":
      return { status: 202, body: outcome.body }
    case "conflict":
      return {
        status: 409,
        body: { message: outcome.message, executionStatus: "not_started" },
      }
    case "unknown":
      return {
        status: 409,
        body: { message: outcome.message, executionStatus: "unknown" },
      }
    case "failed":
      return {
        status:
          outcome.httpStatus === 400 ||
          outcome.httpStatus === 403 ||
          outcome.httpStatus === 404 ||
          outcome.httpStatus === 409
            ? outcome.httpStatus
            : 500,
        body: { message: outcome.message, executionStatus: "failed" },
      }
  }
}

/**
 * 客户端异常分类（对齐 src/web/hooks/use-task-action.ts）：
 * 仅在明确证明「执行未开始或已知失败」时返回 true（可移除待核实记录）；
 * 超时、断网、5xx、408、409 unknown 或缺失 executionStatus 一律返回 false（保留待核实记录）。
 */
export const isRejectedBeforeExecution = (info: {
  readonly requestSent: boolean
  readonly resultUnknown: boolean
  readonly httpStatus: number | null
  readonly executionStatus?: TaskExecutionErrorStatus | null
}): boolean => {
  if (!info.requestSent) return true
  if (info.resultUnknown || info.httpStatus === null) return false
  if (info.httpStatus === 0) return true
  if (info.httpStatus < 400 || info.httpStatus >= 500) return false
  if (info.httpStatus === 408) return false
  if (info.httpStatus === 409) {
    return (
      info.executionStatus === "not_started" ||
      info.executionStatus === "failed"
    )
  }
  return true
}

/* ---------- 真实进度推导（对齐 TaskCard.tsx，严禁伪造百分比） ---------- */

export const computeProgressRatio = (
  progress: TaskProgressDto | null
): number | null => {
  if (!progress) return null
  if (progress.total !== null && progress.total > 0) {
    return Math.min(100, (progress.done / progress.total) * 100)
  }
  if (progress.bytesTotal !== null && progress.bytesTotal > 0) {
    return Math.min(
      100,
      ((progress.bytesDone ?? 0) / progress.bytesTotal) * 100
    )
  }
  return null
}

const formatBytesSimple = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB", "TB"]
  let value = bytes
  let idx = -1
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value.toFixed(1)} ${units[idx]}`
}

export const formatProgressText = (
  kind: TaskKind,
  progress: TaskProgressDto | null
): string | null => {
  if (!progress) return null
  const parts: string[] = []
  if (progress.done > 0 || progress.total !== null) {
    parts.push(
      progress.total === null
        ? `已处理 ${progress.done}`
        : `已处理 ${progress.done}/${progress.total}`
    )
  }
  if (progress.bytesDone !== null && progress.bytesDone > 0) {
    const verb =
      kind === TASK_KINDS.diskScan
        ? "已统计"
        : kind === TASK_KINDS.fileDelete || progress.stage === "删除中"
          ? "已删除"
          : kind === TASK_KINDS.fileCopy || kind === TASK_KINDS.fileMove
            ? "已复制到临时副本"
            : "已写入"
    parts.push(
      progress.bytesTotal === null
        ? `${verb} ${formatBytesSimple(progress.bytesDone)}`
        : `${verb} ${formatBytesSimple(progress.bytesDone)} / ${formatBytesSimple(progress.bytesTotal)}`
    )
  }
  if (parts.length === 0) return progress.stage
  return `${progress.stage}：${parts.join("，")}`
}

/* ---------- 父子进程 Worker JSONL 协议（对齐 worker-protocol.ts） ---------- */

export type WorkerJobDto = {
  readonly taskId: string
  readonly kind: string
  readonly target: string
  readonly requestId: string | null
  readonly payload: unknown
}

export type WorkerMessageDto =
  | { readonly type: "progress"; readonly progress: TaskProgressDto }
  | {
      readonly type: "result"
      readonly result: unknown
      readonly message: string | null
      readonly error?: string | null
      readonly status: "done" | "partial" | "unknown"
    }
  | {
      readonly type: "failed"
      readonly error: string
      readonly httpStatus?: 400 | 403 | 404 | 409 | 500
    }

const VALID_WORKER_FAILURE_STATUSES = new Set([400, 403, 404, 409, 500])

const isProgressLike = (value: unknown): value is TaskProgressDto => {
  if (typeof value !== "object" || value === null) return false
  const obj = value as Record<string, unknown>
  return (
    typeof obj.done === "number" &&
    Number.isInteger(obj.done) &&
    obj.done >= 0 &&
    (obj.total === null ||
      (typeof obj.total === "number" &&
        Number.isInteger(obj.total) &&
        obj.total >= 0)) &&
    (obj.bytesDone === null ||
      (typeof obj.bytesDone === "number" && obj.bytesDone >= 0)) &&
    (obj.bytesTotal === null ||
      (typeof obj.bytesTotal === "number" && obj.bytesTotal >= 0)) &&
    typeof obj.stage === "string" &&
    (obj.currentTarget === null || typeof obj.currentTarget === "string")
  )
}

export const parseWorkerMessageLine = (
  line: string
): WorkerMessageDto | null => {
  const trimmed = line.trim()
  if (trimmed.length === 0) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const obj = parsed as Record<string, unknown>
  if (obj.type === "progress") {
    if (!isProgressLike(obj.progress)) return null
    return { type: "progress", progress: obj.progress }
  }
  if (obj.type === "result") {
    if (
      obj.status !== "done" &&
      obj.status !== "partial" &&
      obj.status !== "unknown"
    ) {
      return null
    }
    if (obj.message !== null && typeof obj.message !== "string") return null
    if (
      obj.error !== undefined &&
      obj.error !== null &&
      typeof obj.error !== "string"
    ) {
      return null
    }
    return {
      type: "result",
      result: obj.result,
      message: obj.message,
      error: obj.error,
      status: obj.status,
    }
  }
  if (obj.type === "failed") {
    if (typeof obj.error !== "string") return null
    if (
      obj.httpStatus !== undefined &&
      (typeof obj.httpStatus !== "number" ||
        !VALID_WORKER_FAILURE_STATUSES.has(obj.httpStatus))
    ) {
      return null
    }
    return {
      type: "failed",
      error: obj.error,
      httpStatus: obj.httpStatus as 400 | 403 | 404 | 409 | 500 | undefined,
    }
  }
  return null
}
