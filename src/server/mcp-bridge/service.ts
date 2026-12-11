import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir } from "node:os"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type {
  McpBridgeConfigUpdate,
  McpBridgeLogsResponse,
  McpBridgePerfLogResponse,
  McpBridgeStateResponse,
  McpBridgeUpstreamConfig,
} from "@shared/api-contract"
import { stopAllCommands } from "./builtin"
import { type BridgeConfig, DEFAULT_SKILLS_DIR } from "./config"
import { createMcpBridgeHttpHandler } from "./http"
import { Hub } from "./hub"
import { BridgeLogBuffer } from "./log"
import { instructionFilesThere } from "./memory"
import { loadSkillsIndex, resolveSkillsDir } from "./skills"
import {
  generateBridgeToken,
  getMcpBridgeStore,
  type McpBridgeStore,
} from "./store"

const NUL = "\u0000"

const expandWorkDir = (raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed) return homedir()
  if (trimmed === "~") return homedir()
  if (trimmed.startsWith("~/")) return path.join(homedir(), trimmed.slice(2))
  return path.resolve(trimmed)
}

const validateUpstreams = (
  servers: Record<string, McpBridgeUpstreamConfig>
): Record<string, McpBridgeUpstreamConfig> => {
  const out: Record<string, McpBridgeUpstreamConfig> = {}
  for (const [rawName, cfg] of Object.entries(servers)) {
    const name = rawName.trim()
    if (!name || name.includes(NUL)) {
      throw new PublicOperationError(
        400,
        "上游 MCP 服务器名称不能为空或含非法字符。"
      )
    }
    if ("url" in cfg) {
      const url = cfg.url.trim()
      if (!/^https?:\/\//.test(url)) {
        throw new PublicOperationError(
          400,
          `上游服务器「${name}」的 URL 必须以 http:// 或 https:// 开头。`
        )
      }
      const headers = cfg.headers
        ? Object.fromEntries(
            Object.entries(cfg.headers)
              .map(([k, v]) => [k.trim(), v] as const)
              .filter(([k]) => k !== "")
          )
        : undefined
      out[name] = {
        url,
        ...(headers && Object.keys(headers).length ? { headers } : {}),
        ...(cfg.disabled !== undefined ? { disabled: cfg.disabled } : {}),
      }
    } else {
      const command = cfg.command.trim()
      if (!command) {
        throw new PublicOperationError(
          400,
          `上游服务器「${name}」必须填写启动命令。`
        )
      }
      const args = cfg.args?.map((a) => a.trim()).filter(Boolean)
      const env = cfg.env
        ? Object.fromEntries(
            Object.entries(cfg.env)
              .map(([k, v]) => [k.trim(), v] as const)
              .filter(([k]) => k !== "")
          )
        : undefined
      const cwd = cfg.cwd?.trim() || undefined
      out[name] = {
        command,
        ...(args?.length ? { args } : {}),
        ...(env && Object.keys(env).length ? { env } : {}),
        ...(cwd ? { cwd } : {}),
        ...(cfg.disabled !== undefined ? { disabled: cfg.disabled } : {}),
      }
    }
  }
  return out
}

export type McpBridgeServiceOptions = {
  store?: McpBridgeStore
  perfLogPath?: string
  echoLogsToConsole?: boolean
  autoStart?: boolean
}

export class McpBridgeService {
  private readonly store: McpBridgeStore
  private readonly logBuffer: BridgeLogBuffer
  private readonly perfLogFile: string
  private readonly httpHandler: (
    req: IncomingMessage,
    res: ServerResponse
  ) => Promise<void>
  private hub: Hub | null = null
  private startedAt: number | null = null
  private reloadChain: Promise<void> = Promise.resolve()

  constructor(opts: McpBridgeServiceOptions = {}) {
    this.store = opts.store ?? getMcpBridgeStore()
    this.logBuffer = new BridgeLogBuffer(opts.echoLogsToConsole !== false)
    this.perfLogFile =
      opts.perfLogPath ?? path.join(DATA_DIR, "mcp-bridge", "perf.log")
    mkdirSync(path.dirname(this.perfLogFile), { recursive: true })
    this.httpHandler = createMcpBridgeHttpHandler(() => {
      const config = this.store.getConfig()
      return {
        enabled: config.enabled,
        token: config.token,
        hub: this.hub,
        log: this.logBuffer,
        perfLogPath: this.perfLogFile,
      }
    })
    if (opts.autoStart !== false) {
      void this.syncRuntime(this.store.getConfig())
    }
  }

  private syncRuntime(config: BridgeConfig): Promise<void> {
    this.reloadChain = this.reloadChain
      .catch(() => {})
      .then(async () => {
        const prev = this.hub
        this.hub = null
        this.startedAt = null
        if (prev) {
          await prev.close().catch(() => {})
        }
        if (!config.enabled) {
          this.logBuffer.info("MCP Bridge stopped (disabled in config)")
          return
        }
        const work = expandWorkDir(config.workDir)
        const nextHub = new Hub(config, this.logBuffer, work)
        this.hub = nextHub
        this.startedAt = Date.now()
        this.logBuffer.info(
          `MCP Bridge started (workDir: ${work}, skillsDir: ${config.skillsDir || DEFAULT_SKILLS_DIR})`
        )
        await nextHub.start()
      })
    return this.reloadChain
  }

