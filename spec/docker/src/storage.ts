/**
 * Docker 模块持久化、缓存、任务锁与 CLI 执行边界契约（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - Docker 域不在 settings.sqlite3 中建立独立业务表；写操作经统一任务运行器落盘到公共 `tasks` 表。
 * - `docker_action` 与 `docker_colima_action` 分开建模，且父进程提交写请求前开启 15s 写宽限期绕过短 TTL 缓存。
 */

export type UnixMillis = number
export type UnixSeconds = number

export const DOCKER_CLI_DISCOVERY = {
  commands: ["docker", "colima"] as readonly string[],
  fallbackBinDirs: ["/opt/homebrew/bin", "/usr/local/bin"] as readonly string[],
  userDockerBinRelative: ".docker/bin",
  maxBufferBytes: 8 * 1024 * 1024,
  volumeInspectChunk: 200,
} as const

export const DOCKER_TIMEOUTS_MS = {
  quick: 15_000,
  list: 30_000,
  logs: 30_000,
  write: 120_000,
  pull: 600_000,
  colimaStart: 300_000,
  colimaStop: 120_000,
} as const

export const DOCKER_CACHE_BOUNDARY = {
  prefix: "docker:",
  ttlMs: {
    containers: 3_000,
    images: 10_000,
    volumes: 10_000,
    networks: 10_000,
    info: 10_000,
    version: 60_000,
    colima: 5_000,
  },
  /** 提交写操作后父进程跳过缓存读取的宽限期（子进程缓存失效不影响父进程）。 */
  writeGraceMs: 15_000,
} as const

export const DOCKER_QUERY_POLICY = {
  /** 概览与 Colima 状态轮询间隔（10s），避免频繁拉起 colima status。 */
  overviewPollIntervalMs: 10_000,
  /** 容器日志默认拉取行数及契约范围（不做轮询）。 */
  logTailDefault: 200,
  logTailMin: 1,
  logTailMax: 2000,
  /** 新建容器表单镜像建议条数上限。 */
  imageSuggestionLimit: 50,
} as const

export const DOCKER_STORAGE_BOUNDARY = {
  /** 本域无独立业务 SQLite 表。 */
  domainTables: [] as readonly string[],
  /** 公共任务表种类。 */
  dockerActionTaskKind: "docker_action",
  colimaActionTaskKind: "docker_colima_action",
  /** 客户端幂等请求标识 Header 名。 */
  requestIdHeader: "x-task-request-id",
  /** 同步响应阈值（超过 5s 转 202 后台任务）。 */
  responseThresholdMs: 5000,
  /** URL 查询参数名（存放当前分区 tab）。 */
  urlTabParam: "tab",
  /** 内置不可删除网络清单。 */
  builtinNetworks: ["bridge", "host", "none"] as readonly string[],
  /** Colima 状态复核重试次数与间隔。 */
  colimaVerifyAttempts: 3,
  colimaVerifyDelayMs: 500,
} as const

export const DOCKER_LIMITS = {
  containerIdMax: 128,
  imageRefMax: 255,
  containerNameMax: 255,
  volumeNameMax: 255,
  networkIdMax: 128,
  commandArgsMax: 64,
  commandArgMaxLength: 1024,
  portsMax: 32,
  envMax: 64,
  envNameMax: 255,
  volumesMax: 32,
  volumePathMax: 1024,
  requestIdMinLength: 16,
  requestIdMaxLength: 64,
} as const

/** 本域无自有 SQLite DDL；导出空数组供多端迁移检查器统一消费。 */
export const DOCKER_DB_DDL: readonly string[] = []

/** 任务互斥锁键生成器（与 src/shared/task-targets.ts 一致）。 */
export const dockerContainerTaskTarget = (id: string): string =>
  `docker:container:${id}`

export const dockerImageTaskTarget = (ref: string): string =>
  `docker:image:${ref}`

export const dockerVolumeTaskTarget = (name: string): string =>
  `docker:volume:${name}`

export const dockerNetworkTaskTarget = (id: string): string =>
  `docker:network:${id}`

export const dockerColimaTaskTarget = (): string => "docker:colima"
