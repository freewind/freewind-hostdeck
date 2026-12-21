import fs from "node:fs"
import path from "node:path"
import pkg from "../../package.json" with { type: "json" }

declare const __HOSTDECK_BUNDLE__: boolean

/** 路由端单文件 bundle 构建时由 Vite define 注入为 true。 */
export const IS_ROUTER_BUNDLE =
  typeof __HOSTDECK_BUNDLE__ !== "undefined" && __HOSTDECK_BUNDLE__

/** 向上查找含 package.json 的目录作为项目根，源码与产物两种位置都成立。 */
const findRoot = (start: string): string => {
  let dir = start
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) {
      throw new Error("[hostdeck] 未向上找到 package.json，项目根定位失败")
    }
    dir = parent
  }
}

const resolveProjectRoot = (): string => {
  // 独立 bundle 部署时没有仓库结构：优先显式根目录，否则以 bundle 所在目录为根。
  if (process.env.HOSTDECK_ROOT) return path.resolve(process.env.HOSTDECK_ROOT)
  if (IS_ROUTER_BUNDLE) return path.resolve(import.meta.dirname)
  return findRoot(import.meta.dirname)
}

export const PROJECT_ROOT = resolveProjectRoot()
export const WEB_DIST_DIR = path.join(PROJECT_ROOT, "dist")
export const DATA_DIR = path.join(PROJECT_ROOT, "data")
/** 本机模型目录（whisper 等）：不入库，由脚本下载后由应用静态提供。 */
export const MODELS_DIR = path.join(DATA_DIR, "models")
/**
 * 两个库文件，按「删掉会不会丢内容」分开：
 * - 设置库：配置与历史记录，不可删除，体积小；
 * - 缓存库：扫描结果、流量采样、任务与调用记录，删掉后应用自动重建。
 * 各自可用环境变量覆盖（测试指向临时文件）。
 */
export const SETTINGS_DATABASE_FILE = path.resolve(
  process.env.HOSTDECK_SETTINGS_DB_FILE ??
    path.join(DATA_DIR, "settings.sqlite3")
)
export const CACHE_DATABASE_FILE = path.resolve(
  process.env.HOSTDECK_CACHE_DB_FILE ?? path.join(DATA_DIR, "cache.sqlite3")
)
export const PI_AGENT_DIR = path.resolve(
  process.env.PI_CODING_AGENT_DIR ??
    path.join(process.env.HOME ?? "", ".pi", "agent")
)

/**
 * 应用配置的唯一来源：项目根的 .env。启动时加载一次，覆盖 dev、生产与脚本。
 * 已存在的进程环境变量优先于文件，便于临时覆盖。
 */
const ENV_FILE = path.join(PROJECT_ROOT, ".env")
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

/**
 * LogDuck 集中日志与心跳服务地址。
 * 唯一来源是 .env / 环境变量；留空时全链路跳过上报，不在业务代码里硬编码地址。
 */
export const LOGDUCK_URL = (process.env.LOGDUCK_URL ?? "")
  .trim()
  .replace(/\/+$/, "")

/** LogDuck 分片队列目录：只在服务端主进程写，随 HOSTDECK_ROOT 走（测试指向临时目录）。 */
export const LOGDUCK_QUEUE_DIR = path.resolve(
  process.env.HOSTDECK_LOGDUCK_QUEUE_DIR ?? path.join(DATA_DIR, "logduck-queue")
)

/**
 * 应用版本：`package.json` 版本 + git short sha，构建期由 Vite define 注入。
 * 未经 Vite（如 tsx 直接跑脚本、单测）时退回带 dev 后缀的版本，避免伪造 sha。
 */
declare const __HOSTDECK_VERSION__: string | undefined
declare const __HOSTDECK_BUILT_AT__: number | undefined
export const APP_VERSION =
  typeof __HOSTDECK_VERSION__ !== "undefined" && __HOSTDECK_VERSION__
    ? __HOSTDECK_VERSION__
    : `${pkg.version}+dev`
/** 构建期注入的毫秒时间戳；未经 Vite 构建（如直跑 tsx/单测）时为 null。 */
export const APP_BUILT_AT: number | null =
  typeof __HOSTDECK_BUILT_AT__ === "number" &&
  Number.isFinite(__HOSTDECK_BUILT_AT__)
    ? __HOSTDECK_BUILT_AT__
    : null

