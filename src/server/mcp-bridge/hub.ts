// All tools of the server in one list: the built-in ones, then those of each MCP server in the config, whose
// names get the server's name in front ("playwright__browser_navigate").

import { createInterface } from "node:readline"
import type { Readable } from "node:stream"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import {
  type CallToolResult,
  type Tool,
  ToolListChangedNotificationSchema,
} from "@modelcontextprotocol/sdk/types.js"
import type {
  McpBridgeExposedTool,
  McpBridgeUpstreamStatus,
} from "@shared/api-contract"
import { builtinTools, callBuiltin, systemNote } from "./builtin"
import {
  type BridgeConfig,
  DEFAULT_SKILLS_DIR,
  type UpstreamConfig,
} from "./config"
import { type Logger, message, oneLine, silent } from "./log"
import { instructionNote } from "./memory"
import { NAME, VERSION } from "./name"

export { VERSION }

const SEPARATOR = "__"
const CALL_TIMEOUT_MS = 30 * 60 * 1000
const CONNECT_TIMEOUT_MS = 20_000
const MAX_BACKOFF_MS = 30_000
const HEALTHY_MS = 30_000
const START_WAIT_MS = 5_000
const QUICK_TOOL_WARN_MS = 5_000
const LONG_CALL_NOTE_MS = 30_000

class Upstream {
  readonly name: string
  readonly cfg: UpstreamConfig
  private readonly log: Logger
  private client: Client | undefined
  private pending: Client | undefined
  private closed = false
  private starting: Promise<void> | undefined
  private failures = 0
  private failedAt = 0
  private connectedAt = 0
  tools: Tool[] = []
  instructions = ""
  error = ""

  constructor(name: string, cfg: UpstreamConfig, log: Logger) {
    this.name = name
    this.cfg = cfg
    this.log = log
  }

  get ok(): boolean {
    return this.client !== undefined
  }

  ensure(): Promise<void> {
    if (this.client || this.closed) return Promise.resolve()
    const backoff = this.failures
      ? Math.min(MAX_BACKOFF_MS, 250 * 2 ** (this.failures - 1))
      : 0
    if (Date.now() - this.failedAt < backoff) return Promise.resolve()
    this.starting ??= this.start().finally(() => {
      this.starting = undefined
    })
    return this.starting
  }

  private failed(lostConnection: boolean): void {
    this.failures =
      lostConnection && Date.now() - this.connectedAt > HEALTHY_MS
        ? 1
        : this.failures + 1
    this.failedAt = Date.now()
  }

  private async start(): Promise<void> {
    const client = new Client({ name: NAME, version: VERSION })
    this.pending = client
    try {
      let transport: StdioClientTransport | StreamableHTTPClientTransport
      if ("url" in this.cfg) {
        transport = new StreamableHTTPClientTransport(new URL(this.cfg.url), {
          requestInit: { headers: this.cfg.headers ?? {} },
        })
      } else {
        transport = new StdioClientTransport({
          command: this.cfg.command,
          args: this.cfg.args,
          cwd: this.cfg.cwd,
          env: this.cfg.env
            ? Object.fromEntries(
                Object.entries({ ...process.env, ...this.cfg.env }).filter(
                  (e): e is [string, string] => e[1] !== undefined
                )
              )
            : undefined,
          stderr: "pipe",
        })
        if (transport.stderr) {
          this.pipeStderr(transport.stderr as Readable)
        }
      }
      client.onclose = () => {
        if (this.client !== client) return
        this.client = undefined
        this.error = "connection closed"
        this.failed(true)
        if (!this.closed) {
          this.log.warn(
            `MCP server "${this.name}" disconnected; it will be started again on the next call`
          )
        }
      }
      client.onerror = (e) =>
        this.log.error(`MCP server "${this.name}": ${message(e)}`)
      client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
        void this.refresh(client)
      })

