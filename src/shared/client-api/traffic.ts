import type {
  KillProcessesResponse,
  TrafficLiveResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const trafficApi = createDomainClient<"traffic">()

export const fetchTrafficLive = async (): Promise<TrafficLiveResponse> =>
  unwrapResponse<TrafficLiveResponse>(await trafficApi.api.traffic.live.$get())

export const killTrafficProcesses = async (options: {
  pids: number[]
  force?: boolean
}): Promise<KillProcessesResponse> =>
  unwrapResponse<KillProcessesResponse>(
    await trafficApi.api.traffic.processes.kill.$post({
      json: { pids: options.pids, force: options.force },
    })
  )
