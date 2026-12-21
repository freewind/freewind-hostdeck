import type { GlobalOverview } from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const globalApi = createDomainClient<"global">()

export const fetchGlobalOverview = async (): Promise<GlobalOverview> =>
  unwrapResponse<GlobalOverview>(await globalApi.api.global.overview.$get())
