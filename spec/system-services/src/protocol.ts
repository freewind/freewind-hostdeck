/**
 * 系统服务模块前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 零外部依赖：严格对齐
 * - `src/shared/api-contract/schemas/system-services.ts`
 * - `src/shared/api-contract/routes/system-services.ts`
 * - `src/server/system-services/service.ts` & `plist.ts`
 * - `src/web/features/system-services/service-presentation.ts` & `actions.ts`
 */

import {
  SYSTEM_SERVICES_LIMITS,
  SYSTEM_SERVICES_STORAGE_BOUNDARY,
  type UnixMillis,
  type UnixSeconds,
} from "./storage"

export type ServiceDomain = "user" | "global" | "system"

export type ServiceState = "running" | "stopped" | "failed" | "disabled"

export type ServiceLogStream = "stderr" | "stdout"

export type ServiceAction =
  | "start"
  | "stop"
  | "restart"
  | "load"
  | "unload"
  | "disable"
  | "enable"

export type ServiceActionName = ServiceAction | "reveal"

export const CONFIRM_REQUIRED_ACTIONS: readonly ServiceAction[] = [
  "stop",
  "restart",
  "unload",
  "disable",
] as const

export type SystemService = {
  readonly label: string
  readonly domain: ServiceDomain
  readonly filePath: string
  readonly exists: boolean
  readonly loaded: boolean
  readonly disabled: boolean
  readonly state: ServiceState
  readonly pid: number | null
  readonly lastExitCode: number | null
  readonly startedAt: UnixMillis | null
  readonly program: string
  readonly args: readonly string[]
  readonly runAtLoad: boolean
  readonly keepAlive: boolean
  readonly startInterval: number | null
  readonly workingDirectory: string | null
  readonly stdoutPath: string | null
  readonly stderrPath: string | null
  readonly environment: Readonly<Record<string, string>>
  readonly processType: string | null
  readonly throttleInterval: number | null
  readonly requiresRoot: boolean
  readonly listeningPorts: readonly number[]
  readonly plist: string
}

export type SkippedPlist = {
  readonly path: string
  readonly reason: string
}

export type ServicesResponse = {
  readonly services: readonly SystemService[]
  readonly skipped: readonly SkippedPlist[]
}

export type ServiceTarget = {
  readonly label: string
  readonly domain: ServiceDomain
  readonly fileName?: string
}

export type ServiceEnabledBody = ServiceTarget & {
  readonly disabled: boolean
}

export type ServiceLogsQuery = ServiceTarget & {
  readonly stream: ServiceLogStream
  readonly lines: number
}

export type ServiceLogsResponse = {
  readonly label: string
  readonly domain: ServiceDomain
  readonly stream: ServiceLogStream
  readonly path: string | null
  readonly exists: boolean
  readonly size: number
  readonly modified: UnixSeconds | null
  readonly truncated: boolean
  readonly content: string
}

export type ActionResponse = {
  readonly message: string
}

export type TaskAccepted = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: number
}

export type ExecutionStatus = "not_started" | "failed" | "unknown"

export type ApiError = {
  readonly message: string
  readonly executionStatus?: ExecutionStatus
}

export type SystemServicesApiStatus =
  | 200
  | 202
  | 400
  | 401
  | 403
  | 404
  | 409
  | 500

export const SYSTEM_SERVICES_ENDPOINTS = {
  listSystemServices: { method: "GET", path: "/api/system-services/services" },
  getSystemServiceLogs: { method: "GET", path: "/api/system-services/logs" },
  startSystemService: { method: "PUT", path: "/api/system-services/run" },
  stopSystemService: { method: "DELETE", path: "/api/system-services/run" },
  restartSystemService: {
    method: "POST",
    path: "/api/system-services/restart",
  },
  loadSystemService: { method: "PUT", path: "/api/system-services/loaded" },
  uninstallSystemService: {
    method: "DELETE",
    path: "/api/system-services/service",
  },
  setSystemServiceEnabled: {
    method: "PATCH",
    path: "/api/system-services/service",
  },
  revealSystemService: { method: "POST", path: "/api/system-services/reveal" },
} as const

