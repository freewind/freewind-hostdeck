import http from "node:http"
import type { Duplex } from "node:stream"
import { Readable } from "node:stream"
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web"
import {
  type AppEnv,
  type AppHono,
  streamToWebResponse,
} from "@server/common/hono"
import { API_BASE, ApiPath } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  extractSafeProxyTargetPath,
  HOST_LIMITS,
  PROXY_HOP_HEADER,
  PROXY_RELAY_ERROR_HEADER,
  PROXY_RELAY_TARGET_HEADER,
  PROXY_RELAY_VIA_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"
import type { Context } from "hono"
import {
  clearRelayCache,
  discoverRelayOrigin,
  getCachedRelayOrigin,
  isConnectFailure,
  isSafeRelayTargetUrl,
  listRelayCandidates,
} from "./relay"
import type { HostStore } from "./store"

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "cookie",
  "authorization",
])

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "set-cookie",
])

const DIRECT_PROXY_FAST_TIMEOUT_MS = 1_500

const isStreamingOrLongUpload = (
  method: string,
  targetPath: string,
  acceptHeader: string
): boolean => {
  if (acceptHeader.toLowerCase().includes("text/event-stream")) return true
  const upperMethod = method.toUpperCase()
  if (
    (upperMethod === "GET" || upperMethod === "POST") &&
    targetPath.startsWith(`${API_BASE}/self-deploy/bundle`)
  ) {
    return true
  }
  if (
    upperMethod === "POST" &&
    (targetPath.startsWith(`${API_BASE}/files/uploads`) ||
      targetPath.startsWith(`${API_BASE}/files/transfer-receive`) ||
      targetPath.startsWith(`${API_BASE}/database/backups/upload`) ||
      targetPath.startsWith(`${API_BASE}/ai-assistant/`) ||
      targetPath.startsWith(`${API_BASE}/ai-topics/`) ||
      targetPath.startsWith(`${API_BASE}/ai-call/`) ||
      targetPath.startsWith(`${API_BASE}/tools/install`) ||
      targetPath.startsWith(`${API_BASE}/speedtest/upload`))
  ) {
    return true
  }
  return false
}

type ForwardResult =
  | { ok: true; response: Response }
  | {
      ok: false
      kind: "error" | "timeout"
      error?: unknown
      response: Response
    }

