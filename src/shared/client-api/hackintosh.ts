import type { HackintoshOverview } from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const hackintoshApi = createDomainClient<"hackintosh">()

export const fetchHackintoshOverview = async (): Promise<HackintoshOverview> =>
  unwrapResponse<HackintoshOverview>(
    await hackintoshApi.api.hackintosh.overview.$get()
  )
