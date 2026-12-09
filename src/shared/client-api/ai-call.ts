import type {
  AiCallExecution,
  AiCallPersona,
  AiCallPersonaInput,
  AiCallPersonaList,
  AiCallSessionDetail,
  AiCallSessionList,
  AiCallTranscribeResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const aiCallApi = createDomainClient<"aiCall">()

/**
 * 上传一段 16k 单声道 PCM 做识别。
 *
 * 识别在服务端走云端接口：手机不需要下载模型，也不占 CPU。
 */
export const transcribeAiCallAudio = async (
  audio: Uint8Array
): Promise<string> => {
  let binary = ""
  // 逐块转字符，避免大数组一次性展开撑爆调用栈。
  const chunk = 0x8000
  for (let index = 0; index < audio.length; index += chunk) {
    binary += String.fromCharCode(...audio.subarray(index, index + chunk))
  }
  const result = await unwrapResponse<AiCallTranscribeResponse>(
    await aiCallApi.api["ai-call"].transcribe.$post({
      json: { audio: btoa(binary), sampleRate: 16_000 },
    })
  )
  return result.text
}

export const listAiCallSessions = async (): Promise<AiCallSessionList> =>
  unwrapResponse<AiCallSessionList>(
    await aiCallApi.api["ai-call"].sessions.$get()
  )

/** 不传标题时由服务端按通话开始时间生成，用户不必先想名字。 */
export const createAiCallSession = async (input: {
  personaId: string
  title?: string
}): Promise<AiCallSessionDetail> =>
  unwrapResponse<AiCallSessionDetail>(
    await aiCallApi.api["ai-call"].sessions.$post({ json: input })
  )

export const fetchAiCallSession = async (
  sessionId: string
): Promise<AiCallSessionDetail> =>
  unwrapResponse<AiCallSessionDetail>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].$get({
      param: { sessionId },
    })
  )

export const renameAiCallSession = async (
  sessionId: string,
  title: string
): Promise<AiCallSessionDetail> =>
  unwrapResponse<AiCallSessionDetail>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].$patch({
      param: { sessionId },
      json: { title },
    })
  )

export const deleteAiCallSession = async (sessionId: string): Promise<void> => {
  await unwrapResponse<null>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].$delete({
      param: { sessionId },
    })
  )
}

export const fetchAiCallExecution = async (
  sessionId: string
): Promise<AiCallExecution> =>
  unwrapResponse<AiCallExecution>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].execution.$get({
      param: { sessionId },
    })
  )

export const stopAiCallExecution = async (
  sessionId: string
): Promise<AiCallExecution> =>
  unwrapResponse<AiCallExecution>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].execution.stop.$post({
      param: { sessionId },
    })
  )

/** 挂断：只标结束时间，历史仍可回看。 */
export const finishAiCallSession = async (
  sessionId: string
): Promise<AiCallSessionDetail> =>
  unwrapResponse<AiCallSessionDetail>(
    await aiCallApi.api["ai-call"].sessions[":sessionId"].finish.$post({
      param: { sessionId },
    })
  )

/** 通话角色：每个角色一套提示词与自己的模型。 */
export const listAiCallPersonas = async (): Promise<AiCallPersonaList> =>
  unwrapResponse<AiCallPersonaList>(
    await aiCallApi.api["ai-call"].personas.$get()
  )

export const createAiCallPersona = async (
  input: AiCallPersonaInput
): Promise<AiCallPersona> =>
  unwrapResponse<AiCallPersona>(
    await aiCallApi.api["ai-call"].personas.$post({ json: input })
  )

export const updateAiCallPersona = async (
  personaId: string,
  input: AiCallPersonaInput
): Promise<AiCallPersona> =>
  unwrapResponse<AiCallPersona>(
    await aiCallApi.api["ai-call"].personas[":personaId"].$put({
      param: { personaId },
      json: input,
    })
  )

export const deleteAiCallPersona = async (personaId: string): Promise<void> => {
  await unwrapResponse<null>(
    await aiCallApi.api["ai-call"].personas[":personaId"].$delete({
      param: { personaId },
    })
  )
}
