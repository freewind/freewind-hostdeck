import type { HostTestResult } from "@shared/api-contract"
import { HostIdentityResponseSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, HOST_LIMITS } from "@shared/hosts"

export type TestConnectionInput = {
  host: string
  port: number
}

export type HostProbeFn = (
  input: TestConnectionInput
) => Promise<HostTestResult>

/**
 * 探测目标主机连通性与身份信息：
 * 1. 先请求 /api/hosts/self，一次往返同时校验连通与身份信息；
 * 2. 若目标版本较旧（404），回退请求 /api/health 确认服务可用。
 */
export const probeRemoteHost: HostProbeFn = async ({ host, port }) => {
  const startedAt = Date.now()
  const selfUrl = buildProxyTargetUrl(host, port, ApiPath.hostsSelf)
  try {
    const response = await fetch(selfUrl, {
      method: "GET",
      signal: AbortSignal.timeout(HOST_LIMITS.testTimeoutMs),
    })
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
      const healthRes = await fetch(healthUrl, {
        method: "GET",
        signal: AbortSignal.timeout(HOST_LIMITS.testTimeoutMs),
      })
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
