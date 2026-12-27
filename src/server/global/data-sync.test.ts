import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { createDomainApp } from "@server/common/hono"
import { createHostsApp } from "@server/hosts/handlers"
import { HostStore } from "@server/hosts/store"
import {
  buildLocalSyncSnapshot,
  computeHostConfigDigest,
} from "@server/hosts/sync"
import {
  createPasswordVaultApp,
  PASSWORD_VAULT_FILE_NAME,
  registerPasswordVaultEndpoints,
  sha256Hex,
} from "@server/password-vault/handlers"
import { afterEach, describe, expect, it } from "vitest"
import { collectGlobalDataSync, executeGlobalDataSync } from "./data-sync"

const sampleEncrypted = (marker: string) =>
  JSON.stringify({
    format: "freewind-password-encrypted-vault",
    version: 1,
    cipher: "xchacha20-poly1305",
    payload: { nonce: "n1", ciphertext: marker },
  })

const startVaultServer = async (vaultFile: string) => {
  const app = createDomainApp()
  app.route("/", createPasswordVaultApp(vaultFile))
  registerPasswordVaultEndpoints(app, vaultFile)

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk))
    }
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v)
    }
    const method = req.method ?? "GET"
    const body =
      method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks)
    const response = await app.request(`http://127.0.0.1${req.url ?? "/"}`, {
      method,
      headers,
      body: body ? new Uint8Array(body) : undefined,
    })
    res.statusCode = response.status
    response.headers.forEach((value, key) => {
      res.setHeader(key, value)
    })
    res.end(Buffer.from(await response.arrayBuffer()))
  })

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("failed to bind temp server")
  }
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  }
}

