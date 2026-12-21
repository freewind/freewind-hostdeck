import { type AppEnv, createDomainApp } from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { env } from "@server/env"
import {
  getServerConfigStore,
  type ServerConfigStore,
} from "@server/server-config/store"
import type {
  MihomoTrafficHealth,
  MihomoTrafficStatus,
  PurgeMihomoTrafficResponse,
  UpdateMihomoTrafficServiceUrlBody,
} from "@shared/api-contract"
import { mihomoTrafficRoutes } from "@shared/api-contract/routes/mihomo-traffic"
import type { Context } from "hono"

const REQUEST_TIMEOUT_MS = 5000
const MAX_UPSTREAM_BYTES = 8 * 1024 * 1024
const MAX_ERROR_BODY_BYTES = 4096
const MAX_HEALTH_BODY_BYTES = 64 * 1024
const DEFAULT_SERVICE_URL = "http://127.0.0.1:9091"

type ProxyOutcome =
  | { ok: true; payload: unknown }
  | { ok: false; status: 400 | 404 | 500; message: string }

export type MihomoTrafficDeps = {
  configStore?: ServerConfigStore
  fetchImpl?: typeof fetch
}

/**
 * 解析 Mihomo 流量分析服务的上游地址：
 * 优先使用本应用设置里的地址，其次环境变量 MIHOMO_TRAFFIC_URL，均未配置时回退本机 9091 并标记未配置。
 */
export const resolveMihomoTrafficServiceUrl = (
  configStore: ServerConfigStore = getServerConfigStore()
): { serviceUrl: string; configured: boolean } => {
  const fromConfig = configStore
    .getConfig()
    .mihomoTraffic.serviceUrl.trim()
    .replace(/\/+$/, "")
  if (fromConfig !== "") return { serviceUrl: fromConfig, configured: true }
  const fromEnv = (env.MIHOMO_TRAFFIC_URL ?? "").trim().replace(/\/+$/, "")
  if (fromEnv !== "") return { serviceUrl: fromEnv, configured: true }
  return { serviceUrl: DEFAULT_SERVICE_URL, configured: false }
}

const validateServiceUrl = (rawUrl: string): string => {
  const trimmed = rawUrl.trim().replace(/\/+$/, "")
  if (trimmed === "") return ""
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new PublicOperationError(
      400,
      "服务地址必须是以 http:// 或 https:// 开头的完整地址（例如 http://192.168.1.2:9091）"
    )
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.host === ""
  ) {
    throw new PublicOperationError(
      400,
      "服务地址必须是以 http:// 或 https:// 开头的完整地址（例如 http://192.168.1.2:9091）"
    )
  }
  return trimmed
}

const fetchWithTimeout = async (
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit
): Promise<Response> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

const describeFetchError = (error: unknown): string =>
  error instanceof Error
    ? `${error.message}${error.cause instanceof Error ? `（${error.cause.message}）` : ""}`
    : String(error)

