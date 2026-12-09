import type { HardwareOverview } from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const hardwareApi = createDomainClient<"hardware">()

export const fetchHardwareOverview = async (): Promise<HardwareOverview> =>
  unwrapResponse<HardwareOverview>(
    await hardwareApi.api.hardware.overview.$get()
  )
