import type {
  CreateHostBody,
  HostsOverviewResponse,
  TestHostBody,
  UpdateHostBody,
  UpdateLocalHostBody,
} from "@shared/api-contract"
import {
  createRemoteHost,
  deleteRemoteHost,
  discoverLanHosts,
  fetchHosts,
  fetchHostsStatus,
  testRemoteHostConnection,
  updateLocalHostSettings,
  updateRemoteHost,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { removeHostQueryClient } from "./host-query-client"

export const hostsKeys = {
  overview: ["hosts", "overview"] as const,
  status: ["hosts", "status"] as const,
}

export const useHostsQuery = (enabled = true) =>
  useQuery({
    queryKey: hostsKeys.overview,
    queryFn: ({ signal }) => fetchHosts({ signal }),
    enabled,
    refetchInterval: enabled ? 30_000 : false,
  })

export const useHostsStatusQuery = (enabled = true) =>
  useQuery({
    queryKey: hostsKeys.status,
    queryFn: ({ signal }) => fetchHostsStatus({ signal }),
    enabled,
    staleTime: 15_000,
    refetchInterval: enabled ? 30_000 : false,
    retry: false,
  })

export const useUpdateLocalHostSettings = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateLocalHostBody) => updateLocalHostSettings(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: hostsKeys.overview })
      void queryClient.invalidateQueries({ queryKey: ["global", "overview"] })
    },
  })
}

export const useDiscoverLanHosts = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => discoverLanHosts(),
    onSuccess: (result) => {
      queryClient.setQueryData<HostsOverviewResponse>(
        hostsKeys.overview,
        (prev) =>
          prev
            ? {
                ...prev,
                discovered: result.discovered,
                scannedSubnets: result.scannedSubnets,
                lastScannedAt: result.scannedAt,
              }
            : prev
      )
    },
  })
}

export const useCreateRemoteHost = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateHostBody) => createRemoteHost(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: hostsKeys.overview })
      void queryClient.invalidateQueries({ queryKey: hostsKeys.status })
      void queryClient.invalidateQueries({ queryKey: ["global", "overview"] })
    },
  })
}

export const useUpdateRemoteHost = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ hostId, body }: { hostId: string; body: UpdateHostBody }) =>
      updateRemoteHost(hostId, body),
    onSuccess: (_, variables) => {
      removeHostQueryClient(variables.hostId)
      void queryClient.invalidateQueries({ queryKey: hostsKeys.overview })
      void queryClient.invalidateQueries({ queryKey: hostsKeys.status })
      void queryClient.invalidateQueries({ queryKey: ["global", "overview"] })
    },
  })
}

export const useDeleteRemoteHost = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (hostId: string) => deleteRemoteHost(hostId),
    onSuccess: (_, hostId) => {
      removeHostQueryClient(hostId)
      void queryClient.invalidateQueries({ queryKey: hostsKeys.overview })
      void queryClient.invalidateQueries({ queryKey: hostsKeys.status })
      void queryClient.invalidateQueries({ queryKey: ["global", "overview"] })
    },
  })
}

export const useTestRemoteHost = () =>
  useMutation({
    mutationFn: (body: TestHostBody) => testRemoteHostConnection(body),
  })
