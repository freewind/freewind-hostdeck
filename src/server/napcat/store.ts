import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { dockerCli } from "@server/docker/cli"
import { getDockerMetaStore } from "@server/docker/meta-store"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  DockerContainer,
  NapcatInstance,
  NapcatInstancesResponse,
  NapcatSettings,
  NapcatSettingsUpdateBody,
} from "@shared/api-contract"

export const DEFAULT_NAPCAT_INSTANCE = "napcat-1"
const DEFAULT_BASE_URL = "http://127.0.0.1:3000"
const DEFAULT_WS_URL = "ws://127.0.0.1:3001"
const DEFAULT_HTTP_CONTAINER_PORT = 3000
const DEFAULT_WS_CONTAINER_PORT = 3001
const DEFAULT_WEBUI_CONTAINER_PORT = 6099
const INSTANCE_KEY_PREFIX = "instance:"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS napcat_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

type DiscoveredOnebotConfig = {
  baseUrl: string
  wsUrl: string
  accessToken: string
}

type RawHttpServer = {
  enable?: boolean
  host?: string
  port?: number
  token?: string
}

type RawOnebotConfig = {
  network?: {
    httpServers?: RawHttpServer[]
    websocketServers?: RawHttpServer[]
  }
}

type RawWebUiConfig = {
  host?: string
  prefix?: string
  port?: number
  token?: string
  autoLoginAccount?: string
}

export type NapcatRuntimeInfo = {
  instanceDir: string | null
  webUiUrl: string | null
}

export type NapcatContainerContext = {
  name: string
  displayName: string | null
  state: string | null
  instanceDir: string | null
  ports: DockerContainer["ports"]
}

export type NapcatContainerProvider = () => Promise<NapcatContainerContext[]>

export const normalizeNapcatInstance = (raw?: string | null): string => {
  const trimmed = raw?.trim()
  return trimmed || DEFAULT_NAPCAT_INSTANCE
}

const isNapcatContainerName = (name: string): boolean => /^napcat/i.test(name)

const instanceStorageKey = (instance: string, key: string): string =>
  instance === DEFAULT_NAPCAT_INSTANCE
    ? key
    : `${INSTANCE_KEY_PREFIX}${instance}:${key}`

const extractInstanceDir = (container: DockerContainer): string | null => {
  const configMount = container.mounts.find(
    (mount) => mount.destination === "/app/napcat/config"
  )
  if (!configMount?.source) return null
  return path.dirname(configMount.source)
}

const resolveMappedHostPort = (
  ports: DockerContainer["ports"] | undefined,
  containerPort: number
): number | null => {
  if (!ports?.length) return null
  const matched = ports.find(
    (item) =>
      item.containerPort === containerPort &&
      typeof item.hostPort === "number" &&
      item.hostPort > 0
  )
  return matched?.hostPort ?? null
}

const resolveLocalHost = (rawHost: string | undefined): string => {
  const trimmed = rawHost?.trim()
  return !trimmed || trimmed === "0.0.0.0" || trimmed === "::"
    ? "127.0.0.1"
    : trimmed
}

const buildWebUiUrl = (
  raw: RawWebUiConfig,
  ports?: DockerContainer["ports"]
): string | null => {
  const containerPort =
    typeof raw.port === "number" ? raw.port : DEFAULT_WEBUI_CONTAINER_PORT
  const mappedPort =
    resolveMappedHostPort(ports, containerPort) ??
    (typeof raw.port === "number" ? raw.port : null)
  if (!mappedPort) return null
  const host = resolveLocalHost(raw.host)
  const rawPrefix = raw.prefix?.trim() ?? ""
  const normalizedPrefix = rawPrefix
    ? `/${rawPrefix.replace(/^\/+|\/+$/g, "")}`
    : ""
  const token = raw.token?.trim()
  const query = token ? `?token=${encodeURIComponent(token)}` : ""
  return `http://${host}:${mappedPort}${normalizedPrefix}/webui${query}`
}

