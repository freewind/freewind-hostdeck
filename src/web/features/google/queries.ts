import type {
  GoogleChromeInspectBody,
  GoogleChromeSecretBody,
  GoogleCredentialSecretBody,
  GoogleCredentialTargetBody,
  GoogleLiveItemKey,
  GoogleLiveItemResponse,
} from "@shared/api-contract"
import {
  fetchGoogleChromeSecret,
  fetchGoogleCredentialSecret,
  fetchGoogleCredentials,
  fetchGoogleLiveItem,
  inspectGoogleChromeProfile,
  inspectGoogleCredential,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const googleKeys = {
  all: ["google"] as const,
  credentials: () => [...googleKeys.all, "credentials"] as const,
  liveItem: (email: string, item: GoogleLiveItemKey) =>
    [...googleKeys.all, "live", email.trim().toLowerCase(), item] as const,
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

/** 按需单独刷新指定账号的某一项在线数据，并按邮箱 + 项 key 独立缓存。 */
export const useFetchGoogleLiveItem = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { email: string; item: GoogleLiveItemKey }) =>
      fetchGoogleLiveItem(input),
    onSuccess: (result) => {
      queryClient.setQueryData(
        googleKeys.liveItem(result.email, result.item),
        result
      )
    },
  })
}

export const useCachedGoogleLiveItems = (
  email: string,
  items: readonly GoogleLiveItemKey[]
): Partial<Record<GoogleLiveItemKey, GoogleLiveItemResponse>> => {
  const queryClient = useQueryClient()
  const normalized = email.trim().toLowerCase()
  const map: Partial<Record<GoogleLiveItemKey, GoogleLiveItemResponse>> = {}
  if (!normalized) return map
  for (const item of items) {
    const cached = queryClient.getQueryData<GoogleLiveItemResponse>(
      googleKeys.liveItem(normalized, item)
    )
    if (cached) map[item] = cached
  }
  return map
}
