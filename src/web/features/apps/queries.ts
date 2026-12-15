import { fetchAppsOverview, revealApp, uninstallApp } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const appsKeys = {
  overview: ["apps", "overview"] as const,
}

export const useApps = () => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: appsKeys.overview,
    queryFn: fetchAppsOverview,
    staleTime: 15_000,
  })
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: appsKeys.overview })
  }
  const uninstallMutation = useMutation({
    mutationFn: uninstallApp,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  const revealMutation = useMutation({
    mutationFn: revealApp,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
  })
  return {
    query,
    uninstallMutation,
    revealMutation,
    refresh: invalidate,
  }
}
