import type {
  AddFirewallRuleBody,
  DeleteFirewallRuleBody,
  FirewallActionResponse,
  FirewallOverview,
  ToggleFirewallBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const firewallApi = createDomainClient<"firewall">()

export const fetchFirewallOverview = async (): Promise<FirewallOverview> =>
  unwrapResponse<FirewallOverview>(
    await firewallApi.api.firewall.overview.$get()
  )

export const toggleFirewall = async (
  input: ToggleFirewallBody
): Promise<FirewallActionResponse> =>
  unwrapResponse<FirewallActionResponse>(
    await firewallApi.api.firewall.toggle.$post({ json: input })
  )

export const addFirewallRule = async (
  input: AddFirewallRuleBody
): Promise<FirewallActionResponse> =>
  unwrapResponse<FirewallActionResponse>(
    await firewallApi.api.firewall.rule.$post({ json: input })
  )

export const deleteFirewallRule = async (
  input: DeleteFirewallRuleBody
): Promise<FirewallActionResponse> =>
  unwrapResponse<FirewallActionResponse>(
    await firewallApi.api.firewall.rules.delete.$post({ json: input })
  )

export const reloadFirewall = async (): Promise<FirewallActionResponse> =>
  unwrapResponse<FirewallActionResponse>(
    await firewallApi.api.firewall.reload.$post()
  )
