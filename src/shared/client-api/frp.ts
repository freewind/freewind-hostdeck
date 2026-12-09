import type {
  ActionResponse,
  FrpConfig,
  FrpConfigInput,
  FrpProbe,
  FrpProbeBody,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const frpApi = createDomainClient<"frp">()

/** 读取 frpc 配置文件与 launchd 运行态。 */
export const fetchFrpConfig = async (): Promise<FrpConfig> =>
  unwrapResponse<FrpConfig>(await frpApi.api.frp.config.$get())

/** 把整份配置写回 frpc 配置文件。 */
/** 保存配置同样是写操作：请求标识由服务端用来复用任务。 */
export const saveFrpConfig = async (
  requestId: string,
  input: FrpConfigInput
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    frpApi.api.frp.config.$put({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )

/** 探测某条隧道的远程端口是否可连接。 */
export const probeFrpProxy = async (input: FrpProbeBody): Promise<FrpProbe> =>
  unwrapResponse<FrpProbe>(await frpApi.api.frp.probe.$post({ json: input }))
