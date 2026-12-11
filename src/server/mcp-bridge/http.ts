// MCP over Streamable HTTP (/mcp) 与扩展性能日志 (/perf) 请求处理器，复用 HostDeck 主端口。

import { timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js"
import type { Hub } from "./hub"
import { type Logger, message, oneLine, short, silent, tagged } from "./log"
import { NAME, VERSION } from "./name"
import { appendPerf, cleanLines, PERF_BODY_LIMIT } from "./perf"

const BODY_LIMIT = 8 * 1024 * 1024
const SLOW_BODY_MS = 5_000
const REPLY_KEEP = 64 * 1024

export type BridgeHttpContext = {
  enabled: boolean
  token: string
  hub: Hub | null
  log: Logger
  perfLogPath: string
}

function mcpServerFor(
  hub: Hub,
  log: Logger,
  instructions: string | undefined
): Server {
  const server = new Server(
    { name: NAME, version: VERSION },
    { capabilities: { tools: {} }, instructions }
  )
  server.setRequestHandler(ListToolsRequestSchema, () => {
    const tools = hub.listTools()
    log.info(`listed ${tools.length} tools`)
    return { tools }
  })
  server.setRequestHandler(CallToolRequestSchema, async (req, extra) =>
    hub.callTool(
      req.params.name,
      (req.params.arguments ?? {}) as Record<string, unknown>,
      extra.signal,
      log
    )
  )
  server.onerror = (e) => log.error(`MCP: ${message(e)}`)
  return server
}

function checkRequest(
  req: IncomingMessage,
  token: string
): { status: number; message: string } | null {
  const origin = req.headers.origin
  if (origin && !origin.startsWith("chrome-extension://")) {
    return { status: 403, message: "Origin not allowed" }
  }
  const auth = req.headers.authorization ?? ""
  const given = Buffer.from(
    auth.startsWith("Bearer ") ? auth.slice(7).trim() : ""
  )
  const want = Buffer.from(token)
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return { status: 401, message: "Missing or wrong token" }
  }
  return null
}

function reply(res: ServerResponse, status: number, text: string): void {
  res
    .writeHead(status, { "content-type": "text/plain; charset=utf-8" })
    .end(text)
}

function replyRpcError(
  res: ServerResponse,
  status: number,
  code: number,
  text: string
): void {
  res.writeHead(status, { "content-type": "application/json" }).end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message: text },
      id: null,
    })
  )
}

const from = (req: IncomingMessage) =>
  (req.socket.remoteAddress ?? "?").replace(/^::ffff:/, "")

async function readBody(
  req: IncomingMessage,
  limit: number
): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size <= limit) chunks.push(c)
  }
  return size > limit ? null : Buffer.concat(chunks).toString("utf8")
}

function helloIn(body: unknown): { name: string; version: string } | undefined {
  for (const m of Array.isArray(body) ? body : [body]) {
    if (
      typeof m !== "object" ||
      m === null ||
      (m as { method?: unknown }).method !== "initialize"
    )
      continue
    const client = (
      m as { params?: { clientInfo?: { name?: unknown; version?: unknown } } }
    ).params?.clientInfo
    const text = (v: unknown) => (typeof v === "string" ? v : "")
    return {
      name: text(client?.name),
      version: text(client?.version),
    }
  }
  return undefined
}

function extensionOlderThan011(client: {
  name: string
  version: string
}): boolean {
  if (client.name !== "gemini-mcp-bridge") return false
  const match = /^(\d+)\.(\d+)/.exec(client.version)
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return major === 0 && minor < 11
}

function describe(body: unknown): string {
  return (Array.isArray(body) ? body : [body])
    .map((m) => {
      if (typeof m !== "object" || m === null) return "not a JSON-RPC message"
      const { method, params } = m as {
        method?: unknown
        params?: Record<string, unknown>
      }
      if (method === "tools/call") {
        return `tools/call ${String(params?.name)} ${short(params?.arguments ?? {})}`
      }
      if (method === "initialize") {
        const client = params?.clientInfo as
          | { name?: unknown; version?: unknown }
          | undefined
        return `initialize from ${String(client?.name)} ${String(client?.version)}`
      }
      return typeof method === "string" ? method : "a reply to the server"
    })
    .join(", ")
}

function rpcErrors(text: string): string[] {
  const start = text.trimStart()[0]
  const parts =
    start === "{" || start === "["
      ? [text]
      : text
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5))
  const out: string[] = []
  for (const part of parts) {
    let v: unknown
    try {
      v = JSON.parse(part)
    } catch {
      continue
    }
    for (const m of Array.isArray(v) ? v : [v]) {
      const e = (m as { error?: { code?: unknown; message?: unknown } } | null)
        ?.error
      if (e) out.push(`${String(e.code)} ${oneLine(String(e.message), 200)}`)
    }
  }
  return out
}

function watchReply(
  res: ServerResponse
): () => { bytes: number; text: string } {
  const kept: Buffer[] = []
  let bytes = 0
  const take = (chunk: unknown, encoding: unknown) => {
    if (typeof chunk !== "string" && !(chunk instanceof Uint8Array)) return
    const b =
      typeof chunk === "string"
        ? Buffer.from(
            chunk,
            typeof encoding === "string" ? (encoding as BufferEncoding) : "utf8"
          )
        : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
    bytes += b.length
    if (bytes <= REPLY_KEEP) kept.push(b)
  }
  const write = res.write.bind(res) as (...a: unknown[]) => boolean
  const end = res.end.bind(res) as (...a: unknown[]) => ServerResponse
  res.write = ((...a: unknown[]) => {
    take(a[0], a[1])
    return write(...a)
  }) as ServerResponse["write"]
  res.end = ((...a: unknown[]) => {
    take(a[0], a[1])
    return end(...a)
  }) as ServerResponse["end"]
  return () => ({ bytes, text: Buffer.concat(kept).toString("utf8") })
}

async function mcpRequest(
  hub: Hub,
  req: IncomingMessage,
  res: ServerResponse,
  log: Logger,
  ms: () => number
): Promise<void> {
  const slow = setTimeout(
    () =>
      log.warn(
        `still reading the request body from ${from(req)} after ${SLOW_BODY_MS / 1000} s`
      ),
    SLOW_BODY_MS
  )
  slow.unref()
  let raw: string | null
  try {
    raw = await readBody(req, BODY_LIMIT)
  } catch (e) {
    log.error(
      `connection from ${from(req)} broke off while reading the body (${ms()} ms): ${message(e)}`
    )
    return
  } finally {
    clearTimeout(slow)
  }
  if (raw === null) {
    log.warn(`refused request from ${from(req)}: body over ${BODY_LIMIT} bytes`)
    return replyRpcError(res, 413, -32600, "Request body too large")
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    log.warn(
      `refused request from ${from(req)}: not JSON (${Buffer.byteLength(raw)} bytes): ${message(e)}`
    )
    return replyRpcError(res, 400, -32700, "Parse error: invalid JSON")
  }
  log.info(
    `← ${describe(parsed)} · ${Buffer.byteLength(raw)} bytes from ${from(req)}`
  )

  const hello = helloIn(parsed)
  const instructions = hello
    ? await hub.instructions(!extensionOlderThan011(hello))
    : undefined
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const server = mcpServerFor(hub, log, instructions)
  const snapshot = watchReply(res)
  res.on("finish", () => {
    const { bytes, text } = snapshot()
    const errors =
      bytes <= REPLY_KEEP && text.includes('"error"') ? rpcErrors(text) : []
    const what = `→ HTTP ${res.statusCode}, ${bytes} bytes, ${ms()} ms`
    if (errors.length) log.error(`${what}: JSON-RPC error ${errors.join("; ")}`)
    else if (res.statusCode >= 400) {
      log.error(`${what}${text ? `: ${oneLine(text, 300)}` : ""}`)
    } else log.info(what)
  })
  res.on("close", () => {
    if (!res.writableFinished) {
      log.error(
        `the connection closed after ${ms()} ms, before the reply was sent: the extension gave up or went away`
      )
    }
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(req, res, parsed)
}

async function perfRequest(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  log: Logger,
  first: { told: boolean }
): Promise<void> {
  let body: string | null
  try {
    body = await readBody(req, PERF_BODY_LIMIT)
  } catch (e) {
    log.warn(`a performance log upload broke off (${message(e)})`)
    return
  }
  if (body === null) {
    log.warn(`refused a performance log upload over ${PERF_BODY_LIMIT} bytes`)
    return reply(res, 413, "Too large")
  }
  try {
    appendPerf(file, cleanLines(body))
  } catch (e) {
    log.error(`cannot write ${file}: ${message(e)}`)
    return reply(res, 500, "Cannot write the performance log")
  }
  if (!first.told) {
    first.told = true
    log.info(`the extension's performance log goes to ${file}`)
  }
  reply(res, 200, file)
}

/** 判断请求路径是否归 MCP Bridge 接管。 */
export function isMcpBridgePath(url: string | undefined): boolean {
  const pathname = (url ?? "/").split("?")[0]
  return pathname === "/mcp" || pathname === "/perf"
}

/** 创建处理 /mcp 与 /perf 的 Node HTTP 请求处理器。 */
export function createMcpBridgeHttpHandler(
  getContext: () => BridgeHttpContext
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  let count = 0
  const perfTold = { told: false }
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const ctx = getContext()
    const root = ctx.log ?? silent
    const log = tagged(root, `#${++count}`)
    const started = Date.now()
    const ms = () => Date.now() - started
    try {
      const pathname = (req.url ?? "/").split("?")[0]
      if (!ctx.enabled || !ctx.hub) {
        log.warn(`refused ${req.method} ${pathname}: MCP Bridge is disabled`)
        return reply(res, 503, "MCP Bridge is disabled")
      }
      const refused = checkRequest(req, ctx.token)
      if (refused) {
        log.warn(
          `refused ${req.method} ${pathname} from ${from(req)} (origin ${req.headers.origin ?? "none"}): ${refused.message}`
        )
        return reply(res, refused.status, refused.message)
      }
      if (req.method !== "POST") {
        log.warn(`refused ${req.method} ${pathname}: only POST is answered`)
        res.setHeader("allow", "POST")
        return reply(
          res,
          405,
          pathname === "/perf"
            ? "Only POST"
            : "Only POST: this server keeps no sessions"
        )
      }
      if (pathname === "/perf") {
        await perfRequest(req, res, ctx.perfLogPath, log, perfTold)
        return
      }
      await mcpRequest(ctx.hub, req, res, log, ms)
    } catch (e: unknown) {
      log.error(
        `internal error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`
      )
      if (!res.headersSent) reply(res, 500, "Internal error")
    }
  }
}
