/**
 * FRP 模块前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 零外部依赖：与 src/shared/frp-format.ts 及 src/web/features/frp/ 校验/筛选语义严格对齐。
 */

import { FRP_LIMITS, FRP_STORAGE_BOUNDARY, type UnixSeconds } from "./storage"

export type FrpProxyType = "tcp" | "udp" | "http" | "https"

export const FRP_PROXY_TYPES: readonly FrpProxyType[] = [
  "tcp",
  "udp",
  "http",
  "https",
] as const

export type FrpTypeFilter = "all" | FrpProxyType

export type FrpProxy = {
  readonly name: string
  readonly type: FrpProxyType
  readonly localIP: string
  readonly localPort: number
  readonly remotePort: number
}

export type FrpServerInput = {
  readonly serverAddr: string
  readonly serverPort: number
  readonly authMethod: string
  readonly authToken: string
}

export type FrpRuntimeState = "running" | "stopped"

export type FrpServer = FrpServerInput & {
  readonly configPath: string
  readonly binaryPath: string
  readonly launchdLabel: string
  readonly state: FrpRuntimeState
  readonly pid: number | null
  readonly startedAt: UnixSeconds | null
}

export type FrpConfig = {
  readonly server: FrpServer
  readonly proxies: readonly FrpProxy[]
  readonly savedSignature: string
}

export type FrpConfigInput = {
  readonly server: FrpServerInput
  readonly proxies: readonly FrpProxy[]
}

export type FrpPersistedConfig = {
  readonly server: FrpServerInput
  readonly proxies: readonly FrpProxy[]
}

export type FrpProbeBody = {
  readonly serverAddr: string
  readonly remotePort: number
}

