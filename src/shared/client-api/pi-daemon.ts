import type {
  ActionResponse,
  PiDaemonProcessDetail,
  PiDaemonProcessList,
  PiDaemonRpcMethod,
  PiDaemonRpcResult,
  PiDaemonServiceAction,
  PiDaemonStatus,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const piDaemonApi = createDomainClient<"piDaemon">()

export const fetchPiDaemonStatus = async (): Promise<PiDaemonStatus> =>
  unwrapResponse<PiDaemonStatus>(
    await piDaemonApi.api["pi-daemon"].status.$get()
  )

export const fetchPiDaemonProcesses = async (): Promise<PiDaemonProcessList> =>
  unwrapResponse<PiDaemonProcessList>(
    await piDaemonApi.api["pi-daemon"].processes.$get()
  )

export const fetchPiDaemonProcess = async (
  id: string
): Promise<PiDaemonProcessDetail> =>
  unwrapResponse<PiDaemonProcessDetail>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].$get({
      param: { id },
    })
  )

export const rpcPiDaemonProcess = async (
  id: string,
  method: PiDaemonRpcMethod
): Promise<PiDaemonRpcResult> =>
  unwrapResponse<PiDaemonRpcResult>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].rpc.$post({
      param: { id },
      json: { method },
    })
  )

export const abortPiDaemonProcess = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].abort.$post({
      param: { id },
    })
  )

export const stopPiDaemonProcess = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].$delete({
      param: { id },
    })
  )

/** 服务启停由请求标识驱动：服务端据此复用任务，重发不会变成第二次执行。 */
export const controlPiDaemonService = async (
  requestId: string,
  input: PiDaemonServiceAction
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    piDaemonApi.api["pi-daemon"].service.$post({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )
