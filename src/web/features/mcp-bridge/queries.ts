import type {
  McpBridgeConfigUpdateInput,
  McpBridgeStateResponse,
} from "@shared/api-contract"
import {
  clearMcpBridgeLogs,
  clearMcpBridgePerfLog,
  fetchMcpBridgeLogs,
  fetchMcpBridgePerfLog,
  fetchMcpBridgeState,
  restartMcpBridge,
  rotateMcpBridgeToken,
  updateMcpBridgeConfig,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const mcpBridgeQueryKeys = {
  all: ["mcp-bridge"] as const,
  state: () => ["mcp-bridge", "state"] as const,
  logs: () => ["mcp-bridge", "logs"] as const,
  perfLog: () => ["mcp-bridge", "perf-log"] as const,
}

export const useMcpBridgeStateQuery = () =>
  useQuery({
    queryKey: mcpBridgeQueryKeys.state(),
    queryFn: fetchMcpBridgeState,
    refetchOnWindowFocus: false,
  })

export const useMcpBridgeLogsQuery = (options?: {
  enabled?: boolean
  autoRefresh?: boolean
}) =>
  useQuery({
    queryKey: mcpBridgeQueryKeys.logs(),
    queryFn: fetchMcpBridgeLogs,
    enabled: options?.enabled ?? true,
    refetchInterval: options?.autoRefresh ? 3000 : false,
    refetchOnWindowFocus: false,
  })

export const useMcpBridgePerfLogQuery = (enabled = true) =>
  useQuery({
    queryKey: mcpBridgeQueryKeys.perfLog(),
    queryFn: fetchMcpBridgePerfLog,
    enabled,
    refetchOnWindowFocus: false,
  })

export const useUpdateMcpBridgeConfig = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: McpBridgeConfigUpdateInput) =>
      updateMcpBridgeConfig(input),
    onSuccess: (next: McpBridgeStateResponse) => {
      queryClient.setQueryData(mcpBridgeQueryKeys.state(), next)
      void queryClient.invalidateQueries({
        queryKey: mcpBridgeQueryKeys.logs(),
      })
    },
  })
}

export const useRotateMcpBridgeToken = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: rotateMcpBridgeToken,
    onSuccess: (next: McpBridgeStateResponse) => {
      queryClient.setQueryData(mcpBridgeQueryKeys.state(), next)
      void queryClient.invalidateQueries({
        queryKey: mcpBridgeQueryKeys.logs(),
      })
    },
  })
}

export const useRestartMcpBridge = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: restartMcpBridge,
    onSuccess: (next: McpBridgeStateResponse) => {
      queryClient.setQueryData(mcpBridgeQueryKeys.state(), next)
      void queryClient.invalidateQueries({
        queryKey: mcpBridgeQueryKeys.logs(),
      })
    },
  })
}

export const useClearMcpBridgeLogs = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: clearMcpBridgeLogs,
    onSuccess: () => {
      queryClient.setQueryData(mcpBridgeQueryKeys.logs(), { logs: [] })
    },
  })
}

export const useClearMcpBridgePerfLog = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: clearMcpBridgePerfLog,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: mcpBridgeQueryKeys.perfLog(),
      })
    },
  })
}
