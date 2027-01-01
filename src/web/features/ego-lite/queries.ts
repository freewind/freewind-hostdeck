import {
  closeEgoLiteSpace,
  createEgoLiteProfile,
  deleteEgoLiteProfile,
  fetchEgoLiteImportSources,
  fetchEgoLiteStatus,
  importEgoLiteProfile,
  openEgoLiteSpace,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const egoLiteKeys = {
  all: ["ego-lite"] as const,
  status: ["ego-lite", "status"] as const,
  importSources: ["ego-lite", "import-sources"] as const,
}

export const useEgoLiteStatus = () =>
  useQuery({
    queryKey: egoLiteKeys.status,
    queryFn: fetchEgoLiteStatus,
    staleTime: 10_000,
    refetchOnWindowFocus: false,
  })

export const useEgoLiteImportSources = (enabled: boolean) =>
  useQuery({
    queryKey: egoLiteKeys.importSources,
    queryFn: fetchEgoLiteImportSources,
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  })

export const useEgoLiteMutations = () => {
  const qc = useQueryClient()

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: egoLiteKeys.all })
    void qc.invalidateQueries({
      queryKey: ["media-export", "douyin", "browser"],
    })
  }

  const createProfile = useMutation({
    mutationFn: createEgoLiteProfile,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const deleteProfile = useMutation({
    mutationFn: deleteEgoLiteProfile,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const importProfile = useMutation({
    mutationFn: importEgoLiteProfile,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const openSpace = useMutation({
    mutationFn: openEgoLiteSpace,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const closeSpace = useMutation({
    mutationFn: closeEgoLiteSpace,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  return {
    createProfile,
    deleteProfile,
    importProfile,
    openSpace,
    closeSpace,
  }
}
