import type {
  DeleteCertificateInput,
  GenerateCertificateInput,
  ImportCertificateInput,
  UpdateCertificateTrustInput,
  VerifyCertificateInput,
} from "@shared/api-contract"
import {
  deleteCertificate,
  fetchCertificates,
  generateCertificate,
  importCertificate,
  updateCertificateTrust,
  verifyCertificate,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const certificatesKeys = {
  all: ["certificates"] as const,
  list: (includeSystemRoots: boolean) =>
    ["certificates", "list", includeSystemRoots] as const,
}

export const useCertificatesQuery = (includeSystemRoots: boolean) =>
  useQuery({
    queryKey: certificatesKeys.list(includeSystemRoots),
    queryFn: () => fetchCertificates(includeSystemRoots),
    staleTime: 10_000,
  })

export const useVerifyCertificate = () =>
  useMutation({
    mutationFn: (input: VerifyCertificateInput) => verifyCertificate(input),
  })

export const useImportCertificate = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ImportCertificateInput) => importCertificate(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: certificatesKeys.all })
    },
  })
}

export const useGenerateCertificate = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: GenerateCertificateInput) => generateCertificate(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: certificatesKeys.all })
    },
  })
}

export const useUpdateCertificateTrust = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateCertificateTrustInput) =>
      updateCertificateTrust(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: certificatesKeys.all })
    },
  })
}

export const useDeleteCertificate = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: DeleteCertificateInput) => deleteCertificate(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: certificatesKeys.all })
    },
  })
}
