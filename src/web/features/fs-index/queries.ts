import type {
  FsIndexBrowseQuery,
  FsIndexMountDecisionBody,
  FsIndexSettings,
} from "@shared/api-contract"
import {
  browseFsIndex,
  cancelFsIndex,
  cleanFsIndex,
  fetchFsIndexMounts,
  fetchFsIndexSettings,
  fetchFsIndexStatus,
  previewFsIndexMount,
  pruneFsIndex,
  setFsIndexMountDecision,
  updateFsIndexSettings,
} from "@shared/client-api"
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

export const fsIndexKeys = {
  all: ["fs-index"] as const,
  status: () => ["fs-index", "status"] as const,
  browse: (query: Partial<FsIndexBrowseQuery>) =>
    ["fs-index", "browse", query] as const,
  settings: () => ["fs-index", "settings"] as const,
  mounts: () => ["fs-index", "mounts"] as const,
  mountPreview: (path: string, limit: number) =>
    ["fs-index", "mount-preview", path, limit] as const,
}

export const useFsIndexStatusQuery = () =>
  useQuery({
    queryKey: fsIndexKeys.status(),
    queryFn: () => fetchFsIndexStatus(),
    staleTime: 5_000,
    refetchInterval: (query) => {
      const data = query.state.data
      if (data?.updating || data?.freshness === "syncing") {
        return 1_000
      }
      return 30_000
    },
  })

export const useFsIndexBrowseQuery = (
  query: Partial<FsIndexBrowseQuery>,
  enabled: boolean
) =>
  useQuery({
    queryKey: fsIndexKeys.browse(query),
    queryFn: () => browseFsIndex(query),
    enabled,
    staleTime: 5_000,
  })

export const useFsIndexSettingsQuery = () =>
  useQuery({
    queryKey: fsIndexKeys.settings(),
    queryFn: fetchFsIndexSettings,
    staleTime: 10_000,
  })

export const useFsIndexMountsQuery = (enabled = true) =>
  useQuery({
    queryKey: fsIndexKeys.mounts(),
    queryFn: () => fetchFsIndexMounts(),
    enabled,
    staleTime: 5_000,
  })

export const useFsIndexMountPreviewQuery = (
  targetPath: string | null,
  limit = 100
) =>
  useQuery({
    queryKey: fsIndexKeys.mountPreview(targetPath ?? "", limit),
    queryFn: () => previewFsIndexMount({ path: targetPath ?? "", limit }),
    enabled: Boolean(targetPath),
    staleTime: 10_000,
    retry: false,
  })

const invalidateAllIndexConsumers = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
  void queryClient.invalidateQueries({ queryKey: ["files"] })
}

export const useCleanFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => cleanFsIndex(),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const useUpdateFsIndexSettingsMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FsIndexSettings) => updateFsIndexSettings(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.settings() })
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.status() })
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.mounts() })
    },
  })
}

export const useSetFsIndexMountDecisionMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FsIndexMountDecisionBody) =>
      setFsIndexMountDecision(body),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const usePruneFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => pruneFsIndex(),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const useCancelFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => cancelFsIndex(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.status() })
    },
  })
}
