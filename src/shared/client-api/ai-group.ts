import type {
  ActionResponse,
  AiGroupConsensusCreate,
  AiGroupConsensusItem,
  AiGroupConsensusSummarizeResult,
  AiGroupMeme,
  AiGroupMemeAnalyzeRequest,
  AiGroupMemeAnalyzeResponse,
  AiGroupMemeCreate,
  AiGroupMemeList,
  AiGroupMemeUpdate,
  AiGroupMessage,
  AiGroupMessageReaction,
  AiGroupOverview,
  AiGroupPersonaBrain,
  AiGroupPersonaBrainRefreshResult,
  AiGroupPersonaBrainUpdate,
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

export const fetchAiGroupPersonaBrain = async (
  personaId: string
): Promise<AiGroupPersonaBrain> =>
  unwrapResponse<AiGroupPersonaBrain>(
    await aiGroupApi.api["ai-group"].personas[":personaId"].brain.$get({
      param: { personaId },
    })
  )

export const updateAiGroupPersonaBrain = async (
  personaId: string,
  input: AiGroupPersonaBrainUpdate
): Promise<AiGroupPersonaBrain> =>
  unwrapResponse<AiGroupPersonaBrain>(
    await aiGroupApi.api["ai-group"].personas[":personaId"].brain.$put({
      param: { personaId },
      json: input,
    })
  )

export const refreshAiGroupPersonaBrain = async (
  personaId: string
): Promise<AiGroupPersonaBrainRefreshResult> =>
  unwrapResponse<AiGroupPersonaBrainRefreshResult>(
    await aiGroupApi.api["ai-group"].personas[":personaId"].brain.refresh.$post(
      { param: { personaId } }
    )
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

export const addAiGroupConsensus = async (
  input: AiGroupConsensusCreate
): Promise<AiGroupConsensusItem> =>
  unwrapResponse<AiGroupConsensusItem>(
    await aiGroupApi.api["ai-group"].consensus.$post({ json: input })
  )

export const deleteAiGroupConsensus = async (
  consensusId: number
): Promise<void> => {
  await unwrapResponse<null>(
    await aiGroupApi.api["ai-group"].consensus[":consensusId"].$delete({
      param: { consensusId: String(consensusId) },
    })
  )
}

export const summarizeAiGroupConsensus =
  async (): Promise<AiGroupConsensusSummarizeResult> =>
    unwrapResponse<AiGroupConsensusSummarizeResult>(
      await aiGroupApi.api["ai-group"].consensus.summarize.$post()
    )