export const createMihomoTrafficService = (deps: MihomoTrafficDeps = {}) => {
  const configStore = deps.configStore ?? getServerConfigStore()
  const fetchImpl = deps.fetchImpl ?? fetch

  const getStatus = async (): Promise<MihomoTrafficStatus> => {
    const { serviceUrl, configured } =
      resolveMihomoTrafficServiceUrl(configStore)
    const status: MihomoTrafficStatus = {
      serviceUrl,
      configured,
      reachable: false,
      error: null,
      health: null,
    }
    let response: Response
    try {
      response = await fetchWithTimeout(fetchImpl, `${serviceUrl}/health`, {
        method: "GET",
      })
    } catch (error) {
      status.error = `无法连接 Mihomo 流量服务（${serviceUrl}）：${describeFetchError(error)}`
      return status
    }
    if (response.status !== 200) {
      const body = await response
        .text()
        .then((text) => text.slice(0, MAX_ERROR_BODY_BYTES).trim())
        .catch(() => "")
      status.error = `Mihomo 流量服务返回 HTTP ${response.status}：${body}`
      return status
    }
    try {
      const raw = await response.text()
      const health = JSON.parse(
        raw.slice(0, MAX_HEALTH_BODY_BYTES)
      ) as MihomoTrafficHealth
      status.reachable = true
      status.health = health
      return status
    } catch (error) {
      status.error = `解析服务健康响应失败：${describeFetchError(error)}`
      return status
    }
  }

  const updateServiceUrl = async (
    rawUrl: string
  ): Promise<MihomoTrafficStatus> => {
    const trimmed = validateServiceUrl(rawUrl)
    const current = configStore.getConfig()
    configStore.updateConfig({
      ...current,
      mihomoTraffic: { ...current.mihomoTraffic, serviceUrl: trimmed },
    })
    return getStatus()
  }

  /**
   * 透传请求到上游流量分析服务：保留原始查询串与 JSON 请求体；
   * 上游 5xx 归一为 500，其余状态原样保留供上层按契约映射。
   */
  const proxyJson = async (options: {
    method: string
    upstreamPath: string
    rawQuery: string
    bodyText?: string
  }): Promise<ProxyOutcome> => {
    const { serviceUrl } = resolveMihomoTrafficServiceUrl(configStore)
    const targetUrl =
      options.rawQuery !== ""
        ? `${serviceUrl}${options.upstreamPath}?${options.rawQuery}`
        : `${serviceUrl}${options.upstreamPath}`
    let response: Response
    try {
      response = await fetchWithTimeout(fetchImpl, targetUrl, {
        method: options.method,
        ...(options.bodyText !== undefined ? { body: options.bodyText } : {}),
        ...(options.bodyText !== undefined
          ? { headers: { "Content-Type": "application/json" } }
          : {}),
      })
    } catch (error) {
      return {
        ok: false,
        status: 500,
        message: `连接 Mihomo 流量服务失败（${serviceUrl}）：${describeFetchError(error)}`,
      }
    }
    let payloadText: string
    try {
      payloadText = await response.text()
    } catch (error) {
      return {
        ok: false,
        status: 500,
        message: `读取 Mihomo 流量服务响应失败：${describeFetchError(error)}`,
      }
    }
    const bounded = payloadText.slice(0, MAX_UPSTREAM_BYTES)
    if (response.status >= 200 && response.status < 300) {
      try {
        return { ok: true, payload: JSON.parse(bounded) as unknown }
      } catch (error) {
        return {
          ok: false,
          status: 500,
          message: `解析 Mihomo 流量服务响应失败：${describeFetchError(error)}`,
        }
      }
    }
    let message = ""
    try {
      const parsed = JSON.parse(
        bounded.slice(0, MAX_ERROR_BODY_BYTES)
      ) as unknown
      if (
        parsed &&
        typeof parsed === "object" &&
        "message" in parsed &&
        typeof (parsed as { message?: unknown }).message === "string"
      ) {
        message = (parsed as { message: string }).message.trim()
      }
    } catch {
      // 非 JSON 错误体时使用通用文案
    }
    if (message === "") {
      message = `Mihomo 流量服务返回 HTTP ${response.status}`
    }
    if (response.status === 400) return { ok: false, status: 400, message }
    if (response.status === 404) return { ok: false, status: 404, message }
    return { ok: false, status: 500, message }
  }

  return { getStatus, updateServiceUrl, proxyJson }
}

export type MihomoTrafficService = ReturnType<typeof createMihomoTrafficService>

const readRawQuery = (c: Context<AppEnv>): string => {
  const url = new URL(c.req.url)
  return url.search.replace(/^\?/, "")
}

const respondReadProxy = (c: Context<AppEnv>, outcome: ProxyOutcome) => {
  if (outcome.ok) {
    // 响应体反序列化后由各路由契约 schema 约束，原样透传上游 JSON
    return c.json(outcome.payload as never, 200)
  }
  if (outcome.status === 400) {
    return c.json({ message: outcome.message }, 400)
  }
  return c.json({ message: outcome.message }, 500)
}