const forwardHttpRequest = async (
  c: Context<AppEnv>,
  targetUrl: string,
  label: string,
  options: {
    responseWaitMs: number
    extraRequestHeaders?: Record<string, string>
    markRelayError?: boolean
    relayVia?: string
    bufferedBody?: Buffer | null
    skipHopHeader?: boolean
  }
): Promise<ForwardResult> => {
  const parsedTarget = new URL(targetUrl)
  const method = c.req.method.toUpperCase()

  const outboundHeaders: http.OutgoingHttpHeaders = {}
  c.req.raw.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower)) return
    if (lower === PROXY_RELAY_TARGET_HEADER) return
    outboundHeaders[key] = value
  })
  outboundHeaders.host = parsedTarget.host
  if (!options.skipHopHeader) {
    outboundHeaders[PROXY_HOP_HEADER] = "1"
  }
  if (options.extraRequestHeaders) {
    for (const [k, v] of Object.entries(options.extraRequestHeaders)) {
      outboundHeaders[k] = v
    }
  }
  if (options.bufferedBody !== undefined && options.bufferedBody !== null) {
    outboundHeaders["content-length"] = String(options.bufferedBody.byteLength)
  }

  const baseErrorHeaders: Record<string, string> = {
    [PROXY_UPSTREAM_HEADER]: "1",
    ...(options.markRelayError ? { [PROXY_RELAY_ERROR_HEADER]: "1" } : {}),
  }

  return await new Promise<ForwardResult>((resolve) => {
    let settled = false
    let headerTimer: ReturnType<typeof setTimeout> | null = null
    const clearHeaderTimer = () => {
      if (headerTimer) {
        clearTimeout(headerTimer)
        headerTimer = null
      }
    }

    const upstreamReq = http.request(
      {
        hostname: parsedTarget.hostname,
        port: Number(parsedTarget.port),
        path: `${parsedTarget.pathname}${parsedTarget.search}`,
        method,
        headers: outboundHeaders,
      },
      (upstreamRes) => {
        clearHeaderTimer()
        if (settled) {
          upstreamRes.destroy()
          return
        }
        settled = true
        const status = upstreamRes.statusCode ?? 502
        const responseHeaders = new Headers()
        responseHeaders.set(PROXY_UPSTREAM_HEADER, "1")
        if (options.relayVia) {
          responseHeaders.set(PROXY_RELAY_VIA_HEADER, options.relayVia)
        }
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue
          if (HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) continue
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, item)
          } else {
            responseHeaders.set(key, value)
          }
        }
        if (method === "HEAD" || status === 204 || status === 304) {
          upstreamRes.resume()
          resolve({
            ok: true,
            response: new Response(null, { status, headers: responseHeaders }),
          })
          return
        }
        resolve({
          ok: true,
          response: streamToWebResponse(
            upstreamRes,
            status,
            responseHeaders,
            () => {
              upstreamReq.destroy()
            }
          ),
        })
      }
    )

    const armHeaderTimer = () => {
      clearHeaderTimer()
      headerTimer = setTimeout(() => {
        if (settled) return
        settled = true
        upstreamReq.destroy()
        resolve({
          ok: false,
          kind: "timeout",
          response: c.json(
            { message: `等待目标主机「${label}」响应超时` },
            504,
            baseErrorHeaders
          ),
        })
      }, options.responseWaitMs)
      headerTimer.unref()
    }

    upstreamReq.on("finish", armHeaderTimer)
    upstreamReq.on("error", (error) => {
      clearHeaderTimer()
      if (settled) return
      settled = true
      resolve({
        ok: false,
        kind: "error",
        error,
        response: c.json(
          {
            message: `无法连接目标主机「${label}」：${error.message}`,
          },
          502,
          baseErrorHeaders
        ),
      })
    })

    const onAbort = () => {
      clearHeaderTimer()
      if (!settled) {
        settled = true
        upstreamReq.destroy()
      }
    }
    c.req.raw.signal.addEventListener("abort", onAbort, { once: true })

    if (method !== "GET" && method !== "HEAD") {
      if (options.bufferedBody !== undefined && options.bufferedBody !== null) {
        upstreamReq.end(options.bufferedBody)
        return
      }
      if (c.req.raw.body) {
        const reqStream = Readable.fromWeb(
          c.req.raw.body as NodeWebReadableStream<Uint8Array>
        )
        reqStream.on("error", (err) => upstreamReq.destroy(err))
        reqStream.pipe(upstreamReq)
        return
      }
    }
    upstreamReq.end()
  })
}

/** 通用 1 跳中转端点：仅转发 HostDeck /api/* 请求，严禁循环转发。 */
const handleRelay = async (c: Context<AppEnv>): Promise<Response> => {
  if (c.req.header(PROXY_HOP_HEADER)) {
    return c.json({ message: "检测到代理循环请求，已拒绝" }, 400, {
      [PROXY_RELAY_ERROR_HEADER]: "1",
    })
  }
  const rawTarget = c.req.header(PROXY_RELAY_TARGET_HEADER)
  if (!rawTarget) {
    return c.json({ message: "缺少中转目标地址" }, 400, {
      [PROXY_RELAY_ERROR_HEADER]: "1",
    })
  }
  const check = isSafeRelayTargetUrl(rawTarget)
  if (!check.ok) {
    return c.json({ message: check.message }, 400, {
      [PROXY_RELAY_ERROR_HEADER]: "1",
    })
  }

  const method = c.req.method.toUpperCase()
  const longRunning = isStreamingOrLongUpload(
    method,
    check.url.pathname,
    c.req.header("accept") ?? ""
  )
  const responseWaitMs = longRunning ? 5 * 60_000 : HOST_LIMITS.proxyTimeoutMs

  const result = await forwardHttpRequest(
    c,
    check.url.toString(),
    check.url.host,
    {
      responseWaitMs,
      markRelayError: true,
    }
  )
  return result.response
}

