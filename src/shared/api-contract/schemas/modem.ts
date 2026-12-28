import { z } from "@hono/zod-openapi"

export const MODEM_FIREWALL_LEVELS = ["off", "on", "dos"] as const
export type ModemFirewallLevel = (typeof MODEM_FIREWALL_LEVELS)[number]

const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const MAC_REGEX = /^[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5}$/
const DHCP_STATIC_DOMAIN_REGEX =
  /^InternetGatewayDevice\.LANDevice\.1\.LANHostConfigManagement\.DHCPStaticAddress\.\d+$/

export const ModemConfigViewSchema = z.object({
  name: z.string(),
  baseUrl: z.string(),
  username: z.string(),
  hasPassword: z.boolean(),
  pppoeUsername: z.string(),
  pppoePassword: z.string(),
  pppoeNote: z.string(),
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
  pppoeUsername: z.string().trim().max(64).optional(),
  pppoePassword: z.string().max(128).optional(),
  pppoeNote: z.string().trim().max(300).optional(),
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
  cpuCores: z.number().int().nullable(),
  cpuFreqMhz: z.number().int().nullable(),
})

export const ModemTemperatureSensorSchema = z.object({
  currentC: z.number().nullable(),
  warnThresholdC: z.number().nullable(),
  alarmThresholdC: z.number().nullable(),
})

export const ModemTemperaturesSchema = z.object({
  soc: ModemTemperatureSensorSchema,
  wifi2g: ModemTemperatureSensorSchema,
  wifi5g: ModemTemperatureSensorSchema,
  optic: ModemTemperatureSensorSchema,
  alarmLog: z.string(),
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
  oltBudgetClass: z.string().nullable(),
  bytesSent: z.string().nullable(),
  bytesReceived: z.string().nullable(),
  packetsSent: z.string().nullable(),
  packetsReceived: z.string().nullable(),
  receivedErrNum: z.string().nullable(),
  receivedErrRate: z.string().nullable(),
  lanOpticStatus: z.string().nullable(),
})

export const ModemFttrDeviceSchema = z.object({
  modelName: z.string(),
  serialNumber: z.string(),
  mac: z.string(),
  hardwareVersion: z.string(),
  softwareVersion: z.string(),
  uptime: z.string(),
  online: z.boolean(),
  bands: z.string(),
  uplinkType: z.string(),
  rxPowerDbm: z.string().nullable(),
  authResult: z.string().nullable(),
})

export const ModemFttrInfoSchema = z.object({
  status: z.string().nullable(),
  mainTxDbm: z.string().nullable(),
  mainTempC: z.string().nullable(),
  mainVoltageMv: z.string().nullable(),
  mainBiasMa: z.string().nullable(),
  devices: z.array(ModemFttrDeviceSchema),
})

