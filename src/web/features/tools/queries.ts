import { fetchToolsOverview, installTool } from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const toolsKeys = {
  all: ["tools"] as const,
  overview: ["tools", "overview"] as const,
}

export const useToolsOverview = () => {
  const queryClient = useQueryClient()

  const overviewQuery = useQuery({
    queryKey: toolsKeys.overview,
    queryFn: () => fetchToolsOverview(),
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = async () => {
    const data = await fetchToolsOverview({ refresh: true })
    queryClient.setQueryData(toolsKeys.overview, data)
  }

  const installMutation = useMutation({
    mutationFn: (id: string) => installTool({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: toolsKeys.overview })
    },
  })

  return {
    overviewQuery,
    refresh,
    installMutation,
  }
}
