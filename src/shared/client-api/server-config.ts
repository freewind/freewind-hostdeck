import type {
  ServerConfigResponse,
  UpdateServerConfigBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const serverConfigApi = createDomainClient<"serverConfig">()

export const fetchServerConfig = async (options?: {
  signal?: AbortSignal
}): Promise<ServerConfigResponse> =>
  unwrapResponse<ServerConfigResponse>(
    await serverConfigApi.api["server-config"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const updateServerConfig = async (
  body: UpdateServerConfigBody
): Promise<ServerConfigResponse> =>
  unwrapResponse<ServerConfigResponse>(
    await serverConfigApi.api["server-config"].$put({ json: body })
  )
