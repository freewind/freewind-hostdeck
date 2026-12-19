import type {
  PiDaemonProcessDetail,
  PiDaemonProcessList,
  PiDaemonRpcMethod,
  PiDaemonRpcResult,
  PiDaemonStatus,
  ServiceLogStream,
  ServiceLogsResponse,
} from "@shared/api-contract"
import {
  abortPiDaemonProcess,
  fetchPiDaemonProcess,
  fetchPiDaemonProcesses,
  fetchPiDaemonStatus,
  fetchSystemServiceLogs,
  rpcPiDaemonProcess,
  stopPiDaemonProcess,
} from "@shared/client-api"
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { afterSettledRefetch } from "@web/lib/refetch-interval"

export const piDaemonKeys = {
  all: ["pi-daemon"] as const,
  status: ["pi-daemon", "status"] as const,
  processes: ["pi-daemon", "processes"] as const,
  process: (id: string) => ["pi-daemon", "process", id] as const,
  logs: (label: string, stream: ServiceLogStream) =>
    ["pi-daemon", "logs", label, stream] as const,
}

export const usePiDaemonStatusQuery = () =>
  useQuery<PiDaemonStatus>({
    queryKey: piDaemonKeys.status,
    queryFn: fetchPiDaemonStatus,
    staleTime: 3_000,
    refetchInterval: afterSettledRefetch((query) =>
      query.state.data?.reachable ? 10_000 : 5_000
    ),
  })

export const usePiDaemonProcessesQuery = (enabled: boolean) =>
  useQuery<PiDaemonProcessList>({
    queryKey: piDaemonKeys.processes,
    queryFn: fetchPiDaemonProcesses,
    enabled,
    staleTime: 2_000,
    refetchInterval: enabled ? afterSettledRefetch(5_000) : false,
  })

export const usePiDaemonProcessDetailQuery = (
  id: string | null,
  enabled: boolean
) =>
  useQuery<PiDaemonProcessDetail>({
    queryKey: piDaemonKeys.process(id ?? ""),
    queryFn: () => fetchPiDaemonProcess(id ?? ""),
    enabled: enabled && id !== null,
    staleTime: 2_000,
    refetchInterval:
      enabled && id !== null ? afterSettledRefetch(5_000) : false,
    retry: false,
  })

export const invalidatePiDaemonAll = (queryClient: QueryClient): void => {
  void queryClient.invalidateQueries({ queryKey: piDaemonKeys.all })
}

/** 按需 RPC：只在用户触发时请求，不自动轮询。 */
export const usePiDaemonRpcMutation = () =>
  useMutation<
    PiDaemonRpcResult,
    Error,
    { id: string; method: PiDaemonRpcMethod; args?: unknown[] }
  >({
    mutationFn: ({ id, method, args }) =>
      rpcPiDaemonProcess(id, method, args ?? []),
    retry: false,
  })

/** 一次拉取当前模型/档位与可选项，避免分别触发多个按钮。 */
export const usePiDaemonModelOptionsMutation = () =>
  useMutation<
    {
      state: PiDaemonRpcResult
      models: PiDaemonRpcResult
      levels: PiDaemonRpcResult
    },
    Error,
    { id: string }
  >({
    mutationFn: async ({ id }) => {
      const [state, models, levels] = await Promise.all([
        rpcPiDaemonProcess(id, "getState"),
        rpcPiDaemonProcess(id, "getAvailableModels"),
        rpcPiDaemonProcess(id, "getAvailableThinkingLevels"),
      ])
      return { state, models, levels }
    },
    retry: false,
  })

export const useAbortPiDaemonProcessMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => abortPiDaemonProcess(id),
    retry: false,
    onSuccess: (_result, id) => {
      void queryClient.invalidateQueries({ queryKey: piDaemonKeys.process(id) })
      void queryClient.invalidateQueries({ queryKey: piDaemonKeys.processes })
    },
  })
}

export const useStopPiDaemonProcessMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => stopPiDaemonProcess(id),
    retry: false,
    onSuccess: () => {
      invalidatePiDaemonAll(queryClient)
    },
  })
}

/** 日志读取复用系统服务日志接口：按 launchd plist 声明的 stdout/stderr 取尾部。 */
export const usePiDaemonLogsQuery = (options: {
  label: string
  stream: ServiceLogStream
  enabled: boolean
}) =>
  useQuery<ServiceLogsResponse>({
    queryKey: piDaemonKeys.logs(options.label, options.stream),
    queryFn: ({ signal }) =>
      fetchSystemServiceLogs(
        {
          label: options.label,
          domain: "user",
          stream: options.stream,
          lines: 300,
        },
        { signal }
      ),
    enabled: options.enabled && options.label !== "",
    staleTime: 3_000,
    retry: false,
  })
