import { randomBytes } from "node:crypto"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { createConnection } from "node:net"
import { homedir } from "node:os"
import path from "node:path"
import {
  MCP_BRIDGE_BUILTIN_TOOLS,
  type McpBridgeConfig,
  type McpBridgeConfigUpdate,
  type McpBridgePerfLogResponse,
  type McpBridgeStateResponse,
  type McpBridgeToolSwitches,
  type McpBridgeUpstreamConfig,
} from "@shared/api-contract"

const DEFAULT_PORT = 7341
const DEFAULT_SKILLS_DIR = "~/.agents/skills"
const DEFAULT_INSTRUCTION_FILE_PATHS = ["~/.gemini/GEMINI.md", "GEMINI.md"]
const PERF_READ_TAIL_BYTES = 128 * 1024

export const defaultMcpBridgeConfigPath = (): string => {
  if (process.platform === "win32") {
    return path.join(
      process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"),
      "local-mcp-bridge-server",
      "config.json"
    )
  }
  return path.join(
    process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"),
    "local-mcp-bridge-server",
    "config.json"
  )
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const sanitizeTools = (raw: unknown): McpBridgeToolSwitches => {
  const input = isRecord(raw) ? (raw as Partial<McpBridgeToolSwitches>) : {}
  return Object.fromEntries(
    MCP_BRIDGE_BUILTIN_TOOLS.map((name) => [name, input[name] !== false])
  ) as McpBridgeToolSwitches
}

const sanitizeServers = (
  raw: unknown
): Record<string, McpBridgeUpstreamConfig> => {
  if (!isRecord(raw)) return {}
  const out: Record<string, McpBridgeUpstreamConfig> = {}
  for (const [rawName, value] of Object.entries(raw)) {
    const name = rawName.trim()
    if (!name || !isRecord(value)) continue
    const disabled = value.disabled === true ? true : undefined
    if (typeof value.url === "string" && value.url.trim()) {
      const headers = isRecord(value.headers)
        ? Object.fromEntries(
            Object.entries(value.headers).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string"
            )
          )
        : undefined
      out[name] = {
        url: value.url.trim(),
        ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
        ...(disabled ? { disabled } : {}),
      }
    } else if (typeof value.command === "string" && value.command.trim()) {
      const args = Array.isArray(value.args)
        ? value.args.filter((item): item is string => typeof item === "string")
        : undefined
      const env = isRecord(value.env)
        ? Object.fromEntries(
            Object.entries(value.env).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string"
            )
          )
        : undefined
      const cwd =
        typeof value.cwd === "string" && value.cwd.trim()
          ? value.cwd.trim()
          : undefined
      out[name] = {
        command: value.command.trim(),
        ...(args && args.length > 0 ? { args } : {}),
        ...(env && Object.keys(env).length > 0 ? { env } : {}),
        ...(cwd ? { cwd } : {}),
        ...(disabled ? { disabled } : {}),
      }
    }
  }
  return out
}

const isPortListening = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    const done = (ok: boolean) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(150)
    socket.once("connect", () => done(true))
    socket.once("timeout", () => done(false))
    socket.once("error", () => done(false))
  })

export class McpBridgeService {
  readonly configPath: string
  readonly perfLogPath: string

  constructor(opts: { configPath?: string; perfLogPath?: string } = {}) {
    this.configPath = opts.configPath ?? defaultMcpBridgeConfigPath()
    this.perfLogPath =
      opts.perfLogPath ?? path.join(path.dirname(this.configPath), "perf.log")
  }

