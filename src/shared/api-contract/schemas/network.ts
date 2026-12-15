import { z } from "zod"

export const NetworkAddressSchema = z.object({
  family: z.enum(["ipv4", "ipv6"]),
  address: z.string(),
  prefixLength: z.number(),
})

export const NetworkInterfaceSchema = z.object({
  name: z.string(),
  mac: z.string().nullable(),
  state: z.string().nullable(),
  mtu: z.number().nullable(),
  addresses: z.array(NetworkAddressSchema),
  isLoopback: z.boolean(),
})

export const NetworkRouteSchema = z.object({
  destination: z.string(),
  gateway: z.string().nullable(),
  interfaceName: z.string().nullable(),
  metric: z.number().nullable(),
})

export const NetworkServiceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string().nullable(),
  device: z.string().nullable(),
  active: z.boolean().nullable(),
  ipv4Mode: z.enum(["dhcp", "manual", "unknown"]),
  addresses: z.array(z.string()),
  subnetMasks: z.array(z.string()),
  routers: z.array(z.string()),
  dnsServers: z.array(z.string()),
})

export const NetworkOverviewSchema = z.object({
  platform: z.string(),
  hostname: z.string(),
  sampledAt: z.number(),
  interfaces: z.array(NetworkInterfaceSchema),
  routes: z.array(NetworkRouteSchema),
  dnsServers: z.array(z.string()),
  dnsSearch: z.array(z.string()),
  services: z.array(NetworkServiceSchema),
  capabilities: z.object({
    backend: z.string(),
    configureDns: z.boolean(),
    configureIpv4: z.boolean(),
  }),
  note: z.string().nullable(),
})

const dnsServerSchema = z.string().trim().min(1).max(120)

export const SetNetworkDnsBodySchema = z.object({
  service: z.string().trim().min(1).max(200),
  servers: z.array(dnsServerSchema).max(16),
})

export const SetNetworkIpv4BodySchema = z.object({
  service: z.string().trim().min(1).max(200),
  mode: z.enum(["dhcp", "manual"]),
  ip: z.string().trim().optional(),
  subnetMask: z.string().trim().optional(),
  router: z.string().trim().optional(),
})

export const NetworkActionResponseSchema = z.object({ message: z.string() })