const resolveInstanceDir = (
  instancesRoot: string,
  instance: string,
  container?: NapcatContainerContext | null
): string | null => {
  if (container?.instanceDir) return container.instanceDir
  if (!existsSync(instancesRoot)) return null

  const numericMatch = /^napcat-(\d+)$/i.exec(instance)
  if (numericMatch?.[1]) {
    const exactDir = path.join(instancesRoot, numericMatch[1])
    if (existsSync(path.join(exactDir, "config"))) return exactDir
    // 非默认实例找不到对应目录时不再回退到第一个目录，避免串号。
    if (instance !== DEFAULT_NAPCAT_INSTANCE) return null
  }

  if (instance !== DEFAULT_NAPCAT_INSTANCE) return null

  let entries: string[] = []
  try {
    entries = readdirSync(instancesRoot).sort()
  } catch {
    return null
  }
  for (const entry of entries) {
    const candidate = path.join(instancesRoot, entry)
    if (existsSync(path.join(candidate, "config"))) return candidate
  }
  return null
}

const readWebUiUrl = (
  instanceDir: string | null,
  ports?: DockerContainer["ports"]
): string | null => {
  if (instanceDir) {
    const webUiFile = path.join(instanceDir, "config", "webui.json")
    if (existsSync(webUiFile)) {
      try {
        const parsed = JSON.parse(
          readFileSync(webUiFile, "utf8")
        ) as RawWebUiConfig
        const url = buildWebUiUrl(parsed, ports)
        if (url) return url
      } catch {
        // 忽略损坏的 webui.json，继续尝试仅靠端口映射构建地址。
      }
    }
  }
  const mappedWebUiPort = resolveMappedHostPort(
    ports,
    DEFAULT_WEBUI_CONTAINER_PORT
  )
  return mappedWebUiPort ? `http://127.0.0.1:${mappedWebUiPort}/webui` : null
}

export const readWebUiAutoLoginAccount = (
  instanceDir: string | null
): string | null => {
  if (!instanceDir) return null
  const webUiFile = path.join(instanceDir, "config", "webui.json")
  if (!existsSync(webUiFile)) return null
  try {
    const parsed = JSON.parse(readFileSync(webUiFile, "utf8")) as RawWebUiConfig
    const value =
      typeof parsed.autoLoginAccount === "string"
        ? parsed.autoLoginAccount.trim()
        : ""
    return value || null
  } catch {
    return null
  }
}