  private readRawAndConfig(): {
    raw: Record<string, unknown>
    config: McpBridgeConfig
  } {
    let raw: Record<string, unknown> = {}
    let existed = false
    if (existsSync(this.configPath)) {
      existed = true
      const parsed: unknown = JSON.parse(readFileSync(this.configPath, "utf8"))
      if (isRecord(parsed)) {
        raw = parsed
      }
    }
    const keepToken = typeof raw.token === "string" && raw.token.length >= 16
    const token = keepToken
      ? (raw.token as string)
      : randomBytes(24).toString("base64url")
    const port =
      typeof raw.port === "number" &&
      Number.isInteger(raw.port) &&
      raw.port >= 1 &&
      raw.port <= 65535
        ? raw.port
        : DEFAULT_PORT
    const config: McpBridgeConfig = {
      port,
      token,
      workDir: typeof raw.workDir === "string" ? raw.workDir.trim() : "",
      skillsDir:
        typeof raw.skillsDir === "string" && raw.skillsDir.trim()
          ? raw.skillsDir.trim()
          : DEFAULT_SKILLS_DIR,
      instructionFiles: raw.instructionFiles !== false,
      instructionFilePaths: Array.isArray(raw.instructionFilePaths)
        ? raw.instructionFilePaths
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean)
        : [...DEFAULT_INSTRUCTION_FILE_PATHS],
      customInstructions:
        typeof raw.customInstructions === "string"
          ? raw.customInstructions
          : "",
      tools: sanitizeTools(raw.tools),
      mcpServers: sanitizeServers(raw.mcpServers),
    }
    if (!existed || !keepToken) {
      this.writeConfig(raw, config)
    }
    return { raw, config }
  }

  private writeConfig(
    raw: Record<string, unknown>,
    config: McpBridgeConfig
  ): void {
    mkdirSync(path.dirname(this.configPath), { recursive: true })
    const next: Record<string, unknown> = {
      ...raw,
      port: config.port,
      token: config.token,
      tools: config.tools,
      skillsDir: config.skillsDir,
      instructionFiles: config.instructionFiles,
      instructionFilePaths: config.instructionFilePaths,
      customInstructions: config.customInstructions,
      mcpServers: config.mcpServers,
    }
    if (config.workDir.trim()) {
      next.workDir = config.workDir.trim()
    } else {
      delete next.workDir
    }
    writeFileSync(this.configPath, `${JSON.stringify(next, null, 2)}\n`, {
      mode: 0o600,
    })
    if (process.platform !== "win32") {
      chmodSync(this.configPath, 0o600)
    }
  }

  async getState(): Promise<McpBridgeStateResponse> {
    const { config } = this.readRawAndConfig()
    const running = await isPortListening(config.port)
    return {
      config,
      configPath: this.configPath,
      running,
    }
  }

  async updateConfig(
    patch: McpBridgeConfigUpdate
  ): Promise<McpBridgeStateResponse> {
    const { raw, config: current } = this.readRawAndConfig()
    const next: McpBridgeConfig = {
      port: patch.port ?? current.port,
      token: current.token,
      workDir:
        patch.workDir !== undefined ? patch.workDir.trim() : current.workDir,
      skillsDir:
        patch.skillsDir !== undefined
          ? patch.skillsDir.trim() || DEFAULT_SKILLS_DIR
          : current.skillsDir,
      instructionFiles:
        patch.instructionFiles !== undefined
          ? patch.instructionFiles
          : current.instructionFiles,
      instructionFilePaths:
        patch.instructionFilePaths !== undefined
          ? patch.instructionFilePaths
              .map((item) => item.trim())
              .filter(Boolean)
          : current.instructionFilePaths,
      customInstructions:
        patch.customInstructions !== undefined
          ? patch.customInstructions
          : current.customInstructions,
      tools: patch.tools ? { ...current.tools, ...patch.tools } : current.tools,
      mcpServers:
        patch.mcpServers !== undefined
          ? sanitizeServers(patch.mcpServers)
          : current.mcpServers,
    }
    this.writeConfig(raw, next)
    return {
      config: next,
      configPath: this.configPath,
      running: await isPortListening(next.port),
    }
  }

  async rotateToken(): Promise<McpBridgeStateResponse> {
    const { raw, config: current } = this.readRawAndConfig()
    const next: McpBridgeConfig = {
      ...current,
      token: randomBytes(24).toString("base64url"),
    }
    this.writeConfig(raw, next)
    return {
      config: next,
      configPath: this.configPath,
      running: await isPortListening(next.port),
    }
  }

  getPerfLog(): McpBridgePerfLogResponse {
    if (!existsSync(this.perfLogPath)) {
      return { path: this.perfLogPath, content: "", sizeBytes: 0 }
    }
    const info = statSync(this.perfLogPath)
    const raw = readFileSync(this.perfLogPath, "utf8")
    const content =
      Buffer.byteLength(raw, "utf8") > PERF_READ_TAIL_BYTES
        ? raw.slice(-PERF_READ_TAIL_BYTES)
        : raw
    return {
      path: this.perfLogPath,
      content,
      sizeBytes: info.size,
    }
  }

  clearPerfLog(): void {
    if (existsSync(this.perfLogPath)) {
      unlinkSync(this.perfLogPath)
    }
  }
}

let singletonService: McpBridgeService | null = null

export const getMcpBridgeService = (): McpBridgeService => {
  singletonService ??= new McpBridgeService()
  return singletonService
}
