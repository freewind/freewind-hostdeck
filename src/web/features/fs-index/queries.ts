import type {
  FsIndexBrowseQuery,
  FsIndexDeleteBody,
  FsIndexRefreshBody,
  FsIndexSettings,
} from "@shared/api-contract"
import {
  browseFsIndex,
  deleteFsIndex,
  fetchFsIndexDetails,
  fetchFsIndexSettings,
  mergeFsIndex,
  refreshFsIndex,
  updateFsIndexSettings,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const fsIndexKeys = {
  all: ["fs-index"] as const,
  details: () => ["fs-index", "details"] as const,
  browse: (query: FsIndexBrowseQuery) => ["fs-index", "browse", query] as const,
  settings: () => ["fs-index", "settings"] as const,
}

export const useFsIndexDetailsQuery = () =>
  useQuery({
    queryKey: fsIndexKeys.details(),
    queryFn: () => fetchFsIndexDetails(),
  })

export const useFsIndexBrowseQuery = (
  query: FsIndexBrowseQuery,
  enabled = true
) =>
  useQuery({
    queryKey: fsIndexKeys.browse(query),
    queryFn: () => browseFsIndex(query),
    enabled,
  })

export const useFsIndexSettingsQuery = () =>
  useQuery({
    queryKey: fsIndexKeys.settings(),
    queryFn: () => fetchFsIndexSettings(),
  })

const invalidateAllIndexConsumers = (
  queryClient: ReturnType<typeof useQueryClient>
) => {
  void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
  void queryClient.invalidateQueries({ queryKey: ["files"] })
  void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
}

export const useRefreshFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FsIndexRefreshBody) => refreshFsIndex(body),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const useDeleteFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FsIndexDeleteBody) => deleteFsIndex(body),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const useMergeFsIndexMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => mergeFsIndex(),
    onSuccess: () => invalidateAllIndexConsumers(queryClient),
  })
}

export const useUpdateFsIndexSettingsMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FsIndexSettings) => updateFsIndexSettings(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.settings() })
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.details() })
    },
  })
}
