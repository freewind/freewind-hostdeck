import type {
  GoogleChromeInspectBody,
  GoogleChromeSecretBody,
  GoogleCredentialSecretBody,
  GoogleCredentialTargetBody,
} from "@shared/api-contract"
import {
  fetchGoogleChromeSecret,
  fetchGoogleCredentialSecret,
  fetchGoogleCredentials,
  inspectGoogleChromeProfile,
  inspectGoogleCredential,
} from "@shared/client-api"
import { useMutation, useQuery } from "@tanstack/react-query"

export const googleKeys = {
  all: ["google"] as const,
  credentials: () => [...googleKeys.all, "credentials"] as const,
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
