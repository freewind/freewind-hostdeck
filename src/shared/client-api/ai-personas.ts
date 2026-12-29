import type {
  AiPersona,
  AiPersonaCreate,
  AiPersonaList,
  AiPersonaUpdate,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const aiPersonasApi = createDomainClient<"aiPersonas">()

export const fetchAiPersonas = async (): Promise<AiPersonaList> =>
  unwrapResponse<AiPersonaList>(await aiPersonasApi.api["ai-personas"].$get())

export const fetchAiPersona = async (personaId: string): Promise<AiPersona> =>
  unwrapResponse<AiPersona>(
    await aiPersonasApi.api["ai-personas"][":personaId"].$get({
      param: { personaId },
    })
  )

export const createAiPersona = async (
  input: AiPersonaCreate
): Promise<AiPersona> =>
  unwrapResponse<AiPersona>(
    await aiPersonasApi.api["ai-personas"].$post({ json: input })
  )

export const updateAiPersona = async (
  personaId: string,
  input: AiPersonaUpdate
): Promise<AiPersona> =>
  unwrapResponse<AiPersona>(
    await aiPersonasApi.api["ai-personas"][":personaId"].$put({
      param: { personaId },
      json: input,
    })
  )

export const deleteAiPersona = async (personaId: string): Promise<void> => {
  await unwrapResponse(
    await aiPersonasApi.api["ai-personas"][":personaId"].$delete({
      param: { personaId },
    })
  )
}
