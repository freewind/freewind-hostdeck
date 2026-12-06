/**
 * MCP Servers 模块前后端契约 DTO 与同构纯校验/归一化/表单规则（SSOT）。
 *
 * 事实依据：
 * - `src/shared/api-contract/schemas/mcp-servers.ts`
 * - `src/shared/api-contract/routes/mcp-servers.ts`
 * - `src/server/mcp-servers/service.ts`
 * - `src/server/mcp-servers/normalize.ts`
 * - `src/web/features/mcp-servers/useMcpSelection.ts`
 * - `src/web/features/mcp-servers/form.ts`
 * - `src/web/features/mcp-servers/ServerFormDialog.tsx`
 * - `src/web/features/mcp-servers/ResourcesPanel.tsx`
 * - `src/web/features/mcp-servers/format.ts`
 */

import { MCP_LIMITS } from "./storage"

export type McpTransport = "stdio" | "http"

export type McpConnectionState =
  | "connected"
  | "connecting"
  | "disconnected"
  | "failed"

export type McpKeyValue = {
  readonly key: string
  readonly value: string
}

export type McpServerConfig = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly transport: McpTransport
  readonly command: string
  readonly args: readonly string[]
  readonly cwd: string | null
  readonly env: readonly McpKeyValue[]
  readonly url: string
  readonly headers: readonly McpKeyValue[]
  readonly enabled: boolean
  readonly tags: readonly string[]
  readonly timeoutSeconds: number | null
  readonly createdAt: number
  readonly updatedAt: number
}

export type McpServerInput = {
  readonly name: string
  readonly description: string
  readonly transport: McpTransport
  readonly command: string
  readonly args: readonly string[]
  readonly cwd: string | null
  readonly env: readonly McpKeyValue[]
  readonly url: string
  readonly headers: readonly McpKeyValue[]
  readonly enabled: boolean
  readonly tags: readonly string[]
  readonly timeoutSeconds: number | null
}

export type McpServerInfo = {
  readonly name: string
  readonly version: string
  readonly protocolVersion: string
}

export type McpServerStatus = {
  readonly state: McpConnectionState
  readonly connectedAt: number | null
  readonly lastError: string | null
}

export type McpJsonSchemaType =
  | "string"
  | "integer"
  | "number"
  | "boolean"
  | "array"
  | "object"

export type McpJsonSchemaProperty = {
  readonly type: McpJsonSchemaType
  readonly description?: string
  readonly default?: unknown
  readonly enum?: readonly string[]
  readonly items?: { readonly type: "string" }
  readonly minimum?: number
  readonly maximum?: number
}

export type McpJsonSchema = {
  readonly type: "object"
  readonly properties: Readonly<Record<string, McpJsonSchemaProperty>>
  readonly required: readonly string[]
}

export type McpToolAnnotations = {
  readonly readOnly: boolean
  readonly destructive: boolean
  readonly idempotent: boolean
}

export type McpTool = {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly inputSchema: McpJsonSchema
  readonly annotations: McpToolAnnotations
}

export type McpResource = {
  readonly uri: string
  readonly name: string
  readonly description: string
  readonly mimeType: string
}

export type McpResourceTemplate = {
  readonly uriTemplate: string
  readonly name: string
  readonly description: string
  readonly mimeType: string
  readonly variables: readonly string[]
}

export type McpPromptArgument = {
  readonly name: string
  readonly description: string
  readonly required: boolean
}

export type McpPrompt = {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly arguments: readonly McpPromptArgument[]
}

export type McpCapabilities = {
  readonly tools: readonly McpTool[]
  readonly resources: readonly McpResource[]
  readonly resourceTemplates: readonly McpResourceTemplate[]
  readonly prompts: readonly McpPrompt[]
  readonly fetchedAt: number
}

export type McpServer = {
  readonly config: McpServerConfig
  readonly status: McpServerStatus
  readonly serverInfo: McpServerInfo | null
  readonly capabilities: McpCapabilities | null
}

export type McpContentBlock =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "json"; readonly value: unknown }
  | {
      readonly type: "image"
      readonly mimeType: string
      readonly bytes: number
      readonly previewDataUrl: string
    }
  | {
      readonly type: "resource"
      readonly uri: string
      readonly mimeType: string
      readonly text: string
    }

export type McpCallKind = "tool" | "resource" | "prompt"

