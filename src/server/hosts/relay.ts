import { API_BASE, ApiPath } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  PROXY_RELAY_ERROR_HEADER,
  PROXY_RELAY_TARGET_HEADER,
  PROXY_RELAY_VIA_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"
import type { HostStore } from "./store"

/** 内存级中转缓存：targetOrigin -> relayOrigin */
type RelayCacheEntry = {
  relayOrigin: string
  updatedAt: number
}

const RELAY_CACHE_TTL_MS = 5 * 60_000
/** 首次直连快速探测超时（避免 FakeIP TUN 黑洞干等 8s）。 */
const DIRECT_FAST_TIMEOUT_MS = 1_500
/** 中转探测单节点超时。 */
const RELAY_PROBE_TIMEOUT_MS = 4_000

const relayCache = new Map<string, RelayCacheEntry>()

export const clearRelayCache = (targetOrigin?: string): void => {
  if (targetOrigin) {
    relayCache.delete(targetOrigin)
    return
  }
  relayCache.clear()
}

export const getCachedRelayOrigin = (targetOrigin: string): string | null => {
  const entry = relayCache.get(targetOrigin)
  if (!entry) return null
  if (Date.now() - entry.updatedAt > RELAY_CACHE_TTL_MS) {
    relayCache.delete(targetOrigin)
    return null
  }
  return entry.relayOrigin
}

export const setCachedRelayOrigin = (
  targetOrigin: string,
  relayOrigin: string
): void => {
  relayCache.set(targetOrigin, { relayOrigin, updatedAt: Date.now() })
}

export const isSafeRelayTargetUrl = (
  raw: string
): { ok: true; url: URL } | { ok: false; message: string } => {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, message: "无效的中转目标地址" }
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: "仅支持 http/https 中转目标" }
  }
  if (!parsed.pathname.startsWith(`${API_BASE}/`)) {
    return { ok: false, message: "仅允许转发 HostDeck API 路径" }
  }
  return { ok: true, url: parsed }
}

const CONNECT_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNRESET",
  "EHOSTDOWN",
])

/** 判断是否为尚未建立 TCP 连接的网络错误（写操作仅在此类错误下才允许转走中转）。 */
export const isConnectFailure = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false
  const err = error as { code?: unknown; cause?: unknown }
  if (typeof err.code === "string" && CONNECT_ERROR_CODES.has(err.code)) {
    return true
  }
  if (err.cause && typeof err.cause === "object") {
    const causeCode = (err.cause as { code?: unknown }).code
    if (typeof causeCode === "string" && CONNECT_ERROR_CODES.has(causeCode)) {
      return true
    }
  }
  return false
}

const isIdempotentMethod = (method: string): boolean => {
  const upper = method.toUpperCase()
  return upper === "GET" || upper === "HEAD"
}

export const listRelayCandidates = (
  hostStore: HostStore,
  targetOrigin: string,
  excludeOrigin?: string
): string[] => {
  const seen = new Set<string>()
  const origins: string[] = []
  for (const host of hostStore.listRemoteHosts()) {
    if (!host.enabled) continue
    let origin: string
    try {
      origin = new URL(buildProxyTargetUrl(host.host, host.port, "/")).origin
    } catch {
      continue
    }
    if (origin === targetOrigin) continue
    if (excludeOrigin && origin === excludeOrigin) continue
    if (seen.has(origin)) continue
    seen.add(origin)
    origins.push(origin)
  }
  return origins
}

const isUsableRelayResponse = (res: Response): boolean => {
  // 中转节点明确标记连不上目标/超时
  if (res.headers.get(PROXY_RELAY_ERROR_HEADER) === "1") return false
  // 目标邻居是旧版本，没有 /api/hosts/relay 端点
  if (res.status === 404 && !res.headers.get(PROXY_UPSTREAM_HEADER)) {
    return false
  }
  return true
}

const makeRelayHeaders = (
  targetUrl: string,
  baseHeaders?: HeadersInit
): Headers => {
  const headers = new Headers(baseHeaders)
  headers.delete("host")
  headers.set(PROXY_RELAY_TARGET_HEADER, targetUrl)
  // 不在这里加 PROXY_HOP_HEADER：由中转节点 forwardHttpRequest 发往最终目标时统一加上 hop=1，
  // 从而严格保证最多 1 跳并防止中转端点自拒。
  return headers
}

const fetchViaSingleRelay = async (
  relayOrigin: string,
  targetUrl: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> => {
  const relayUrl = `${relayOrigin}${ApiPath.hostsRelay}`
  const signal = init.signal
    ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs)
  const res = await fetch(relayUrl, {
    ...init,
    headers: makeRelayHeaders(targetUrl, init.headers),
    signal,
  })
  if (!isUsableRelayResponse(res)) {
    // 释放无用响应体，避免连接泄漏
    void res.body?.cancel().catch(() => {})
    throw new Error(
      `中转节点 ${relayOrigin} 无法连接目标（HTTP ${res.status}）`
    )
  }
  return res
}

