import type { MachineOverview, WireguardOverview } from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import {
  buildGlobalOverview,
  compareHostVersion,
  type GlobalHostProbeInput,
} from "./service"

const makeMachine = (
  hostname: string,
  disks: MachineOverview["disk"]
): MachineOverview => ({
  sampledAt: 1_700_000_000_000,
  system: {
    hostname,
    model: "Generic",
    chip: "CPU",
    osVersion: "Linux 6.1",
    uptimeSeconds: 3600,
    userCount: 1,
  },
  cpu: {
    loadAverage: [0.5, 0.4, 0.3],
    coreCount: 4,
    coreUsage: [10, 10, 10, 10],
  },
  memory: {
    total: 1000,
    used: 400,
    wired: 0,
    compressed: 0,
    free: 600,
    swapTotal: 0,
    swapUsed: 0,
    pressureLevel: "ok",
  },
  disk: disks,
  network: {
    interfaceName: "eth0",
    address: "10.0.0.2",
    downloadRate: 100,
    uploadRate: 50,
    totalDown: 1000,
    totalUp: 500,
  },
})

const makeWg = (overrides?: Partial<WireguardOverview>): WireguardOverview => ({
  sampledAt: 1_700_000_000,
  hostname: "alpha",
  platform: "linux",
  wireguardInstalled: true,
  sudoReadAvailable: true,
  ipForwardEnabled: true,
  unattendedUpgradesState: "active",
  interfaces: [],
  xray: {
    installed: false,
    serviceState: "not_installed",
    version: null,
    inbounds: [],
  },
  fail2ban: {
    installed: true,
    serviceState: "active",
    jails: [
      {
        name: "sshd",
        currentlyFailed: 1,
        totalFailed: 5,
        currentlyBanned: 1,
        totalBanned: 2,
        bannedIps: ["203.0.113.10"],
      },
    ],
  },
  ssh: {
    available: true,
    addressFamily: "any",
    permitRootLogin: "no",
    passwordAuthentication: "yes",
    kbdInteractiveAuthentication: "no",
    x11Forwarding: "no",
    maxAuthTries: 3,
    loginGraceTime: 30,
    allowTcpForwarding: "yes",
  },
  nftables: {
    installed: true,
    serviceState: "active",
    ruleset: null,
  },
  warnings: [],
  ...overrides,
})

describe("buildGlobalOverview", () => {
  it("按阈值聚合磁盘、版本差异、离线状态与安全告警", () => {
    const probes: GlobalHostProbeInput[] = [
      {
        id: "local",
        name: "node-local",
        isLocal: true,
        hostAddress: null,
        reachable: true,
        latencyMs: 0,
        error: null,
        platform: "darwin",
        machine: makeMachine("node-local", [
          { name: "Data", mount: "/", total: 1000, used: 920, free: 80 },
        ]),
        wireguard: null,
        wireguardSupported: false,
        version: "0.0.1+abc1234",
        builtAt: 2000,
        expiresAt: null,
        warnings: [],
      },
      {
        id: "h-alpha",
        name: "alpha",
        isLocal: false,
        hostAddress: "10.0.0.2:51510",
        reachable: true,
        latencyMs: 12,
        error: null,
        platform: "linux",
        machine: makeMachine("alpha", [
          { name: "root", mount: "/", total: 1000, used: 820, free: 180 },
        ]),
        wireguard: makeWg(),
        wireguardSupported: true,
        version: null,
        builtAt: null,
        expiresAt: 1_700_000_000_000 + 5 * 86_400_000,
        warnings: [],
      },
      {
        id: "h-down",
        name: "beta",
        isLocal: false,
        hostAddress: "10.0.0.3:51510",
        reachable: false,
        latencyMs: null,
        error: "连接超时",
        platform: null,
        machine: null,
        wireguard: null,
        wireguardSupported: null,
        version: null,
        builtAt: null,
        expiresAt: null,
        warnings: [],
      },
    ]

    const result = buildGlobalOverview(probes, 1_700_000_000_000, {
      version: "0.0.1+abc1234",
      builtAt: 2000,
    })

    expect(result.summary).toMatchInlineSnapshot(`
      {
        "criticalAlerts": 3,
        "expiringSoonHosts": 1,
        "freeDiskBytes": 260,
        "infoAlerts": 1,
        "maxDiskUsedPercent": 92,
        "offlineHosts": 1,
        "onlineHosts": 2,
        "outdatedHosts": 1,
        "totalBannedIps": 1,
        "totalDiskBytes": 2000,
        "totalHosts": 3,
        "usedDiskBytes": 1740,
        "warningAlerts": 3,
      }
    `)
    expect(result.disks.map((d) => `${d.hostName}:${d.usedPercent}`)).toEqual([
      "node-local:92",
      "alpha:82",
    ])
    expect(result.alerts.map((a) => `${a.severity}:${a.category}`)).toEqual([
      "critical:expiry",
      "critical:offline",
      "critical:disk",
      "warning:disk",
      "warning:fail2ban",
      "warning:ssh",
      "info:version",
    ])
    expect(
      result.alerts.find((a) => a.category === "fail2ban")?.action
    ).toEqual({
      kind: "unban_fail2ban",
      jail: "sshd",
      ip: "203.0.113.10",
    })
  })

  it("compareHostVersion 按版本号与构建时间区分一致、较旧、较新与不一致", () => {
    expect(compareHostVersion(null, null, "0.0.1+new", 2000)).toBe("outdated")
    expect(compareHostVersion("0.0.1+same", 1000, "0.0.1+same", 2000)).toBe(
      "match"
    )
    expect(compareHostVersion("0.0.1+old", 1000, "0.0.1+new", 2000)).toBe(
      "outdated"
    )
    expect(compareHostVersion("0.0.1+newer", 3000, "0.0.1+new", 2000)).toBe(
      "newer"
    )
    expect(compareHostVersion("0.0.1+other", null, "0.0.1+new", 2000)).toBe(
      "mismatch"
    )
  })
})
