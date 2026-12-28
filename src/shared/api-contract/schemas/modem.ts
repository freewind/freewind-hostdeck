import { z } from "@hono/zod-openapi"

export const MODEM_FIREWALL_LEVELS = ["off", "on", "dos"] as const
export type ModemFirewallLevel = (typeof MODEM_FIREWALL_LEVELS)[number]

export const ModemConfigViewSchema = z.object({
  name: z.string(),
  baseUrl: z.string(),
  username: z.string(),
  hasPassword: z.boolean(),
  updatedAt: z.number(),
})

export const UpdateModemConfigBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  baseUrl: z
    .string()
    .trim()
    .url("请输入合法的光猫管理地址，例如 http://192.168.1.1:8080")
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "管理地址仅支持 http:// 或 https://"
    ),
  username: z.string().trim().min(1).max(64),
  /** 留空表示保留已保存密码，不覆盖。 */
  password: z.string().max(128).optional(),
})

export const TestModemConnectionBodySchema = z.object({
  baseUrl: z
    .string()
    .trim()
    .url("请输入合法的光猫管理地址")
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "管理地址仅支持 http:// 或 https://"
    )
    .optional(),
  username: z.string().trim().min(1).max(64).optional(),
  password: z.string().max(128).optional(),
})

export const ModemTestResultSchema = z.object({
  ok: z.boolean(),
  role: z.enum(["telecomadmin", "useradmin", "unknown"]),
  landingPage: z.string().nullable(),
  productName: z.string().nullable(),
  area: z.string().nullable(),
  cfgMode: z.string().nullable(),
  loginTimes: z.number().int(),
  lockLeftSeconds: z.number().int(),
  message: z.string(),
})

export const ModemDeviceInfoSchema = z.object({
  modelName: z.string(),
  serialNumber: z.string(),
  mac: z.string(),
  hardwareVersion: z.string(),
  softwareVersion: z.string(),
  sysVersion: z.string(),
  releaseTime: z.string(),
  accessType: z.string(),
  vendorId: z.string(),
  memTotalMb: z.number().nullable(),
  flashTotalMb: z.number().nullable(),
})

export const ModemOpticInfoSchema = z.object({
  txPowerDbm: z.string().nullable(),
  rxPowerDbm: z.string().nullable(),
  txPowerUw: z.string().nullable(),
  rxPowerUw: z.string().nullable(),
  voltageMv: z.string().nullable(),
  temperatureC: z.string().nullable(),
  biasMa: z.string().nullable(),
  ponMode: z.string().nullable(),
  bytesSent: z.string().nullable(),
  bytesReceived: z.string().nullable(),
  lanOpticStatus: z.string().nullable(),
})

export const ModemWanIpv6Schema = z.object({
  status: z.string(),
  addresses: z.array(z.string()),
  prefixes: z.array(z.string()),
  dns: z.array(z.string()),
  gateway: z.string(),
})

export const ModemWanConnectionSchema = z.object({
  domain: z.string(),
  name: z.string(),
  protocol: z.enum(["IPoE", "PPPoE"]),
  mode: z.string(),
  serviceList: z.string(),
  status: z.string(),
  lastError: z.string(),
  vlanId: z.string(),
  mac: z.string(),
  ipAddress: z.string(),
  subnetMask: z.string(),
  gateway: z.string(),
  dns: z.array(z.string()),
  natEnabled: z.boolean(),
  mtu: z.string(),
  uptimeSeconds: z.number().nullable(),
  pppoeUsername: z.string().nullable(),
  ipv4Enabled: z.boolean(),
  ipv6Enabled: z.boolean(),
  ipv6: ModemWanIpv6Schema.nullable(),
})

export const ModemSecurityStateSchema = z.object({
  ipv4FirewallLevel: z.enum(MODEM_FIREWALL_LEVELS).nullable(),
  ipv4FirewallRaw: z.string().nullable(),
  ipv6FirewallEnabled: z.boolean().nullable(),
  ledMode: z.enum(["on", "off", "delay"]).nullable(),
  tr069Enabled: z.boolean().nullable(),
  tr069Url: z.string().nullable(),
  tr069Interval: z.number().nullable(),
})

export const ModemDmzRuleSchema = z.object({
  domain: z.string(),
  wanName: z.string(),
  enabled: z.boolean(),
  hostIp: z.string(),
})

export const ModemPortMappingSchema = z.object({
  domain: z.string(),
  wanName: z.string(),
  enabled: z.boolean(),
  description: z.string(),
  protocol: z.string(),
  externalPort: z.string(),
  internalClient: z.string(),
  internalPort: z.string(),
})

export const ModemOverviewSchema = z.object({
  sampledAt: z.number(),
  role: z.enum(["telecomadmin", "useradmin", "unknown"]),
  cfgMode: z.string(),
  area: z.string(),
  config: ModemConfigViewSchema,
  device: ModemDeviceInfoSchema,
  optic: ModemOpticInfoSchema,
  wanConnections: z.array(ModemWanConnectionSchema),
  security: ModemSecurityStateSchema,
  dmzRules: z.array(ModemDmzRuleSchema),
  portMappings: z.array(ModemPortMappingSchema),
})

export const SetModemSecurityBodySchema = z.object({
  ipv4FirewallLevel: z.enum(MODEM_FIREWALL_LEVELS).optional(),
  ipv6FirewallEnabled: z.boolean().optional(),
})

export const SetModemLedBodySchema = z.object({
  mode: z.enum(["on", "off"]),
})

export type ModemConfigView = z.infer<typeof ModemConfigViewSchema>
export type UpdateModemConfigBody = z.infer<typeof UpdateModemConfigBodySchema>
export type TestModemConnectionBody = z.infer<
  typeof TestModemConnectionBodySchema
>
export type ModemTestResult = z.infer<typeof ModemTestResultSchema>
export type ModemDeviceInfo = z.infer<typeof ModemDeviceInfoSchema>
export type ModemOpticInfo = z.infer<typeof ModemOpticInfoSchema>
export type ModemWanConnection = z.infer<typeof ModemWanConnectionSchema>
export type ModemSecurityState = z.infer<typeof ModemSecurityStateSchema>
export type ModemDmzRule = z.infer<typeof ModemDmzRuleSchema>
export type ModemPortMapping = z.infer<typeof ModemPortMappingSchema>
export type ModemOverview = z.infer<typeof ModemOverviewSchema>
export type SetModemSecurityBody = z.infer<typeof SetModemSecurityBodySchema>
export type SetModemLedBody = z.infer<typeof SetModemLedBodySchema>
