import { QueryClient } from "@tanstack/react-query"

export const createScopedQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        staleTime: 1000,
      },
      mutations: {
        retry: false,
        networkMode: "always",
      },
    },
  })

const hostClients = new Map<string, QueryClient>()

export const getHostQueryClient = (
  hostId: string,
  localClient: QueryClient
): QueryClient => {
  if (hostId === "local") return localClient
  let client = hostClients.get(hostId)
  if (!client) {
    client = createScopedQueryClient()
    hostClients.set(hostId, client)
  }
  return client
}

export const removeHostQueryClient = (hostId: string): void => {
  const client = hostClients.get(hostId)
  if (!client) return
  client.clear()
  hostClients.delete(hostId)
}

export const clearHostQueryData = (
  hostId: string,
  localClient: QueryClient
): void => {
  if (hostId === "local") {
    void localClient.cancelQueries({
      predicate: (query) => query.queryKey[0] !== "hosts",
    })
    localClient.removeQueries({
      predicate: (query) => query.queryKey[0] !== "hosts",
    })
    return
  }
  removeHostQueryClient(hostId)
}

export const clearAllHostQueryClients = (): void => {
  for (const client of hostClients.values()) {
    client.clear()
  }
  hostClients.clear()
}
