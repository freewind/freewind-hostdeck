import { fetchSoftwareRepo, getActiveHostId } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"

export const softwareRepoKeys = {
  all: ["software-repo"] as const,
  overview: (hostId: string) => ["software-repo", "overview", hostId] as const,
}

export const useSoftwareRepoQuery = () => {
  const hostId = getActiveHostId()
  return useQuery({
    queryKey: softwareRepoKeys.overview(hostId),
    queryFn: ({ signal }) => fetchSoftwareRepo({ signal }),
    staleTime: 30_000,
  })
}
