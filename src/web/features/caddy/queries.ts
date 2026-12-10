import type { CaddyValidateInput } from "@shared/api-contract"
import {
  fetchCaddyRules,
  fetchCaddyVersions,
  validateCaddyConfig,
} from "@shared/client-api"
import { useMutation, useQuery } from "@tanstack/react-query"

export const caddyKeys = {
  rules: ["caddy", "rules"] as const,
  versions: ["caddy", "versions"] as const,
}

export const useCaddyRulesQuery = () =>
  useQuery({
    queryKey: caddyKeys.rules,
    queryFn: () => fetchCaddyRules(),
    staleTime: 5000,
  })

export const useCaddyVersionsQuery = () =>
  useQuery({
    queryKey: caddyKeys.versions,
    queryFn: () => fetchCaddyVersions(),
    staleTime: 5000,
  })

export const useValidateCaddyConfig = () =>
  useMutation({
    mutationFn: (input: CaddyValidateInput) => validateCaddyConfig(input),
  })
