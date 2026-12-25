import { fetchHackintoshOverview } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"

export const hackintoshKeys = {
  all: ["hackintosh"] as const,
  overview: ["hackintosh", "overview"] as const,
}

export const useHackintoshOverview = () =>
  useQuery({
    queryKey: hackintoshKeys.overview,
    queryFn: fetchHackintoshOverview,
    staleTime: 60_000,
  })