export type StateFilter = "all" | ServiceState
export type ScopeFilter = "all" | "mine" | "writable" | "system"
export type ServiceSortBy = "smart" | "name" | "state"
export type InspectorTab = "overview" | "logs" | "plist"

export type ServiceStats = {
  readonly total: number
  readonly running: number
  readonly stopped: number
  readonly failed: number
  readonly disabled: number
  readonly mine: number
  readonly writable: number
  readonly system: number
}

export type PlistFields = {
  readonly label: string | null
  readonly program: string
  readonly args: readonly string[]
  readonly runAtLoad: boolean
  readonly keepAlive: boolean
  readonly startInterval: number | null
  readonly workingDirectory: string | null
  readonly stdoutPath: string | null
  readonly stderrPath: string | null
  readonly environment: Readonly<Record<string, string>>
  readonly processType: string | null
  readonly throttleInterval: number | null
}

/** 校验客户端传入的 service label 字符白名单。 */
export const isValidServiceLabel = (label: string): boolean =>
  label.length >= SYSTEM_SERVICES_LIMITS.labelMinLength &&
  label.length <= SYSTEM_SERVICES_LIMITS.labelMaxLength &&
  /^[A-Za-z0-9._-]+$/.test(label)

/** 校验 plist 文件名仅为单个 `.plist` 文件名，阻止路径穿越与隐藏文件。 */
export const isValidPlistFileName = (fileName: string): boolean =>
  fileName.length >= SYSTEM_SERVICES_LIMITS.fileNameMinLength &&
  fileName.length <= SYSTEM_SERVICES_LIMITS.fileNameMaxLength &&
  fileName.endsWith(".plist") &&
  !fileName.startsWith(".") &&
  !fileName.includes("/") &&
  !fileName.includes("\\") &&
  !fileName.includes("\0")

/** 校验客户端生成的 x-task-request-id。 */
export const isValidTaskRequestId = (value: string): boolean =>
  value.length >= SYSTEM_SERVICES_LIMITS.requestIdMinLength &&
  value.length <= SYSTEM_SERVICES_LIMITS.requestIdMaxLength &&
  /^[A-Za-z0-9_-]+$/.test(value)

/** 夹紧日志查询行数到契约区间 [10, 1000]。 */
export const clampLogLines = (lines?: number): number => {
  if (lines === undefined || !Number.isFinite(lines)) {
    return SYSTEM_SERVICES_STORAGE_BOUNDARY.logLinesContractDefault
  }
  const int = Math.trunc(lines)
  if (int < SYSTEM_SERVICES_STORAGE_BOUNDARY.logLinesMin) {
    return SYSTEM_SERVICES_STORAGE_BOUNDARY.logLinesMin
  }
  if (int > SYSTEM_SERVICES_STORAGE_BOUNDARY.logLinesMax) {
    return SYSTEM_SERVICES_STORAGE_BOUNDARY.logLinesMax
  }
  return int
}

/** 提取 plist 文件名（basename）。 */
export const plistFileName = (filePath: string): string => {
  const parts = filePath.split("/")
  return parts[parts.length - 1] ?? filePath
}

/** 同域同 Label 分组键。 */
export const serviceLabelKey = (domain: ServiceDomain, label: string): string =>
  `${domain}:${label}`

