import type {
  AiAssistantExecutionResponse,
  AiAssistantSessionList,
  AiAssistantSettingsInput,
  AiAssistantSettingsResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const aiAssistantApi = createDomainClient<"aiAssistant">()

export const fetchAiAssistantSettings =
  async (): Promise<AiAssistantSettingsResponse> =>
    unwrapResponse<AiAssistantSettingsResponse>(
      await aiAssistantApi.api["ai-assistant"].settings.$get()
    )

export const saveAiAssistantSettings = async (
  input: AiAssistantSettingsInput
) =>
  unwrapResponse<AiAssistantSettingsResponse>(
    await aiAssistantApi.api["ai-assistant"].settings.$put({ json: input })
  )

export const listAiAssistantSessions =
  async (): Promise<AiAssistantSessionList> =>
    unwrapResponse<AiAssistantSessionList>(
      await aiAssistantApi.api["ai-assistant"].sessions.$get()
    )

export const clearAiAssistantSession = async (sessionId: string) =>
  unwrapResponse(
    await aiAssistantApi.api["ai-assistant"].sessions[":sessionId"].$delete({
      param: { sessionId },
    })
  )

/** 查一次执行的状态与所属会话历史：断线后据此确认是否已经跑完。 */
export const fetchAiAssistantExecution = async (
  executionId: string
): Promise<AiAssistantExecutionResponse> =>
  unwrapResponse<AiAssistantExecutionResponse>(
    await aiAssistantApi.api["ai-assistant"].executions[":executionId"].$get({
      param: { executionId },
    })
  )

/** 显式停止一次执行：这是取消的唯一入口，断线不会取消。 */
export const stopAiAssistantExecution = async (
  executionId: string
): Promise<AiAssistantExecutionResponse> =>
  unwrapResponse<AiAssistantExecutionResponse>(
    await aiAssistantApi.api["ai-assistant"].executions[
      ":executionId"
    ].stop.$post({ param: { executionId } })
  )
