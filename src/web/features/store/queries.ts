import {
  deleteStoreApp,
  deleteStoreRelease,
  fetchStoreCatalog,
  fetchStoreLocalStatus,
  installStoreRelease,
  updateStoreConfig,
  upsertStoreApp,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const storeKeys = {
  all: ["store"] as const,
  catalog: ["store", "catalog"] as const,
  localStatus: ["store", "local-status"] as const,
}

export const useStore = () => {
  const queryClient = useQueryClient()

  const catalogQuery = useQuery({
    queryKey: storeKeys.catalog,
    queryFn: fetchStoreCatalog,
    staleTime: 15_000,
  })

  const localStatusQuery = useQuery({
    queryKey: storeKeys.localStatus,
    queryFn: fetchStoreLocalStatus,
    staleTime: 15_000,
    enabled:
      catalogQuery.data !== undefined &&
      catalogQuery.data.sourceMode !== "unconfigured",
  })

  const refreshAll = (): void => {
    void queryClient.invalidateQueries({ queryKey: storeKeys.all })
  }

  const updateConfigMutation = useMutation({
    mutationFn: (input: Parameters<typeof updateStoreConfig>[0]) =>
      updateStoreConfig(input),
    onSuccess: () => {
      toast.success("已保存应用商店配置")
      refreshAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const upsertAppMutation = useMutation({
    mutationFn: upsertStoreApp,
    onSuccess: (app) => {
      toast.success(`已保存 ${app.name}`)
      refreshAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const deleteAppMutation = useMutation({
    mutationFn: deleteStoreApp,
    onSuccess: (res) => {
      toast.success(res.message)
      refreshAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const deleteReleaseMutation = useMutation({
    mutationFn: (input: { appId: string; releaseId: string }) =>
      deleteStoreRelease(input.appId, input.releaseId),
    onSuccess: (res) => {
      toast.success(res.message)
      refreshAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const installMutation = useMutation({
    mutationFn: (input: Parameters<typeof installStoreRelease>[0]) =>
      installStoreRelease(input),
    onSuccess: (res) => {
      toast.success(res.message)
      refreshAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  return {
    catalogQuery,
    localStatusQuery,
    refreshAll,
    updateConfigMutation,
    upsertAppMutation,
    deleteAppMutation,
    deleteReleaseMutation,
    installMutation,
  }
}
