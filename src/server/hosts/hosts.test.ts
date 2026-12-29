import { mkdtempSync, rmSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { getRequestListener } from "@hono/node-server"
import { createApp } from "@server/app"
import {
  buildSlash24Targets,
  HOST_BEACON_APP,
  isIgnoredInterface,
  isUsableLanIpv4,
  rankLanIpv4Candidates,
} from "@shared/hosts"
import { afterEach, describe, expect, it } from "vitest"
import {
  type LanScanController,
  RealLanScanManager,
  resolveLocalLanInterfaces,
} from "./lan-scan"
import { HostStore } from "./store"

const tempDirs: string[] = []
const servers: http.Server[] = []

const createTempDb = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cm-hosts-test-"))
  tempDirs.push(dir)
  return path.join(dir, "settings.sqlite3")
}

const listenApp = (app: ReturnType<typeof createApp>): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = http.createServer(getRequestListener(app.fetch))
    servers.push(server)
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port)
    })
    server.on("error", reject)
  })

const createStubLanScanner = (port = 51510): LanScanController => {
  let scannedAt: number | null = null
  const sampleEntry = {
    instanceId: "remote-lan-1",
    name: "Lab-Linux",
    ip: "192.168.1.90",
    port: 51510,
    platform: "linux",
    lastSeenAt: 1700000000000,
  }
  return {
    getPort: () => port,
    getRuntimeToken: () => "stub-runtime-token",
    getOverviewDiscovery: (store) => {
      if (scannedAt === null) {
        return { discovered: [], scannedSubnets: [], lastScannedAt: null }
      }
      const remotes = store.listRemoteHosts()
      const matched = remotes.find(
        (r) =>
          (r.instanceId && r.instanceId === sampleEntry.instanceId) ||
          (r.host === sampleEntry.ip && r.port === sampleEntry.port)
      )
      return {
        discovered: [
          { ...sampleEntry, alreadyAddedHostId: matched?.id ?? null },
        ],
        scannedSubnets: ["192.168.1.0/24"],
        lastScannedAt: scannedAt,
      }
    },
    scanLan: async (store) => {
      scannedAt = 1700000001000
      const remotes = store.listRemoteHosts()
      const matched = remotes.find(
        (r) =>
          (r.instanceId && r.instanceId === sampleEntry.instanceId) ||
          (r.host === sampleEntry.ip && r.port === sampleEntry.port)
      )
      return {
        discovered: [
          { ...sampleEntry, alreadyAddedHostId: matched?.id ?? null },
        ],
        scannedSubnets: ["192.168.1.0/24"],
        scannedAt,
      }
    },
  }
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )
  )
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("lan-scan local IPv4 & /24 rules", () => {
  it("严格按 lan-scan 规则过滤黑名单网卡、CGNAT、FakeIP 与不可达地址并排序去重", () => {
    for (const iface of [
      "lo0",
      "utun4",
      "tun0",
      "tap0",
      "wg0",
      "ppp0",
      "rmnet_data0",
      "ccmni0",
      "pdp_ip0",
      "dummy0",
      "docker0",
      "br-abc",
      "veth123",
      "virbr0",
      "ipsec0",
      "awdl0",
      "llw0",
      "anpi0",
      "gif0",
      "stf0",
      "ap1",
    ]) {
      expect(isIgnoredInterface(iface)).toBe(true)
    }
    expect(isIgnoredInterface("en1")).toBe(false)
    expect(isIgnoredInterface("wlan0")).toBe(false)

    expect(isUsableLanIpv4("127.0.0.1")).toBe(false)
    expect(isUsableLanIpv4("0.0.0.0")).toBe(false)
    expect(isUsableLanIpv4("169.254.1.2")).toBe(false)
    expect(isUsableLanIpv4("100.64.0.1")).toBe(false)
    expect(isUsableLanIpv4("100.127.255.254")).toBe(false)
    expect(isUsableLanIpv4("198.18.0.1")).toBe(false)
    expect(isUsableLanIpv4("198.19.255.254")).toBe(false)
    expect(isUsableLanIpv4("224.0.0.1")).toBe(false)
    expect(isUsableLanIpv4("192.168.1.59")).toBe(true)
    expect(isUsableLanIpv4("172.20.10.2")).toBe(true)
    expect(isUsableLanIpv4("10.0.0.5")).toBe(true)
    expect(isUsableLanIpv4("100.128.0.1")).toBe(true)

    const ranked = rankLanIpv4Candidates([
      {
        interfaceName: "utun4",
        address: "198.18.0.1",
        netmask: "255.255.255.252",
        family: "IPv4",
        internal: false,
      },
      {
        interfaceName: "docker0",
        address: "172.17.0.1",
        netmask: "255.255.0.0",
        family: "IPv4",
        internal: false,
      },
      {
        interfaceName: "usb0",
        address: "10.0.0.12",
        netmask: "255.255.255.0",
        family: "IPv4",
        internal: false,
      },
      {
        interfaceName: "en1",
        address: "198.51.100.8",
        netmask: "255.255.255.0",
        family: "IPv4",
        internal: false,
      },
      {
        interfaceName: "en0",
        address: "192.168.1.59",
        netmask: "255.255.255.0",
        family: "IPv4",
        internal: false,
      },
      {
        interfaceName: "wlan0",
        address: "192.168.1.59",
        netmask: "255.255.255.0",
        family: "IPv4",
        internal: false,
      },
    ])

    expect(ranked.map((item) => [item.interfaceName, item.address])).toEqual([
      ["en0", "192.168.1.59"],
      ["usb0", "10.0.0.12"],
      ["en1", "198.51.100.8"],
    ])
  })

  it("网卡列表为空时启用 UDP 路由兜底，并拒绝 Clash FakeIP 路由结果", async () => {
    const fakeIpBlocked = await resolveLocalLanInterfaces(
      () => [],
      async (host) => (host === "223.5.5.5" ? "198.18.0.1" : "192.168.50.10")
    )
    expect(fakeIpBlocked.map((item) => item.address)).toEqual(["192.168.50.10"])

    const allBlocked = await resolveLocalLanInterfaces(
      () => [],
      async () => "198.18.0.1"
    )
    expect(allBlocked).toEqual([])
  })

  it("/24 目标生成排除本机 IP 并对同网段去重，同时通过 runtimeToken 防止回环命中自身", async () => {
    const plan = buildSlash24Targets(["192.168.1.59", "192.168.1.60"])
    expect(plan.subnets).toEqual(["192.168.1.0/24"])
    expect(plan.targets).toHaveLength(252)
    expect(plan.targets).not.toContain("192.168.1.59")
    expect(plan.targets).not.toContain("192.168.1.60")
    expect(plan.targets[0]).toBe("192.168.1.1")
    expect(plan.targets[plan.targets.length - 1]).toBe("192.168.1.254")

    const store = new HostStore(createTempDb())
    let activeProbes = 0
    let peakConcurrency = 0

    const scanner = new RealLanScanManager({
      port: 51509,
      runtimeToken: "local-token",
      scanPorts: [51510, 51509],
      resolveInterfaces: async () => [
        {
          interfaceName: "en1",
          address: "192.168.1.59",
          netmask: "255.255.255.0",
          family: "IPv4",
          internal: false,
        },
      ],
      probeTarget: async (ip, port, token) => {
        activeProbes += 1
        peakConcurrency = Math.max(peakConcurrency, activeProbes)
        await new Promise((resolve) => setTimeout(resolve, 1))
        activeProbes -= 1

        // 模拟 192.168.1.10 端口转发回环命中了本机进程（同 runtimeToken）：应被过滤
        if (
          ip === "192.168.1.10" &&
          port === 51509 &&
          token === "local-token"
        ) {
          return null
        }
        if (ip === "192.168.1.88" && port === 51510) {
          return {
            instanceId: "remote-node-88",
            name: "Mac-mini",
            ip,
            port,
            platform: "darwin",
            lastSeenAt: 1700000000000,
          }
        }
        return null
      },
    })

    // 未手动触发扫描前为空，绝不自动扫描
    expect(scanner.getOverviewDiscovery(store)).toEqual({
      discovered: [],
      scannedSubnets: [],
      lastScannedAt: null,
    })

    const result = await scanner.scanLan(store)
    expect(peakConcurrency).toBeLessThanOrEqual(24 * 2)
    expect(result.scannedSubnets).toEqual(["192.168.1.0/24"])
    expect(result.discovered).toEqual([
      {
        instanceId: "remote-node-88",
        name: "Mac-mini",
        ip: "192.168.1.88",
        port: 51510,
        platform: "darwin",
        alreadyAddedHostId: null,
        lastSeenAt: 1700000000000,
      },
    ])
    store.close()
  })
})