export const writeWebUiAutoLoginAccount = (
  instanceDir: string,
  account: string
): void => {
  const trimmed = account.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new PublicOperationError(409, "当前登录 QQ 号无效，无法写入自动登录")
  }
  const webUiFile = path.join(instanceDir, "config", "webui.json")
  if (!existsSync(webUiFile)) {
    throw new PublicOperationError(
      409,
      `未找到 NapCat WebUI 配置文件：${webUiFile}`
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(webUiFile, "utf8"))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      409,
      `无法解析 NapCat WebUI 配置文件：${detail}`
    )
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PublicOperationError(
      409,
      "NapCat WebUI 配置文件格式异常（期望 JSON 对象）"
    )
  }
  // 保留 theme 等全部既有字段，仅更新 autoLoginAccount。
  const next = {
    ...(parsed as Record<string, unknown>),
    autoLoginAccount: trimmed,
  }
  const mode = statSync(webUiFile).mode & 0o777
  const tmpFile = `${webUiFile}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmpFile, `${JSON.stringify(next, null, 2)}\n`, {
    encoding: "utf8",
    mode,
  })
  try {
    renameSync(tmpFile, webUiFile)
  } catch (error) {
    rmSync(tmpFile, { force: true })
    throw error
  }
}

export const discoverLocalNapcatRuntimeInfo = (
  instancesRoot: string = path.join(os.homedir(), "napcat", "instances"),
  instance: string = DEFAULT_NAPCAT_INSTANCE,
  container?: NapcatContainerContext | null
): NapcatRuntimeInfo => {
  const instanceDir = resolveInstanceDir(instancesRoot, instance, container)
  return {
    instanceDir,
    webUiUrl: readWebUiUrl(instanceDir, container?.ports),
  }
}

export const discoverLocalNapcatConfig = (
  instancesRoot: string = path.join(os.homedir(), "napcat", "instances"),
  instance: string = DEFAULT_NAPCAT_INSTANCE,
  container?: NapcatContainerContext | null
): DiscoveredOnebotConfig | null => {
  const instanceDir = resolveInstanceDir(instancesRoot, instance, container)
  const mappedDefaultHttp = resolveMappedHostPort(
    container?.ports,
    DEFAULT_HTTP_CONTAINER_PORT
  )
  const mappedDefaultWs = resolveMappedHostPort(
    container?.ports,
    DEFAULT_WS_CONTAINER_PORT
  )

  if (instanceDir) {
    const cfgDir = path.join(instanceDir, "config")
    let files: string[] = []
    try {
      files = readdirSync(cfgDir)
        .filter(
          (name) => name.startsWith("onebot11_") && name.endsWith(".json")
        )
        .sort()
    } catch {
      files = []
    }
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          readFileSync(path.join(cfgDir, file), "utf8")
        ) as RawOnebotConfig
        const httpServer = parsed.network?.httpServers?.find(
          (item) => item.enable === true && typeof item.port === "number"
        )
        const wsServer = parsed.network?.websocketServers?.find(
          (item) => item.enable === true && typeof item.port === "number"
        )
        if (!httpServer?.port && !wsServer?.port) continue
        const httpHostPort = httpServer?.port
          ? (resolveMappedHostPort(container?.ports, httpServer.port) ??
            httpServer.port)
          : mappedDefaultHttp
        const wsHostPort = wsServer?.port
          ? (resolveMappedHostPort(container?.ports, wsServer.port) ??
            wsServer.port)
          : mappedDefaultWs
        return {
          baseUrl: httpHostPort
            ? `http://${resolveLocalHost(httpServer?.host)}:${httpHostPort}`
            : DEFAULT_BASE_URL,
          wsUrl: wsHostPort
            ? `ws://${resolveLocalHost(wsServer?.host)}:${wsHostPort}`
            : "",
          accessToken:
            httpServer?.token?.trim() || wsServer?.token?.trim() || "",
        }
      } catch {
        // 忽略损坏的配置文件，继续探测其他配置。
      }
    }
  }

  // 容器已运行但尚未生成 onebot11_*.json 时，仍直接返回其宿主机映射端口。
  if (mappedDefaultHttp || mappedDefaultWs) {
    return {
      baseUrl: mappedDefaultHttp
        ? `http://127.0.0.1:${mappedDefaultHttp}`
        : DEFAULT_BASE_URL,
      wsUrl: mappedDefaultWs ? `ws://127.0.0.1:${mappedDefaultWs}` : "",
      accessToken: "",
    }
  }

  return null
}

const defaultContainerProvider: NapcatContainerProvider = async () => {
  const containers = await dockerCli.listContainers().catch(() => [])
  const displayNames = getDockerMetaStore().listDisplayNames()
  return containers
    .filter((container) => isNapcatContainerName(container.name))
    .map((container) => ({
      name: container.name,
      displayName: displayNames.get(container.name) ?? null,
      state: container.state,
      instanceDir: extractInstanceDir(container),
      ports: container.ports,
    }))
}

const normalizeBaseUrl = (value: string): string =>
  value.trim().replace(/\/+$/, "")

const compareInstanceNames = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })

export class NapcatStore {
  private readonly db: DatabaseSync
  private readonly instancesRoot: string
  private readonly containerProvider: NapcatContainerProvider

  constructor(
    dbFile: string = SETTINGS_DATABASE_FILE,
    instancesRoot: string = path.join(os.homedir(), "napcat", "instances"),
    containerProvider: NapcatContainerProvider = defaultContainerProvider
  ) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.instancesRoot = instancesRoot
    this.containerProvider = containerProvider
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  private getValue(instance: string, key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM napcat_settings WHERE key = ?")
      .get(instanceStorageKey(instance, key)) as { value: string } | undefined
    return row ? row.value : null
  }

