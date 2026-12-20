import type {
  FlClashMode,
  ImportFlClashRuleSetBody,
  TestFlClashProxyDelayBody,
  UpdateFlClashLanSubscriptionBody,
  UpdateFlClashProvidersBody,
  UpsertFlClashProfileBody,
  UpsertFlClashProxyGroupBody,
  UpsertFlClashRuleSetBody,
  UpsertFlClashSubscriptionBody,
} from "@shared/api-contract"
import {
  applyFlClashProfile,
  closeAllFlClashConnections,
  closeFlClashConnection,
  deleteFlClashProfile,
  deleteFlClashProxyGroup,
  deleteFlClashRuleSet,
  deleteFlClashSubscription,
  fetchFlClashAsn,
  fetchFlClashBuilder,
  fetchFlClashConnections,
  fetchFlClashGeoip,
  fetchFlClashGeoipDb,
  fetchFlClashGeosite,
  fetchFlClashLanSubscription,
  fetchFlClashProviderFile,
  fetchFlClashProviders,
  fetchFlClashProxies,
  fetchFlClashRouting,
  fetchFlClashRuleSets,
  fetchFlClashRuntimeConfig,
  fetchFlClashStatus,
  importFlClashBuilderRuntime,
  importFlClashRuleSet,
  previewFlClashProfile,
  restartFlClash,
  selectFlClashProxy,
  setFlClashMode,
  testFlClashProxyDelay,
  unpinFlClashProxy,
  updateFlClashLanSubscription,
  updateFlClashProviders,
  upsertFlClashProfile,
  upsertFlClashProxyGroup,
  upsertFlClashRuleSet,
  upsertFlClashSubscription,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { afterSettledRefetch } from "@web/lib/refetch-interval"

export const flclashKeys = {
  all: ["flclash"] as const,
  status: () => [...flclashKeys.all, "status"] as const,
  proxies: () => [...flclashKeys.all, "proxies"] as const,
  connections: () => [...flclashKeys.all, "connections"] as const,
  providers: () => [...flclashKeys.all, "providers"] as const,
  providerFile: (id: string) =>
    [...flclashKeys.all, "provider-file", id] as const,
  routing: () => [...flclashKeys.all, "routing"] as const,
  runtimeConfig: () => [...flclashKeys.all, "runtime-config"] as const,
  ruleSets: () => [...flclashKeys.all, "rule-sets"] as const,
  geosite: () => [...flclashKeys.all, "geosite"] as const,
  geoip: () => [...flclashKeys.all, "geoip"] as const,
  geoipDb: () => [...flclashKeys.all, "geoip-db"] as const,
  asn: () => [...flclashKeys.all, "asn"] as const,
  lanSubscription: () => [...flclashKeys.all, "lan-subscription"] as const,
  builder: () => [...flclashKeys.all, "builder"] as const,
}

export const useFlClashStatusQuery = () =>
  useQuery({
    queryKey: flclashKeys.status(),
    queryFn: ({ signal }) => fetchFlClashStatus({ signal }),
    refetchInterval: afterSettledRefetch(5000),
    retry: 1,
  })

export const useFlClashProxiesQuery = () =>
  useQuery({
    queryKey: flclashKeys.proxies(),
    queryFn: ({ signal }) => fetchFlClashProxies({ signal }),
    refetchInterval: afterSettledRefetch(10_000),
    retry: 1,
  })

export const useFlClashConnectionsQuery = () =>
  useQuery({
    queryKey: flclashKeys.connections(),
    queryFn: ({ signal }) => fetchFlClashConnections({ signal }),
    refetchInterval: afterSettledRefetch(5000),
    retry: 1,
  })

export const useFlClashProvidersQuery = () =>
  useQuery({
    queryKey: flclashKeys.providers(),
    queryFn: ({ signal }) => fetchFlClashProviders({ signal }),
    staleTime: 30_000,
    retry: 1,
  })

export const useFlClashProviderFileQuery = (id: string | null) =>
  useQuery({
    queryKey: flclashKeys.providerFile(id ?? ""),
    queryFn: ({ signal }) => fetchFlClashProviderFile(id ?? "", { signal }),
    enabled: id !== null && id !== "",
    staleTime: 30_000,
    retry: false,
  })

export const useFlClashRoutingQuery = () =>
  useQuery({
    queryKey: flclashKeys.routing(),
    queryFn: ({ signal }) => fetchFlClashRouting({ signal }),
    staleTime: 15_000,
    retry: 1,
  })

export const useFlClashRuntimeConfigQuery = () =>
  useQuery({
    queryKey: flclashKeys.runtimeConfig(),
    queryFn: ({ signal }) => fetchFlClashRuntimeConfig({ signal }),
    staleTime: 15_000,
    retry: false,
  })

export const useFlClashRuleSetsQuery = () =>
  useQuery({
    queryKey: flclashKeys.ruleSets(),
    queryFn: ({ signal }) => fetchFlClashRuleSets({ signal }),
    staleTime: 15_000,
    retry: 1,
  })

export const useFlClashGeositeQuery = () =>
  useQuery({
    queryKey: flclashKeys.geosite(),
    queryFn: ({ signal }) => fetchFlClashGeosite({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  })

export const useFlClashGeoipQuery = () =>
  useQuery({
    queryKey: flclashKeys.geoip(),
    queryFn: ({ signal }) => fetchFlClashGeoip({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  })

export const useFlClashGeoipDbQuery = () =>
  useQuery({
    queryKey: flclashKeys.geoipDb(),
    queryFn: ({ signal }) => fetchFlClashGeoipDb({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  })

export const useFlClashAsnQuery = () =>
  useQuery({
    queryKey: flclashKeys.asn(),
    queryFn: ({ signal }) => fetchFlClashAsn({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  })

export const useFlClashLanSubscriptionQuery = () =>
  useQuery({
    queryKey: flclashKeys.lanSubscription(),
    queryFn: ({ signal }) => fetchFlClashLanSubscription({ signal }),
    staleTime: 15_000,
    retry: 1,
  })

/* ---------- 热操作与规则集写入（禁止盲重试） ---------- */

export const useSetFlClashMode = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (mode: FlClashMode) => setFlClashMode(mode),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.status() })
    },
  })
}

export const useSelectFlClashProxy = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { group: string; member: string }) =>
      selectFlClashProxy(input.group, input.member),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.proxies() })
    },
  })
}

export const useUnpinFlClashProxy = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (group: string) => unpinFlClashProxy(group),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.proxies() })
    },
  })
}

export const useTestFlClashProxyDelay = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: TestFlClashProxyDelayBody) =>
      testFlClashProxyDelay(input),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.proxies() })
    },
  })
}

export const useCloseFlClashConnection = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => closeFlClashConnection(id),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: flclashKeys.connections(),
      })
    },
  })
}

export const useCloseAllFlClashConnections = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => closeAllFlClashConnections(),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: flclashKeys.connections(),
      })
    },
  })
}

export const useUpsertFlClashRuleSet = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { slug: string; body: UpsertFlClashRuleSetBody }) =>
      upsertFlClashRuleSet(input.slug, input.body),
    retry: false,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.ruleSets() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.builder() }),
      ])
    },
  })
}

export const useDeleteFlClashRuleSet = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (slug: string) => deleteFlClashRuleSet(slug),
    retry: false,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.ruleSets() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.builder() }),
      ])
    },
  })
}

export const useImportFlClashRuleSet = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ImportFlClashRuleSetBody) => importFlClashRuleSet(body),
    retry: false,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.ruleSets() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.builder() }),
      ])
    },
  })
}

export const useUpdateFlClashLanSubscription = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateFlClashLanSubscriptionBody) =>
      updateFlClashLanSubscription(body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: flclashKeys.lanSubscription(),
      })
    },
  })
}

export const useUpdateFlClashProviders = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateFlClashProvidersBody) =>
      updateFlClashProviders(body),
    retry: false,
    onSettled: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.providers() }),
        queryClient.invalidateQueries({
          queryKey: [...flclashKeys.all, "provider-file"],
        }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.proxies() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.routing() }),
      ])
    },
  })
}

export const useFlClashBuilderQuery = () =>
  useQuery({
    queryKey: flclashKeys.builder(),
    queryFn: ({ signal }) => fetchFlClashBuilder({ signal }),
    staleTime: 15_000,
    retry: 1,
  })

export const useImportFlClashBuilderRuntime = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => importFlClashBuilderRuntime(),
    retry: false,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.builder() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.ruleSets() }),
      ])
    },
  })
}

export const useUpsertFlClashSubscription = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertFlClashSubscriptionBody) =>
      upsertFlClashSubscription(body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.builder() })
    },
  })
}

export const useDeleteFlClashSubscription = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteFlClashSubscription(id),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.builder() })
    },
  })
}

export const useUpsertFlClashProxyGroup = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertFlClashProxyGroupBody) =>
      upsertFlClashProxyGroup(body),
    retry: false,
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: flclashKeys.builder() }),
        queryClient.invalidateQueries({ queryKey: flclashKeys.ruleSets() }),
      ])
    },
  })
}

export const useDeleteFlClashProxyGroup = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => deleteFlClashProxyGroup(name),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.builder() })
    },
  })
}

export const useUpsertFlClashProfile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; body: UpsertFlClashProfileBody }) =>
      upsertFlClashProfile(input.id, input.body),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.builder() })
    },
  })
}

export const useDeleteFlClashProfile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteFlClashProfile(id),
    retry: false,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.builder() })
    },
  })
}

export const usePreviewFlClashProfile = () =>
  useMutation({
    mutationFn: (id: string) => previewFlClashProfile(id),
    retry: false,
  })

export const useRestartFlClash = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => restartFlClash(),
    retry: false,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.all })
    },
  })
}

export const useApplyFlClashProfile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => applyFlClashProfile(id),
    retry: false,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: flclashKeys.all })
    },
  })
}
