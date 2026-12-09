/**
 * Hosts 模块外部能力抽象 Ports（SSOT）。
 */

import type { DiscoveredHostItem, HostTestResult } from "./protocol"
import type {
  HostLocalSettingsRecord,
  HostRemoteRecord,
  NetworkInterfaceCandidate,
  UnixMillis,
} from "./storage"

export type HostStorePort = {
  readonly getLocalSettings: () => HostLocalSettingsRecord
  readonly updateLocalSettings: (patch: {
    readonly displayName?: string
  }) => HostLocalSettingsRecord
  readonly listRemoteHosts: () => readonly HostRemoteRecord[]
  readonly getRemoteHostById: (id: string) => HostRemoteRecord | null
  readonly createRemoteHost: (input: {
    readonly name: string
    readonly host: string
    readonly port: number
    readonly password: string
    readonly source: "manual" | "lan"
    readonly instanceId: string | null
    readonly enabled: boolean
  }) => HostRemoteRecord
  readonly updateRemoteHost: (
    id: string,
    patch: {
      readonly name?: string
      readonly host?: string
      readonly port?: number
      readonly password?: string
      readonly enabled?: boolean
      readonly position?: number
    }
  ) => HostRemoteRecord | null
  readonly deleteRemoteHost: (id: string) => boolean
}

export type NetworkInterfacesPort = {
  readonly listCandidates: () => readonly NetworkInterfaceCandidate[]
  readonly probeUdpRouteIp: (targetHost: string) => Promise<string | null>
  readonly getDefaultHostname: () => string
}

export type LanScannerPort = {
  readonly getRuntimeToken: () => string
  readonly scanLan: () => Promise<{
    readonly discovered: readonly DiscoveredHostItem[]
    readonly scannedSubnets: readonly string[]
    readonly scannedAt: UnixMillis
  }>
}

export type HostProbePort = {
  readonly testConnection: (input: {
    readonly host: string
    readonly port: number
    readonly password: string
    readonly timeoutMs: number
  }) => Promise<HostTestResult>
}

export type HostClockPort = {
  readonly now: () => UnixMillis
}