  async getState(): Promise<McpBridgeStateResponse> {
    await this.reloadChain
    const config = this.store.getConfig()
    const work = expandWorkDir(config.workDir)
    const skillsDir = config.skillsDir.trim() || DEFAULT_SKILLS_DIR
    const skillsDirResolved = resolveSkillsDir(skillsDir, homedir(), work)
    const [instructionFilesFound, skills] = await Promise.all([
      instructionFilesThere(work, config.instructionFilePaths),
      loadSkillsIndex(skillsDir, homedir(), work),
    ])
    const upstreams = this.hub
      ? this.hub.getUpstreamStatuses()
      : Object.entries(config.mcpServers).map(([name, cfg]) => ({
          name,
          transport: ("url" in cfg ? "http" : "stdio") as "http" | "stdio",
          disabled: Boolean(cfg.disabled),
          connected: false,
          toolCount: 0,
          error: "",
        }))
    const tools = this.hub ? this.hub.listExposedTools() : []
    return {
      config,
      running: Boolean(config.enabled && this.hub),
      startedAt: this.startedAt,
      upstreams,
      tools,
      instructionFilesFound,
      skillsDirResolved,
      skills,
    }
  }

  async updateConfig(
    patch: McpBridgeConfigUpdate
  ): Promise<McpBridgeStateResponse> {
    const current = this.store.getConfig()
    const nextWorkDir =
      patch.workDir !== undefined ? patch.workDir.trim() : current.workDir
    if (!nextWorkDir || nextWorkDir.includes(NUL)) {
      throw new PublicOperationError(400, "工作目录不能为空或包含非法字符。")
    }
    const resolvedWork = expandWorkDir(nextWorkDir)
    if (!existsSync(resolvedWork)) {
      throw new PublicOperationError(400, `工作目录不存在：${resolvedWork}`)
    }
    const nextSkillsDir =
      patch.skillsDir !== undefined
        ? patch.skillsDir.trim() || DEFAULT_SKILLS_DIR
        : current.skillsDir
    if (nextSkillsDir.includes(NUL)) {
      throw new PublicOperationError(400, "Skills 目录包含非法字符。")
    }
    const nextInstructionFilePaths =
      patch.instructionFilePaths !== undefined
        ? patch.instructionFilePaths.map((item) => item.trim()).filter(Boolean)
        : current.instructionFilePaths
    if (nextInstructionFilePaths.some((item) => item.includes(NUL))) {
      throw new PublicOperationError(400, "指令文件路径包含非法字符。")
    }
    const nextCustomInstructions =
      patch.customInstructions !== undefined
        ? patch.customInstructions
        : current.customInstructions
    if (nextCustomInstructions.includes(NUL)) {
      throw new PublicOperationError(400, "自定义系统提示词包含非法字符。")
    }
    const nextMcpServers =
      patch.mcpServers !== undefined
        ? validateUpstreams(patch.mcpServers)
        : current.mcpServers
    const nextConfig = this.store.saveConfig({
      ...current,
      enabled: patch.enabled ?? current.enabled,
      workDir: nextWorkDir,
      skillsDir: nextSkillsDir,
      instructionFiles: patch.instructionFiles ?? current.instructionFiles,
      instructionFilePaths: nextInstructionFilePaths,
      customInstructions: nextCustomInstructions,
      tools: {
        ...current.tools,
        ...(patch.tools ?? {}),
      },
      mcpServers: nextMcpServers,
    })
    await this.syncRuntime(nextConfig)
    return this.getState()
  }

  async rotateToken(): Promise<McpBridgeStateResponse> {
    const current = this.store.getConfig()
    this.store.saveConfig({
      ...current,
      token: generateBridgeToken(),
    })
    this.logBuffer.info("MCP Bridge token rotated")
    return this.getState()
  }

  async restart(): Promise<McpBridgeStateResponse> {
    const current = this.store.getConfig()
    this.logBuffer.info("MCP Bridge restarting...")
    await this.syncRuntime(current)
    return this.getState()
  }

  getLogs(): McpBridgeLogsResponse {
    return { logs: this.logBuffer.list() }
  }

  clearLogs(): void {
    this.logBuffer.clear()
  }

  getPerfLog(): McpBridgePerfLogResponse {
    let content = ""
    let sizeBytes = 0
    try {
      const st = statSync(this.perfLogFile)
      sizeBytes = st.size
      content = readFileSync(this.perfLogFile, "utf8")
    } catch {
      // 文件尚未写入
    }
    return {
      path: this.perfLogFile,
      content,
      sizeBytes,
    }
  }

  clearPerfLog(): void {
    try {
      mkdirSync(path.dirname(this.perfLogFile), { recursive: true })
      writeFileSync(this.perfLogFile, "", { mode: 0o600 })
    } catch {
      // 忽略
    }
  }

  async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    await this.reloadChain
    await this.httpHandler(req, res)
  }

  async shutdown(): Promise<void> {
    stopAllCommands()
    const prev = this.hub
    this.hub = null
    this.startedAt = null
    if (prev) {
      await prev.close().catch(() => {})
    }
  }
}

const GLOBAL_KEY = "__hostdeck_mcp_bridge_service__"

/**
 * 跨 Vite SSR 热重载保持单一运行时实例，避免无关改动重复拉起上游子进程；
 * 若本模块或依赖模块已热重载（类引用变化），则平滑关闭旧实例并重建新实例。
 */
export const getMcpBridgeService = (
  opts?: McpBridgeServiceOptions
): McpBridgeService => {
  const g = globalThis as Record<string, unknown>
  const existing = g[GLOBAL_KEY]
  if (existing instanceof McpBridgeService) {
    return existing
  }
  if (
    existing &&
    typeof (existing as { shutdown?: unknown }).shutdown === "function"
  ) {
    void (existing as { shutdown: () => Promise<void> }).shutdown()
  }
  const next = new McpBridgeService(opts)
  g[GLOBAL_KEY] = next
  return next
}