/** 统计每个 domain:label 对应的 plist 数量（检测重复 Label）。 */
export const computeDuplicateLabelCounts = (
  services: readonly Pick<SystemService, "domain" | "label">[]
): Readonly<Record<string, number>> => {
  const counts: Record<string, number> = {}
  for (const service of services) {
    const key = serviceLabelKey(service.domain, service.label)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}

/** 从反向域名 label 提取易扫视短名。 */
export const shortServiceName = (label: string): string => {
  const parts = label.split(".")
  if (parts.length <= 1) return label
  const head = (parts[0] ?? "").toLowerCase()
  if (
    ["com", "org", "net", "io", "ai", "dev", "app", "me", "cn"].includes(head)
  ) {
    if (parts.length === 2) return parts[1] ?? label
    const second = (parts[1] ?? "").toLowerCase()
    if (second === "freewind") return parts.slice(2).join(".")
    return parts.slice(2).join(".") || parts.slice(1).join(".")
  }
  return label
}

/** 识别用户自己维护的服务（与 service-presentation.ts 规则一致）。 */
export const isPersonalService = (service: SystemService): boolean => {
  if (service.requiresRoot) return false
  const haystack = [
    service.label,
    service.program,
    service.workingDirectory ?? "",
    ...service.args,
  ]
    .join(" ")
    .toLowerCase()
  return (
    haystack.includes("freewind") ||
    haystack.includes("/workspace/") ||
    haystack.includes("/bin/caddy") ||
    haystack.includes("/bin/frpc") ||
    haystack.includes("/.local/") ||
    haystack.includes("/paseo")
  )
}

/** 提炼直观的执行命令摘要。 */
export const commandSummary = (service: SystemService): string => {
  const tokens =
    service.args.length > 0
      ? service.args
      : service.program
        ? [service.program]
        : []
  if (tokens.length === 0) return "—"
  const first = tokens[0] ?? ""
  const base = first.split("/").pop() || first
  if (tokens.length === 1) return base
  const rest = tokens
    .slice(1)
    .map((part) => {
      if (part.startsWith("/") && part.length > 36) {
        const segs = part.split("/").filter(Boolean)
        return segs.length >= 2 ? `…/${segs.slice(-2).join("/")}` : part
      }
      return part
    })
    .join(" ")
  return `${base} ${rest}`
}

/** 完整启动命令行文本。 */
export const fullCommandLine = (service: SystemService): string => {
  const parts =
    service.args.length > 0
      ? service.args
      : service.program
        ? [service.program]
        : []
  if (parts.length === 0) return "—"
  return parts
    .map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
    .join(" ")
}

export const formatIntervalHuman = (seconds: number): string => {
  if (seconds % 3600 === 0) return `每 ${seconds / 3600} 小时`
  if (seconds % 60 === 0) return `每 ${seconds / 60} 分钟`
  return `每 ${seconds} 秒`
}

export const policyBadges = (service: SystemService): readonly string[] => {
  const tags: string[] = []
  if (service.runAtLoad) tags.push("开机自启")
  if (service.keepAlive) tags.push("崩溃保活")
  if (service.startInterval !== null) {
    tags.push(formatIntervalHuman(service.startInterval))
  }
  if (tags.length === 0) tags.push("手动触发")
  return tags
}

export const domainShortLabel = (domain: ServiceDomain): string => {
  switch (domain) {
    case "user":
      return "用户"
    case "global":
      return "全局"
    case "system":
      return "系统"
  }
}

export const hasAnyLogFile = (service: SystemService): boolean =>
  Boolean(service.stderrPath || service.stdoutPath)

export const isConfirmRequired = (action: ServiceAction): boolean =>
  CONFIRM_REQUIRED_ACTIONS.includes(action)

const STATE_ORDER: Readonly<Record<ServiceState, number>> = {
  failed: 0,
  running: 1,
  stopped: 2,
  disabled: 3,
}

const smartRank = (service: SystemService): number => {
  if (service.state === "failed") return 0
  const mine = isPersonalService(service)
  if (mine && service.state === "running") return 1
  if (mine) return 2
  if (!service.requiresRoot && service.state === "running") return 3
  if (!service.requiresRoot) return 4
  if (service.state === "running") return 5
  return 6
}

const tieBreakByFilePath = (
  left: SystemService,
  right: SystemService
): number => {
  const leftCanonical = plistFileName(left.filePath) === `${left.label}.plist`
  const rightCanonical =
    plistFileName(right.filePath) === `${right.label}.plist`
  if (leftCanonical !== rightCanonical) return leftCanonical ? -1 : 1
  return left.filePath.localeCompare(right.filePath)
}

export const compareServices = (
  left: SystemService,
  right: SystemService,
  sortBy: ServiceSortBy
): number => {
  if (sortBy === "name") {
    const diff = shortServiceName(left.label).localeCompare(
      shortServiceName(right.label)
    )
    return diff !== 0 ? diff : tieBreakByFilePath(left, right)
  }
  if (sortBy === "state") {
    const diff = STATE_ORDER[left.state] - STATE_ORDER[right.state]
    if (diff !== 0) return diff
    const labelDiff = left.label.localeCompare(right.label)
    return labelDiff !== 0 ? labelDiff : tieBreakByFilePath(left, right)
  }
  const rankDiff = smartRank(left) - smartRank(right)
  if (rankDiff !== 0) return rankDiff
  const labelDiff = left.label.localeCompare(right.label)
  return labelDiff !== 0 ? labelDiff : tieBreakByFilePath(left, right)
}

export const filterAndSortServices = (
  services: readonly SystemService[],
  options: {
    readonly keyword: string
    readonly stateFilter: StateFilter
    readonly scopeFilter: ScopeFilter
    readonly sortBy: ServiceSortBy
  }
): readonly SystemService[] => {
  const needle = options.keyword.trim().toLowerCase()
  const matched = services.filter((service) => {
    if (
      options.stateFilter !== "all" &&
      service.state !== options.stateFilter
    ) {
      return false
    }
    if (options.scopeFilter === "mine" && !isPersonalService(service)) {
      return false
    }
    if (options.scopeFilter === "writable" && service.requiresRoot) {
      return false
    }
    if (options.scopeFilter === "system" && !service.requiresRoot) {
      return false
    }
    if (needle.length === 0) return true
    const portsText = service.listeningPorts.join(" ")
    return (
      service.label.toLowerCase().includes(needle) ||
      shortServiceName(service.label).toLowerCase().includes(needle) ||
      service.program.toLowerCase().includes(needle) ||
      service.args.join(" ").toLowerCase().includes(needle) ||
      service.filePath.toLowerCase().includes(needle) ||
      portsText.includes(needle)
    )
  })
  return [...matched].sort((left, right) =>
    compareServices(left, right, options.sortBy)
  )
}

export const computeServiceStats = (
  services: readonly SystemService[]
): ServiceStats => ({
  total: services.length,
  running: services.filter((item) => item.state === "running").length,
  stopped: services.filter((item) => item.state === "stopped").length,
  failed: services.filter((item) => item.state === "failed").length,
  disabled: services.filter((item) => item.state === "disabled").length,
  mine: services.filter((item) => isPersonalService(item)).length,
  writable: services.filter((item) => !item.requiresRoot).length,
  system: services.filter((item) => item.requiresRoot).length,
})

/** 日志关键字行过滤（不区分大小写）。 */
export const filterLogLines = (content: string, filter: string): string => {
  const keyword = filter.trim().toLowerCase()
  if (keyword === "") return content
  return content
    .split("\n")
    .filter((line) => line.toLowerCase().includes(keyword))
    .join("\n")
}

/** 推导服务运行态（与 server/system-services/service.ts stateOf 一致）。 */
export const computeServiceState = (input: {
  readonly loaded: boolean
  readonly running: boolean
  readonly disabled: boolean
  readonly lastExitCode: number | null
}): ServiceState => {
  if (input.disabled) return "disabled"
  if (input.running) return "running"
  if (input.loaded && input.lastExitCode !== null && input.lastExitCode !== 0) {
    return "failed"
  }
  return "stopped"
}

/** 解析 macOS `ps -o etime=` 的时长文本（[[dd-]hh:]mm:ss）为秒数。 */
export const parsePsEtimeSeconds = (raw: string): number | null => {
  const text = raw.trim()
  if (!text) return null
  const daySplit = text.split("-")
  let days = 0
  let clock = text
  if (daySplit.length === 2) {
    days = Number(daySplit[0])
    clock = daySplit[1] ?? ""
    if (!Number.isInteger(days) || days < 0) return null
  } else if (daySplit.length > 2) {
    return null
  }
  const parts = clock.split(":").map((part) => Number(part))
  if (
    (parts.length !== 2 && parts.length !== 3) ||
    parts.some((n) => !Number.isInteger(n) || n < 0)
  ) {
    return null
  }
  const [hours, minutes, seconds] =
    parts.length === 3 ? parts : [0, parts[0] ?? 0, parts[1] ?? 0]
  return (
    ((days * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0)
  )
}

/** 解析 `lsof -nP -iTCP -sTCP:LISTEN -Fpn` 输出，映射 pid -> 去重升序监听端口列表。 */
export const parseListeningPortsByPid = (
  output: string
): Readonly<Record<string, readonly number[]>> => {
  const buckets: Record<string, number[]> = {}
  let currentPid: number | null = null
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) {
      const pid = Number(line.slice(1).trim())
      currentPid = Number.isInteger(pid) && pid > 0 ? pid : null
      continue
    }
    if (line.startsWith("n") && currentPid !== null) {
      const address = line.slice(1).trim()
      const lastColon = address.lastIndexOf(":")
      if (lastColon === -1) continue
      const port = Number(address.slice(lastColon + 1))
      if (!Number.isInteger(port) || port <= 0 || port > 65535) continue
      const key = String(currentPid)
      const list = buckets[key] ?? []
      if (!list.includes(port)) {
        list.push(port)
      }
      buckets[key] = list
    }
  }
  const result: Record<string, readonly number[]> = {}
  for (const [key, ports] of Object.entries(buckets)) {
    result[key] = [...ports].sort((a, b) => a - b)
  }
  return result
}

