import type {
  KillPortProcessesBody,
  KillPortProcessesResponse,
  PortBindingsResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const portsApi = createDomainClient<"ports">()

/** 读取本机当前全部 TCP / UDP 套接字绑定。 */
export const fetchPortBindings = async (): Promise<PortBindingsResponse> =>
  unwrapResponse<PortBindingsResponse>(await portsApi.api.ports.bindings.$get())

/** 结束确实占用指定端口的进程；未占用该端口的 PID 会被跳过。 */
export const killPortProcesses = async (
  input: KillPortProcessesBody
): Promise<KillPortProcessesResponse> =>
  unwrapResponse<KillPortProcessesResponse>(
    await portsApi.api.ports.processes.kill.$post({ json: input })
  )