const handleProxy = async (
  c: Context<AppEnv>,
  store: HostStore
): Promise<Response> => {
  if (c.req.header(PROXY_HOP_HEADER)) {
    return c.json({ message: "检测到代理循环请求，已拒绝" }, 400)
  }

  const hostId = c.req.param("hostId")
  if (!hostId) {
    return c.json({ message: "缺少目标主机 ID" }, 400)
  }

  const parsedReqUrl = new URL(c.req.url)
  const tailPath = parsedReqUrl.pathname.replace(
    /^\/api\/hosts\/[^/]+\/proxy/,
    ""
  )
  const targetCheck = extractSafeProxyTargetPath(
    `${tailPath || "/"}${parsedReqUrl.search}`
  )
  if (!targetCheck.ok) {
    return c.json({ message: targetCheck.message }, 400)
  }

  const remoteHost = store.getRemoteHostById(hostId)
  if (!remoteHost) {
    return c.json({ message: "目标主机不存在" }, 404)
  }

  const targetUrl = buildProxyTargetUrl(
    remoteHost.host,
    remoteHost.port,
    targetCheck.value
  )
  const targetOrigin = new URL(targetUrl).origin
  const label = `${remoteHost.name}（${remoteHost.host}:${remoteHost.port}）`

  const method = c.req.method.toUpperCase()
  const idempotent = method === "GET" || method === "HEAD"
  const longRunning = isStreamingOrLongUpload(
    method,
    targetCheck.value,
    c.req.header("accept") ?? ""
  )
  const responseWaitMs = longRunning ? 5 * 60_000 : HOST_LIMITS.proxyTimeoutMs

  const candidates = listRelayCandidates(store, targetOrigin)
  const cachedRelay = getCachedRelayOrigin(targetOrigin)

  if (cachedRelay && candidates.includes(cachedRelay)) {
    const viaRes = await forwardHttpRequest(
      c,
      `${cachedRelay}${ApiPath.hostsRelay}`,
      label,
      {
        responseWaitMs,
        extraRequestHeaders: { [PROXY_RELAY_TARGET_HEADER]: targetUrl },
        relayVia: cachedRelay,
        skipHopHeader: true,
      }
    )
    if (
      viaRes.ok &&
      viaRes.response.headers.get(PROXY_RELAY_ERROR_HEADER) !== "1" &&
      !(
        viaRes.response.status === 404 &&
        !viaRes.response.headers.get(PROXY_UPSTREAM_HEADER)
      )
    ) {
      return viaRes.response
    }
    clearRelayCache(targetOrigin)
    if (viaRes.ok) {
      void viaRes.response.body?.cancel().catch(() => {})
    }
    // 非幂等请求若经缓存中转失败且 body 已消费，直接返回错误避免重复提交
    if (!idempotent) {
      return viaRes.response
    }
  }

  const directWaitMs =
    idempotent && !longRunning && candidates.length > 0
      ? Math.min(DIRECT_PROXY_FAST_TIMEOUT_MS, responseWaitMs)
      : responseWaitMs

  const direct = await forwardHttpRequest(c, targetUrl, label, {
    responseWaitMs: directWaitMs,
  })
  if (direct.ok) {
    return direct.response
  }

  // 无缓存时仅在幂等请求或直连根本未建立连接时尝试自动 1 跳中转
  const canTryRelay =
    candidates.length > 0 &&
    (idempotent || (direct.kind === "error" && isConnectFailure(direct.error)))

  if (!canTryRelay) {
    return direct.response
  }

  const discoveredRelay = await discoverRelayOrigin(store, targetOrigin)
  if (!discoveredRelay) {
    return direct.response
  }

  // 非幂等请求 body 流可能已消费，仅当无 body 或幂等时透明重发
  if (!idempotent && c.req.raw.body) {
    return direct.response
  }

  const relayed = await forwardHttpRequest(
    c,
    `${discoveredRelay}${ApiPath.hostsRelay}`,
    label,
    {
      responseWaitMs,
      extraRequestHeaders: { [PROXY_RELAY_TARGET_HEADER]: targetUrl },
      relayVia: discoveredRelay,
      skipHopHeader: true,
    }
  )
  return relayed.response
}

export const registerHostProxyEndpoint = (
  app: AppHono,
  store: HostStore
): void => {
  app.all(ApiPath.hostsRelay, (c) => handleRelay(c))
  app.all(`${API_BASE}/hosts/:hostId/proxy/*`, (c) => handleProxy(c, store))
  app.all(`${API_BASE}/hosts/:hostId/proxy`, (c) => handleProxy(c, store))
}

