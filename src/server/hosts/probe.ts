import type { HostTestResult } from "@shared/api-contract"
import { HostIdentityResponseSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, HOST_LIMITS } from "@shared/hosts"

export type TestConnectionInput = {
  host: string
  port: number
  password: string
}

export type HostProbeFn = (
  input: TestConnectionInput
) => Promise<HostTestResult>

/**
 * 探测目标主机连通性与访问密码有效性：
 * 1. 先请求 /api/hosts/self（受目标主机 auth.middleware 保护），一次往返同时校验连通、密码与身份信息；
 * 2. 若目标版本较旧（404）但能通过鉴权，回退请求 /api/health 确认服务可用。
 */
export const probeRemoteHost: HostProbeFn = async ({
  host,
  port,
  password,
}) => {
  const startedAt = Date.now()
  const headers: Record<string, string> = {}
  if (password) {
    headers.Authorization = `Bearer ${password}`
  }

  const selfUrl = buildProxyTargetUrl(host, port, ApiPath.hostsSelf)
  try {
    const response = await fetch(selfUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(HOST_LIMITS.testTimeoutMs),
    })
    const latencyMs = Date.now() - startedAt
    if (response.status === 401 || response.status === 429) {
      const body = (await response.json().catch(() => null)) as {
        message?: string
      } | null
      return {
        reachable: true,
        authenticated: false,
        latencyMs,
        instanceId: null,
        displayName: null,
        platform: null,
        registeredIp: null,
        message: body?.message
          ? `主机可达，但鉴权未通过：${body.message}`
          : `主机可达，但鉴权失败（HTTP ${response.status}）`,
      }
    }
    if (response.ok) {
      const raw = await response.json().catch(() => null)
      const parsed = HostIdentityResponseSchema.safeParse(raw)
      if (parsed.success) {
        return {
          reachable: true,
          authenticated: true,
          latencyMs,
          instanceId: parsed.data.instanceId,
          displayName: parsed.data.displayName,
          platform: parsed.data.platform,
          registeredIp: parsed.data.registeredIp,
          message: `连接成功（${latencyMs} ms）`,
        }
      }
    }
    if (response.status === 404) {
      // 目标可能是未升级 /api/hosts/self 的旧版后端，再探一次 /api/health
      const healthUrl = buildProxyTargetUrl(host, port, ApiPath.health)
      const healthRes = await fetch(healthUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(HOST_LIMITS.testTimeoutMs),
      })
      if (healthRes.ok) {
        return {
          reachable: true,
          authenticated: true,
          latencyMs: Date.now() - startedAt,
          instanceId: null,
          displayName: null,
          platform: null,
          registeredIp: null,
          message: `连接成功（${Date.now() - startedAt} ms）`,
        }
      }
    }
    return {
      reachable: true,
      authenticated: false,
      latencyMs,
      instanceId: null,
      displayName: null,
      platform: null,
      registeredIp: null,
      message: `主机响应异常（HTTP ${response.status}）`,
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : "无法连接到目标主机"
    return {
      reachable: false,
      authenticated: false,
      latencyMs: null,
      instanceId: null,
      displayName: null,
      platform: null,
      registeredIp: null,
      message: `连接失败：${detail}`,
    }
  }
}
