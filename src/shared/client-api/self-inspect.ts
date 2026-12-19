import type {
  SelfInspectLogduck,
  SelfInspectLogduckQuery,
  SelfInspectOverview,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const selfInspectApi = createDomainClient<"selfInspect">()

export const fetchSelfInspectOverview =
  async (): Promise<SelfInspectOverview> =>
    unwrapResponse<SelfInspectOverview>(
      await selfInspectApi.api["self-inspect"].overview.$get()
    )

export const fetchSelfInspectLogduck = async (
  query: SelfInspectLogduckQuery = {}
): Promise<SelfInspectLogduck> =>
  unwrapResponse<SelfInspectLogduck>(
    await selfInspectApi.api["self-inspect"].logduck.$get({
      query: {
        hours: query.hours !== undefined ? String(query.hours) : undefined,
        level: query.level,
      },
    })
  )
