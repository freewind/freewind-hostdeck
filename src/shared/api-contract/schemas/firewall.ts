import { z } from "zod"

export const FIREWALL_TOGGLE_KEYS = ["enabled", "stealth", "blockAll"] as const
export const FIREWALL_RULE_ACTIONS = ["allow", "deny"] as const
export const FIREWALL_RULE_PROTOCOLS = ["tcp", "udp", "any"] as const

export const FirewallToggleSchema = z.object({
  key: z.enum(FIREWALL_TOGGLE_KEYS),
  label: z.string(),
  description: z.string().nullable(),
  value: z.boolean(),
  canToggle: z.boolean(),
})

export const FirewallRuleSchema = z.object({
  id: z.string(),
  action: z.enum(FIREWALL_RULE_ACTIONS),
  port: z.string().nullable(),
  protocol: z.enum(FIREWALL_RULE_PROTOCOLS).nullable(),
  from: z.string().nullable(),
  description: z.string(),
})

export const FirewallOverviewSchema = z.object({
  platform: z.string(),
  sampledAt: z.number(),
  backend: z.string(),
  available: z.boolean(),
  toggles: z.array(FirewallToggleSchema),
  rules: z.array(FirewallRuleSchema),
  capabilities: z.object({
    addRule: z.boolean(),
    deleteRule: z.boolean(),
    reload: z.boolean(),
  }),
  note: z.string().nullable(),
})

export const ToggleFirewallBodySchema = z.object({
  key: z.enum(FIREWALL_TOGGLE_KEYS),
  value: z.boolean(),
})

export const AddFirewallRuleBodySchema = z.object({
  action: z.enum(FIREWALL_RULE_ACTIONS),
  port: z.string().trim().min(1).max(30),
  protocol: z.enum(FIREWALL_RULE_PROTOCOLS).default("tcp"),
  from: z.string().trim().max(80).optional(),
})

export const DeleteFirewallRuleBodySchema = z.object({
  id: z.string().min(1).max(160),
})

export const FirewallActionResponseSchema = z.object({ message: z.string() })