const WS_PROXY_PATTERN = /^\/api\/hosts\/([^/]+)\/proxy(\/.*)?$/
const WS_CONNECT_TIMEOUT_MS = 10_000

const writeUpgradeError = (
  socket: Duplex,
  statusCode: number,
  message: string,
  extraHeaders?: Record<string, string>
): void => {
  if (socket.destroyed) return
  const safeMessage = message.replaceAll(/[\r\n]/g, " ").trim() || "Error"
  const headers = [
    `HTTP/1.1 ${statusCode} ${safeMessage}`,
    "Connection: close",
    "Content-Length: 0",
    ...Object.entries(extraHeaders ?? {}).map(([k, v]) => `${k}: ${v}`),
    "",
    "",
  ]
  socket.write(headers.join("\r\n"))
  socket.destroy()
}

type WsUpgradeAttemptResult =
  | { ok: true }
  | {
      ok: false
      kind: "error" | "timeout" | "response"
      statusCode: number
      statusMessage: string
      relayError: boolean
      hasUpstreamHeader: boolean
    }

const attemptWebSocketUpgrade = (
  targetUrl: string,
  req: http.IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
  options: {
    timeoutMs: number
    extraRequestHeaders?: Record<string, string>
    skipHopHeader?: boolean
  }
): Promise<WsUpgradeAttemptResult> => {
  const parsedTarget = new URL(targetUrl)
  const clientKey = req.headers["sec-websocket-key"]
  const outboundHeaders: http.OutgoingHttpHeaders = {
    host: parsedTarget.host,
    connection: "Upgrade",
    upgrade: "websocket",
    "sec-websocket-key": typeof clientKey === "string" ? clientKey : "",
    "sec-websocket-version":
      typeof req.headers["sec-websocket-version"] === "string"
        ? req.headers["sec-websocket-version"]
        : "13",
  }
  const protocol = req.headers["sec-websocket-protocol"]
  if (typeof protocol === "string" && protocol.trim()) {
    outboundHeaders["sec-websocket-protocol"] = protocol
  }
  if (!options.skipHopHeader) {
    outboundHeaders[PROXY_HOP_HEADER] = "1"
  }
  if (options.extraRequestHeaders) {
    for (const [k, v] of Object.entries(options.extraRequestHeaders)) {
      outboundHeaders[k] = v
    }
  }

  return new Promise<WsUpgradeAttemptResult>((resolve) => {
    let settled = false
    const onClientClose = () => {
      if (!settled) {
        settled = true
        clearTimer()
        upstreamReq.destroy()
        resolve({
          ok: false,
          kind: "error",
          statusCode: 499,
          statusMessage: "Client Closed",
          relayError: false,
          hasUpstreamHeader: false,
        })
      }
    }
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      clientSocket.off("close", onClientClose)
      upstreamReq.destroy()
      resolve({
        ok: false,
        kind: "timeout",
        statusCode: 504,
        statusMessage: "Upstream WebSocket Timeout",
        relayError: true,
        hasUpstreamHeader: false,
      })
    }, options.timeoutMs)
    timer.unref()

    const clearTimer = () => {
      clearTimeout(timer)
    }

    const upstreamReq = http.request({
      hostname: parsedTarget.hostname,
      port: Number(parsedTarget.port),
      path: `${parsedTarget.pathname}${parsedTarget.search}`,
      method: "GET",
      headers: outboundHeaders,
    })

    clientSocket.once("close", onClientClose)

    upstreamReq.on("upgrade", (upstreamRes, upstreamSocket, upstreamHead) => {
      clearTimer()
      clientSocket.off("close", onClientClose)
      if (settled || clientSocket.destroyed) {
        upstreamSocket.destroy()
        if (!settled) {
          settled = true
          resolve({
            ok: false,
            kind: "error",
            statusCode: 499,
            statusMessage: "Client Closed",
            relayError: false,
            hasUpstreamHeader: false,
          })
        }
        return
      }
      settled = true

      const responseLines = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
      ]
      const accept = upstreamRes.headers["sec-websocket-accept"]
      if (typeof accept === "string" && accept.trim()) {
        responseLines.push(`Sec-WebSocket-Accept: ${accept}`)
      }
      const chosenProto = upstreamRes.headers["sec-websocket-protocol"]
      if (typeof chosenProto === "string" && chosenProto.trim()) {
        responseLines.push(`Sec-WebSocket-Protocol: ${chosenProto}`)
      }
      responseLines.push("", "")
      clientSocket.write(responseLines.join("\r\n"))

      if (
        "setNoDelay" in clientSocket &&
        typeof clientSocket.setNoDelay === "function"
      ) {
        clientSocket.setNoDelay(true)
      }
      if (
        "setNoDelay" in upstreamSocket &&
        typeof upstreamSocket.setNoDelay === "function"
      ) {
        upstreamSocket.setNoDelay(true)
      }

      if (head.length > 0) upstreamSocket.write(head)
      if (upstreamHead.length > 0) clientSocket.write(upstreamHead)

      let tornDown = false
      const teardown = () => {
        if (tornDown) return
        tornDown = true
        clientSocket.unpipe(upstreamSocket)
        upstreamSocket.unpipe(clientSocket)
        if (!upstreamSocket.destroyed) upstreamSocket.destroy()
        if (!clientSocket.destroyed) clientSocket.destroy()
      }
      upstreamSocket.on("error", teardown)
      clientSocket.on("error", teardown)
      upstreamSocket.on("end", teardown)
      clientSocket.on("end", teardown)
      upstreamSocket.on("close", teardown)
      clientSocket.on("close", teardown)

      clientSocket.pipe(upstreamSocket)
      upstreamSocket.pipe(clientSocket)
      resolve({ ok: true })
    })

    upstreamReq.on("response", (upstreamRes) => {
      clearTimer()
      clientSocket.off("close", onClientClose)
      upstreamRes.resume()
      if (settled) return
      settled = true
      resolve({
        ok: false,
        kind: "response",
        statusCode: upstreamRes.statusCode ?? 502,
        statusMessage: upstreamRes.statusMessage ?? "Bad Gateway",
        relayError: upstreamRes.headers[PROXY_RELAY_ERROR_HEADER] === "1",
        hasUpstreamHeader: Boolean(upstreamRes.headers[PROXY_UPSTREAM_HEADER]),
      })
    })

    upstreamReq.on("error", () => {
      clearTimer()
      clientSocket.off("close", onClientClose)
      if (settled) return
      settled = true
      resolve({
        ok: false,
        kind: "error",
        statusCode: 502,
        statusMessage: "Bad Gateway",
        relayError: true,
        hasUpstreamHeader: false,
      })
    })

    upstreamReq.end()
  })
}

