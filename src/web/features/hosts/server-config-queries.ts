import type { UpdateServerConfigBody } from "@shared/api-contract"
import { fetchServerConfig, updateServerConfig } from "@shared/client-api"
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

export const serverConfigKeys = {
  profile: ["server-config", "profile"] as const,
}

export const useServerConfigQuery = (
  enabled = true,
  queryClient?: QueryClient
) =>
  useQuery(
    {
      queryKey: serverConfigKeys.profile,
      queryFn: ({ signal }) => fetchServerConfig({ signal }),
      enabled,
      staleTime: 30_000,
    },
    queryClient
  )

export const useUpdateServerConfig = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateServerConfigBody) => updateServerConfig(body),
    onSuccess: (updated) => {
      queryClient.setQueryData(serverConfigKeys.profile, updated)
      void queryClient.invalidateQueries({ queryKey: ["flclash"] })
      void queryClient.invalidateQueries({ queryKey: ["caddy"] })
      void queryClient.invalidateQueries({ queryKey: ["frp"] })
      void queryClient.invalidateQueries({ queryKey: ["files"] })
      void queryClient.invalidateQueries({ queryKey: ["pi"] })
    },
  })
}
