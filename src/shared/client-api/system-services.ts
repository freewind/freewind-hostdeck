import type {
  ActionResponse,
  ServiceDomain,
  ServiceLogsQuery,
  ServiceLogsResponse,
  ServicesResponse,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const systemServicesApi = createDomainClient<"systemServices">()

type ServiceTarget = {
  label: string
  domain: ServiceDomain
  fileName?: string
}

export const fetchSystemServices = async (): Promise<ServicesResponse> =>
  unwrapResponse<ServicesResponse>(
    await systemServicesApi.api["system-services"].services.$get()
  )

export const fetchSystemServiceLogs = async (
  query: ServiceLogsQuery,
  options?: { signal?: AbortSignal }
): Promise<ServiceLogsResponse> =>
  unwrapResponse<ServiceLogsResponse>(
    await systemServicesApi.api["system-services"].logs.$get(
      { query },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

/**
 * 服务动作都由请求标识驱动：服务端据此复用任务，重发不会变成第二次执行。
 * 命令执行完只说明命令跑完了，是否真的运行/停止由列表重新读取确认。
 */
export const startSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].run.$put({
      json: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const stopSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].run.$delete({
      query: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const restartSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].restart.$post({
      json: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const restartSelfSystemService = async (
  hostId?: string
): Promise<ActionResponse> => {
  const api = hostId
    ? createDomainClient<"systemServices">(hostId)
    : systemServicesApi
  return unwrapResponse<ActionResponse>(
    await api.api["system-services"]["restart-self"].$post()
  )
}

export const loadSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].loaded.$put({
      json: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const uninstallSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].service.$delete({
      query: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const trashSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].trash.$delete({
      query: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const setSystemServiceEnabled = async (
  requestId: string,
  target: ServiceTarget & { disabled: boolean }
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].service.$patch({
      json: target,
      header: taskRequestHeaders(requestId),
    })
  )

export const revealSystemService = async (
  requestId: string,
  target: ServiceTarget
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    systemServicesApi.api["system-services"].reveal.$post({
      json: target,
      header: taskRequestHeaders(requestId),
    })
  )
