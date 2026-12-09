import type {
  DashboardOverview,
  PortsResponse,
  ProcessesResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const dashboardApi = createDomainClient<"dashboard">()

export const fetchMachineOverview = async (): Promise<DashboardOverview> =>
  unwrapResponse<DashboardOverview>(
    await dashboardApi.api.dashboard.overview.$get()
  )

export const fetchTopProcesses = async (
  limit: number
): Promise<ProcessesResponse> =>
  unwrapResponse<ProcessesResponse>(
    await dashboardApi.api.dashboard.processes.$get({ query: { limit } })
  )

export const fetchListeningPorts = async (): Promise<PortsResponse> =>
  unwrapResponse<PortsResponse>(await dashboardApi.api.dashboard.ports.$get())
