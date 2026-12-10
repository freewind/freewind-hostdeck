import type {
  ActionResponse,
  CaddyApplyInput,
  CaddyApplyResult,
  CaddyRulesResponse,
  CaddyServiceAction,
  CaddyStatus,
  CaddyValidateInput,
  CaddyValidateResult,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const caddyApi = createDomainClient<"caddy">()

/** 读取 Caddy 进程、管理接口与配置文件的真实状态。 */
export const fetchCaddyStatus = async (): Promise<CaddyStatus> =>
  unwrapResponse<CaddyStatus>(await caddyApi.api.caddy.status.$get())

/** 直接从 Caddyfile 读取受管规则、原文内容与绑定的证书信息。 */
export const fetchCaddyRules = async (): Promise<CaddyRulesResponse> =>
  unwrapResponse<CaddyRulesResponse>(await caddyApi.api.caddy.rules.$get())

/** 检查规则草稿或完整 Caddyfile 文本：校验格式、语法与 caddy validate 预检。 */
export const validateCaddyConfig = async (
  input: CaddyValidateInput
): Promise<CaddyValidateResult> =>
  unwrapResponse<CaddyValidateResult>(
    await caddyApi.api.caddy.validate.$post({ json: input })
  )

/**
 * 保存并应用规则草稿或完整 Caddyfile：校验、备份、原子写入并平滑重载。
 * 请求标识由服务端用来复用任务，网络重试不会变成第二次应用。
 */
export const applyCaddyConfig = async (
  requestId: string,
  input: CaddyApplyInput
): Promise<Execution<CaddyApplyResult>> =>
  runExecution<CaddyApplyResult>(() =>
    caddyApi.api.caddy.apply.$post({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )

/** 启动、停止或重启整个 Caddy 服务进程。 */
export const controlCaddyService = async (
  requestId: string,
  input: CaddyServiceAction
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    caddyApi.api.caddy.service.$post({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )
