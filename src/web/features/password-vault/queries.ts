import type { PasswordVaultMeta } from "@shared/api-contract"
import { fetchPasswordVaultMeta, uploadPasswordVault } from "@shared/client-api"
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

export const passwordVaultKeys = {
  all: ["password-vault"] as const,
  meta: (hostId?: string) =>
    hostId
      ? (["password-vault", "meta", hostId] as const)
      : (["password-vault", "meta"] as const),
}

export const usePasswordVaultMeta = () =>
  useQuery({
    queryKey: passwordVaultKeys.meta(),
    queryFn: ({ signal }) => fetchPasswordVaultMeta({ signal }),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    refetchInterval: false,
    retry: false,
  })

export const useHostVaultMetas = (hostIds: readonly string[]) =>
  useQueries({
    queries: hostIds.map((hostId) => ({
      queryKey: passwordVaultKeys.meta(hostId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchPasswordVaultMeta({ hostId, signal }),
      staleTime: Number.POSITIVE_INFINITY,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      refetchInterval: false,
      retry: false,
    })),
  })

export const useUploadPasswordVault = (activeHostId: string) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (vars: { content: string; ifMatch: string | null }) =>
      uploadPasswordVault(vars.content, vars.ifMatch),
    onSuccess: (result) => {
      const nextMeta: PasswordVaultMeta = {
        exists: true,
        fileName: result.fileName,
        etag: result.etag,
        size: result.size,
        updatedAt: result.updatedAt,
      }
      queryClient.setQueryData<PasswordVaultMeta>(
        passwordVaultKeys.meta(),
        nextMeta
      )
      queryClient.setQueryData<PasswordVaultMeta>(
        passwordVaultKeys.meta(activeHostId),
        nextMeta
      )
    },
  })
}
