import { fetchDisksOverview, runDiskAction } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const disksKeys = {
  overview: ["disks", "overview"] as const,
}

export const useDisks = () => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: disksKeys.overview,
    queryFn: fetchDisksOverview,
    staleTime: 5_000,
  })
  const action = useMutation({
    mutationFn: runDiskAction,
    onSuccess: (result) => {
      toast.success(result.message)
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: disksKeys.overview })
    },
  })
  return {
    query,
    action,
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: disksKeys.overview })
    },
  }
}