  private listConfiguredInstances(): string[] {
    const rows = this.db
      .prepare("SELECT key FROM napcat_settings WHERE key LIKE ?")
      .all(`${INSTANCE_KEY_PREFIX}%`) as { key: string }[]
    const names = new Set<string>()
    for (const row of rows) {
      const rest = row.key.slice(INSTANCE_KEY_PREFIX.length)
      const sep = rest.indexOf(":")
      if (sep > 0) names.add(rest.slice(0, sep))
    }
    return [...names]
  }

  async resolveContainer(
    instance?: string | null
  ): Promise<NapcatContainerContext | null> {
    const target = normalizeNapcatInstance(instance)
    const containers = await this.containerProvider().catch(() => [])
    return containers.find((item) => item.name === target) ?? null
  }

  async listInstances(): Promise<NapcatInstancesResponse> {
    const containers = await this.containerProvider().catch(() => [])
    const byName = new Map<string, NapcatInstance>()

    for (const container of containers) {
      const runtime = discoverLocalNapcatRuntimeInfo(
        this.instancesRoot,
        container.name,
        container
      )
      byName.set(container.name, {
        name: container.name,
        displayName: container.displayName,
        state: container.state,
        instanceDir: runtime.instanceDir,
        webUiUrl: runtime.webUiUrl,
      })
    }

    if (existsSync(this.instancesRoot)) {
      let entries: string[] = []
      try {
        entries = readdirSync(this.instancesRoot)
      } catch {
        entries = []
      }
      for (const entry of entries) {
        if (!/^\d+$/.test(entry)) continue
        const name = `napcat-${entry}`
        if (byName.has(name)) continue
        const runtime = discoverLocalNapcatRuntimeInfo(this.instancesRoot, name)
        if (!runtime.instanceDir) continue
        byName.set(name, {
          name,
          displayName: null,
          state: null,
          instanceDir: runtime.instanceDir,
          webUiUrl: runtime.webUiUrl,
        })
      }
    }

    for (const name of this.listConfiguredInstances()) {
      if (byName.has(name)) continue
      const runtime = discoverLocalNapcatRuntimeInfo(this.instancesRoot, name)
      byName.set(name, {
        name,
        displayName: null,
        state: null,
        instanceDir: runtime.instanceDir,
        webUiUrl: runtime.webUiUrl,
      })
    }

    if (byName.size === 0) {
      const runtime = discoverLocalNapcatRuntimeInfo(
        this.instancesRoot,
        DEFAULT_NAPCAT_INSTANCE
      )
      byName.set(DEFAULT_NAPCAT_INSTANCE, {
        name: DEFAULT_NAPCAT_INSTANCE,
        displayName: null,
        state: null,
        instanceDir: runtime.instanceDir,
        webUiUrl: runtime.webUiUrl,
      })
    }

    const instances = [...byName.values()].sort((a, b) =>
      compareInstanceNames(a.name, b.name)
    )
    const defaultInstance =
      instances.find((item) => item.name === DEFAULT_NAPCAT_INSTANCE)?.name ??
      instances[0]?.name ??
      DEFAULT_NAPCAT_INSTANCE

    return { instances, defaultInstance }
  }

