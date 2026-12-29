import type { RouteTraceRunBody } from "@shared/api-contract"
import {
  clearRouteTraceHistory,
  fetchRouteTraceHistory,
  fetchRouteTraceOverview,
  probeRouteTraceExit,
  runRouteTrace,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const routeTraceKeys = {
  all: ["route-trace"] as const,
  overview: () => [...routeTraceKeys.all, "overview"] as const,
  history: () => [...routeTraceKeys.all, "history"] as const,
}

export const useRouteTraceOverview = () =>
  useQuery({
    queryKey: routeTraceKeys.overview(),
    queryFn: ({ signal }) => fetchRouteTraceOverview({ signal }),
    staleTime: 30_000,
  })

export const useRouteTraceHistory = () =>
  useQuery({
    queryKey: routeTraceKeys.history(),
    queryFn: ({ signal }) => fetchRouteTraceHistory({ signal }),
    staleTime: 10_000,
  })

export const useRunRouteTrace = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: RouteTraceRunBody) => runRouteTrace(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: routeTraceKeys.history() })
    },
  })
}

export const useProbeRouteTraceExit = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => probeRouteTraceExit({ refresh: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: routeTraceKeys.overview(),
      })
    },
  })
}

export const useClearRouteTraceHistory = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => clearRouteTraceHistory(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: routeTraceKeys.history() })
    },
  })
}
