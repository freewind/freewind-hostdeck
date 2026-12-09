import http from "node:http"
import { Readable } from "node:stream"
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web"
import {
  type AppEnv,
  type AppHono,
  streamToWebResponse,
} from "@server/common/hono"
import { API_BASE } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  extractSafeProxyTargetPath,
  HOST_LIMITS,
  PROXY_HOP_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"
import type { Context } from "hono"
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
  acceptHeader: string
): boolean => {
  if (acceptHeader.toLowerCase().includes("text/event-stream")) return true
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
  const parsedTarget = new URL(targetUrl)

  const outboundHeaders: http.OutgoingHttpHeaders = {}
  c.req.raw.headers.forEach((value, key) => {
    if (HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) return
    outboundHeaders[key] = value
  })
  outboundHeaders.host = parsedTarget.host
  outboundHeaders[PROXY_HOP_HEADER] = "1"
  if (remoteHost.password) {
    outboundHeaders.authorization = `Bearer ${remoteHost.password}`
  }

  const method = c.req.method.toUpperCase()
  const longRunning = isStreamingOrLongUpload(
    method,
    targetCheck.value,
    c.req.header("accept") ?? ""
  )
  const responseWaitMs = longRunning ? 5 * 60_000 : HOST_LIMITS.proxyTimeoutMs

  return await new Promise<Response>((resolve) => {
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
          resolve(new Response(null, { status, headers: responseHeaders }))
          return
        }
        resolve(
          streamToWebResponse(upstreamRes, status, responseHeaders, () => {
            upstreamReq.destroy()
          })
        )
      }
    )

    const armHeaderTimer = () => {
      clearHeaderTimer()
      headerTimer = setTimeout(() => {
        if (settled) return
        settled = true
        upstreamReq.destroy()
        resolve(
          c.json(
            { message: `等待目标主机「${remoteHost.name}」响应超时` },
            504,
            { [PROXY_UPSTREAM_HEADER]: "1" }
          )
        )
      }, responseWaitMs)
      headerTimer.unref()
    }

    upstreamReq.on("finish", armHeaderTimer)
    upstreamReq.on("error", (error) => {
      clearHeaderTimer()
      if (settled) return
      settled = true
      resolve(
        c.json(
          {
            message: `无法连接目标主机「${remoteHost.name}」（${remoteHost.host}:${remoteHost.port}）：${error.message}`,
          },
          502,
          { [PROXY_UPSTREAM_HEADER]: "1" }
        )
      )
    })

    const onAbort = () => {
      clearHeaderTimer()
      if (!settled) {
        settled = true
        upstreamReq.destroy()
      }
    }
    c.req.raw.signal.addEventListener("abort", onAbort, { once: true })

    if (c.req.raw.body && method !== "GET" && method !== "HEAD") {
      const reqStream = Readable.fromWeb(
        c.req.raw.body as NodeWebReadableStream<Uint8Array>
      )
      reqStream.on("error", (err) => upstreamReq.destroy(err))
      reqStream.pipe(upstreamReq)
    } else {
      upstreamReq.end()
    }
  })
}

export const registerHostProxyEndpoint = (
  app: AppHono,
  store: HostStore
): void => {
  app.all(`${API_BASE}/hosts/:hostId/proxy/*`, (c) => handleProxy(c, store))
  app.all(`${API_BASE}/hosts/:hostId/proxy`, (c) => handleProxy(c, store))
}