const headerValue = (
  value: string | string[] | undefined
): string | undefined => (Array.isArray(value) ? value[0] : value)

/**
 * 接管 /api/hosts/:hostId/proxy/* 与 /api/hosts/relay 的 WebSocket Upgrade 请求。
 * 与 HTTP 代理保持一致：优先直连，失败时可经已启用邻居自动 1 跳中转。
 */
export const handleHostProxyUpgrade = (
  req: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
  store: HostStore
): boolean => {
  const rawUrl = req.url ?? ""
  const qIndex = rawUrl.indexOf("?")
  const pathname = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex)
  const search = qIndex === -1 ? "" : rawUrl.slice(qIndex)

  const isRelay = pathname === ApiPath.hostsRelay
  const proxyMatch = isRelay ? null : WS_PROXY_PATTERN.exec(pathname)
  if (!isRelay && !proxyMatch) return false

  if (headerValue(req.headers[PROXY_HOP_HEADER])) {
    writeUpgradeError(socket, 400, "Proxy Loop Rejected", {
      ...(isRelay ? { [PROXY_RELAY_ERROR_HEADER]: "1" } : {}),
    })
    return true
  }

  const clientKey = req.headers["sec-websocket-key"]
  if (typeof clientKey !== "string" || !clientKey.trim()) {
    writeUpgradeError(socket, 400, "Missing WebSocket Key")
    return true
  }

  if (isRelay) {
    const rawTarget = headerValue(req.headers[PROXY_RELAY_TARGET_HEADER])
    if (!rawTarget) {
      writeUpgradeError(socket, 400, "Missing Relay Target", {
        [PROXY_RELAY_ERROR_HEADER]: "1",
      })
      return true
    }
    const check = isSafeRelayTargetUrl(rawTarget)
    if (!check.ok) {
      writeUpgradeError(socket, 400, "Invalid Relay Target", {
        [PROXY_RELAY_ERROR_HEADER]: "1",
      })
      return true
    }
    void attemptWebSocketUpgrade(check.url.toString(), req, socket, head, {
      timeoutMs: WS_CONNECT_TIMEOUT_MS,
    }).then((result) => {
      if (result.ok || socket.destroyed) return
      writeUpgradeError(socket, result.statusCode, result.statusMessage, {
        [PROXY_UPSTREAM_HEADER]: "1",
        ...(result.kind !== "response"
          ? { [PROXY_RELAY_ERROR_HEADER]: "1" }
          : {}),
      })
    })
    return true
  }

  let hostId = ""
  try {
    hostId = decodeURIComponent(proxyMatch?.[1] ?? "")
  } catch {
    writeUpgradeError(socket, 400, "Invalid Host Id")
    return true
  }
  const targetCheck = extractSafeProxyTargetPath(
    `${proxyMatch?.[2] || "/"}${search}`
  )
  if (!targetCheck.ok) {
    writeUpgradeError(socket, 400, "Invalid Proxy Target")
    return true
  }
  const remoteHost = store.getRemoteHostById(hostId)
  if (!remoteHost) {
    writeUpgradeError(socket, 404, "Host Not Found")
    return true
  }

  const targetUrl = buildProxyTargetUrl(
    remoteHost.host,
    remoteHost.port,
    targetCheck.value
  )
  const targetOrigin = new URL(targetUrl).origin

  void (async () => {
    const candidates = listRelayCandidates(store, targetOrigin)
    const cachedRelay = getCachedRelayOrigin(targetOrigin)

    if (cachedRelay && candidates.includes(cachedRelay)) {
      const viaRes = await attemptWebSocketUpgrade(
        `${cachedRelay}${ApiPath.hostsRelay}`,
        req,
        socket,
        head,
        {
          timeoutMs: WS_CONNECT_TIMEOUT_MS,
          extraRequestHeaders: { [PROXY_RELAY_TARGET_HEADER]: targetUrl },
          skipHopHeader: true,
        }
      )
      if (viaRes.ok || socket.destroyed) return
      if (
        viaRes.kind === "response" &&
        !viaRes.relayError &&
        !(viaRes.statusCode === 404 && !viaRes.hasUpstreamHeader)
      ) {
        writeUpgradeError(socket, viaRes.statusCode, viaRes.statusMessage)
        return
      }
      clearRelayCache(targetOrigin)
    }

    const direct = await attemptWebSocketUpgrade(targetUrl, req, socket, head, {
      timeoutMs:
        candidates.length > 0
          ? DIRECT_PROXY_FAST_TIMEOUT_MS
          : WS_CONNECT_TIMEOUT_MS,
    })
    if (direct.ok || socket.destroyed) return
    if (direct.kind === "response" || candidates.length === 0) {
      writeUpgradeError(socket, direct.statusCode, direct.statusMessage)
      return
    }

    const discoveredRelay = await discoverRelayOrigin(store, targetOrigin)
    if (!discoveredRelay || socket.destroyed) {
      writeUpgradeError(socket, direct.statusCode, direct.statusMessage)
      return
    }

    const relayed = await attemptWebSocketUpgrade(
      `${discoveredRelay}${ApiPath.hostsRelay}`,
      req,
      socket,
      head,
      {
        timeoutMs: WS_CONNECT_TIMEOUT_MS,
        extraRequestHeaders: { [PROXY_RELAY_TARGET_HEADER]: targetUrl },
        skipHopHeader: true,
      }
    )
    if (!relayed.ok && !socket.destroyed) {
      writeUpgradeError(socket, relayed.statusCode, relayed.statusMessage)
    }
  })()

  return true
}

const attachedWsProxyServers = new WeakSet<http.Server>()

/** 在 Node HTTP Server 上挂载跨主机 WebSocket 代理（幂等）。 */
export const attachHostProxyWsBridge = (
  server: http.Server,
  store: HostStore
): void => {
  if (attachedWsProxyServers.has(server)) return
  attachedWsProxyServers.add(server)
  server.on("upgrade", (req, socket, head) => {
    handleHostProxyUpgrade(req, socket, head, store)
  })
}