export type FrpProbe = {
  readonly reachable: boolean
  readonly latencyMs: number
  readonly message: string
  readonly checkedAt: UnixSeconds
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

export type FrpApiStatus = 200 | 202 | 400 | 401 | 403 | 404 | 409 | 500

export const FRP_API_ENDPOINTS = {
  getConfig: { method: "GET", path: "/api/frp/config" },
  saveConfig: { method: "PUT", path: "/api/frp/config" },
  probeProxy: { method: "POST", path: "/api/frp/probe" },
} as const

export type FrpProxyFormInput = {
  readonly name: string
  readonly type: FrpProxyType
  readonly localIP: string
  readonly localPort: string
  readonly remotePort: string
}

export type FrpProxyValidationResult =
  | { readonly ok: true; readonly value: FrpProxy }
  | { readonly ok: false; readonly error: string }

export type FrpSummary = {
  readonly total: number
  readonly reachable: number
  readonly unreachable: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const asText = (value: unknown): string =>
  typeof value === "string" ? value : ""

const asInteger = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null

/** 只覆盖会写进配置文件的字段；pid / state 等运行态不参与脏状态比对。 */
export const configSignature = (config: FrpPersistedConfig): string =>
  JSON.stringify({
    serverAddr: config.server.serverAddr,
    serverPort: config.server.serverPort,
    authMethod: config.server.authMethod,
    authToken: config.server.authToken,
    proxies: config.proxies,
  })

/** 启动命令由 plist 解析出的 binaryPath 与 configPath 还原，不编造其它参数。 */
export const launchCommandOf = (server: {
  readonly binaryPath: string
  readonly configPath: string
}): string => `${server.binaryPath} -c ${server.configPath}`

/** 校验端口文本：1–65535 的整数。 */
export const parsePortInput = (text: string): number | null => {
  const trimmed = text.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  if (
    !Number.isInteger(value) ||
    value < FRP_LIMITS.minPort ||
    value > FRP_LIMITS.maxPort
  ) {
    return null
  }
  return value
}

/** 隧道表单同构校验（与 ProxyFormDialog 逐条一致）。 */
export const validateFrpProxyForm = (
  form: FrpProxyFormInput,
  existingNames: readonly string[],
  editingOriginalName: string | null
): FrpProxyValidationResult => {
  const name = form.name.trim()
  if (!name) return { ok: false, error: "隧道名不能为空" }
  if (
    existingNames.some((item) => item === name && item !== editingOriginalName)
  ) {
    return { ok: false, error: `隧道名 ${name} 已存在` }
  }
  const localIP = form.localIP.trim()
  if (!localIP) return { ok: false, error: "本地 IP 不能为空" }
  const localPort = parsePortInput(form.localPort)
  if (localPort === null) {
    return { ok: false, error: "本地端口需为 1–65535 的整数" }
  }
  const remotePort = parsePortInput(form.remotePort)
  if (remotePort === null) {
    return { ok: false, error: "远程端口需为 1–65535 的整数" }
  }
  return {
    ok: true,
    value: {
      name,
      type: form.type,
      localIP,
      localPort,
      remotePort,
    },
  }
}

/** 搜索与类型筛选（与 useFrp.visibleProxies 一致）。 */
export const filterFrpProxies = (
  proxies: readonly FrpProxy[],
  search: string,
  typeFilter: FrpTypeFilter
): readonly FrpProxy[] => {
  const keyword = search.trim().toLowerCase()
  return proxies.filter((proxy) => {
    if (typeFilter !== "all" && proxy.type !== typeFilter) return false
    if (!keyword) return true
    return (
      proxy.name.toLowerCase().includes(keyword) ||
      String(proxy.remotePort).includes(keyword) ||
      String(proxy.localPort).includes(keyword) ||
      `${proxy.localIP}:${proxy.localPort}`.toLowerCase().includes(keyword)
    )
  })
}

/** 汇总隧道总数与已探测的可达/不可达计数。 */
export const summarizeFrpProxies = (
  proxies: readonly FrpProxy[],
  probes: Readonly<Record<string, FrpProbe>>
): FrpSummary => ({
  total: proxies.length,
  reachable: proxies.filter((proxy) => probes[proxy.name]?.reachable === true)
    .length,
  unreachable: proxies.filter(
    (proxy) => probes[proxy.name]?.reachable === false
  ).length,
})

const toProxy = (value: unknown, index: number): FrpProxy => {
  const label = `第 ${index + 1} 条 [[proxies]]`
  if (!isRecord(value)) throw new Error(`${label} 不是 TOML 表`)
  const name = asText(value.name)
  if (!name) throw new Error(`${label} 缺少 name`)
  const type = asText(value.type) as FrpProxyType
  if (!FRP_PROXY_TYPES.includes(type)) {
    throw new Error(
      `${label}（${name}）的 type 不是 ${FRP_PROXY_TYPES.join(" / ")}`
    )
  }
  const localPort = asInteger(value.localPort)
  const remotePort = asInteger(value.remotePort)
  if (localPort === null || remotePort === null) {
    throw new Error(`${label}（${name}）的 localPort / remotePort 必须是整数`)
  }
  return {
    name,
    type,
    localIP: asText(value.localIP) || FRP_STORAGE_BOUNDARY.defaultLocalIP,
    localPort,
    remotePort,
  }
}

/**
 * 校验并提取已解析 TOML 文档中的 frpc 建模字段。
 * 读不懂的段落直接报错，不静默跳过：跳过会在下一次保存时把它从文件里删掉。
 */
export const parseFrpcDocument = (document: unknown): FrpConfigInput => {
  if (!isRecord(document)) throw new Error("frpc 配置不是 TOML 表")
  const serverAddr = asText(document.serverAddr)
  if (!serverAddr) throw new Error("frpc 配置缺少 serverAddr")
  const serverPort = asInteger(document.serverPort)
  if (serverPort === null) throw new Error("frpc 配置缺少 serverPort")
  const auth = isRecord(document.auth) ? document.auth : {}

  return {
    server: {
      serverAddr,
      serverPort,
      authMethod: asText(auth.method) || FRP_STORAGE_BOUNDARY.defaultAuthMethod,
      authToken: asText(auth.token),
    },
    proxies: (Array.isArray(document.proxies) ? document.proxies : []).map(
      toProxy
    ),
  }
}

/**
 * 合并底稿并生成待写入的文档对象：
 * - 不传 base：只输出建模字段（用于页面预览）
 * - 传入 base：保留未建模的根级键、auth 键与按 name 匹配的 proxy 扩展键
 */
export const mergeFrpcDocument = (
  input: FrpConfigInput,
  base?: Record<string, unknown>
): Record<string, unknown> => {
  const modeled = {
    serverAddr: input.server.serverAddr,
    serverPort: input.server.serverPort,
    auth: {
      method: input.server.authMethod,
      token: input.server.authToken,
    },
    proxies: input.proxies.map((proxy) => ({ ...proxy })),
  }
  if (!base) return modeled

  const previous = (Array.isArray(base.proxies) ? base.proxies : []).filter(
    isRecord
  )
  return {
    ...base,
    ...modeled,
    auth: {
      ...(isRecord(base.auth) ? base.auth : {}),
      ...modeled.auth,
    },
    proxies: modeled.proxies.map((proxy) => ({
      ...(previous.find((item) => item.name === proxy.name) ?? {}),
      ...proxy,
    })),
  }
}

const formatTomlPrimitive = (value: unknown): string => {
  if (typeof value === "string") return JSON.stringify(value)
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(formatTomlPrimitive).join(", ")}]`
  }
  return JSON.stringify(value)
}

/**
 * 零依赖 frpc TOML 确定性渲染（用于跨语言契约验证与文档预览）。
 */
export const serializeFrpcToml = (
  input: FrpConfigInput,
  base?: Record<string, unknown>
): string => {
  const doc = mergeFrpcDocument(input, base)
  const lines: string[] = []

  const rootScalars = Object.entries(doc).filter(
    ([key, value]) =>
      key !== "auth" &&
      key !== "proxies" &&
      (!isRecord(value) || Array.isArray(value))
  )
  for (const [key, value] of rootScalars) {
    lines.push(`${key} = ${formatTomlPrimitive(value)}`)
  }

  const rootTables = Object.entries(doc).filter(
    ([key, value]) => key !== "auth" && key !== "proxies" && isRecord(value)
  )

  const auth = isRecord(doc.auth) ? doc.auth : {}
  lines.push("")
  lines.push("[auth]")
  for (const [key, value] of Object.entries(auth)) {
    lines.push(`${key} = ${formatTomlPrimitive(value)}`)
  }

  for (const [tableName, tableValue] of rootTables) {
    if (!isRecord(tableValue)) continue
    lines.push("")
    lines.push(`[${tableName}]`)
    for (const [key, value] of Object.entries(tableValue)) {
      lines.push(`${key} = ${formatTomlPrimitive(value)}`)
    }
  }

  const proxies = Array.isArray(doc.proxies) ? doc.proxies : []
  for (const proxy of proxies) {
    if (!isRecord(proxy)) continue
    lines.push("")
    lines.push("[[proxies]]")
    for (const [key, value] of Object.entries(proxy)) {
      lines.push(`${key} = ${formatTomlPrimitive(value)}`)
    }
  }

  return `${lines.join("\n")}\n`
}

/** 校验客户端生成的 x-task-request-id 是否符合契约正则。 */
export const isValidTaskRequestId = (value: string): boolean =>
  value.length >= FRP_LIMITS.requestIdMinLength &&
  value.length <= FRP_LIMITS.requestIdMaxLength &&
  /^[A-Za-z0-9_-]+$/.test(value)
