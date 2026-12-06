import http from "node:http"
import { API_BASE } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  extractSafeProxyTargetPath,
  HOST_LIMITS,
  PROXY_HOP_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"
import type express from "express"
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

const isStreamingOrLongUpload = (
  method: string,
  targetPath: string,
  headers: http.IncomingHttpHeaders
): boolean => {
  const accept = String(headers.accept ?? "").toLowerCase()
  if (accept.includes("text/event-stream")) return true
  if (
    method.toUpperCase() === "POST" &&
    (targetPath.startsWith(`${API_BASE}/files/uploads`) ||
      targetPath.startsWith(`${API_BASE}/database/backups/upload`) ||
      targetPath.startsWith(`${API_BASE}/ai-assistant/`) ||
      targetPath.startsWith(`${API_BASE}/ai-topics/`) ||
      targetPath.startsWith(`${API_BASE}/ai-call/`))
  ) {
    return true
  }
  return false
}

export const registerHostProxyEndpoint = (
  app: express.Express,
  store: HostStore
): void => {
  app.use(`${API_BASE}/hosts/:hostId/proxy`, (request, response) => {
    if (request.get(PROXY_HOP_HEADER)) {
      response.status(400).json({ message: "检测到代理循环请求，已拒绝" })
      return
    }

    const hostId = request.params.hostId
    if (!hostId) {
      response.status(400).json({ message: "缺少目标主机 ID" })
      return
    }

    const targetCheck = extractSafeProxyTargetPath(request.url)
    if (!targetCheck.ok) {
      response.status(400).json({ message: targetCheck.message })
      return
    }

    const remoteHost = store.getRemoteHostById(hostId)
    if (!remoteHost) {
      response.status(404).json({ message: "目标主机不存在" })
      return
    }

    const targetUrl = buildProxyTargetUrl(
      remoteHost.host,
      remoteHost.port,
      targetCheck.value
    )
    const parsedTarget = new URL(targetUrl)

    const outboundHeaders: http.OutgoingHttpHeaders = {}
    for (const [key, value] of Object.entries(request.headers)) {
      if (value === undefined) continue
      if (HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) continue
      outboundHeaders[key] = value
    }
    outboundHeaders.host = parsedTarget.host
    outboundHeaders[PROXY_HOP_HEADER] = "1"
    if (remoteHost.password) {
      outboundHeaders.authorization = `Bearer ${remoteHost.password}`
    }

    const longRunning = isStreamingOrLongUpload(
      request.method,
      targetCheck.value,
      request.headers
    )
    const responseWaitMs = longRunning ? 5 * 60_000 : HOST_LIMITS.proxyTimeoutMs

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
        method: request.method,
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
        response.status(status)
        response.setHeader(PROXY_UPSTREAM_HEADER, "1")
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue
          if (HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) continue
          response.setHeader(key, value)
        }
        const contentType = String(upstreamRes.headers["content-type"] ?? "")
        if (contentType.includes("text/event-stream")) {
          response.flushHeaders()
        }
        upstreamRes.pipe(response)
      }
    )

    const armHeaderTimer = () => {
      clearHeaderTimer()
      headerTimer = setTimeout(() => {
        if (settled) return
        settled = true
        upstreamReq.destroy()
        if (!response.headersSent) {
          response.setHeader(PROXY_UPSTREAM_HEADER, "1")
          response.status(504).json({
            message: `等待目标主机「${remoteHost.name}」响应超时`,
          })
        } else {
          response.destroy()
        }
      }, responseWaitMs)
      headerTimer.unref()
    }

    upstreamReq.on("finish", armHeaderTimer)
    upstreamReq.on("error", (error) => {
      clearHeaderTimer()
      if (settled) {
        if (!response.writableEnded) response.destroy(error)
        return
      }
      settled = true
      if (!response.headersSent) {
        response.setHeader(PROXY_UPSTREAM_HEADER, "1")
        response.status(502).json({
          message: `无法连接目标主机「${remoteHost.name}」（${remoteHost.host}:${remoteHost.port}）：${error.message}`,
        })
      } else {
        response.destroy(error)
      }
    })

    // 客户端主动取消或断开时立即释放上游请求（尤其 SSE 长连接与下载）。
    response.on("close", () => {
      clearHeaderTimer()
      if (!response.writableFinished) {
        settled = true
        upstreamReq.destroy()
      }
    })

    request.pipe(upstreamReq)
  })
}
