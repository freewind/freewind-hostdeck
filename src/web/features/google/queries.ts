import type {
  GoogleChromeInspectBody,
  GoogleChromeSecretBody,
  GoogleCredentialSecretBody,
  GoogleCredentialTargetBody,
  GoogleLiveSnapshotResponse,
} from "@shared/api-contract"
import {
  fetchGoogleChromeSecret,
  fetchGoogleCredentialSecret,
  fetchGoogleCredentials,
  fetchGoogleLiveSnapshot,
  inspectGoogleChromeProfile,
  inspectGoogleCredential,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const googleKeys = {
  all: ["google"] as const,
  credentials: () => [...googleKeys.all, "credentials"] as const,
  live: () => [...googleKeys.all, "live"] as const,
}

export const useGoogleCredentials = () =>
  useQuery({
    queryKey: googleKeys.credentials(),
    queryFn: fetchGoogleCredentials,
  })

export const useReadGoogleCredentialSecret = () =>
  useMutation({
    mutationFn: (body: GoogleCredentialSecretBody) =>
      fetchGoogleCredentialSecret(body),
  })

export const useInspectGoogleCredential = () =>
  useMutation({
    mutationFn: (body: GoogleCredentialTargetBody) =>
      inspectGoogleCredential(body),
  })

export const useReadGoogleChromeSecret = () =>
  useMutation({
    mutationFn: (body: GoogleChromeSecretBody) => fetchGoogleChromeSecret(body),
  })

export const useInspectGoogleChromeProfile = () =>
  useMutation({
    mutationFn: (body: GoogleChromeInspectBody) =>
      inspectGoogleChromeProfile(body),
  })

/** 按需触发一次在线全量拉取，不自动发起请求；结果写入 query cache 以便切换 Tab 保留。 */
export const useGoogleLiveSnapshot = () => {
  const queryClient = useQueryClient()
  const cached = useQuery<GoogleLiveSnapshotResponse>({
    queryKey: googleKeys.live(),
    queryFn: () => {
      throw new Error("请点击刷新按钮按需获取在线数据")
    },
    enabled: false,
    staleTime: Number.POSITIVE_INFINITY,
  })
  const mutation = useMutation({
    mutationFn: fetchGoogleLiveSnapshot,
    onSuccess: (snapshot) => {
      queryClient.setQueryData(googleKeys.live(), snapshot)
    },
  })
  return {
    data: cached.data,
    isPending: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error,
    refresh: () => mutation.mutateAsync(),
  }
}
