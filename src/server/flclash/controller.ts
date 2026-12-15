import type { FlClashMode } from "@shared/api-contract"
import { resetControllerTarget, resolveControllerTarget } from "./discovery"
import { ControllerError, describeTarget, requestController } from "./transport"

export type { ControllerErrorKind } from "./transport"
export { ControllerError } from "./transport"

export const MAX_CONNECTIONS = 200
export const DEFAULT_DELAY_TEST_URL = "https://www.gstatic.com/generate_204"
export const DEFAULT_DELAY_TIMEOUT_MS = 5000
export const PROVIDER_UPDATE_TIMEOUT_MS = 20_000
export const CONFIG_RELOAD_TIMEOUT_MS = 30_000

export type ControllerReadEndpoint =
  | "version"
  | "configs"
  | "proxies"
  | "traffic"
  | "connections"

const ENDPOINT_PATHS: Record<ControllerReadEndpoint, string> = {
  version: "/version",
  configs: "/configs",
  proxies: "/proxies",
  traffic: "/traffic",
  connections: "/connections",
}

export const requestControllerRead = async (
  endpoint: ControllerReadEndpoint,
  signal?: AbortSignal
): Promise<{ value: unknown; targetLabel: string }> => {
  const target = await resolveControllerTarget()
  try {
    const value = await requestController(target, ENDPOINT_PATHS[endpoint], {
      method: "GET",
      signal,
      streamFirstObject: endpoint === "traffic",
    })
    return { value, targetLabel: describeTarget(target) }
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const patchControllerMode = async (mode: FlClashMode): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, "/configs", {
      method: "PATCH",
      body: { mode },
      allowEmpty: true,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const selectControllerProxy = async (
  group: string,
  member: string
): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, `/proxies/${encodeURIComponent(group)}`, {
      method: "PUT",
      body: { name: member },
      allowEmpty: true,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const clearControllerProxySelection = async (
  group: string
): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, `/proxies/${encodeURIComponent(group)}`, {
      method: "DELETE",
      allowEmpty: true,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const testControllerDelay = async (options: {
  name: string
  isGroup: boolean
  url?: string
  timeoutMs?: number
}): Promise<unknown> => {
  const target = await resolveControllerTarget()
  const timeoutMs = options.timeoutMs ?? DEFAULT_DELAY_TIMEOUT_MS
  const testUrl = options.url ?? DEFAULT_DELAY_TEST_URL
  const prefix = options.isGroup ? "/group/" : "/proxies/"
  const query = new URLSearchParams({
    url: testUrl,
    timeout: String(timeoutMs),
  })
  try {
    return await requestController(
      target,
      `${prefix}${encodeURIComponent(options.name)}/delay?${query.toString()}`,
      {
        method: "GET",
        timeoutMs: timeoutMs + 2000,
      }
    )
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const deleteControllerConnection = async (id: string): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, `/connections/${encodeURIComponent(id)}`, {
      method: "DELETE",
      allowEmpty: true,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

export const deleteAllControllerConnections = async (): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, "/connections", {
      method: "DELETE",
      allowEmpty: true,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

/** 让运行中的 Mihomo 通过 PUT /providers/proxies/:name 重新拉取指定订阅。 */
export const updateControllerProvider = async (
  providerName: string
): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(
      target,
      `/providers/proxies/${encodeURIComponent(providerName)}`,
      {
        method: "PUT",
        allowEmpty: true,
        timeoutMs: PROVIDER_UPDATE_TIMEOUT_MS,
      }
    )
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}

/** 热重载运行配置：PUT /configs?force=true，body 指向新的 config.yaml 路径。 */
export const reloadControllerConfig = async (
  configPath: string
): Promise<void> => {
  const target = await resolveControllerTarget()
  try {
    await requestController(target, "/configs?force=true", {
      method: "PUT",
      body: { path: configPath, payload: "" },
      allowEmpty: true,
      timeoutMs: CONFIG_RELOAD_TIMEOUT_MS,
    })
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unavailable") {
      resetControllerTarget()
    }
    throw error
  }
}
