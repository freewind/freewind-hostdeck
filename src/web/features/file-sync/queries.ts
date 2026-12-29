import type {
  FileSyncActionBody,
  UpsertFileSyncSpaceBody,
} from "@shared/api-contract"
import {
  cancelFileSyncSpaceRun,
  createFileSyncSpace,
  deleteFileSyncSpace,
  fetchFileSyncRuns,
  fetchFileSyncSpaces,
  previewFileSyncSpace,
  runFileSyncSpace,
  updateFileSyncSpace,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const fileSyncKeys = {
  all: ["file-sync"] as const,
  spaces: () => [...fileSyncKeys.all, "spaces"] as const,
  runs: (spaceId: string) => [...fileSyncKeys.all, "runs", spaceId] as const,
}

export const useFileSyncSpacesQuery = () =>
  useQuery({
    queryKey: fileSyncKeys.spaces(),
    queryFn: fetchFileSyncSpaces,
    refetchInterval: (query) => {
      const hasRunning =
        query.state.data?.spaces.some((item) => item.activeRun !== null) ??
        false
      return hasRunning ? 1500 : 30_000
    },
  })

export const useFileSyncRunsQuery = (spaceId: string | null) =>
  useQuery({
    queryKey: fileSyncKeys.runs(spaceId ?? ""),
    queryFn: () => fetchFileSyncRuns(spaceId as string),
    enabled: Boolean(spaceId),
  })

export const useCreateFileSyncSpace = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertFileSyncSpaceBody) => createFileSyncSpace(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fileSyncKeys.all })
    },
  })
}

export const useUpdateFileSyncSpace = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: { spaceId: string; body: UpsertFileSyncSpaceBody }) =>
      updateFileSyncSpace(params.spaceId, params.body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fileSyncKeys.all })
    },
  })
}

export const useDeleteFileSyncSpace = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (spaceId: string) => deleteFileSyncSpace(spaceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fileSyncKeys.all })
    },
  })
}

export const usePreviewFileSyncSpace = () =>
  useMutation({
    mutationFn: (params: { spaceId: string; body?: FileSyncActionBody }) =>
      previewFileSyncSpace(params.spaceId, params.body),
  })

export const useRunFileSyncSpace = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (params: { spaceId: string; body?: FileSyncActionBody }) =>
      runFileSyncSpace(params.spaceId, params.body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fileSyncKeys.all })
    },
  })
}

export const useCancelFileSyncSpaceRun = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (spaceId: string) => cancelFileSyncSpaceRun(spaceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: fileSyncKeys.all })
    },
  })
}