export type McpCallStatus =
  | "ok"
  | "tool-error"
  | "protocol-error"
  | "timeout-unknown"

export type McpCallRecord = {
  readonly id: string
  readonly serverId: string
  readonly serverName: string
  readonly kind: McpCallKind
  readonly name: string
  readonly status: McpCallStatus
  readonly startedAt: number
  readonly durationMs: number
  readonly request: unknown
  readonly content: readonly McpContentBlock[]
  readonly error: string | null
}

export type McpTab = "tools" | "resources" | "prompts" | "records"

export const MCP_TABS: readonly McpTab[] = [
  "tools",
  "resources",
  "prompts",
  "records",
]

export const DEFAULT_MCP_TAB: McpTab = "tools"

export const MCP_CONNECTION_LABELS: Readonly<
  Record<McpConnectionState, string>
> = {
  connected: "已连接",
  connecting: "连接中",
  disconnected: "未连接",
  failed: "连接失败",
}

export const resolveMcpSelectionFromSearch = (
  search: Readonly<Record<string, string | undefined>>
): { readonly serverId: string | null; readonly tab: McpTab } => {
  const serverId = search.mcpServer || null
  const tab =
    search.mcpTab && (MCP_TABS as readonly string[]).includes(search.mcpTab)
      ? (search.mcpTab as McpTab)
      : DEFAULT_MCP_TAB
  return { serverId, tab }
}

export const deriveCallDisabledReason = (
  state: McpConnectionState
): string | null =>
  state === "connected"
    ? null
    : `当前${MCP_CONNECTION_LABELS[state]}，不能调用；请先连接服务器。`

/** 服务端入参清洗与跨字段校验（stdio 命令/绝对 cwd，http url 协议与 NUL 拦截）。 */
export const sanitizeMcpServerInput = (
  input: McpServerInput
):
  | { readonly ok: true; readonly value: McpServerInput }
  | { readonly ok: false; readonly message: string } => {
  const name = input.name.trim()
  const description = input.description.trim()
  const command = input.command.trim()
  const url = input.url.trim()
  const cwd = input.cwd === null ? null : input.cwd.trim()

  const strings = [
    name,
    description,
    command,
    url,
    cwd ?? "",
    ...input.args,
    ...input.env.flatMap((item) => [item.key, item.value]),
    ...input.headers.flatMap((item) => [item.key, item.value]),
    ...input.tags,
  ]
  if (strings.some((value) => value.includes("\u0000"))) {
    return { ok: false, message: "配置里包含非法字符，无法保存。" }
  }
  if (name === "") {
    return { ok: false, message: "请填写服务器名称。" }
  }
  if (input.transport === "stdio") {
    if (command === "") {
      return { ok: false, message: "stdio 服务器必须填写启动命令。" }
    }
    if (cwd !== null && cwd !== "" && !cwd.startsWith("/")) {
      return { ok: false, message: "工作目录必须是绝对路径。" }
    }
  } else {
    if (url === "") {
      return { ok: false, message: "远程服务器必须填写服务地址。" }
    }
    if (!/^https?:\/\//.test(url)) {
      return {
        ok: false,
        message: "服务地址必须以 http:// 或 https:// 开头。",
      }
    }
  }

  const cleanRows = (items: readonly McpKeyValue[]): readonly McpKeyValue[] =>
    items
      .map((item) => ({ key: item.key.trim(), value: item.value }))
      .filter((item) => item.key !== "")

  return {
    ok: true,
    value: {
      name,
      description,
      transport: input.transport,
      command: input.transport === "stdio" ? command : "",
      args:
        input.transport === "stdio"
          ? input.args.map((item) => item.trim())
          : [],
      cwd: input.transport === "stdio" && cwd !== "" ? cwd : null,
      env: input.transport === "stdio" ? cleanRows(input.env) : [],
      url: input.transport === "http" ? url : "",
      headers: input.transport === "http" ? cleanRows(input.headers) : [],
      enabled: input.enabled,
      tags: input.tags.map((tag) => tag.trim()).filter((tag) => tag !== ""),
      timeoutSeconds: input.timeoutSeconds,
    },
  }
}

/** 传输方式、命令、参数或地址改变则视为目标已换，旧能力快照必须清空。 */
export const hasMcpTargetChanged = (
  before: Pick<McpServerConfig, "transport" | "command" | "url" | "args">,
  after: Pick<McpServerInput, "transport" | "command" | "url" | "args">
): boolean =>
  before.transport !== after.transport ||
  before.command !== after.command ||
  before.url !== after.url ||
  JSON.stringify(before.args) !== JSON.stringify(after.args)