describe("global data-sync (password-vault)", () => {
  const dirs: string[] = []
  const closers: Array<() => Promise<void>> = []

  const setup = async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-dsync-"))
    dirs.push(dir)
    const hostStore = new HostStore(path.join(dir, "settings.sqlite3"))
    const localFile = path.join(dir, "local", PASSWORD_VAULT_FILE_NAME)
    const remoteAFile = path.join(dir, "remote-a", PASSWORD_VAULT_FILE_NAME)
    const remoteBFile = path.join(dir, "remote-b", PASSWORD_VAULT_FILE_NAME)
    fs.mkdirSync(path.dirname(localFile), { recursive: true })
    fs.mkdirSync(path.dirname(remoteAFile), { recursive: true })
    fs.mkdirSync(path.dirname(remoteBFile), { recursive: true })

    const serverA = await startVaultServer(remoteAFile)
    const serverB = await startVaultServer(remoteBFile)
    closers.push(serverA.close, serverB.close)

    const hostA = hostStore.createRemoteHost({
      name: "Remote A",
      host: "127.0.0.1",
      port: serverA.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })
    const hostB = hostStore.createRemoteHost({
      name: "Remote B",
      host: "127.0.0.1",
      port: serverB.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    return {
      hostStore,
      localFile,
      remoteAFile,
      remoteBFile,
      hostA,
      hostB,
    }
  }

  afterEach(async () => {
    for (const close of closers.splice(0)) {
      await close()
    }
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("detects diverged state, enforces source & target ETag locks, backs up .bak, and syncs accurately", async () => {
    const { hostStore, localFile, remoteAFile, remoteBFile, hostA, hostB } =
      await setup()

    // 初始全空
    const emptyState = await collectGlobalDataSync(hostStore, {
      passwordVaultFileOverride: localFile,
    })
    expect(emptyState.items[0]?.status).toBe("empty")

    // 本机写入 v2，Remote A 写入旧版 v1，Remote B 缺失
    const v1 = sampleEncrypted("v1")
    const v2 = sampleEncrypted("v2")
    const v1Etag = sha256Hex(Buffer.from(v1))
    const v2Etag = sha256Hex(Buffer.from(v2))
    const now = Date.now()

    fs.writeFileSync(localFile, v2)
    fs.utimesSync(localFile, new Date(now), new Date(now))
    fs.writeFileSync(remoteAFile, v1)
    fs.utimesSync(remoteAFile, new Date(now - 60_000), new Date(now - 60_000))

    const diverged = await collectGlobalDataSync(hostStore, {
      passwordVaultFileOverride: localFile,
    })
    const item = diverged.items[0]
    expect(item?.status).toBe("diverged")
    // 分叉时不按修改时间自动推荐源主机
    expect(item?.recommendedSourceHostId).toBeNull()

    // 源 ETag 不匹配时拒绝执行（409），目标文件不被触碰
    const staleSource = await executeGlobalDataSync(
      hostStore,
      {
        itemKey: "password-vault",
        sourceHostId: "local",
        targetHostIds: [hostA.id, hostB.id],
        expectedSourceEtag: "stale-etag",
        targetExpectedEtags: {
          [hostA.id]: v1Etag,
          [hostB.id]: null,
        },
      },
      { passwordVaultFileOverride: localFile }
    )
    expect(staleSource.status).toBe(409)
    expect(fs.readFileSync(remoteAFile, "utf8")).toBe(v1)
    expect(fs.existsSync(remoteBFile)).toBe(false)

    // 正常执行：Remote A 覆盖并保留 .bak，Remote B 首次写入
    const synced = await executeGlobalDataSync(
      hostStore,
      {
        itemKey: "password-vault",
        sourceHostId: "local",
        targetHostIds: [hostA.id, hostB.id],
        expectedSourceEtag: v2Etag,
        targetExpectedEtags: {
          [hostA.id]: v1Etag,
          [hostB.id]: null,
        },
      },
      { passwordVaultFileOverride: localFile }
    )
    expect(synced.status).toBe(200)
    if (synced.status === 200) {
      expect(synced.data.status).toBe("succeeded")
      expect(synced.data.targets.every((t) => t.outcome === "succeeded")).toBe(
        true
      )
      const resA = synced.data.targets.find((t) => t.hostId === hostA.id)
      const resB = synced.data.targets.find((t) => t.hostId === hostB.id)
      expect(resA?.backedUp).toBe(true)
      expect(resB?.backedUp).toBe(false)
    }

    expect(fs.readFileSync(remoteAFile, "utf8")).toBe(v2)
    expect(fs.readFileSync(`${remoteAFile}.bak`, "utf8")).toBe(v1)
    expect(fs.readFileSync(remoteBFile, "utf8")).toBe(v2)

    const afterSync = await collectGlobalDataSync(hostStore, {
      passwordVaultFileOverride: localFile,
    })
    expect(afterSync.items[0]?.status).toBe("synced")
  })

  it("reports partial conflict when one target changed concurrently and supports remote -> local sync", async () => {
    const { hostStore, localFile, remoteAFile, remoteBFile, hostA, hostB } =
      await setup()

    const v1 = sampleEncrypted("v1")
    const v2 = sampleEncrypted("v2")
    const v3 = sampleEncrypted("v3-concurrent")
    const v1Etag = sha256Hex(Buffer.from(v1))
    const v2Etag = sha256Hex(Buffer.from(v2))

    fs.writeFileSync(localFile, v1)
    fs.writeFileSync(remoteAFile, v2)
    // Remote B 在确认后被并发改成 v3
    fs.writeFileSync(remoteBFile, v3)

    const partial = await executeGlobalDataSync(
      hostStore,
      {
        itemKey: "password-vault",
        sourceHostId: hostA.id,
        targetHostIds: ["local", hostB.id],
        expectedSourceEtag: v2Etag,
        targetExpectedEtags: {
          local: v1Etag,
          [hostB.id]: v1Etag,
        },
      },
      { passwordVaultFileOverride: localFile }
    )
    expect(partial.status).toBe(200)
    if (partial.status === 200) {
      expect(partial.data.status).toBe("partial")
      const localRes = partial.data.targets.find((t) => t.hostId === "local")
      const bRes = partial.data.targets.find((t) => t.hostId === hostB.id)
      expect(localRes?.outcome).toBe("succeeded")
      expect(localRes?.backedUp).toBe(true)
      expect(bRes?.outcome).toBe("conflict")
    }

    // 本机已更新为 v2 并保留 .bak；Remote B 保持 v3 未被误覆盖
    expect(fs.readFileSync(localFile, "utf8")).toBe(v2)
    expect(fs.readFileSync(`${localFile}.bak`, "utf8")).toBe(v1)
    expect(fs.readFileSync(remoteBFile, "utf8")).toBe(v3)
  })
})

describe("global data-sync (host-config)", () => {
  const dirs: string[] = []
  const closers: Array<() => Promise<void>> = []

  afterEach(async () => {
    for (const close of closers.splice(0)) {
      await close()
    }
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("uses canonical digest independent of sync_version and enforces optimistic lock on host config sync", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-hcsync-"))
    dirs.push(dir)
    const localStore = new HostStore(path.join(dir, "local.sqlite3"))
    const remoteStore = new HostStore(path.join(dir, "remote.sqlite3"))
    const localFile = path.join(dir, "vault.enc")

    const remoteApp = createDomainApp()
    remoteApp.route(
      "/",
      createHostsApp({
        store: remoteStore,
        lanScanner: {
          getPort: () => 51510,
          getRuntimeToken: () => "rt",
          getOverviewDiscovery: () => ({
            discovered: [],
            scannedSubnets: [],
            lastScannedAt: null,
          }),
          scanLan: async () => ({
            discovered: [],
            scannedSubnets: [],
            scannedAt: Date.now(),
          }),
        },
      })
    )
    const server = http.createServer(async (req, res) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        chunks.push(Buffer.from(chunk))
      }
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === "string") headers.set(k, v)
      }
      const method = req.method ?? "GET"
      const body =
        method === "GET" || method === "HEAD"
          ? undefined
          : Buffer.concat(chunks)
      const response = await remoteApp.request(
        `http://127.0.0.1${req.url ?? "/"}`,
        {
          method,
          headers,
          body: body ? new Uint8Array(body) : undefined,
        }
      )
      res.statusCode = response.status
      response.headers.forEach((value, key) => {
        res.setHeader(key, value)
      })
      res.end(Buffer.from(await response.arrayBuffer()))
    })
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve())
    )
    const addr = server.address()
    if (!addr || typeof addr === "string") throw new Error("bind failed")
    closers.push(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        )
    )

    // 同一份主机配置，sync_version 不同时 digest 仍完全一致
    const sharedHosts = [
      {
        host: "10.0.0.1",
        port: 51510,
        name: "Mac",
        source: "manual" as const,
        instanceId: "inst-1",
        enabled: true,
        position: 0,
        expiresAt: null,
        icon: null,
        iconColor: null,
        networkKind: null,
      },
      {
        host: "10.0.0.2",
        port: 51510,
        name: "Router",
        source: "manual" as const,
        instanceId: "inst-2",
        enabled: true,
        position: 1,
        expiresAt: null,
        icon: null,
        iconColor: null,
        networkKind: null,
      },
    ]
    expect(
      computeHostConfigDigest(sharedHosts, ["10.0.0.1:51510", "10.0.0.2:51510"])
    ).toBe(
      computeHostConfigDigest(
        [sharedHosts[1], sharedHosts[0]],
        ["10.0.0.1:51510", "10.0.0.2:51510"]
      )
    )

    // 模拟本机修改为 v1，远端也被独立修改为不同 v1（旧逻辑会静默丢弃）
    const remoteEntry = localStore.createRemoteHost({
      name: "Remote Node",
      host: "127.0.0.1",
      port: addr.port,
      source: "manual",
      instanceId: "remote-inst-1",
      enabled: true,
    })
    localStore.createRemoteHost({
      name: "Extra Node",
      host: "10.0.0.9",
      port: 51510,
      source: "manual",
      instanceId: "extra-inst-9",
      enabled: true,
    })
    localStore.bumpSyncVersion()
    remoteStore.createRemoteHost({
      name: "Remote Only Node",
      host: "10.0.0.8",
      port: 51510,
      source: "manual",
      instanceId: "only-inst-8",
      enabled: true,
    })
    remoteStore.bumpSyncVersion()

    const localSnap = await buildLocalSyncSnapshot(localStore, 51510)
    const remoteSnap = await buildLocalSyncSnapshot(remoteStore, 51510)
    expect(localSnap.digest).not.toBe(remoteSnap.digest)

    // 目标 digest 过期时拒绝覆盖（409 conflict）
    const conflictRes = await executeGlobalDataSync(
      localStore,
      {
        itemKey: "host-config",
        sourceHostId: "local",
        targetHostIds: [remoteEntry.id],
        expectedSourceEtag: localSnap.digest,
        targetExpectedEtags: {
          [remoteEntry.id]: "stale-digest",
        },
      },
      { port: 51510, passwordVaultFileOverride: localFile }
    )
    expect(conflictRes.status).toBe(200)
    if (conflictRes.status === 200) {
      expect(conflictRes.data.targets[0]?.outcome).toBe("conflict")
    }
    expect(
      remoteStore.listRemoteHosts().some((h) => h.host === "10.0.0.8")
    ).toBe(true)

    // 携带正确基线摘要执行同步，成功覆盖并保留 instanceId
    const okRes = await executeGlobalDataSync(
      localStore,
      {
        itemKey: "host-config",
        sourceHostId: "local",
        targetHostIds: [remoteEntry.id],
        expectedSourceEtag: localSnap.digest,
        targetExpectedEtags: {
          [remoteEntry.id]: remoteSnap.digest,
        },
      },
      { port: 51510, passwordVaultFileOverride: localFile }
    )
    expect(okRes.status).toBe(200)
    if (okRes.status === 200) {
      expect(okRes.data.targets[0]?.outcome).toBe("succeeded")
    }
    const extraOnRemote = remoteStore
      .listRemoteHosts()
      .find((h) => h.host === "10.0.0.9")
    expect(extraOnRemote?.instanceId).toBe("extra-inst-9")
    expect(
      remoteStore.listRemoteHosts().some((h) => h.host === "10.0.0.8")
    ).toBe(false)
  })
})
