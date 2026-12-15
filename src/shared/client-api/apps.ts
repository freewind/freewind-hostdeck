import type {
  AppsActionResponse,
  AppsOverview,
  RevealAppBody,
  UninstallAppBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const appsApi = createDomainClient<"apps">()

export const fetchAppsOverview = async (): Promise<AppsOverview> =>
  unwrapResponse<AppsOverview>(await appsApi.api.apps.overview.$get())

export const uninstallApp = async (
  input: UninstallAppBody
): Promise<AppsActionResponse> =>
  unwrapResponse<AppsActionResponse>(
    await appsApi.api.apps.uninstall.$post({ json: input })
  )

export const revealApp = async (
  input: RevealAppBody
): Promise<AppsActionResponse> =>
  unwrapResponse<AppsActionResponse>(
    await appsApi.api.apps.reveal.$post({ json: input })
  )
