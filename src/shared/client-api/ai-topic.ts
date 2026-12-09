import type {
  AiTopicDetail,
  AiTopicExecution,
  AiTopicList,
  AiTopicSettingsInput,
  AiTopicSettingsResponse,
  AiTopicThreadMessages,
  AiTopicThreadResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const aiTopicApi = createDomainClient<"aiTopic">()

export const listAiTopics = async (): Promise<AiTopicList> =>
  unwrapResponse<AiTopicList>(await aiTopicApi.api["ai-topics"].$get())

/** 话题自己的设置：与 AI 助手设置完全独立。 */
export const fetchAiTopicSettings =
  async (): Promise<AiTopicSettingsResponse> =>
    unwrapResponse<AiTopicSettingsResponse>(
      await aiTopicApi.api["ai-topic-settings"].$get()
    )

export const saveAiTopicSettings = async (input: AiTopicSettingsInput) =>
  unwrapResponse<AiTopicSettingsResponse>(
    await aiTopicApi.api["ai-topic-settings"].$put({ json: input })
  )

export const fetchAiTopic = async (topicId: string): Promise<AiTopicDetail> =>
  unwrapResponse<AiTopicDetail>(
    await aiTopicApi.api["ai-topics"][":topicId"].$get({
      param: { topicId },
    })
  )

export const createAiTopic = async (title: string): Promise<AiTopicDetail> =>
  unwrapResponse<AiTopicDetail>(
    await aiTopicApi.api["ai-topics"].$post({ json: { title } })
  )

export const renameAiTopic = async (
  topicId: string,
  title: string
): Promise<AiTopicDetail> =>
  unwrapResponse<AiTopicDetail>(
    await aiTopicApi.api["ai-topics"][":topicId"].$patch({
      param: { topicId },
      json: { title },
    })
  )

export const deleteAiTopic = async (topicId: string): Promise<void> => {
  await unwrapResponse<null>(
    await aiTopicApi.api["ai-topics"][":topicId"].$delete({
      param: { topicId },
    })
  )
}

export const createAiTopicThread = async (
  topicId: string,
  title: string
): Promise<AiTopicThreadResponse> =>
  unwrapResponse<AiTopicThreadResponse>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads.$post({
      param: { topicId },
      json: { title },
    })
  )

export const renameAiTopicThread = async (
  topicId: string,
  threadId: string,
  title: string
): Promise<AiTopicThreadResponse> =>
  unwrapResponse<AiTopicThreadResponse>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads[":threadId"].$patch({
      param: { topicId, threadId },
      json: { title },
    })
  )

export const setAiTopicThreadArchived = async (
  topicId: string,
  threadId: string,
  archived: boolean
): Promise<AiTopicThreadResponse> =>
  unwrapResponse<AiTopicThreadResponse>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads[":threadId"].$patch({
      param: { topicId, threadId },
      json: { archived },
    })
  )

/** 标记已读：只推进到服务端当前最后一条，不会把之后到达的新消息算成已读。 */
export const markAiTopicThreadRead = async (
  topicId: string,
  threadId: string
): Promise<AiTopicThreadResponse> =>
  unwrapResponse<AiTopicThreadResponse>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads[":threadId"].$patch({
      param: { topicId, threadId },
      json: { read: true },
    })
  )

export const deleteAiTopicThread = async (
  topicId: string,
  threadId: string
): Promise<void> => {
  await unwrapResponse<null>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads[":threadId"].$delete({
      param: { topicId, threadId },
    })
  )
}

export const fetchAiTopicThreadMessages = async (
  topicId: string,
  threadId: string
): Promise<AiTopicThreadMessages> =>
  unwrapResponse<AiTopicThreadMessages>(
    await aiTopicApi.api["ai-topics"][":topicId"].threads[
      ":threadId"
    ].messages.$get({
      param: { topicId, threadId },
      query: {},
    })
  )

export const stopAiTopicExecution = async (
  topicId: string
): Promise<AiTopicExecution> =>
  unwrapResponse<AiTopicExecution>(
    await aiTopicApi.api["ai-topics"][":topicId"].execution.stop.$post({
      param: { topicId },
    })
  )
