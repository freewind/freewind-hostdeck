import type {
  DiskActionBody,
  DiskActionResponse,
  DisksOverview,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const disksApi = createDomainClient<"disks">()

export const fetchDisksOverview = async (): Promise<DisksOverview> =>
  unwrapResponse<DisksOverview>(await disksApi.api.disks.overview.$get())

export const runDiskAction = async (
  input: DiskActionBody
): Promise<DiskActionResponse> =>
  unwrapResponse<DiskActionResponse>(
    await disksApi.api.disks.action.$post({ json: input })
  )