      await withTimeout(
        client.connect(transport),
        CONNECT_TIMEOUT_MS,
        `connecting to MCP server "${this.name}"`
      )
      if (this.closed) {
        await client.close().catch(() => {})
        return
      }
      const listed = await withTimeout(
        client.listTools(),
        CONNECT_TIMEOUT_MS,
        `listing tools of MCP server "${this.name}"`
      )
      if (this.closed) {
        await client.close().catch(() => {})
        return
      }
      this.client = client
      this.tools = listed.tools
      this.instructions = client.getInstructions() ?? ""
      this.error = ""
      this.failures = 0
      this.connectedAt = Date.now()
      this.log.info(
        `MCP server "${this.name}" connected: ${this.tools.length} tools`
      )
    } catch (e) {
      this.error = message(e)
      this.failed(false)
      this.log.error(`MCP server "${this.name}" failed: ${this.error}`)
      await client.close().catch(() => {})
    } finally {
      if (this.pending === client) this.pending = undefined
    }
  }

  private pipeStderr(stream: Readable): void {
    const rl = createInterface({ input: stream })
    rl.on("line", (line) => {
      const trimmed = line.trim()
      if (trimmed) {
        this.log.warn(`MCP server "${this.name}" stderr: ${oneLine(trimmed)}`)
      }
    })
  }

  private async refresh(client: Client): Promise<void> {
    if (this.client !== client) return
    try {
      const listed = await withTimeout(
        client.listTools(),
        CONNECT_TIMEOUT_MS,
        `refreshing tools of MCP server "${this.name}"`
      )
      if (this.client === client) {
        this.tools = listed.tools
        this.log.info(
          `MCP server "${this.name}" updated: ${this.tools.length} tools`
        )
      }
    } catch (e) {
      this.log.warn(
        `MCP server "${this.name}" tool refresh failed: ${message(e)}`
      )
    }
  }

  async call(
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<CallToolResult> {
    await this.ensure()
    if (!this.client) {
      throw new Error(
        `MCP server "${this.name}" is not running${this.error ? `: ${this.error}` : ""}`
      )
    }
    const result = await this.client.callTool(
      { name: toolName, arguments: args },
      undefined,
      { timeout: CALL_TIMEOUT_MS, signal }
    )
    return result as CallToolResult
  }

  async close(): Promise<void> {
    this.closed = true
    const c = this.client ?? this.pending
    this.client = undefined
    this.pending = undefined
    if (c) await c.close().catch(() => {})
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timed out after ${ms / 1000} s while ${what}`)),
      ms
    )
    timer.unref()
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      }
    )
  })
}

export class Hub {
  private readonly log: Logger
  private readonly work: string
  private readonly builtin: Tool[]
  private readonly builtinNames: Set<string>
  private readonly note: string
  private readonly upstreams: Upstream[]
  private readonly allConfigured: [string, UpstreamConfig][]
  private readonly tellsFolder: boolean
  private readonly sendsFiles: boolean
  private readonly instructionFilePaths: string[]
  private readonly customInstructions: string
  private readonly home: string | undefined
  private readonly skillsDir: string

  constructor(
    config: Pick<
      BridgeConfig,
      | "tools"
      | "mcpServers"
      | "skillsDir"
      | "instructionFiles"
      | "instructionFilePaths"
      | "customInstructions"
    >,
    log: Logger = silent,
    work = process.cwd(),
    opts: { home?: string } = {}
  ) {
    this.log = log
    this.work = work
    this.home = opts.home
    this.skillsDir = config.skillsDir?.trim() || DEFAULT_SKILLS_DIR
    this.tellsFolder = Object.values(config.tools).some(Boolean)
    this.sendsFiles = config.instructionFiles !== false
    this.instructionFilePaths = config.instructionFilePaths ?? []
    this.customInstructions = config.customInstructions ?? ""
    this.builtin = builtinTools(config.tools)
    this.builtinNames = new Set(this.builtin.map((t) => t.name))
    this.note = systemNote(config.tools, work)
    this.allConfigured = Object.entries(config.mcpServers)
    this.upstreams = this.allConfigured
      .filter(([, c]) => !c.disabled)
      .map(([name, c]) => new Upstream(name, c, log))
  }

  async start(): Promise<void> {
    const all = Promise.all(this.upstreams.map((u) => u.ensure()))
    await Promise.race([
      all,
      new Promise((r) => setTimeout(r, START_WAIT_MS).unref()),
    ])
  }

  listTools(): Tool[] {
    for (const u of this.upstreams) void u.ensure()
    return [
      ...this.builtin,
      ...this.passThrough().map((p) => ({ ...p.tool, name: p.name })),
    ]
  }

  private passThrough(): { name: string; upstream: Upstream; tool: Tool }[] {
    return this.upstreams.flatMap((u) =>
      u.tools.map((t) => ({
        name: `${u.name}${SEPARATOR}${t.name}`,
        upstream: u,
        tool: t,
      }))
    )
  }

  getUpstreamStatuses(): McpBridgeUpstreamStatus[] {
    const activeMap = new Map(this.upstreams.map((u) => [u.name, u]))
    return this.allConfigured.map(([name, cfg]) => {
      const u = activeMap.get(name)
      const transport = "url" in cfg ? "http" : "stdio"
      if (cfg.disabled || !u) {
        return {
          name,
          transport,
          disabled: true,
          connected: false,
          toolCount: 0,
          error: "",
        }
      }
      return {
        name,
        transport,
        disabled: false,
        connected: u.ok,
        toolCount: u.tools.length,
        error: u.error,
      }
    })
  }

  listExposedTools(): McpBridgeExposedTool[] {
    const builtinList: McpBridgeExposedTool[] = this.builtin.map((t) => ({
      name: t.name,
      source: "builtin",
      serverName: null,
      originalName: t.name,
      description: t.description ?? "",
    }))
    const upstreamList: McpBridgeExposedTool[] = this.passThrough().map(
      (p) => ({
        name: p.name,
        source: "upstream",
        serverName: p.upstream.name,
        originalName: p.tool.name,
        description: p.tool.description ?? "",
      })
    )
    return [...builtinList, ...upstreamList]
  }

  async instructions(own = true): Promise<string> {
    const parts = [this.note]
    for (const u of this.upstreams) {
      if (u.instructions) {
        parts.push(
          `Tools named ${u.name}${SEPARATOR}*: ${u.instructions.trim()}`
        )
      }
    }
    if (own && this.tellsFolder) {
      parts.push(
        await instructionNote(
          this.work,
          this.sendsFiles,
          this.home,
          this.skillsDir,
          this.instructionFilePaths,
          this.customInstructions
        )
      )
    }
    return parts.filter(Boolean).join("\n")
  }

  notRunning(): { name: string; error: string }[] {
    return this.upstreams
      .filter((u) => !u.ok)
      .map((u) => ({ name: u.name, error: u.error }))
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    log: Logger = this.log
  ): Promise<CallToolResult> {
    const started = Date.now()
    let last = "none yet"
    const steps: Logger = {
      info: (line) => {
        last = line
        log.info(line)
      },
      warn: (line) => {
        last = line
        log.warn(line)
      },
      error: log.error,
    }
    const quick = name !== "run_command" && this.builtinNames.has(name)
    const tick = setInterval(
      () =>
        (quick ? log.warn : log.info)(
          `${name} still running after ${Math.round((Date.now() - started) / 1000)} s (last step: ${last})`
        ),
      quick ? QUICK_TOOL_WARN_MS : LONG_CALL_NOTE_MS
    )
    tick.unref()
    const cancelled = () =>
      log.warn(
        `${name}: the extension gave up on the call or closed the connection after ${Date.now() - started} ms; it is stopped`
      )
    signal?.addEventListener("abort", cancelled, { once: true })
    let result: CallToolResult
    try {
      result = await this.route(name, args, signal, steps)
    } catch (e) {
      result = { content: [{ type: "text", text: message(e) }], isError: true }
    } finally {
      clearInterval(tick)
      signal?.removeEventListener("abort", cancelled)
    }
    const ms = Date.now() - started
    if (result.isError)
      log.error(`${name} failed (${ms} ms): ${errorText(result)}`)
    else log.info(`${name} done (${ms} ms): ${resultText(result)}`)
    return result
  }

  private async route(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
    log: Logger
  ): Promise<CallToolResult> {
    if (this.builtinNames.has(name)) {
      return await callBuiltin(name, args, this.work, signal, log)
    }
    const p = this.passThrough().find((x) => x.name === name)
    if (!p) throw new Error(`Unknown tool: ${name}`)
    log.info(
      `passing it to the MCP server "${p.upstream.name}" as ${p.tool.name}`
    )
    return await p.upstream.call(p.tool.name, args, signal)
  }

  async close(): Promise<void> {
    await Promise.all(this.upstreams.map((u) => u.close()))
  }
}

function contentText(result: CallToolResult): string {
  const parts = Array.isArray(result.content) ? result.content : []
  return parts
    .map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
    .join(" ")
}

function errorText(result: CallToolResult): string {
  return oneLine(contentText(result)) || "(no message)"
}

function resultText(result: CallToolResult): string {
  const s = contentText(result)
  return `${s.length} characters: ${oneLine(s, 200) || "(empty)"}`
}