/** 提取已解析 plist JSON 字典为界面字段（与 server/system-services/plist.ts 一致）。 */
export const toPlistFields = (json: unknown): PlistFields => {
  const record =
    typeof json === "object" && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {}
  const argumentList = Array.isArray(record.ProgramArguments)
    ? record.ProgramArguments.filter(
        (item): item is string => typeof item === "string"
      )
    : []
  const program =
    argumentList.length > 0
      ? (argumentList[0] ?? "")
      : typeof record.Program === "string"
        ? record.Program
        : ""
  const args = argumentList.length > 0 ? argumentList.slice(1) : []
  const environment: Record<string, string> = {}
  if (
    typeof record.EnvironmentVariables === "object" &&
    record.EnvironmentVariables !== null &&
    !Array.isArray(record.EnvironmentVariables)
  ) {
    for (const [key, value] of Object.entries(
      record.EnvironmentVariables as Record<string, unknown>
    )) {
      if (typeof value === "string") environment[key] = value
    }
  }
  return {
    label: typeof record.Label === "string" ? record.Label : null,
    program,
    args,
    runAtLoad: record.RunAtLoad === true,
    keepAlive: record.KeepAlive !== undefined && record.KeepAlive !== false,
    startInterval:
      typeof record.StartInterval === "number" ? record.StartInterval : null,
    workingDirectory:
      typeof record.WorkingDirectory === "string"
        ? record.WorkingDirectory
        : null,
    stdoutPath:
      typeof record.StandardOutPath === "string"
        ? record.StandardOutPath
        : null,
    stderrPath:
      typeof record.StandardErrorPath === "string"
        ? record.StandardErrorPath
        : null,
    environment,
    processType:
      typeof record.ProcessType === "string" ? record.ProcessType : null,
    throttleInterval:
      typeof record.ThrottleInterval === "number"
        ? record.ThrottleInterval
        : null,
  }
}
