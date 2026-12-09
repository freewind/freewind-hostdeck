import type {
  KillProcessesBody,
  KillProcessesResponse,
  ProcessListResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const processesApi = createDomainClient<"processes">()

/** 读取本机当前全部进程与整机概览。 */
export const fetchProcessList = async (): Promise<ProcessListResponse> =>
  unwrapResponse<ProcessListResponse>(await processesApi.api.processes.$get())

/** 结束进程：force 为真时发 SIGKILL，否则发 SIGTERM。 */
export const killProcesses = async (
  input: KillProcessesBody
): Promise<KillProcessesResponse> =>
  unwrapResponse<KillProcessesResponse>(
    await processesApi.api.processes.kill.$post({ json: input })
  )
