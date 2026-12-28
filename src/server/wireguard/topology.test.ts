import type { HostStore } from "@server/hosts/store"
import type { WireguardOverview } from "@shared/api-contract"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@server/hosts/lan-scan", () => ({
  buildLocalHostInfo: vi.fn().mockResolvedValue({
    instanceId: "inst-local",
    displayName: "local-mac",
    port: 51510,
    primaryIp: "192.168.1.10",
  }),
}))

const mockCollectWireguardOverview = vi.fn<() => Promise<WireguardOverview>>()

vi.mock("./service", () => ({
  collectWireguardOverview: () => mockCollectWireguardOverview(),
}))

import { collectWireguardTopology } from "./topology"

const makeRemoteOverview = (): WireguardOverview => ({
  sampledAt: 1_700_000_000,
  hostname: "remote-a",
  platform: "linux",
  wireguardInstalled: true,
  sudoReadAvailable: true,
  ipForwardEnabled: true,
  unattendedUpgradesState: "active",
  interfaces: [
    {
      name: "wg0",
      address: "10.100.0.1/24",
      listenPort: 51820,
      publicKey: "PUB_REMOTE",
      serviceState: "active",
      peers: [],
    },
  ],
  xray: {
    installed: false,
    serviceState: "not_installed",
    version: null,
    inbounds: [],
  },
  fail2ban: {
    installed: false,
    serviceState: "not_installed",
    jails: [],
  },
  ssh: {
    available: false,
    addressFamily: null,
    permitRootLogin: null,
    passwordAuthentication: null,
    kbdInteractiveAuthentication: null,
    x11Forwarding: null,
    maxAuthTries: null,
    loginGraceTime: null,
    allowTcpForwarding: null,
  },
  nftables: {
    installed: false,
    serviceState: "not_installed",
    ruleset: null,
  },
  warnings: [],
})

const createHostStore = (): HostStore =>
  ({
    listRemoteHosts: () => [
      {
        id: "h-a",
        name: "remote-a",
        host: "10.0.0.2",
        port: 51510,
        enabled: true,
      },
      {
        id: "h-down",
        name: "remote-down",
        host: "10.0.0.3",
        port: 51510,
        enabled: true,
      },
    ],
  }) as unknown as HostStore

describe("collectWireguardTopology", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    mockCollectWireguardOverview.mockReset()
  })

  it("本机或部分远端采集失败时跳过并写入 unreachableHosts，不导致整体失败", async () => {
    mockCollectWireguardOverview.mockRejectedValue(new Error("本机 wg 失败"))

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        if (url.includes("/api/hosts/relay")) {
          return new Response("not found", { status: 404 })
        }
        if (url.includes("10.0.0.3")) {
          const err = new Error("timed out")
          err.name = "TimeoutError"
          throw err
        }
        return new Response(JSON.stringify(makeRemoteOverview()), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      })
    )

    const result = await collectWireguardTopology(createHostStore())
    expect(result.nodes.map((n) => n.id)).toEqual(["h-a"])
    expect(result.unreachableHosts).toEqual([
      {
        id: "local",
        name: "local-mac",
        hostAddress: "192.168.1.10:51510",
        reason: "本机 wg 失败",
      },
      {
        id: "h-down",
        name: "remote-down",
        hostAddress: "10.0.0.3:51510",
        reason: "timed out",
      },
    ])
  })
})
