import type { HostTestResult } from "@shared/api-contract"
import { HostIdentityResponseSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, HOST_LIMITS } from "@shared/hosts"
import { fetchHostWithRelay } from "./relay"
import type { HostStore } from "./store"

export type TestConnectionInput = {
  host: string
  port: number
  timeoutMs?: number
}

export type HostProbeFn = (
  input: TestConnectionInput,
  store?: HostStore
) => Promise<HostTestResult>

/**
 * 探测目标主机连通性与身份信息：
 * 1. 先请求 /api/hosts/self（直连失败时若提供 store 则自动尝试 1 跳中转）；
 * 2. 若目标版本较旧（404），回退请求 /api/health 确认服务可用。
 */
export const probeRemoteHost: HostProbeFn = async (
  { host, port, timeoutMs = HOST_LIMITS.testTimeoutMs },
  store
) => {
  const startedAt = Date.now()
  const selfUrl = buildProxyTargetUrl(host, port, ApiPath.hostsSelf)
  const doGet = async (url: string): Promise<Response> => {
    if (store) {
      const { response } = await fetchHostWithRelay(store, url, {
        method: "GET",
        timeoutMs,
      })
      return response
    }
    return fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    })
  }
  try {
    const response = await doGet(selfUrl)
    const latencyMs = Date.now() - startedAt
    if (response.ok) {
      const raw = await response.json().catch(() => null)
      const parsed = HostIdentityResponseSchema.safeParse(raw)
      if (parsed.success) {
        return {
          reachable: true,
          latencyMs,
          instanceId: parsed.data.instanceId,
          displayName: parsed.data.displayName,
          platform: parsed.data.platform,
          lanIp: parsed.data.lanIp,
          message: `连接成功（${latencyMs} ms）`,
        }
      }
    }
    if (response.status === 404) {
      const healthUrl = buildProxyTargetUrl(host, port, ApiPath.health)
      const healthRes = await doGet(healthUrl)
      if (healthRes.ok) {
        return {
          reachable: true,
          latencyMs: Date.now() - startedAt,
          instanceId: null,
          displayName: null,
          platform: null,
          lanIp: null,
          message: `连接成功（${Date.now() - startedAt} ms）`,
        }
      }
    }
    return {
      reachable: true,
      latencyMs,
      instanceId: null,
      displayName: null,
      platform: null,
      lanIp: null,
      message: `主机响应异常（HTTP ${response.status}）`,
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : "无法连接到目标主机"
    return {
      reachable: false,
      latencyMs: null,
      instanceId: null,
      displayName: null,
      platform: null,
      lanIp: null,
      message: `连接失败：${detail}`,
    }
  }
}