  getSettings(
    rawInstance?: string | null,
    container?: NapcatContainerContext | null
  ): NapcatSettings {
    const instance = normalizeNapcatInstance(rawInstance)
    const savedUrl = this.getValue(instance, "base_url")
    const savedWsUrl = this.getValue(instance, "ws_url")
    const savedToken = this.getValue(instance, "access_token")
    const aiProviderId = this.getValue(instance, "ai_provider_id") ?? ""
    const aiModelId = this.getValue(instance, "ai_model_id") ?? ""
    const aiThinkingLevel = this.getValue(instance, "ai_thinking_level") ?? ""
    const aiPersonaId = this.getValue(instance, "ai_persona_id") ?? ""
    const aiSystemPrompt = this.getValue(instance, "ai_system_prompt") ?? ""
    const autoReplyPrivate =
      this.getValue(instance, "auto_reply_private") === "1"
    const autoReplyGroup = this.getValue(instance, "auto_reply_group") === "1"
    const discovered = discoverLocalNapcatConfig(
      this.instancesRoot,
      instance,
      container
    )
    if (savedUrl !== null) {
      return {
        baseUrl: normalizeBaseUrl(savedUrl),
        wsUrl:
          savedWsUrl !== null
            ? normalizeBaseUrl(savedWsUrl)
            : (discovered?.wsUrl ?? ""),
        accessToken: savedToken ?? "",
        source: "database",
        aiProviderId,
        aiModelId,
        aiThinkingLevel,
        aiPersonaId,
        aiSystemPrompt,
        autoReplyPrivate,
        autoReplyGroup,
      }
    }
    if (discovered) {
      return {
        baseUrl: discovered.baseUrl,
        wsUrl: discovered.wsUrl,
        accessToken: discovered.accessToken,
        source: "auto-discovered",
        aiProviderId,
        aiModelId,
        aiThinkingLevel,
        aiPersonaId,
        aiSystemPrompt,
        autoReplyPrivate,
        autoReplyGroup,
      }
    }
    return {
      baseUrl: DEFAULT_BASE_URL,
      wsUrl: DEFAULT_WS_URL,
      accessToken: "",
      source: "default",
      aiProviderId,
      aiModelId,
      aiThinkingLevel,
      aiPersonaId,
      aiSystemPrompt,
      autoReplyPrivate,
      autoReplyGroup,
    }
  }

  updateSettings(
    body: NapcatSettingsUpdateBody,
    rawInstance?: string | null
  ): NapcatSettings {
    const instance = normalizeNapcatInstance(rawInstance)
    const now = Date.now()
    const hasConnectionOverride =
      body.baseUrl !== undefined ||
      body.wsUrl !== undefined ||
      body.accessToken !== undefined
    const current = hasConnectionOverride ? this.getSettings(instance) : null
    const stmt = this.db.prepare(
      `INSERT INTO napcat_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN IMMEDIATE")
    try {
      if (hasConnectionOverride && current) {
        stmt.run(
          instanceStorageKey(instance, "base_url"),
          normalizeBaseUrl(body.baseUrl ?? current.baseUrl),
          now
        )
        stmt.run(
          instanceStorageKey(instance, "ws_url"),
          normalizeBaseUrl(body.wsUrl ?? current.wsUrl),
          now
        )
        stmt.run(
          instanceStorageKey(instance, "access_token"),
          (body.accessToken ?? current.accessToken).trim(),
          now
        )
      }
      stmt.run(
        instanceStorageKey(instance, "ai_provider_id"),
        body.aiProviderId.trim(),
        now
      )
      stmt.run(
        instanceStorageKey(instance, "ai_model_id"),
        body.aiModelId.trim(),
        now
      )
      stmt.run(
        instanceStorageKey(instance, "ai_thinking_level"),
        body.aiThinkingLevel.trim(),
        now
      )
      stmt.run(
        instanceStorageKey(instance, "ai_persona_id"),
        body.aiPersonaId.trim(),
        now
      )
      stmt.run(
        instanceStorageKey(instance, "ai_system_prompt"),
        body.aiSystemPrompt.trim(),
        now
      )
      stmt.run(
        instanceStorageKey(instance, "auto_reply_private"),
        body.autoReplyPrivate ? "1" : "0",
        now
      )
      stmt.run(
        instanceStorageKey(instance, "auto_reply_group"),
        body.autoReplyGroup ? "1" : "0",
        now
      )
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return this.getSettings(instance)
  }

  getRuntimeInfo(
    rawInstance?: string | null,
    container?: NapcatContainerContext | null
  ): NapcatRuntimeInfo {
    const instance = normalizeNapcatInstance(rawInstance)
    return discoverLocalNapcatRuntimeInfo(
      this.instancesRoot,
      instance,
      container
    )
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: NapcatStore | null = null

export const getNapcatStore = (): NapcatStore => {
  sharedStore ??= new NapcatStore(SETTINGS_DATABASE_FILE)
  return sharedStore
}
