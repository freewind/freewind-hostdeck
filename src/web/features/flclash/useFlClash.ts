import {
  useFlClashConnectionsQuery,
  useFlClashProvidersQuery,
  useFlClashProxiesQuery,
  useFlClashRoutingQuery,
  useFlClashStatusQuery,
} from "./queries"

export const useFlClash = () => {
  const statusQuery = useFlClashStatusQuery()
  const proxiesQuery = useFlClashProxiesQuery()
  const connectionsQuery = useFlClashConnectionsQuery()
  const providersQuery = useFlClashProvidersQuery()
  const routingQuery = useFlClashRoutingQuery()

  const refresh = () => {
    void Promise.all([
      statusQuery.refetch(),
      proxiesQuery.refetch(),
      connectionsQuery.refetch(),
      providersQuery.refetch(),
      routingQuery.refetch(),
    ])
  }

  return {
    status: statusQuery.data,
    proxies: proxiesQuery.data,
    connections: connectionsQuery.data,
    providers: providersQuery.data,
    routing: routingQuery.data,
    statusQueryIsError: statusQuery.isError,
    proxiesQueryIsError: proxiesQuery.isError,
    providersQueryIsError: providersQuery.isError,
    isLoading:
      statusQuery.isLoading &&
      proxiesQuery.isLoading &&
      connectionsQuery.isLoading,
    isFetching:
      statusQuery.isFetching ||
      proxiesQuery.isFetching ||
      connectionsQuery.isFetching,
    updatedAt: statusQuery.dataUpdatedAt,
    refresh,
  }
}
