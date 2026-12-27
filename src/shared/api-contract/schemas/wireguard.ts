import { z } from "zod"

export const WireguardPeerSchema = z.object({
  publicKey: z.string(),
  /** 从配置文件注释读取的可读名称（如 router / phone / ali-server）。 */
  label: z.string().nullable(),
  endpoint: z.string().nullable(),
  allowedIps: z.array(z.string()),
  latestHandshakeAt: z.number().int().nonnegative().nullable(),
  /** 距今握手秒数；从未握手时为 null。 */
  handshakeAgeSec: z.number().int().nonnegative().nullable(),
  /** 近 180 秒内有过握手则判定在线。 */
  online: z.boolean(),
  rxBytes: z.number().nonnegative(),
  txBytes: z.number().nonnegative(),
  persistentKeepalive: z.number().int().nonnegative().nullable(),
})

export const WireguardInterfaceSchema = z.object({
  name: z.string(),
  serviceState: z.string(),
  address: z.string().nullable(),
  listenPort: z.number().int().nullable(),
  publicKey: z.string().nullable(),
  peers: z.array(WireguardPeerSchema),
})

export const XrayInboundSummarySchema = z.object({
  tag: z.string().nullable(),
  listen: z.string().nullable(),
  port: z.number().int().nullable(),
  protocol: z.string(),
  security: z.string().nullable(),
  serverNames: z.array(z.string()),
  minClientVer: z.string().nullable(),
})

export const XrayStatusSchema = z.object({
  installed: z.boolean(),
  serviceState: z.string(),
  version: z.string().nullable(),
  /** 仅含脱敏后的监听与协议摘要，绝不包含私钥、UUID 或 ShortId。 */
  inbounds: z.array(XrayInboundSummarySchema),
  /** 日志配置摘要（旧版主机不返回）。 */
  accessLog: z.string().nullable().optional(),
  logLevel: z.string().nullable().optional(),
})

export const Hysteria2StatusSchema = z.object({
  installed: z.boolean(),
  serviceState: z.string(),
  version: z.string().nullable(),
  listen: z.string().nullable(),
  tlsCertPath: z.string().nullable(),
  /** 仅返回公开证书 SHA256 指纹，绝不返回密码或私钥。 */
  tlsFingerprint: z.string().nullable(),
  bandwidthUp: z.string().nullable(),
  bandwidthDown: z.string().nullable(),
  ignoreClientBandwidth: z.boolean().nullable(),
  masqueradeUrl: z.string().nullable(),
  quicInitStreamReceiveWindow: z.number().int().nullable(),
  quicMaxStreamReceiveWindow: z.number().int().nullable(),
  quicInitConnReceiveWindow: z.number().int().nullable(),
  quicMaxConnReceiveWindow: z.number().int().nullable(),
})

export const NetworkTuningSchema = z.object({
  congestionControl: z.string().nullable(),
  defaultQdisc: z.string().nullable(),
  rmemMax: z.number().int().nullable(),
  wmemMax: z.number().int().nullable(),
  tcpRmemMax: z.number().int().nullable(),
  tcpWmemMax: z.number().int().nullable(),
  tcpSlowStartAfterIdle: z.boolean().nullable(),
  tcpMtuProbing: z.number().int().nullable(),
  tcpFastopen: z.number().int().nullable(),
  netdevMaxBacklog: z.number().int().nullable(),
  tcpOutSegs: z.number().nonnegative().nullable(),
  tcpRetransSegs: z.number().nonnegative().nullable(),
  tcpRetransPercent: z.number().min(0).max(100).nullable(),
  tcpTimeouts: z.number().nonnegative().nullable(),
})

export const JournaldSummarySchema = z.object({
  available: z.boolean(),
  diskUsageText: z.string().nullable(),
  diskUsageBytes: z.number().nonnegative().nullable(),
  systemMaxUse: z.string().nullable(),
  runtimeMaxUse: z.string().nullable(),
  maxRetentionSec: z.string().nullable(),
})

export const Fail2banJailSchema = z.object({
  name: z.string(),
  currentlyFailed: z.number().int().nonnegative(),
  totalFailed: z.number().int().nonnegative(),
  currentlyBanned: z.number().int().nonnegative(),
  totalBanned: z.number().int().nonnegative(),
  bannedIps: z.array(z.string()),
})

export const Fail2banStatusSchema = z.object({
  installed: z.boolean(),
  serviceState: z.string(),
  jails: z.array(Fail2banJailSchema),
})

export const SshHardeningSchema = z.object({
  available: z.boolean(),
  addressFamily: z.string().nullable(),
  permitRootLogin: z.string().nullable(),
  passwordAuthentication: z.string().nullable(),
  kbdInteractiveAuthentication: z.string().nullable(),
  x11Forwarding: z.string().nullable(),
  maxAuthTries: z.number().int().nullable(),
  loginGraceTime: z.number().int().nullable(),
  allowTcpForwarding: z.string().nullable(),
})