describe("hosts domain, beacon & HTTP proxy", () => {
  it("兼容迁移旧 mDNS SQLite 表结构并保留全部历史主机", () => {
    const dbPath = createTempDb()
    const legacyDb = new DatabaseSync(dbPath)
    legacyDb.exec(`
      CREATE TABLE host_local_settings (
        id TEXT PRIMARY KEY,
        instance_id TEXT NOT NULL,
        display_name TEXT NOT NULL,
        mdns_enabled INTEGER NOT NULL,
        mdns_preferred_ip TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE host_remote (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL,
        password TEXT NOT NULL,
        source TEXT NOT NULL,
        mdns_id TEXT,
        enabled INTEGER NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO host_local_settings VALUES ('local', 'inst-old', 'Old-Mac', 1, '192.168.1.59', 1000);
      INSERT INTO host_remote VALUES ('h1', 'NAS', '192.168.1.99', 51510, 'pw', 'mdns', 'inst-nas', 1, 0, 1000, 1000);
    `)
    legacyDb.close()

    const store = new HostStore(dbPath)
    expect(store.getLocalSettings()).toEqual({
      id: "local",
      instanceId: "inst-old",
      displayName: "Old-Mac",
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
      updatedAt: 1000,
    })
    const remotes = store.listRemoteHosts()
    expect(remotes).toHaveLength(1)
    expect(remotes[0]?.source).toBe("lan")
    expect(remotes[0]?.instanceId).toBe("inst-nas")
    store.close()
  })

  it("支持主机增删改查、手动扫描、beacon 探测与 runtimeToken 自环识别", async () => {
    const store = new HostStore(createTempDb())
    const app = createApp({
      initializeBusiness: false,
      hosts: store,
      lanScanner: createStubLanScanner(51510),
    })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const jsonHeaders = {
      "Content-Type": "application/json",
    }

    // /api/hosts/beacon 返回 runtimeToken
    const beaconRes = await fetch(`${base}/api/hosts/beacon`)
    expect(beaconRes.status).toBe(200)
    const beaconBody = (await beaconRes.json()) as {
      app: string
      runtimeToken: string
      displayName: string
    }
    expect(beaconBody.app).toBe(HOST_BEACON_APP)
    expect(beaconBody.runtimeToken).toBe("stub-runtime-token")

    const listRes = await fetch(`${base}/api/hosts`)
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as {
      local: { listenHost: string; port: number }
      hosts: unknown[]
      discovered: unknown[]
      lastScannedAt: number | null
    }
    expect(listBody.local.listenHost).toBe("0.0.0.0")
    expect(listBody.discovered).toEqual([])
    expect(listBody.lastScannedAt).toBeNull()

    const discoverRes = await fetch(`${base}/api/hosts/discover`, {
      method: "POST",
      headers: jsonHeaders,
    })
    expect(discoverRes.status).toBe(200)
    const discoverBody = (await discoverRes.json()) as {
      discovered: { ip: string }[]
      scannedSubnets: string[]
      scannedAt: number
    }
    expect(discoverBody.scannedSubnets).toEqual(["192.168.1.0/24"])
    expect(discoverBody.discovered[0]?.ip).toBe("192.168.1.90")

    const createRes = await fetch(`${base}/api/hosts`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        name: "测试主机",
        host: "192.168.1.90",
        port: 51510,
        source: "lan",
        instanceId: "remote-lan-1",
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      id: string
    }

    const dupRes = await fetch(`${base}/api/hosts`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        name: "重复主机",
        host: "192.168.1.90",
        port: 51510,
      }),
    })
    expect(dupRes.status).toBe(409)

    const patchRes = await fetch(`${base}/api/hosts/${created.id}`, {
      method: "PATCH",
      headers: jsonHeaders,
      body: JSON.stringify({ name: "已重命名主机", enabled: false }),
    })
    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as {
      name: string
      enabled: boolean
    }
    expect(patched.name).toBe("已重命名主机")
    expect(patched.enabled).toBe(false)

    const delRes = await fetch(`${base}/api/hosts/${created.id}`, {
      method: "DELETE",
      headers: jsonHeaders,
    })
    expect(delRes.status).toBe(200)
    store.close()
  })

  it("代理转发到真实远端实例并防循环与不可达 502", async () => {
    const remoteStore = new HostStore(createTempDb())
    remoteStore.updateLocalSettings({ displayName: "Remote-Mac" })
    const remoteApp = createApp({
      initializeBusiness: false,
      hosts: remoteStore,
      lanScanner: createStubLanScanner(0),
    })
    const remotePort = await listenApp(remoteApp)

    const hubStore = new HostStore(createTempDb())
    const hubApp = createApp({
      initializeBusiness: false,
      hosts: hubStore,
      lanScanner: createStubLanScanner(0),
    })
    const hubPort = await listenApp(hubApp)

    const jsonHeaders = {
      "Content-Type": "application/json",
    }

    const createRes = await fetch(`http://127.0.0.1:${hubPort}/api/hosts`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        name: "Remote-Mac",
        host: "127.0.0.1",
        port: remotePort,
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as { id: string }

    const selfRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/hosts/self`
    )
    expect(selfRes.status).toBe(400)

    // 回归：PATCH/DELETE /api/hosts/relay 不能被 /api/hosts/:hostId 抢占成 404 目标主机不存在。
    const relayPatchRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/relay`,
      { method: "PATCH" }
    )
    expect(relayPatchRes.status).toBe(400)
    expect(await relayPatchRes.json()).toEqual({
      message: "缺少中转目标地址",
    })

    const healthRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/health`
    )
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get("x-host-proxy-upstream")).toBe("1")
    expect(await healthRes.json()).toMatchObject({ ok: true })

    const testRes = await fetch(`http://127.0.0.1:${hubPort}/api/hosts/test`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ hostId: created.id }),
    })
    expect(testRes.status).toBe(200)
    const testBody = (await testRes.json()) as {
      reachable: boolean
      displayName: string | null
    }
    expect(testBody.reachable).toBe(true)
    expect(testBody.displayName).toBe("Remote-Mac")

    hubStore.updateRemoteHost(created.id, { port: 1 })
    const unreachableRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/health`
    )
    expect(unreachableRes.status).toBe(502)
    expect(unreachableRes.headers.get("x-host-proxy-upstream")).toBe("1")

    remoteStore.close()
    hubStore.close()
  })

  it("GET /api/hosts/status 仅探测已启用的远程主机并返回在线状态", async () => {
    const store = new HostStore(createTempDb())
    const online = store.createRemoteHost({
      name: "Online",
      host: "192.168.1.10",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: true,
    })
    const offline = store.createRemoteHost({
      name: "Offline",
      host: "192.168.1.11",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: true,
    })
    store.createRemoteHost({
      name: "Disabled",
      host: "192.168.1.12",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: false,
    })
    const probedHosts: string[] = []
    const app = createApp({
      initializeBusiness: false,
      hosts: store,
      lanScanner: createStubLanScanner(0),
      hostProbe: async ({ host }) => {
        probedHosts.push(host)
        const reachable = host === "192.168.1.10"
        return {
          reachable,
          latencyMs: reachable ? 12 : null,
          instanceId: null,
          displayName: null,
          platform: reachable ? "android" : null,
          lanIp: null,
          message: reachable ? "ok" : "fail",
        }
      },
    })
    const port = await listenApp(app)
    const res = await fetch(`http://127.0.0.1:${port}/api/hosts/status`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      checkedAt: number
      localPlatform: string
      hosts: {
        id: string
        reachable: boolean
        latencyMs: number | null
        platform: string | null
      }[]
    }
    expect(typeof body.checkedAt).toBe("number")
    expect(body.localPlatform).toBe(process.platform)
    expect(probedHosts.sort()).toEqual(["192.168.1.10", "192.168.1.11"])
    expect(body.hosts).toEqual([
      {
        id: online.id,
        reachable: true,
        latencyMs: 12,
        platform: "android",
      },
      { id: offline.id, reachable: false, latencyMs: null, platform: null },
    ])
    store.close()
  })
})
