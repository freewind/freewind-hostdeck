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
  live: (email: string) =>
    [...googleKeys.all, "live", email.trim().toLowerCase()] as const,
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

/** 按账号按需触发一次在线拉取，不自动发起请求；结果按邮箱缓存以便切换账号与 Tab 保留。 */
export const useGoogleLiveSnapshot = (email: string) => {
  const queryClient = useQueryClient()
  const normalized = email.trim().toLowerCase()
  const cached = useQuery<GoogleLiveSnapshotResponse>({
    queryKey: googleKeys.live(normalized),
    queryFn: () => {
      throw new Error("请点击刷新按钮按需获取在线数据")
    },
    enabled: false,
    staleTime: Number.POSITIVE_INFINITY,
  })
  const mutation = useMutation({
    mutationFn: (targetEmail: string) =>
      fetchGoogleLiveSnapshot({ email: targetEmail }),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(googleKeys.live(snapshot.email), snapshot)
    },
  })
  return {
    data: normalized ? cached.data : undefined,
    isPending: mutation.isPending,
    isError:
      mutation.isError &&
      mutation.variables?.trim().toLowerCase() === normalized,
    error: mutation.error,
    refresh: () => mutation.mutateAsync(email),
  }
}
