import type {
  GoogleChromeInspectBody,
  GoogleChromeInspectResponse,
  GoogleChromeSecretBody,
  GoogleChromeSecretResponse,
  GoogleCredentialInspectResponse,
  GoogleCredentialSecretBody,
  GoogleCredentialSecretResponse,
  GoogleCredentialsOverview,
  GoogleCredentialTargetBody,
  GoogleLiveSnapshotBody,
  GoogleLiveSnapshotResponse,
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

export const fetchGoogleChromeSecret = async (
  body: GoogleChromeSecretBody
): Promise<GoogleChromeSecretResponse> =>
  unwrapResponse<GoogleChromeSecretResponse>(
    await googleApi.api.google.chrome.secret.$post({ json: body })
  )

export const inspectGoogleChromeProfile = async (
  body: GoogleChromeInspectBody
): Promise<GoogleChromeInspectResponse> =>
  unwrapResponse<GoogleChromeInspectResponse>(
    await googleApi.api.google.chrome.inspect.$post({ json: body })
  )

export const fetchGoogleLiveSnapshot = async (
  body: GoogleLiveSnapshotBody
): Promise<GoogleLiveSnapshotResponse> =>
  unwrapResponse<GoogleLiveSnapshotResponse>(
    await googleApi.api.google.live.$post({ json: body })
  )