export const NftablesSummarySchema = z.object({
  installed: z.boolean(),
  serviceState: z.string(),
  ruleset: z.string().nullable(),
})

export const WireguardLanNeighborSchema = z.object({
  ip: z.string(),
  mac: z.string().nullable(),
  interfaceName: z.string().nullable(),
  state: z.string().nullable(),
})

export const WireguardOverviewSchema = z.object({
  sampledAt: z.number().int(),
  hostname: z.string(),
  platform: z.string(),
  wireguardInstalled: z.boolean(),
  sudoReadAvailable: z.boolean(),
  ipForwardEnabled: z.boolean().nullable(),
  unattendedUpgradesState: z.string(),
  interfaces: z.array(WireguardInterfaceSchema),
  xray: XrayStatusSchema,
  hysteria2: Hysteria2StatusSchema.optional(),
  networkTuning: NetworkTuningSchema.optional(),
  journald: JournaldSummarySchema.optional(),
  fail2ban: Fail2banStatusSchema,
  ssh: SshHardeningSchema,
  nftables: NftablesSummarySchema,
  /** 可选：主机 ARP/邻居表中的局域网 IPv4 在线设备（旧版主机不返回）。 */
  lanNeighbors: z.array(WireguardLanNeighborSchema).optional(),
  warnings: z.array(z.string()),
})

export const WireguardPingBodySchema = z.object({
  target: z.string().trim().min(1).max(128),
})

export const WireguardPingResultSchema = z.object({
  target: z.string(),
  reachable: z.boolean(),
  transmitted: z.number().int().nonnegative(),
  received: z.number().int().nonnegative(),
  packetLossPercent: z.number().min(0).max(100),
  avgMs: z.number().nonnegative().nullable(),
  rawSummary: z.string(),
})

export const WireguardRestartInterfaceBodySchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^wg[0-9]{1,2}$/, {
      message: "接口名称仅支持 wg0 ~ wg99",
    }),
})

export const WireguardUnbanBodySchema = z.object({
  jail: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,32}$/, {
      message: "jail 名称不合法",
    }),
  ip: z.string().trim().min(1).max(128),
})

export const WireguardTopologyNodeInterfaceSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  listenPort: z.number().int().nullable(),
  publicKey: z.string().nullable(),
  serviceState: z.string(),
})

export const WireguardTopologyNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["host", "peer", "lan_host", "lan_device"]),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  ipForwardEnabled: z.boolean().nullable(),
  interfaces: z.array(WireguardTopologyNodeInterfaceSchema),
})

export const WireguardTopologyEdgeSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  targetId: z.string(),
  kind: z.enum(["wireguard", "lan_bridge", "lan"]),
  interfaceName: z.string().nullable(),
  label: z.string().nullable(),
  online: z.boolean(),
  handshakeAgeSec: z.number().int().nonnegative().nullable(),
  rxBytes: z.number().nonnegative(),
  txBytes: z.number().nonnegative(),
})

export const WireguardTopologyLanDeviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  ip: z.string(),
  mac: z.string().nullable(),
  kind: z.enum(["gateway", "host", "device"]),
  reachable: z.boolean(),
  hasHostDeck: z.boolean(),
})

export const WireguardTopologyLanSubnetSchema = z.object({
  cidr: z.string(),
  gatewayNodeIds: z.array(z.string()),
  devices: z.array(WireguardTopologyLanDeviceSchema),
})

export const WireguardTopologyMemberSchema = z.object({
  nodeId: z.string(),
  name: z.string(),
  kind: z.enum(["host", "peer"]),
  wgIp: z.string().nullable(),
  online: z.boolean(),
  handshakeAgeSec: z.number().int().nonnegative().nullable(),
  endpoint: z.string().nullable(),
  allowedIps: z.array(z.string()),
  bridgedCidrs: z.array(z.string()),
  rxBytes: z.number().nonnegative(),
  txBytes: z.number().nonnegative(),
})

export const WireguardTopologySubnetSchema = z.object({
  cidr: z.string(),
  hubNodeId: z.string(),
  hubName: z.string(),
  hubInterface: z.string(),
  hubAddress: z.string().nullable(),
  listenPort: z.number().int().nullable(),
  /** false 表示本轮仅探测到单个连向上游的客户端，未探测到真正的中心节点。 */
  hubDetected: z.boolean(),
  members: z.array(WireguardTopologyMemberSchema),
})

export const WireguardTopologyUnreachableHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  hostAddress: z.string(),
  reason: z.string(),
})

export const WireguardTopologySchema = z.object({
  sampledAt: z.number().int(),
  nodes: z.array(WireguardTopologyNodeSchema),
  edges: z.array(WireguardTopologyEdgeSchema),
  subnets: z.array(WireguardTopologySubnetSchema),
  lanSubnets: z.array(WireguardTopologyLanSubnetSchema),
  unreachableHosts: z.array(WireguardTopologyUnreachableHostSchema),
})
