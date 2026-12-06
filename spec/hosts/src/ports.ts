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
    readonly mdnsEnabled?: boolean
    readonly mdnsPreferredIp?: string | null
  }) => HostLocalSettingsRecord
  readonly listRemoteHosts: () => readonly HostRemoteRecord[]
  readonly getRemoteHostById: (id: string) => HostRemoteRecord | null
  readonly createRemoteHost: (input: {
    readonly name: string
    readonly host: string
    readonly port: number
    readonly password: string
    readonly source: "manual" | "mdns"
    readonly mdnsId: string | null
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
  readonly getDefaultHostname: () => string
}

export type MdnsServicePort = {
  readonly start: (config: {
    readonly instanceId: string
    readonly displayName: string
    readonly port: number
    readonly platform: string
    readonly advertisedIp: string | null
    readonly enabled: boolean
  }) => void
  readonly republish: (config: {
    readonly instanceId: string
    readonly displayName: string
    readonly port: number
    readonly platform: string
    readonly advertisedIp: string | null
    readonly enabled: boolean
  }) => void
  readonly listDiscovered: () => readonly DiscoveredHostItem[]
  readonly refreshDiscovery: () => Promise<readonly DiscoveredHostItem[]>
  readonly stop: () => Promise<void>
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
