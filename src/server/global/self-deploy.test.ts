import { createHash } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { createDomainApp } from "@server/common/hono"
import { HostStore } from "@server/hosts/store"
import { ApiPath } from "@shared/api-path"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, describe, expect, it } from "vitest"
import {
  collectGlobalSelfDeploy,
  getSelfDeployJob,
  partitionRemoteTargetsByRelay,
  readSelfDeployNodeInfo,
  registerSelfDeployEndpoints,
  startSelfDeploySyncJob,
} from "./self-deploy"

const tempDirs: string[] = []
const tempServers: http.Server[] = []

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-self-deploy-"))
  tempDirs.push(dir)
  return dir
}

const makeHostStore = (dir: string): HostStore =>
  new HostStore(path.join(dir, "settings.sqlite3"))

const listenMockServer = async (
  handler: http.RequestListener
): Promise<{ port: number; close: () => Promise<void> }> => {
  const server = http.createServer(handler)
  tempServers.push(server)
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("无法获取 mock 服务端口")
  }
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  }
}

afterEach(async () => {
  while (tempServers.length > 0) {
    const server = tempServers.pop()
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("self-deploy", () => {
  it("readSelfDeployNodeInfo 在源码模式下返回正确形态且不允许覆盖", async () => {
    const info = await readSelfDeployNodeInfo()
    expect(info.runtimeMode).toBe("source")
    expect(info.canReceiveBundle).toBe(false)
    expect(info.canBuildBundle).toBe(true)
    expect(
      info.bundlePath.endsWith(path.join("dist-router", "hostdeck.mjs"))
    ).toBe(true)
  })

  it("源码模式下 POST /api/self-deploy/bundle 拒绝在线覆盖并返回 409", async () => {
    const app = createDomainApp()
    registerSelfDeployEndpoints(app)

    const res = await app.request(ApiPath.selfDeployBundle, {
      method: "POST",
      body: "console.log('test')",
    })
    expect(res.status).toBe(409)
    const body = (await res.json()) as { message: string }
    expect(body.message).toContain("源码")
  })

  it("collectGlobalSelfDeploy 对旧版本 404 节点回退读取 /api/health 并标明不支持在线同步", async () => {
    const dir = makeTempDir()
    const store = makeHostStore(dir)
    const mock = await listenMockServer((req, res) => {
      if (req.url === ApiPath.selfDeployInfo) {
        res.statusCode = 404
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify({ message: "not found" }))
        return
      }
      if (req.url === ApiPath.health) {
        res.statusCode = 200
        res.setHeader("content-type", "application/json")
        res.end(
          JSON.stringify({
            ok: true,
            version: "0.0.1+oldsha",
            builtAt: 1_700_000_000_000,
          })
        )
        return
      }
      res.statusCode = 404
      res.end()
    })

    store.createRemoteHost({
      name: "legacy-node",
      host: "127.0.0.1",
      port: mock.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    const result = await collectGlobalSelfDeploy(store)
    const remote = result.hosts.find((item) => item.name === "legacy-node")
    expect(remote).toBeDefined()
    expect(remote?.reachable).toBe(true)
    expect(remote?.supported).toBe(false)
    expect(remote?.version).toBe("0.0.1+oldsha")
    expect(remote?.builtAt).toBe(1_700_000_000_000)
    expect(remote?.error).toContain("版本较旧")
    store.close()
  })

  it("startSelfDeploySyncJob 拒绝远端源与目标相同或未知主机", () => {
    const dir = makeTempDir()
    const store = makeHostStore(dir)
    const remote = store.createRemoteHost({
      name: "remote-src",
      host: "127.0.0.1",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    expect(() =>
      startSelfDeploySyncJob(store, {
        sourceHostId: remote.id,
        targetHostIds: [remote.id],
        restart: true,
      })
    ).toThrowError(/至少选择一台/)

    expect(() =>
      startSelfDeploySyncJob(store, {
        sourceHostId: "missing-source",
        targetHostIds: [LOCAL_HOST_ID],
        restart: true,
      })
    ).toThrowError(/源主机不存在/)

    store.close()
  })

  it("startSelfDeploySyncJob 允许本机源码源包含自身目标，且严格在远程目标完成后才执行本机", async () => {
    const dir = makeTempDir()
    const store = makeHostStore(dir)
    let remoteUploadFinishedAt = 0

    const targetMock = await listenMockServer((req, res) => {
      if (req.url === ApiPath.selfDeployInfo && req.method === "GET") {
        res.statusCode = 200
        res.setHeader("content-type", "application/json")
        res.end(
          JSON.stringify({
            version: "0.0.1+old",
            builtAt: 1_700_000_000_000,
            platform: "linux",
            runtimeMode: "bundle",
            bundlePath: "/opt/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 100,
            bundleMtimeMs: 1_700_000_000_000,
            bundleSha256: "abc",
            bundleVersion: "0.0.1+old",
            bundleBuiltAt: 1_700_000_000_000,
            canBuildBundle: false,
            canReceiveBundle: true,
            restartMethod: "systemd-exit",
            managedBySupervisor: true,
          })
        )
        return
      }
      if (
        req.url?.startsWith(ApiPath.selfDeployBundle) &&
        req.method === "POST"
      ) {
        req.on("data", () => undefined)
        req.on("end", () => {
          setTimeout(() => {
            remoteUploadFinishedAt = Date.now()
            res.statusCode = 200
            res.setHeader("content-type", "application/json")
            res.end(
              JSON.stringify({
                message: "已替换 hostdeck.mjs（未重启）",
                restarting: false,
              })
            )
          }, 50)
        })
        return
      }
      res.statusCode = 404
      res.end()
    })

    const dstHost = store.createRemoteHost({
      name: "remote-node",
      host: "127.0.0.1",
      port: targetMock.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    // 传入本机在第一位，验证后端仍严格先完成远程目标再处理本机
    const created = startSelfDeploySyncJob(store, {
      sourceHostId: LOCAL_HOST_ID,
      targetHostIds: [LOCAL_HOST_ID, dstHost.id],
      restart: false,
    })

    const deadline = Date.now() + 10_000
    let finalJob = getSelfDeployJob(created.jobId)
    while (finalJob?.status === "running" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      finalJob = getSelfDeployJob(created.jobId)
    }

    const remoteTarget = finalJob?.targets.find((t) => t.hostId === dstHost.id)
    const localTarget = finalJob?.targets.find(
      (t) => t.hostId === LOCAL_HOST_ID
    )
    expect(finalJob?.status).toBe("succeeded")
    expect(remoteUploadFinishedAt).toBeGreaterThan(0)
    expect(remoteTarget?.status).toBe("succeeded")
    expect(localTarget?.status).toBe("succeeded")
    expect(localTarget?.message).toContain("未重启")
    expect(localTarget?.startedAt).toBeGreaterThanOrEqual(
      remoteTarget?.finishedAt ?? 0
    )
    store.close()
  })

  it("startSelfDeploySyncJob 能从远端拉取单文件、校验 SHA-256、推送目标并轮询确认新版本", async () => {
    const dir = makeTempDir()
    const store = makeHostStore(dir)
    const payload = Buffer.from("// fake hostdeck bundle v2\n")
    const sha256 = createHash("sha256").update(payload).digest("hex")
    let targetReceived = false
    let targetReceivedSha = ""
    let healthChecks = 0

    const sourceMock = await listenMockServer((req, res) => {
      if (req.url === ApiPath.selfDeployBundle && req.method === "GET") {
        res.statusCode = 200
        res.setHeader("content-type", "application/octet-stream")
        res.setHeader("content-length", String(payload.byteLength))
        res.setHeader("x-hostdeck-bundle-sha256", sha256)
        res.setHeader("x-hostdeck-bundle-version", "0.0.1+newsha")
        res.setHeader("x-hostdeck-bundle-built-at", "1700000099000")
        res.end(payload)
        return
      }
      res.statusCode = 404
      res.end()
    })

    const targetMock = await listenMockServer((req, res) => {
      if (
        req.url?.startsWith(ApiPath.selfDeployBundle) &&
        req.method === "POST"
      ) {
        const chunks: Buffer[] = []
        req.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
        req.on("end", () => {
          const received = Buffer.concat(chunks)
          targetReceived = true
          targetReceivedSha = createHash("sha256")
            .update(received)
            .digest("hex")
          res.statusCode = 200
          res.setHeader("content-type", "application/json")
          res.end(
            JSON.stringify({
              message: "已替换 hostdeck.mjs 并触发重启",
              restarting: true,
              sha256: targetReceivedSha,
              size: received.byteLength,
              restartMethod: "systemd-exit",
            })
          )
        })
        return
      }
      if (req.url === ApiPath.health) {
        healthChecks += 1
        res.statusCode = 200
        res.setHeader("content-type", "application/json")
        res.end(
          JSON.stringify({
            ok: true,
            version: "0.0.1+newsha",
            builtAt: 1_700_000_099_000,
          })
        )
        return
      }
      res.statusCode = 404
      res.end()
    })

    const srcHost = store.createRemoteHost({
      name: "source-node",
      host: "127.0.0.1",
      port: sourceMock.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })
    const dstHost = store.createRemoteHost({
      name: "target-node",
      host: "127.0.0.1",
      port: targetMock.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    const created = startSelfDeploySyncJob(store, {
      sourceHostId: srcHost.id,
      targetHostIds: [dstHost.id],
      restart: true,
    })
    expect(created.status).toBe("running")

    const deadline = Date.now() + 10_000
    let finalJob = getSelfDeployJob(created.jobId)
    while (finalJob?.status === "running" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      finalJob = getSelfDeployJob(created.jobId)
    }

    expect(targetReceived).toBe(true)
    expect(targetReceivedSha).toBe(sha256)
    expect(healthChecks).toBeGreaterThanOrEqual(1)
    expect(finalJob?.status).toBe("succeeded")
    expect(finalJob?.bundleSha256).toBe(sha256)
    expect(finalJob?.targets[0]?.status).toBe("succeeded")
    expect(finalJob?.targets[0]?.verifiedVersion).toBe("0.0.1+newsha")
    store.close()
  })

  it("partitionRemoteTargetsByRelay 将担任中转的节点排在第二批，避免提前重启断连", () => {
    const router = {
      id: "router",
      name: "Router",
      isLocal: false as const,
      host: "192.168.1.2",
      port: 51510,
    }
    const ali = {
      id: "ali",
      name: "ali-server",
      isLocal: false as const,
      host: "10.100.0.5",
      port: 51510,
    }
    const dedione = {
      id: "dedione",
      name: "dedione",
      isLocal: false as const,
      host: "10.100.0.1",
      port: 51510,
    }
    const debian = {
      id: "debian",
      name: "debian-e3",
      isLocal: false as const,
      host: "192.168.1.82",
      port: 51510,
    }

    const relayMap = new Map<string, string | null>([
      ["router", null],
      ["ali", "http://192.168.1.2:51510"],
      ["dedione", "http://192.168.1.2:51510"],
      ["debian", null],
    ])

    const { regularTargets, relayTargets } = partitionRemoteTargetsByRelay(
      [router, ali, dedione, debian],
      relayMap
    )
    expect(regularTargets.map((t) => t.id)).toEqual([
      "ali",
      "dedione",
      "debian",
    ])
    expect(relayTargets.map((t) => t.id)).toEqual(["router"])
  })
})