const asRecord = (value: unknown): Readonly<Record<string, unknown>> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null

/** 工具副作用标注归一化：readOnlyHint 为真覆盖其余；destructiveHint 缺省视为 true（宁严勿松）。 */
export const normalizeToolAnnotations = (raw: unknown): McpToolAnnotations => {
  const record = asRecord(raw)
  if (record?.readOnlyHint === true) {
    return { readOnly: true, destructive: false, idempotent: true }
  }
  return {
    readOnly: false,
    destructive: record?.destructiveHint !== false,
    idempotent: record?.idempotentHint === true,
  }
}

const SCHEMA_TYPES: readonly McpJsonSchemaType[] = [
  "string",
  "integer",
  "number",
  "boolean",
  "array",
  "object",
]

const isSchemaType = (value: unknown): value is McpJsonSchemaType =>
  typeof value === "string" &&
  (SCHEMA_TYPES as readonly string[]).includes(value)

const normalizeProperty = (raw: unknown): McpJsonSchemaProperty => {
  const record = asRecord(raw)
  if (record === null) return { type: "object" }
  const type: McpJsonSchemaType = isSchemaType(record.type)
    ? record.type
    : "object"

  const description =
    typeof record.description === "string" && record.description !== ""
      ? record.description.length <= MCP_LIMITS.maxDescriptionChars
        ? record.description
        : `${record.description.slice(0, MCP_LIMITS.maxDescriptionChars)}…（已截断）`
      : undefined

  let enumValues: readonly string[] | undefined
  if (Array.isArray(record.enum)) {
    const options = record.enum.filter(
      (item): item is string => typeof item === "string"
    )
    if (
      options.length === record.enum.length &&
      options.length <= MCP_LIMITS.maxEnumOptions
    ) {
      enumValues = options
    }
  }

  const rawItems = asRecord(record.items)
  const items =
    type === "array" && rawItems?.type === "string"
      ? ({ type: "string" } as const)
      : undefined

  const minimum =
    typeof record.minimum === "number" && Number.isFinite(record.minimum)
      ? record.minimum
      : undefined
  const maximum =
    typeof record.maximum === "number" && Number.isFinite(record.maximum)
      ? record.maximum
      : undefined

  return {
    type,
    ...(description !== undefined ? { description } : {}),
    ...(record.default !== undefined ? { default: record.default } : {}),
    ...(enumValues !== undefined ? { enum: enumValues } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(minimum !== undefined ? { minimum } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
  }
}

/** 归一化工具输入 Schema：最多保留 64 个属性，丢弃 properties 中不存在的 required 键。 */
export const normalizeInputSchema = (raw: unknown): McpJsonSchema => {
  const record = asRecord(raw)
  const properties: Record<string, McpJsonSchemaProperty> = {}
  const rawProperties = asRecord(record?.properties) ?? {}
  let count = 0
  for (const [name, value] of Object.entries(rawProperties)) {
    if (count >= MCP_LIMITS.maxSchemaProperties) break
    properties[name] = normalizeProperty(value)
    count += 1
  }
  const required = Array.isArray(record?.required)
    ? record.required.filter(
        (item): item is string => typeof item === "string" && item in properties
      )
    : []
  return { type: "object", properties, required }
}

/** 从 RFC 6570 URI 模板中按出现顺序提取并去重变量名。 */
export const extractUriTemplateVariables = (
  uriTemplate: string
): readonly string[] => {
  const names: string[] = []
  for (const match of uriTemplate.matchAll(/\{([^}]+)\}/g)) {
    const name = (match[1] ?? "").trim()
    if (name !== "" && !names.includes(name)) names.push(name)
  }
  return names
}

/** 将模板变量填入 uriTemplate；任一变量缺失或空白则返回 null。 */
export const buildResourceUri = (
  template: Pick<McpResourceTemplate, "uriTemplate" | "variables">,
  values: Readonly<Record<string, string>>
): string | null => {
  let result = template.uriTemplate
  for (const name of template.variables) {
    const value = values[name]?.trim() ?? ""
    if (value === "") return null
    result = result.replace(`{${name}}`, value)
  }
  return result
}

export type McpToolFormDraft = Readonly<Record<string, string | boolean>>

export const emptyToolDraft = (schema: McpJsonSchema): McpToolFormDraft => {
  const draft: Record<string, string | boolean> = {}
  for (const [name, property] of Object.entries(schema.properties)) {
    if (property.type === "boolean") {
      draft[name] = property.default === true
    } else if (property.default === undefined || property.default === null) {
      draft[name] = ""
    } else if (Array.isArray(property.default)) {
      draft[name] = property.default.join("\n")
    } else if (typeof property.default === "object") {
      draft[name] = JSON.stringify(property.default, null, 2)
    } else {
      draft[name] = String(property.default)
    }
  }
  return draft
}

export const toolDraftToArgs = (
  schema: McpJsonSchema,
  draft: McpToolFormDraft
):
  | { readonly ok: true; readonly args: Readonly<Record<string, unknown>> }
  | {
      readonly ok: false
      readonly errors: Readonly<Record<string, string>>
    } => {
  const args: Record<string, unknown> = {}
  const errors: Record<string, string> = {}

  for (const [name, property] of Object.entries(schema.properties)) {
    const raw = draft[name]
    if (property.type === "boolean") {
      args[name] = raw === true
      continue
    }
    const text = typeof raw === "string" ? raw.trim() : ""
    if (text === "") {
      if (schema.required.includes(name)) errors[name] = "必填项不能为空"
      continue
    }
    if (property.type === "string") {
      args[name] = text
      continue
    }
    if (property.type === "integer" || property.type === "number") {
      const parsed = Number(text)
      if (!Number.isFinite(parsed)) {
        errors[name] = "需要填数字"
      } else if (property.type === "integer" && !Number.isInteger(parsed)) {
        errors[name] = "需要填整数"
      } else if (property.minimum !== undefined && parsed < property.minimum) {
        errors[name] = `不能小于 ${property.minimum}`
      } else if (property.maximum !== undefined && parsed > property.maximum) {
        errors[name] = `不能大于 ${property.maximum}`
      } else {
        args[name] = parsed
      }
      continue
    }
    if (property.type === "array") {
      args[name] = text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
      continue
    }
    try {
      args[name] = JSON.parse(text)
    } catch {
      errors[name] = "不是合法 JSON"
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, args }
}

const SUPPORTED_IMPORT_KEYS = new Set([
  "type",
  "url",
  "headers",
  "command",
  "args",
  "env",
  "cwd",
  "enabled",
  "description",
  "timeout",
])

const UNSUPPORTED_IMPORT_KEYS = new Set([
  "oauth",
  "auth",
  "exposure",
  "toolExposure",
  "alwaysLoad",
])

const HTTP_IMPORT_TYPES = new Set(["http", "streamable-http"])
const STDIO_IMPORT_TYPES = new Set(["stdio"])

const isStringRecord = (
  value: unknown
): value is Readonly<Record<string, string>> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((item) => typeof item === "string")

export type ParsedMcpImportResult =
  | {
      readonly ok: true
      readonly serverCount: number
      readonly firstName: string
      readonly input: McpServerInput
      readonly notes: readonly string[]
    }
  | { readonly ok: false; readonly message: string }

/** 解析粘贴的标准 MCP JSON（支持 `{ mcpServers: { ... } }` 与 `{ name: { ... } }`）。 */
export const parseMcpJsonImport = (text: string): ParsedMcpImportResult => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, message: "不是合法 JSON" }
  }
  const root = asRecord(parsed)
  if (root === null) {
    return { ok: false, message: "顶层需要是一个对象" }
  }
  const nested = asRecord(root.mcpServers)
  const container = nested ?? root

  const entries: {
    readonly name: string
    readonly spec: Readonly<Record<string, unknown>>
  }[] = []
  for (const [name, rawSpec] of Object.entries(container)) {
    const spec = asRecord(rawSpec)
    if (spec !== null) entries.push({ name, spec })
  }
  if (entries.length === 0) {
    return { ok: false, message: "没有识别到任何服务器条目" }
  }
  const first = entries[0]
  if (!first) {
    return { ok: false, message: "没有识别到任何服务器条目" }
  }

  const { name, spec } = first
  const unknown = Object.keys(spec).filter(
    (key) =>
      !SUPPORTED_IMPORT_KEYS.has(key) && !UNSUPPORTED_IMPORT_KEYS.has(key)
  )
  const unsupported = Object.keys(spec).filter((key) =>
    UNSUPPORTED_IMPORT_KEYS.has(key)
  )
  const notes: string[] = [
    entries.length === 1
      ? `已填入「${name}」`
      : `识别到 ${entries.length} 个服务器，已填入第一个「${name}」`,
  ]
  if (unknown.length > 0) {
    notes.push(
      `已忽略无法识别的键：${unknown.join("、")}（标准写法用 type、url、headers、command、args、env、cwd、enabled、description、timeout）`
    )
  }
  if (unsupported.length > 0) {
    notes.push(`本页不支持这些标准字段，已忽略：${unsupported.join("、")}`)
  }

  const fail = (message: string): ParsedMcpImportResult => ({
    ok: false,
    message:
      notes.length <= 1
        ? message
        : `${message}。另外：${notes.slice(1).join("；")}`,
  })

  const rawType = spec.type
  if (rawType !== undefined && typeof rawType !== "string") {
    return fail(`「${name}」的 type 必须是字符串`)
  }
  if (rawType === "sse") {
    return fail(
      `「${name}」用的是旧版 SSE 传输，本页不支持；请改用 Streamable HTTP 的地址`
    )
  }
  if (
    rawType !== undefined &&
    !HTTP_IMPORT_TYPES.has(rawType) &&
    !STDIO_IMPORT_TYPES.has(rawType)
  ) {
    return fail(
      `「${name}」的 type「${rawType}」不认识；只支持 stdio、http、streamable-http`
    )
  }
  if (spec.headers !== undefined && !isStringRecord(spec.headers)) {
    return fail(`「${name}」的 headers 必须是「名称: 值」的对象`)
  }
  if (spec.env !== undefined && !isStringRecord(spec.env)) {
    return fail(`「${name}」的 env 必须是「名称: 值」的对象`)
  }
  if (spec.args !== undefined && !Array.isArray(spec.args)) {
    return fail(`「${name}」的 args 必须是字符串数组`)
  }
  const timeout = spec.timeout
  if (
    timeout !== undefined &&
    (typeof timeout !== "number" ||
      !Number.isInteger(timeout) ||
      timeout < MCP_LIMITS.minTimeoutSeconds ||
      timeout > MCP_LIMITS.maxTimeoutSeconds)
  ) {
    return fail(`「${name}」的 timeout 必须是 1–3600 的整数秒`)
  }

  const url = typeof spec.url === "string" ? spec.url : ""
  const command = typeof spec.command === "string" ? spec.command : ""
  if (url === "" && command === "") {
    return fail(`「${name}」需要 command（stdio）或 url（Streamable HTTP）`)
  }
  if (rawType !== undefined && HTTP_IMPORT_TYPES.has(rawType) && url === "") {
    return fail(`「${name}」声明了 HTTP，但没有 url`)
  }
  if (
    rawType !== undefined &&
    STDIO_IMPORT_TYPES.has(rawType) &&
    command === ""
  ) {
    return fail(`「${name}」声明了 stdio，但没有 command`)
  }

  const transport: McpTransport = url !== "" ? "http" : "stdio"
  return {
    ok: true,
    serverCount: entries.length,
    firstName: name,
    notes,
    input: {
      name,
      description: typeof spec.description === "string" ? spec.description : "",
      transport,
      command,
      args: Array.isArray(spec.args)
        ? spec.args.filter((item): item is string => typeof item === "string")
        : [],
      cwd: typeof spec.cwd === "string" && spec.cwd !== "" ? spec.cwd : null,
      env: isStringRecord(spec.env)
        ? Object.entries(spec.env).map(([key, value]) => ({ key, value }))
        : [],
      url,
      headers: isStringRecord(spec.headers)
        ? Object.entries(spec.headers).map(([key, value]) => ({ key, value }))
        : [],
      enabled: spec.enabled !== false,
      tags: [],
      timeoutSeconds: timeout ?? null,
    },
  }
}

export const filterMcpServers = (
  servers: readonly McpServer[],
  keyword: string
): readonly McpServer[] => {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") return servers
  return servers.filter((server) =>
    [server.config.name, server.config.description, ...server.config.tags].some(
      (text) => text.toLowerCase().includes(needle)
    )
  )
}

export const filterMcpTools = (
  tools: readonly McpTool[],
  keyword: string
): readonly McpTool[] => {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") return tools
  return tools.filter((tool) =>
    [tool.name, tool.title, tool.description].some((text) =>
      text.toLowerCase().includes(needle)
    )
  )
}
