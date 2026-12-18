import type {
  PiDaemonProcessDetail,
  PiDaemonProcessList,
  PiDaemonRpcMethod,
  PiDaemonRpcResult,
  PiDaemonStatus,
} from "@shared/api-contract"
import {
  abortPiDaemonProcess,
  fetchPiDaemonProcess,
  fetchPiDaemonProcesses,
  fetchPiDaemonStatus,
  rpcPiDaemonProcess,
  stopPiDaemonProcess,
} from "@shared/client-api"
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

export const piDaemonKeys = {
  all: ["pi-daemon"] as const,
  status: ["pi-daemon", "status"] as const,
  processes: ["pi-daemon", "processes"] as const,
  process: (id: string) => ["pi-daemon", "process", id] as const,
}

export const usePiDaemonStatusQuery = () =>
  useQuery<PiDaemonStatus>({
    queryKey: piDaemonKeys.status,
    queryFn: fetchPiDaemonStatus,
    staleTime: 3_000,
    refetchInterval: (query) => (query.state.data?.reachable ? 10_000 : 5_000),
  })

export const usePiDaemonProcessesQuery = (enabled: boolean) =>
  useQuery<PiDaemonProcessList>({
    queryKey: piDaemonKeys.processes,
    queryFn: fetchPiDaemonProcesses,
    enabled,
    staleTime: 2_000,
    refetchInterval: enabled ? 5_000 : false,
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
    refetchInterval: enabled && id !== null ? 5_000 : false,
    retry: false,
  })

export const invalidatePiDaemonAll = (queryClient: QueryClient): void => {
  void queryClient.invalidateQueries({ queryKey: piDaemonKeys.all })
}

/** 按需 RPC 读取：只在用户触发时请求，不自动轮询。 */
export const usePiDaemonRpcMutation = () =>
  useMutation<
    PiDaemonRpcResult,
    Error,
    { id: string; method: PiDaemonRpcMethod }
  >({
    mutationFn: ({ id, method }) => rpcPiDaemonProcess(id, method),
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
