import type {
  ActionResponse,
  AiGroupMeme,
  AiGroupMemeAnalyzeRequest,
  AiGroupMemeAnalyzeResponse,
  AiGroupMemeCreate,
  AiGroupMemeList,
  AiGroupMemeUpdate,
  AiGroupMessage,
  AiGroupMessageReaction,
  AiGroupOverview,
  AiGroupPersonaState,
  AiGroupPersonaUpdate,
  AiGroupSendMessage,
  AiGroupSendMessageResult,
  AiGroupSettings,
  AiGroupSettingsUpdate,
  AiGroupTriggerRound,
  AiGroupTriggerRoundResult,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const aiGroupApi = createDomainClient<"aiGroup">()

export const fetchAiGroupOverview = async (): Promise<AiGroupOverview> =>
  unwrapResponse<AiGroupOverview>(await aiGroupApi.api["ai-group"].$get())

export const sendAiGroupMessage = async (
  input: AiGroupSendMessage
): Promise<AiGroupSendMessageResult> =>
  unwrapResponse<AiGroupSendMessageResult>(
    await aiGroupApi.api["ai-group"].messages.$post({ json: input })
  )

export const clearAiGroupMessages = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await aiGroupApi.api["ai-group"].messages.$delete()
  )

export const deleteAiGroupMessage = async (
  messageId: number
): Promise<void> => {
  await unwrapResponse<null>(
    await aiGroupApi.api["ai-group"].messages[":messageId"].$delete({
      param: { messageId: String(messageId) },
    })
  )
}

export const setAiGroupMessageReaction = async (
  messageId: number,
  input: AiGroupMessageReaction
): Promise<AiGroupMessage> =>
  unwrapResponse<AiGroupMessage>(
    await aiGroupApi.api["ai-group"].messages[":messageId"].reaction.$put({
      param: { messageId: String(messageId) },
      json: input,
    })
  )

export const triggerAiGroupRound = async (
  input: AiGroupTriggerRound = {}
): Promise<AiGroupTriggerRoundResult> =>
  unwrapResponse<AiGroupTriggerRoundResult>(
    await aiGroupApi.api["ai-group"].trigger.$post({ json: input })
  )

export const updateAiGroupSettings = async (
  input: AiGroupSettingsUpdate
): Promise<AiGroupSettings> =>
  unwrapResponse<AiGroupSettings>(
    await aiGroupApi.api["ai-group"].settings.$put({ json: input })
  )

export const updateAiGroupPersona = async (
  personaId: string,
  input: AiGroupPersonaUpdate
): Promise<AiGroupPersonaState> =>
  unwrapResponse<AiGroupPersonaState>(
    await aiGroupApi.api["ai-group"].personas[":personaId"].$put({
      param: { personaId },
      json: input,
    })
  )

export const listAiGroupMemes = async (): Promise<AiGroupMemeList> =>
  unwrapResponse<AiGroupMemeList>(await aiGroupApi.api["ai-group"].memes.$get())

export const analyzeAiGroupMeme = async (
  input: AiGroupMemeAnalyzeRequest
): Promise<AiGroupMemeAnalyzeResponse> =>
  unwrapResponse<AiGroupMemeAnalyzeResponse>(
    await aiGroupApi.api["ai-group"].memes.analyze.$post({ json: input })
  )

export const createAiGroupMeme = async (
  input: AiGroupMemeCreate
): Promise<AiGroupMeme> =>
  unwrapResponse<AiGroupMeme>(
    await aiGroupApi.api["ai-group"].memes.$post({ json: input })
  )

export const updateAiGroupMeme = async (
  memeId: string,
  input: AiGroupMemeUpdate
): Promise<AiGroupMeme> =>
  unwrapResponse<AiGroupMeme>(
    await aiGroupApi.api["ai-group"].memes[":memeId"].$put({
      param: { memeId },
      json: input,
    })
  )

export const deleteAiGroupMeme = async (memeId: string): Promise<void> => {
  await unwrapResponse<null>(
    await aiGroupApi.api["ai-group"].memes[":memeId"].$delete({
      param: { memeId },
    })
  )
}
