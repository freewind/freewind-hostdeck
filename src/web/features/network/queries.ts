import {
  fetchNetworkOverview,
  setNetworkDns,
  setNetworkIpv4,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const networkKeys = {
  overview: ["network", "overview"] as const,
}

export const useNetwork = () => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: networkKeys.overview,
    queryFn: fetchNetworkOverview,
    staleTime: 5_000,
  })
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: networkKeys.overview })
  }
  const dnsMutation = useMutation({
    mutationFn: setNetworkDns,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  const ipv4Mutation = useMutation({
    mutationFn: setNetworkIpv4,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  return {
    query,
    dnsMutation,
    ipv4Mutation,
    refresh: invalidate,
  }
}