/** 仅用于无缓存时快速并发探测哪个在线邻居可达目标 origin（使用 /api/health）。 */
export const discoverRelayOrigin = async (
  hostStore: HostStore,
  targetOrigin: string,
  timeoutMs = RELAY_PROBE_TIMEOUT_MS
): Promise<string | null> => {
  const candidates = listRelayCandidates(hostStore, targetOrigin)
  if (candidates.length === 0) return null
  const healthUrl = `${targetOrigin}${ApiPath.health}`
  try {
    const relayOrigin = await Promise.any(
      candidates.map(async (origin) => {
        const res = await fetchViaSingleRelay(
          origin,
          healthUrl,
          { method: "GET" },
          timeoutMs
        )
        void res.body?.cancel().catch(() => {})
        return origin
      })
    )
    setCachedRelayOrigin(targetOrigin, relayOrigin)
    return relayOrigin
  } catch {
    return null
  }
}

export type FetchHostWithRelayOptions = RequestInit & {
  timeoutMs?: number
  /** 为 true 时直接走给定 relayOrigin，不做直连或重探。 */
  forceRelayOrigin?: string
}

export type FetchHostWithRelayResult = {
  response: Response
  latencyMs: number
  relayOrigin: string | null
}

/**
 * 统一的跨主机请求入口（支持零配置 1 跳自动中转）：
 * 1. 若命中 relayCache 且邻居仍启用，直接走该中转；失效时清缓存并回退直连/重探；
 * 2. 未命中缓存时直连（幂等 GET/HEAD 用短超时避免 TUN 黑洞干等）；
 * 3. 直连失败时并发探测所有已启用邻居（最多 1 跳防环路），首个有效响应胜出并缓存。
 */
export const fetchHostWithRelay = async (
  hostStore: HostStore,
  targetUrl: string,
  options: FetchHostWithRelayOptions = {}
): Promise<FetchHostWithRelayResult> => {
  const { timeoutMs = 8_000, forceRelayOrigin, ...init } = options
  const method = (init.method ?? "GET").toUpperCase()
  const idempotent = isIdempotentMethod(method)
  const targetOrigin = new URL(targetUrl).origin
  const startedAt = Date.now()

  if (forceRelayOrigin) {
    const response = await fetchViaSingleRelay(
      forceRelayOrigin,
      targetUrl,
      init,
      timeoutMs
    )
    return {
      response,
      latencyMs: Date.now() - startedAt,
      relayOrigin: forceRelayOrigin,
    }
  }

  const candidates = listRelayCandidates(hostStore, targetOrigin)
  const cachedRelay = getCachedRelayOrigin(targetOrigin)

  if (cachedRelay && candidates.includes(cachedRelay)) {
    try {
      const response = await fetchViaSingleRelay(
        cachedRelay,
        targetUrl,
        init,
        timeoutMs
      )
      return {
        response,
        latencyMs: Date.now() - startedAt,
        relayOrigin:
          response.headers.get(PROXY_RELAY_VIA_HEADER) ?? cachedRelay,
      }
    } catch {
      clearRelayCache(targetOrigin)
    }
  }

  const directTimeout =
    idempotent && candidates.length > 0
      ? Math.min(DIRECT_FAST_TIMEOUT_MS, timeoutMs)
      : timeoutMs

  let directError: unknown
  try {
    const signal = init.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(directTimeout)])
      : AbortSignal.timeout(directTimeout)
    const response = await fetch(targetUrl, {
      ...init,
      signal,
    })
    return {
      response,
      latencyMs: Date.now() - startedAt,
      relayOrigin: null,
    }
  } catch (error) {
    directError = error
  }

  // 调用方主动取消时不再发起中转回退
  if (init.signal?.aborted) {
    throw directError
  }

  // 非幂等写操作：仅在连接根本未建立时才回退中转，禁止发出超时后盲重试
  if (!idempotent && !isConnectFailure(directError)) {
    throw directError
  }

  const relayCandidates =
    cachedRelay && candidates.includes(cachedRelay)
      ? candidates.filter((c) => c !== cachedRelay)
      : candidates

  if (relayCandidates.length === 0) {
    throw directError
  }

  const relayTimeout = Math.min(RELAY_PROBE_TIMEOUT_MS, timeoutMs)
  try {
    const winner = await Promise.any(
      relayCandidates.map(async (origin) => {
        const response = await fetchViaSingleRelay(
          origin,
          targetUrl,
          init,
          relayTimeout
        )
        return { origin, response }
      })
    )
    setCachedRelayOrigin(targetOrigin, winner.origin)
    return {
      response: winner.response,
      latencyMs: Date.now() - startedAt,
      relayOrigin: winner.origin,
    }
  } catch {
    throw directError
  }
}

export const fetchRemoteJsonWithRelay = async <T>(
  hostStore: HostStore,
  targetUrl: string,
  timeoutMs = 8_000
): Promise<{
  status: number
  data: T | null
  latencyMs: number
  relayOrigin: string | null
}> => {
  const { response, latencyMs, relayOrigin } = await fetchHostWithRelay(
    hostStore,
    targetUrl,
    { method: "GET", timeoutMs }
  )
  if (!response.ok) {
    return { status: response.status, data: null, latencyMs, relayOrigin }
  }
  const data = (await response.json()) as T
  return { status: response.status, data, latencyMs, relayOrigin }
}