export const ModemLanPortSchema = z.object({
  port: z.number().int(),
  linked: z.boolean(),
  speed: z.string(),
  mode: z.string(),
  txBytes: z.string(),
  rxBytes: z.string(),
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

export const ModemDhcpStaticBindingSchema = z.object({
  domain: z.string(),
  enabled: z.boolean(),
  ipAddress: z.string(),
  macAddress: z.string(),
  isRandomMac: z.boolean(),
  hostName: z.string().nullable(),
  brand: z.string().nullable(),
  online: z.boolean().nullable(),
})

export const ModemDhcpStaticStateSchema = z.object({
  maxCount: z.number().int(),
  bindings: z.array(ModemDhcpStaticBindingSchema),
})

export const ModemLanDeviceSchema = z.object({
  ipAddress: z.string(),
  macAddress: z.string(),
  online: z.boolean(),
  ipType: z.string(),
  port: z.string(),
  hostName: z.string(),
  brand: z.string(),
  isRandomMac: z.boolean(),
  lastChanged: z.string(),
})

export const ModemOverviewSchema = z.object({
  sampledAt: z.number(),
  role: z.enum(["telecomadmin", "useradmin", "unknown"]),
  cfgMode: z.string(),
  area: z.string(),
  config: ModemConfigViewSchema,
  device: ModemDeviceInfoSchema,
  temperatures: ModemTemperaturesSchema,
  optic: ModemOpticInfoSchema,
  fttr: ModemFttrInfoSchema,
  lanPorts: z.array(ModemLanPortSchema),
  wanConnections: z.array(ModemWanConnectionSchema),
  security: ModemSecurityStateSchema,
  dmzRules: z.array(ModemDmzRuleSchema),
  portMappings: z.array(ModemPortMappingSchema),
  dhcpStatic: ModemDhcpStaticStateSchema,
  lanDevices: z.array(ModemLanDeviceSchema),
})

export const SetModemSecurityBodySchema = z.object({
  ipv4FirewallLevel: z.enum(MODEM_FIREWALL_LEVELS).optional(),
  ipv6FirewallEnabled: z.boolean().optional(),
})

export const SetModemLedBodySchema = z.object({
  mode: z.enum(["on", "off"]),
})

export const AddModemDhcpStaticBodySchema = z.object({
  ipAddress: z
    .string()
    .trim()
    .regex(IPV4_REGEX, "请输入合法的 IPv4 地址（例如 192.168.1.50）"),
  macAddress: z
    .string()
    .trim()
    .regex(MAC_REGEX, "请输入合法的 MAC 地址（例如 30:56:0f:09:38:2d）"),
})

export const UpdateModemDhcpStaticBodySchema = z.object({
  domain: z
    .string()
    .trim()
    .regex(DHCP_STATIC_DOMAIN_REGEX, "无效的 DHCP 静态绑定标识"),
  ipAddress: z
    .string()
    .trim()
    .regex(IPV4_REGEX, "请输入合法的 IPv4 地址（例如 192.168.1.50）"),
  macAddress: z
    .string()
    .trim()
    .regex(MAC_REGEX, "请输入合法的 MAC 地址（例如 30:56:0f:09:38:2d）"),
  enabled: z.boolean().optional(),
})

export const DeleteModemDhcpStaticBodySchema = z.object({
  domain: z
    .string()
    .trim()
    .regex(DHCP_STATIC_DOMAIN_REGEX, "无效的 DHCP 静态绑定标识"),
})

export type ModemConfigView = z.infer<typeof ModemConfigViewSchema>
export type UpdateModemConfigBody = z.infer<typeof UpdateModemConfigBodySchema>
export type TestModemConnectionBody = z.infer<
  typeof TestModemConnectionBodySchema
>
export type ModemTestResult = z.infer<typeof ModemTestResultSchema>
export type ModemDeviceInfo = z.infer<typeof ModemDeviceInfoSchema>
export type ModemTemperatureSensor = z.infer<
  typeof ModemTemperatureSensorSchema
>
export type ModemTemperatures = z.infer<typeof ModemTemperaturesSchema>
export type ModemOpticInfo = z.infer<typeof ModemOpticInfoSchema>
export type ModemFttrDevice = z.infer<typeof ModemFttrDeviceSchema>
export type ModemFttrInfo = z.infer<typeof ModemFttrInfoSchema>
export type ModemLanPort = z.infer<typeof ModemLanPortSchema>
export type ModemWanConnection = z.infer<typeof ModemWanConnectionSchema>
export type ModemSecurityState = z.infer<typeof ModemSecurityStateSchema>
export type ModemDmzRule = z.infer<typeof ModemDmzRuleSchema>
export type ModemPortMapping = z.infer<typeof ModemPortMappingSchema>
export type ModemDhcpStaticBinding = z.infer<
  typeof ModemDhcpStaticBindingSchema
>
export type ModemDhcpStaticState = z.infer<typeof ModemDhcpStaticStateSchema>
export type ModemLanDevice = z.infer<typeof ModemLanDeviceSchema>
export type ModemOverview = z.infer<typeof ModemOverviewSchema>
export type SetModemSecurityBody = z.infer<typeof SetModemSecurityBodySchema>
export type SetModemLedBody = z.infer<typeof SetModemLedBodySchema>
export type AddModemDhcpStaticBody = z.infer<
  typeof AddModemDhcpStaticBodySchema
>
export type UpdateModemDhcpStaticBody = z.infer<
  typeof UpdateModemDhcpStaticBodySchema
>
export type DeleteModemDhcpStaticBody = z.infer<
  typeof DeleteModemDhcpStaticBodySchema
>
