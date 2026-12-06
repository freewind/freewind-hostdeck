/**
 * FRP 模块持久化与宿主文件布局契约（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - FRP 域不在 settings.sqlite3 中建立独立业务表；唯一持久真相是 launchd plist 指向的 frpc TOML 配置文件。
 * - 写配置经统一任务运行器落盘（`tasks` 公共表记录任务状态，kind 为 `frp_config_save`，锁目标为 `frp:config`）。
 * - 写回配置文件时以磁盘原 TOML 文档为底稿，只覆盖建模字段，未建模键原样保留。
 */

export type UnixSeconds = number
export type UnixMillis = number

export const FRP_HOST_LAYOUT = {
  /** 唯一硬编码的 launchd 标签；其余可执行文件与配置路径均从其 plist 读取。 */
  launchdLabel: "com.pengli.frpc-xianyu",
  /** 相对于 HOME 的 launchd plist 路径。 */
  plistRelativePath: "Library/LaunchAgents/com.pengli.frpc-xianyu.plist",
  /** 读取 plist 的系统命令。 */
  plutilBinary: "/usr/bin/plutil",
  /** 读取 launchd 运行态的系统命令。 */
  launchctlBinary: "/bin/launchctl",
  /** 读取进程启动时间的系统命令。 */
  psBinary: "/bin/ps",
} as const

export const FRP_STORAGE_BOUNDARY = {
  /** FRP 域没有独立业务 SQLite 表（仅复用公共任务表的 frp_config_save 记录）。 */
  domainTables: [] as readonly string[],
  /** 统一任务表中的任务种类。 */
  saveTaskKind: "frp_config_save",
  /** 写配置时的冲突互斥目标键。 */
  saveTaskTarget: "frp:config",
  /** 客户端幂等请求标识 Header 名。 */
  requestIdHeader: "x-task-request-id",
  /** 默认本地 IP（当配置文件 proxy 省略 localIP 时回退）。 */
  defaultLocalIP: "127.0.0.1",
  /** 默认鉴权方式（当配置文件 auth.method 缺失时回退）。 */
  defaultAuthMethod: "token",
  /** 服务端 TCP 连通性探测超时（毫秒）。 */
  probeTimeoutMs: 3000,
} as const

/** FRP 模块无自有 SQLite DDL；导出空数组供多端迁移检查器统一消费。 */
export const FRP_DB_DDL: readonly string[] = []

/**
 * 配置文件覆盖策略契约：
 * - 读取时：若 TOML 非法、缺 serverAddr/serverPort、或任一 [[proxies]] 字段非法，直接抛错，不静默跳过。
 * - 写入时：重新读取磁盘原文并尝试解析为底稿；底稿解析成功则合并未建模键（根级、auth、同名 proxy），
 *   底稿解析失败则放弃合并，仅写建模字段；写入后不自动重启 frpc。
 */
export const FRP_TOML_WRITE_POLICY = {
  preserveUnmodeledRootKeys: true,
  preserveUnmodeledAuthKeys: true,
  preserveUnmodeledProxyKeysByName: true,
  mergeBaseWhenOriginalCorrupted: false,
  autoReloadFrpcAfterWrite: false,
} as const

export const FRP_LIMITS = {
  minPort: 1,
  maxPort: 65535,
  requestIdMinLength: 16,
  requestIdMaxLength: 64,
} as const
