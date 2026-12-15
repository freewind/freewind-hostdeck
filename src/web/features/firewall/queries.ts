import {
  addFirewallRule,
  deleteFirewallRule,
  fetchFirewallOverview,
  reloadFirewall,
  toggleFirewall,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const firewallKeys = {
  overview: ["firewall", "overview"] as const,
}

export const useFirewall = () => {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: firewallKeys.overview,
    queryFn: fetchFirewallOverview,
    staleTime: 5_000,
  })
  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: firewallKeys.overview })
  }
  const toggleMutation = useMutation({
    mutationFn: toggleFirewall,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  const addRuleMutation = useMutation({
    mutationFn: addFirewallRule,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  const deleteRuleMutation = useMutation({
    mutationFn: deleteFirewallRule,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  const reloadMutation = useMutation({
    mutationFn: reloadFirewall,
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(describeError(error)),
    onSettled: invalidate,
  })
  return {
    query,
    toggleMutation,
    addRuleMutation,
    deleteRuleMutation,
    reloadMutation,
    refresh: invalidate,
  }
}