export const env = {
  get FLCLASH_CONTROLLER_URL() {
    return process.env.FLCLASH_CONTROLLER_URL
  },
  get FLCLASH_SECRET() {
    return process.env.FLCLASH_SECRET
  },
  /** 填 0 关闭从 FlClash config.yaml 自动发现控制接口，只认显式配置。 */
  get FLCLASH_AUTO_DISCOVER() {
    return process.env.FLCLASH_AUTO_DISCOVER
  },
  /** Mihomo 流量分析服务地址；调用方把该环境变量透传为运行时配置的兜底值。 */
  get MIHOMO_TRAFFIC_URL() {
    return process.env.MIHOMO_TRAFFIC_URL
  },
  /** pi-daemon 本地服务地址；留空时使用 127.0.0.1:56435。 */
  get PI_DAEMON_URL() {
    return process.env.PI_DAEMON_URL
  },
  /**
   * 语音识别用的模型 id，对应 Pi 的 models.json 里的模型。
   *
   * 地址与密钥都从那份配置里反查，本应用不另存一份；
   * 留空则用默认的识别模型。
   */
  get ASR_MODEL() {
    return process.env.ASR_MODEL ?? ""
  },
}

/**
 * FlClash 应用数据目录：包含 config.yaml、database.sqlite、profiles/ 与 GEO 数据。
 * 默认取 macOS 常规路径，可用 FLCLASH_DATA_DIR 覆盖（测试指向临时目录）。
 */
export const FLCLASH_DATA_DIR = path.resolve(
  process.env.FLCLASH_DATA_DIR ??
    path.join(
      process.env.HOME ?? "",
      "Library",
      "Application Support",
      "com.follow.clash"
    )
)

/** 本应用导出的可复用规则集 YAML 目录（供本机 FlClash file provider 直接引用）。 */
export const FLCLASH_RULE_SETS_DIR = path.resolve(
  process.env.FLCLASH_RULE_SETS_DIR ??
    path.join(DATA_DIR, "flclash", "rule-sets")
)

/**
 * 文件管理可访问的根目录：默认整个文件系统，可用 FILE_ROOT 收窄到某个子目录。
 * 所有文件接口的入参路径都必须落在它之下。
 */
export const FILE_ROOT = path.resolve(process.env.FILE_ROOT ?? "/")

/**
 * Caddy 的配置、程序与访问入口：默认取用户主目录下的常规安装位置，
 * 都允许用同名环境变量覆盖，便于换机器或测试指向临时文件。
 */
export const CADDY_CONFIG_FILE = path.resolve(
  process.env.CADDY_CONFIG_FILE ??
    path.join(process.env.HOME ?? "", ".config", "caddy", "Caddyfile")
)
export const CADDY_BINARY = path.resolve(
  process.env.CADDY_BINARY ?? path.join(process.env.HOME ?? "", "bin", "caddy")
)
export const CADDY_ADMIN_URL =
  process.env.CADDY_ADMIN_URL ?? "http://127.0.0.1:2019"
/** launchd 标签是本机固定事实，不提供覆盖。 */
export const CADDY_LAUNCHD_LABEL = "com.freewind.caddy"
/** freewind-pi-harness 的 pi-daemon launchd 标签。 */
export const PI_DAEMON_LAUNCHD_LABEL = "com.freewind.pi-harness.daemon"

/** Caddy 配置备份目录：应用前先留一份原文，失败时能还原。 */
export const CADDY_BACKUP_DIR = path.join(DATA_DIR, "caddy-backups")

/**
 * 应用库的备份目录：默认放项目 data 下，可用 HOSTDECK_BACKUP_DIR 覆盖
 * （测试指向临时目录）。备份文件与清单都只在这里，不写回被备份的库。
 */
export const DATABASE_BACKUP_DIR = path.resolve(
  process.env.HOSTDECK_BACKUP_DIR ?? path.join(DATA_DIR, "database-backups")
)

/**
 * 备份维护状态目录：恢复计划、进行中标记等维护信息，与备份文件分开存放，
 * 避免维护状态混进可下载的备份产物里。
 */
export const DATABASE_BACKUP_STATE_DIR = path.resolve(
  process.env.HOSTDECK_BACKUP_STATE_DIR ??
    path.join(DATA_DIR, "database-backup-state")
)

/** 端口分档：与 package.json 的 `ports` 字段同名一一对应。 */
export type PortMode = "dev" | "prod"

/**
 * 端口唯一真源是 package.json 的 ports[mode]；APP_PORT 仅作临时启动覆盖。
 * 两者都缺失或非法时直接抛错，不留隐式默认值：静默退化到别的端口会让
 * 前端连不上已配置的地址，也让 dev 与生产互相顶掉。
 */
export const resolveConfiguredPorts = (): { dev: number; prod: number } => {
  const dev = Number(pkg.ports?.dev)
  const prod = Number(pkg.ports?.prod)
  if (!Number.isInteger(dev) || dev <= 0) {
    throw new Error("[hostdeck] package.json 缺少合法的 ports.dev")
  }
  if (!Number.isInteger(prod) || prod <= 0) {
    throw new Error("[hostdeck] package.json 缺少合法的 ports.prod")
  }
  return { dev, prod }
}

