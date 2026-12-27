import type {
  AddDownloadResourcesBody,
  CreateDownloadGroupBody,
  DownloadResourceListQuery,
  UpdateDownloadGroupBody,
  UpdateDownloadResourceBody,
  UpdateDownloadSettingsBody,
} from "@shared/api-contract/schemas/downloads"
import {
  addDownloadResources,
  cancelDownloadTask,
  clearFinishedDownloadTasks,
  createDownloadGroup,
  deleteDownloadGroup,
  deleteDownloadResource,
  fetchDownloadGroups,
  fetchDownloadResources,
  fetchDownloadSettings,
  fetchDownloadsOverview,
  fetchDownloadTasks,
  importDouyinManifest,
  startDownloadResource,
  syncDownloadGroup,
  updateDownloadGroup,
  updateDownloadResource,
  updateDownloadSettings,
  uploadDownloadTorrents,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const downloadsKeys = {
  all: ["downloads"] as const,
  overview: () => [...downloadsKeys.all, "overview"] as const,
  groups: () => [...downloadsKeys.all, "groups"] as const,
  resources: (query: DownloadResourceListQuery) =>
    [...downloadsKeys.all, "resources", query] as const,
  tasks: (limit: number) => [...downloadsKeys.all, "tasks", limit] as const,
  settings: () => [...downloadsKeys.all, "settings"] as const,
}

export const useDownloadsOverview = (activeTaskCount = 0) =>
  useQuery({
    queryKey: downloadsKeys.overview(),
    queryFn: fetchDownloadsOverview,
    refetchInterval: activeTaskCount > 0 ? 1500 : false,
  })

export const useDownloadGroups = () =>
  useQuery({
    queryKey: downloadsKeys.groups(),
    queryFn: fetchDownloadGroups,
  })

export const useDownloadResources = (query: DownloadResourceListQuery) =>
  useQuery({
    queryKey: downloadsKeys.resources(query),
    queryFn: () => fetchDownloadResources(query),
  })

export const useDownloadTasks = (limit = 100) =>
  useQuery({
    queryKey: downloadsKeys.tasks(limit),
    queryFn: () => fetchDownloadTasks(limit),
    refetchInterval: (query) => {
      const hasActive = (query.state.data ?? []).some(
        (t) => t.status === "queued" || t.status === "running"
      )
      return hasActive ? 1500 : false
    },
  })

export const useDownloadSettings = () =>
  useQuery({
    queryKey: downloadsKeys.settings(),
    queryFn: fetchDownloadSettings,
  })

export const useInvalidateDownloads = () => {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: downloadsKeys.all })
}

export const useDownloadMutations = () => {
  const invalidate = useInvalidateDownloads()

  const createGroup = useMutation({
    mutationFn: (body: CreateDownloadGroupBody) => createDownloadGroup(body),
    onSuccess: invalidate,
  })
  const updateGroup = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateDownloadGroupBody }) =>
      updateDownloadGroup(id, body),
    onSuccess: invalidate,
  })
  const deleteGroup = useMutation({
    mutationFn: (id: string) => deleteDownloadGroup(id),
    onSuccess: invalidate,
  })
  const syncGroup = useMutation({
    mutationFn: (id: string) => syncDownloadGroup(id),
    onSuccess: invalidate,
  })
  const addResources = useMutation({
    mutationFn: (body: AddDownloadResourcesBody) => addDownloadResources(body),
    onSuccess: invalidate,
  })
  const uploadTorrents = useMutation({
    mutationFn: (form: FormData) => uploadDownloadTorrents(form),
    onSuccess: invalidate,
  })
  const updateResource = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string
      body: UpdateDownloadResourceBody
    }) => updateDownloadResource(id, body),
    onSuccess: invalidate,
  })
  const deleteResource = useMutation({
    mutationFn: ({ id, deleteFile }: { id: string; deleteFile: boolean }) =>
      deleteDownloadResource(id, deleteFile),
    onSuccess: invalidate,
  })
  const downloadResource = useMutation({
    mutationFn: (id: string) => startDownloadResource(id),
    onSuccess: invalidate,
  })
  const importManifest = useMutation({
    mutationFn: (groupId?: string | null) => importDouyinManifest(groupId),
    onSuccess: invalidate,
  })
  const cancelTask = useMutation({
    mutationFn: (id: string) => cancelDownloadTask(id),
    onSuccess: invalidate,
  })
  const clearFinished = useMutation({
    mutationFn: () => clearFinishedDownloadTasks(),
    onSuccess: invalidate,
  })
  const saveSettings = useMutation({
    mutationFn: (body: UpdateDownloadSettingsBody) =>
      updateDownloadSettings(body),
    onSuccess: invalidate,
  })

  return {
    createGroup,
    updateGroup,
    deleteGroup,
    syncGroup,
    addResources,
    uploadTorrents,
    updateResource,
    deleteResource,
    downloadResource,
    importManifest,
    cancelTask,
    clearFinished,
    saveSettings,
  }
}
