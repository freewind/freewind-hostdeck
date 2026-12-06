/**
 * 系统服务模块持久化与宿主边界契约（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - 本域不在 settings.sqlite3 中建立独立业务表；持久数据来源为 macOS 三处 Launchd 目录中的 `.plist` 文件，
 *   写操作通过公共 `tasks` 表执行（kind = `service_action`，target = `service:${domain}/${label}`）。
 * - 卸载服务不直接 `rm`，而是移入用户废纸篓 `~/.Trash`（同名冲突时追加时间戳前缀避免覆盖）。
 */

export type UnixMillis = number
export type UnixSeconds = number

export type ServiceDomainStorage = "user" | "global" | "system"

export type LaunchdDirectorySpec = {
  readonly domain: ServiceDomainStorage
  readonly directory: string
  readonly requiresRoot: boolean
  readonly launchctlTargetKind: "gui" | "system"
}

export const SYSTEM_SERVICES_DIRECTORIES: readonly LaunchdDirectorySpec[] = [
  {
    domain: "user",
    directory: "~/Library/LaunchAgents",
    requiresRoot: false,
    launchctlTargetKind: "gui",
  },
  {
    domain: "global",
    directory: "/Library/LaunchAgents",
    requiresRoot: true,
    launchctlTargetKind: "gui",
  },
  {
    domain: "system",
    directory: "/Library/LaunchDaemons",
    requiresRoot: true,
    launchctlTargetKind: "system",
  },
] as const

export const SYSTEM_SERVICES_BINARIES = {
  plutil: "/usr/bin/plutil",
  launchctl: "/bin/launchctl",
  ps: "/bin/ps",
  lsof: "/usr/sbin/lsof",
  open: "/usr/bin/open",
} as const

export const SYSTEM_SERVICES_STORAGE_BOUNDARY = {
  /** 本域无独立业务 SQLite 表。 */
  domainTables: [] as readonly string[],
  /** 统一任务表中的任务种类。 */
  actionTaskKind: "service_action",
  /** 客户端幂等请求标识 Header 名。 */
  requestIdHeader: "x-task-request-id",
  /** 卸载移入废纸篓目录（相对于 HOME）。 */
  trashRelativeDir: ".Trash",
  /** 读取尾日志最大字节窗口（256 KiB）。 */
  logTailMaxBytes: 256 * 1024,
  /** 尾日志查询行数下限、契约默认值、前端请求值与上限。 */
  logLinesMin: 10,
  logLinesContractDefault: 200,
  logLinesClientRequest: 300,
  logLinesMax: 1000,
  /** 前端日志查询 staleTime（毫秒）。 */
  logsStaleTimeMs: 5000,
  /** 外部子进程单次执行超时与缓冲区上限。 */
  commandTimeoutMs: 10_000,
  commandMaxBufferBytes: 8 * 1024 * 1024,
} as const

export const SYSTEM_SERVICES_LIMITS = {
  labelMinLength: 1,
  labelMaxLength: 255,
  fileNameMinLength: 6,
  fileNameMaxLength: 255,
  requestIdMinLength: 16,
  requestIdMaxLength: 64,
} as const

/** 本域无自有 SQLite DDL；导出空数组供多端迁移检查器统一消费。 */
export const SYSTEM_SERVICES_DB_DDL: readonly string[] = []

/**
 * 重复 Label 精准卸载与废纸篓保护契约：
 * - 指定 `fileName` 时必须为单个 `.plist` 文件名，且文件内 `Label` 与目标 `label` 一致（不一致返回 409）。
 * - 卸载前检查同目录下是否存在其他共用同一 `Label` 的 `.plist`；
 *   若存在兄弟文件，跳过 `launchctl bootout` 以免误杀同 Label 正常服务，仅将指定副本移入 `~/.Trash`。
 */
export const DUPLICATE_LABEL_UNLOAD_POLICY = {
  verifyInternalLabelMatchesTarget: true,
  skipBootoutWhenSiblingExists: true,
  moveToTrashInsteadOfUnlink: true,
  appendTimestampPrefixOnTrashCollision: true,
} as const

/** 计算某域在 launchctl 中的 target 前缀（gui/<uid> 或 system）。 */
export const launchctlTargetDomain = (
  domain: ServiceDomainStorage,
  uid: number
): string => (domain === "system" ? "system" : `gui/${uid}`)

/** 按 domain + label 生成任务互斥锁键（与 src/shared/task-targets.ts 一致）。 */
export const serviceTaskTarget = (
  domain: ServiceDomainStorage,
  label: string
): string => `service:${domain}/${label}`
