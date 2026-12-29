import type {
  ServerConfigResponse,
  UpdateServerConfigBody,
} from "@shared/api-contract"
import { fetchServerConfig, updateServerConfig } from "@shared/client-api"
import {
  notifyManager,
  type QueryClient,
  QueryObserver,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { useCallback, useState, useSyncExternalStore } from "react"

export const serverConfigKeys = {
  profile: ["server-config", "profile"] as const,
}

export const useServerConfigQuery = (
  enabled = true,
  queryClient?: QueryClient
) => {
  const client = useQueryClient(queryClient)
  const defaultedOptions = client.defaultQueryOptions<ServerConfigResponse>({
    queryKey: serverConfigKeys.profile,
    queryFn: ({ signal }) => fetchServerConfig({ signal }),
    enabled,
    staleTime: 30_000,
  })
  // TanStack Query 的 useQuery 只在首次挂载时绑定 queryClient，切换主机传入新 client 时必须重建 observer。
  const [binding, setBinding] = useState(() => ({
    client,
    enabled,
    observer: new QueryObserver<ServerConfigResponse>(client, defaultedOptions),
  }))
  let observer = binding.observer
  if (binding.client !== client || binding.enabled !== enabled) {
    observer = new QueryObserver<ServerConfigResponse>(client, defaultedOptions)
    setBinding({ client, enabled, observer })
  }
  const result = observer.getOptimisticResult(defaultedOptions)

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const unsubscribe = observer.subscribe(
        notifyManager.batchCalls(onStoreChange)
      )
      observer.updateResult()
      return unsubscribe
    },
    [observer]
  )

  useSyncExternalStore(
    subscribe,
    () => observer.getCurrentResult(),
    () => observer.getCurrentResult()
  )

  return !defaultedOptions.notifyOnChangeProps
    ? observer.trackResult(result)
    : result
}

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
