import type {
  ActionResponse,
  EgoLiteCloseSpaceBody,
  EgoLiteCreateProfileBody,
  EgoLiteCreateProfileResponse,
  EgoLiteImportProfileBody,
  EgoLiteImportProfileResponse,
  EgoLiteImportSourcesResponse,
  EgoLiteOpenSpaceBody,
  EgoLiteOpenSpaceResponse,
  EgoLiteStatus,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const egoLiteApi = createDomainClient<"egoLite">()

export const fetchEgoLiteStatus = async (): Promise<EgoLiteStatus> =>
  unwrapResponse<EgoLiteStatus>(await egoLiteApi.api["ego-lite"].status.$get())

export const createEgoLiteProfile = async (
  body: EgoLiteCreateProfileBody
): Promise<EgoLiteCreateProfileResponse> =>
  unwrapResponse<EgoLiteCreateProfileResponse>(
    await egoLiteApi.api["ego-lite"].profiles.$post({ json: body })
  )

export const deleteEgoLiteProfile = async (
  profileId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await egoLiteApi.api["ego-lite"].profiles[":profileId"].$delete({
      param: { profileId },
    })
  )

export const fetchEgoLiteImportSources =
  async (): Promise<EgoLiteImportSourcesResponse> =>
    unwrapResponse<EgoLiteImportSourcesResponse>(
      await egoLiteApi.api["ego-lite"]["import-sources"].$get()
    )

export const importEgoLiteProfile = async (
  body: EgoLiteImportProfileBody
): Promise<EgoLiteImportProfileResponse> =>
  unwrapResponse<EgoLiteImportProfileResponse>(
    await egoLiteApi.api["ego-lite"]["import-profile"].$post({ json: body })
  )

export const openEgoLiteSpace = async (
  body: EgoLiteOpenSpaceBody
): Promise<EgoLiteOpenSpaceResponse> =>
  unwrapResponse<EgoLiteOpenSpaceResponse>(
    await egoLiteApi.api["ego-lite"].spaces.open.$post({ json: body })
  )

export const closeEgoLiteSpace = async (
  body: EgoLiteCloseSpaceBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await egoLiteApi.api["ego-lite"].spaces.close.$post({ json: body })
  )
