import type { TrafficLiveResponse } from "@shared/api-contract"
import { fetchTrafficLive, killTrafficProcesses } from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const trafficKeys = {
  all: ["traffic"] as const,
  live: ["traffic", "live"] as const,
}

const DEFAULT_REFRESH_MS = 2_000
const INITIAL_RATE_REFRESH_MS = 1_200

export const useTrafficLive = (paused: boolean) =>
  useQuery({
    queryKey: trafficKeys.live,
    queryFn: async (): Promise<TrafficLiveResponse> => fetchTrafficLive(),
    refetchInterval: (query) => {
      if (paused || query.state.fetchStatus === "fetching") return false
      const data = query.state.data
      if (!data) return DEFAULT_REFRESH_MS
      if (!data.supported) return false
      if (!data.rateReady) return INITIAL_RATE_REFRESH_MS
      return data.refreshIntervalMs
    },
  })

export const useKillProcesses = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { pids: number[]; force?: boolean }) =>
      killTrafficProcesses(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: trafficKeys.all })
    },
  })
}
