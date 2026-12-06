import { mkdtempSync, rmSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { afterEach, describe, expect, it } from "vitest"
import type { MdnsPortController } from "./mdns"
import { HostStore } from "./store"

const tempDirs: string[] = []
const servers: http.Server[] = []
const originalPassword = process.env.COMPUTER_MANAGER_PASSWORD

const createTempDb = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cm-hosts-test-"))
  tempDirs.push(dir)
  return path.join(dir, "settings.sqlite3")
}

const listenApp = (app: ReturnType<typeof createApp>): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = http.createServer(app)
    servers.push(server)
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port)
    })
    server.on("error", reject)
  })

const createStubMdns = (port = 51510): MdnsPortController => ({
  getPort: () => port,
  start: () => {},
  syncPublish: () => {},
  listDiscovered: () => [
    {
      instanceId: "remote-mdns-1",
      name: "Lab-Linux",
      ip: "192.168.1.90",
      port: 51510,
      platform: "linux",
      isSelf: false,
      alreadyAddedHostId: null,
      lastSeenAt: 1700000000000,
    },
  ],
  refreshDiscovery: async () => [
    {
      instanceId: "remote-mdns-1",
      name: "Lab-Linux",
      ip: "192.168.1.90",
      port: 51510,
      platform: "linux",
      isSelf: false,
      alreadyAddedHostId: null,
      lastSeenAt: 1700000000000,
    },
  ],
  stop: async () => {},
})

afterEach(async () => {
  process.env.COMPUTER_MANAGER_PASSWORD = originalPassword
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

describe("hosts domain & HTTP proxy", () => {
  it("支持主机增删改查、脱敏密码、去重校验与本机广播配置", async () => {
    process.env.COMPUTER_MANAGER_PASSWORD = "hub-secret"
    const store = new HostStore(createTempDb())
    const app = createApp({
      initializeBusiness: false,
      hosts: store,
      mdns: createStubMdns(51510),
    })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const authHeaders = {
      Authorization: "Bearer hub-secret",
      "Content-Type": "application/json",
    }

    const listRes = await fetch(`${base}/api/hosts`, { headers: authHeaders })
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as {
      local: { listenHost: string; port: number }
      hosts: unknown[]
      discovered: { ip: string }[]
    }
    expect(listBody.local.listenHost).toBe("0.0.0.0")
    expect(listBody.discovered[0]?.ip).toBe("192.168.1.90")

    const createRes = await fetch(`${base}/api/hosts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "测试主机",
        host: "192.168.1.90",
        port: 51510,
        password: "secret-password",
        source: "mdns",
        mdnsId: "remote-mdns-1",
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      id: string
      hasPassword: boolean
      password?: string
    }
    expect(created.hasPassword).toBe(true)
    expect("password" in created).toBe(false)

    const dupRes = await fetch(`${base}/api/hosts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "重复主机",
        host: "192.168.1.90",
        port: 51510,
      }),
    })
    expect(dupRes.status).toBe(409)

    const patchRes = await fetch(`${base}/api/hosts/${created.id}`, {
      method: "PATCH",
      headers: authHeaders,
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
      headers: authHeaders,
    })
    expect(delRes.status).toBe(200)
    store.close()
  })

  it("代理转发到真实远端实例并隔离远端 401、防循环与不可达 502", async () => {
    process.env.COMPUTER_MANAGER_PASSWORD = "shared-test-password"

    const remoteStore = new HostStore(createTempDb())
    remoteStore.updateLocalSettings({ displayName: "Remote-Mac" })
    const remoteApp = createApp({
      initializeBusiness: false,
      hosts: remoteStore,
      mdns: createStubMdns(0),
    })
    const remotePort = await listenApp(remoteApp)

    const hubStore = new HostStore(createTempDb())
    const hubApp = createApp({
      initializeBusiness: false,
      hosts: hubStore,
      mdns: createStubMdns(0),
    })
    const hubPort = await listenApp(hubApp)

    const authHeaders = {
      Authorization: "Bearer shared-test-password",
      "Content-Type": "application/json",
    }

    const createRes = await fetch(`http://127.0.0.1:${hubPort}/api/hosts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Remote-Mac",
        host: "127.0.0.1",
        port: remotePort,
        password: "shared-test-password",
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as { id: string }

    // 1. 正常代理读取远端身份与健康检查
    const selfRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/hosts/self`,
      { headers: authHeaders }
    )
    // 注意：/api/hosts/* 禁止被代理以防止嵌套代理循环
    expect(selfRes.status).toBe(400)

    const healthRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/health`,
      { headers: authHeaders }
    )
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get("x-host-proxy-upstream")).toBe("1")
    expect(await healthRes.json()).toEqual({ ok: true })

    // 2. 校验连接测试端点
    const testRes = await fetch(`http://127.0.0.1:${hubPort}/api/hosts/test`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ hostId: created.id }),
    })
    expect(testRes.status).toBe(200)
    const testBody = (await testRes.json()) as {
      reachable: boolean
      authenticated: boolean
      displayName: string | null
    }
    expect(testBody.reachable).toBe(true)
    expect(testBody.authenticated).toBe(true)
    expect(testBody.displayName).toBe("Remote-Mac")

    // 3. 远端密码不匹配时返回 401 且带 x-host-proxy-upstream=1（前端不触发主控台登出）
    hubStore.updateRemoteHost(created.id, { password: "wrong-remote-password" })
    const badAuthRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/health`,
      { headers: authHeaders }
    )
    expect(badAuthRes.status).toBe(401)
    expect(badAuthRes.headers.get("x-host-proxy-upstream")).toBe("1")

    // 4. 远端不可达时返回 502 且带 x-host-proxy-upstream=1
    hubStore.updateRemoteHost(created.id, { port: 1 })
    const unreachableRes = await fetch(
      `http://127.0.0.1:${hubPort}/api/hosts/${created.id}/proxy/api/health`,
      { headers: authHeaders }
    )
    expect(unreachableRes.status).toBe(502)
    expect(unreachableRes.headers.get("x-host-proxy-upstream")).toBe("1")

    remoteStore.close()
    hubStore.close()
  })
})
