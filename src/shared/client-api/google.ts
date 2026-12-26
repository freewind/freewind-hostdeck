import type {
  GoogleCredentialInspectResponse,
  GoogleCredentialSecretBody,
  GoogleCredentialSecretResponse,
  GoogleCredentialsOverview,
  GoogleCredentialTargetBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const googleApi = createDomainClient<"google">()

export const fetchGoogleCredentials =
  async (): Promise<GoogleCredentialsOverview> =>
    unwrapResponse<GoogleCredentialsOverview>(
      await googleApi.api.google.credentials.$get()
    )

export const fetchGoogleCredentialSecret = async (
  body: GoogleCredentialSecretBody
): Promise<GoogleCredentialSecretResponse> =>
  unwrapResponse<GoogleCredentialSecretResponse>(
    await googleApi.api.google.credentials.secret.$post({ json: body })
  )

export const inspectGoogleCredential = async (
  body: GoogleCredentialTargetBody
): Promise<GoogleCredentialInspectResponse> =>
  unwrapResponse<GoogleCredentialInspectResponse>(
    await googleApi.api.google.credentials.inspect.$post({ json: body })
  )
