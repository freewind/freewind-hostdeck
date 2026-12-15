import type { FsIndexBrowseQuery, FsIndexSettings } from "@shared/api-contract"
import {
  browseFsIndex,
  cleanFsIndex,
  fetchFsIndexSettings,
  fetchFsIndexStatus,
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
    },
  })
}