export const createMihomoTrafficApp = (deps: MihomoTrafficDeps = {}) => {
  const service = createMihomoTrafficService(deps)
  const app = createDomainApp()
    .openapi(mihomoTrafficRoutes.getMihomoTrafficStatus, async (c) => {
      try {
        return c.json(await service.getStatus(), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(mihomoTrafficRoutes.updateMihomoTrafficServiceUrl, async (c) => {
      const body: UpdateMihomoTrafficServiceUrlBody = c.req.valid("json")
      try {
        return c.json(await service.updateServiceUrl(body.serviceUrl), 200)
      } catch (error) {
        const mapped = publicSystemError(error)
        switch (mapped.status) {
          case 400:
            return c.json(mapped.body, 400)
          case 403:
            return c.json(mapped.body, 403)
          case 404:
            return c.json(mapped.body, 404)
          case 409:
          case 500:
            return c.json(mapped.body, 500)
        }
      }
    })

  const proxyRead = async (c: Context<AppEnv>, upstreamPath: string) => {
    const outcome = await service.proxyJson({
      method: "GET",
      upstreamPath,
      rawQuery: readRawQuery(c),
    })
    return respondReadProxy(c, outcome)
  }

  return app
    .openapi(mihomoTrafficRoutes.getMihomoTrafficOverview, (c) =>
      proxyRead(c, "/api/overview")
    )
    .openapi(mihomoTrafficRoutes.getMihomoTrafficTargets, (c) =>
      proxyRead(c, "/api/targets")
    )
    .openapi(mihomoTrafficRoutes.getMihomoTrafficTargetDetail, (c) =>
      proxyRead(c, "/api/target-detail")
    )
    .openapi(mihomoTrafficRoutes.getMihomoTrafficRecords, (c) =>
      proxyRead(c, "/api/records")
    )
    .openapi(mihomoTrafficRoutes.getMihomoTrafficFilters, (c) =>
      proxyRead(c, "/api/filters")
    )
    .openapi(mihomoTrafficRoutes.getMihomoErrorsOverview, (c) =>
      proxyRead(c, "/api/errors/overview")
    )
    .openapi(mihomoTrafficRoutes.getMihomoErrorsRecent, (c) =>
      proxyRead(c, "/api/errors/recent")
    )
    .openapi(mihomoTrafficRoutes.updateMihomoTrafficSettings, async (c) => {
      const body = c.req.valid("json")
      const outcome = await service.proxyJson({
        method: "PATCH",
        upstreamPath: "/api/settings",
        rawQuery: readRawQuery(c),
        bodyText: JSON.stringify(body),
      })
      if (outcome.ok) return c.json(outcome.payload as never, 200)
      if (outcome.status === 400) {
        return c.json({ message: outcome.message }, 400)
      }
      if (outcome.status === 404) {
        return c.json({ message: outcome.message }, 404)
      }
      return c.json({ message: outcome.message }, 500)
    })
    .openapi(mihomoTrafficRoutes.flushMihomoTraffic, async (c) => {
      const outcome = await service.proxyJson({
        method: "POST",
        upstreamPath: "/api/flush",
        rawQuery: readRawQuery(c),
      })
      if (outcome.ok) return c.json(outcome.payload as never, 200)
      if (outcome.status === 400) {
        return c.json({ message: outcome.message }, 400)
      }
      if (outcome.status === 404) {
        return c.json({ message: outcome.message }, 404)
      }
      return c.json({ message: outcome.message }, 500)
    })
    .openapi(mihomoTrafficRoutes.purgeMihomoTraffic, async (c) => {
      const body = c.req.valid("json")
      const outcome = await service.proxyJson({
        method: "POST",
        upstreamPath: "/api/purge",
        rawQuery: readRawQuery(c),
        bodyText: JSON.stringify(body),
      })
      if (outcome.ok) {
        const payload = outcome.payload as PurgeMihomoTrafficResponse
        return c.json(payload, 200)
      }
      if (outcome.status === 400) {
        return c.json({ message: outcome.message }, 400)
      }
      if (outcome.status === 404) {
        return c.json({ message: outcome.message }, 404)
      }
      return c.json({ message: outcome.message }, 500)
    })
}