export const resolveServerPort = (mode: PortMode = "prod"): number => {
  const envRaw = process.env.APP_PORT
  if (envRaw !== undefined) {
    const envPort = Number(envRaw)
    if (!Number.isInteger(envPort) || envPort < 0) {
      throw new Error(`[hostdeck] APP_PORT 非法：${envRaw}`)
    }
    return envPort
  }
  const port = Number(pkg.ports?.[mode])
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`[hostdeck] package.json 缺少合法的 ports.${mode}`)
  }
  return port
}

export const IS_PRODUCTION = process.env.NODE_ENV === "production"

const TASK_WORKER_SOURCE = path.join(PROJECT_ROOT, "src/server/task-worker.ts")
const TASK_WORKER_DIST = path.join(
  PROJECT_ROOT,
  "dist-ssr/server/task-worker.js"
)
const DATABASE_QUERY_WORKER_SOURCE = path.join(
  PROJECT_ROOT,
  "src/server/database/query-worker.ts"
)
const DATABASE_QUERY_WORKER_DIST = path.join(
  PROJECT_ROOT,
  "dist-ssr/server/query-worker.js"
)
const MUTATION_WORKER_SOURCE = path.join(
  PROJECT_ROOT,
  "src/server/database/mutation-worker.ts"
)
const MUTATION_WORKER_DIST = path.join(
  PROJECT_ROOT,
  "dist-ssr/server/mutation-worker.js"
)
const BACKUP_VALIDATION_WORKER_SOURCE = path.join(
  PROJECT_ROOT,
  "src/server/database/backups/validation-worker.ts"
)
const BACKUP_VALIDATION_WORKER_DIST = path.join(
  PROJECT_ROOT,
  "dist-ssr/server/validation-worker.js"
)

const bundleWorkerCommand = (
  role: string
): {
  command: string
  args: string[]
  cwd: string
} => ({
  command: process.execPath,
  args: [path.resolve(process.argv[1] ?? "hostdeck.mjs"), "--worker", role],
  cwd: PROJECT_ROOT,
})

/**
 * 后台任务子进程的启动方式。
 *
 * - 开发：直接用已安装的 tsx 运行源码，不需要先构建。
 * - 生产：运行构建产物，不依赖 tsx。
 *
 * 判断依据是显式的 NODE_ENV，而不是「产物是否存在」：本地残留的旧产物不能
 * 被开发服务当成现役代码使用。
 */
export const taskWorkerCommand = (): {
  command: string
  args: string[]
  cwd: string
} =>
  IS_ROUTER_BUNDLE
    ? bundleWorkerCommand("task")
    : IS_PRODUCTION
      ? {
          command: process.execPath,
          args: [TASK_WORKER_DIST],
          cwd: PROJECT_ROOT,
        }
      : {
          command: process.execPath,
          args: ["--import", "tsx", TASK_WORKER_SOURCE],
          cwd: PROJECT_ROOT,
        }

/**
 * 数据库查询子进程的启动方式，与任务子进程同一套判断：
 * 开发直接跑源码（不依赖构建产物），生产跑 dist-ssr 里的产物。
 */
export const databaseQueryWorkerCommand = (): {
  command: string
  args: string[]
  cwd: string
} =>
  IS_ROUTER_BUNDLE
    ? bundleWorkerCommand("query")
    : IS_PRODUCTION
      ? {
          command: process.execPath,
          args: [DATABASE_QUERY_WORKER_DIST],
          cwd: PROJECT_ROOT,
        }
      : {
          command: process.execPath,
          args: ["--import", "tsx", DATABASE_QUERY_WORKER_SOURCE],
          cwd: PROJECT_ROOT,
        }

/**
 * 数据库写子进程的启动方式，与查询子进程同一套判断：
 * 开发直接跑源码（不依赖构建产物），生产跑 dist-ssr 里的产物。
 */
export const mutationWorkerCommand = (): {
  command: string
  args: string[]
  cwd: string
} =>
  IS_ROUTER_BUNDLE
    ? bundleWorkerCommand("mutation")
    : IS_PRODUCTION
      ? {
          command: process.execPath,
          args: [MUTATION_WORKER_DIST],
          cwd: PROJECT_ROOT,
        }
      : {
          command: process.execPath,
          args: ["--import", "tsx", MUTATION_WORKER_SOURCE],
          cwd: PROJECT_ROOT,
        }

/**
 * 备份校验子进程的启动方式，与查询、写子进程同一套判断：
 * 开发直接跑源码（不依赖构建产物），生产跑 dist-ssr 里的产物。
 */
export const databaseBackupValidationWorkerCommand = (): {
  command: string
  args: string[]
  cwd: string
} =>
  IS_ROUTER_BUNDLE
    ? bundleWorkerCommand("validation")
    : IS_PRODUCTION
      ? {
          command: process.execPath,
          args: [BACKUP_VALIDATION_WORKER_DIST],
          cwd: PROJECT_ROOT,
        }
      : {
          command: process.execPath,
          args: ["--import", "tsx", BACKUP_VALIDATION_WORKER_SOURCE],
          cwd: PROJECT_ROOT,
        }
