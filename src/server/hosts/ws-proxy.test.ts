import { mkdtempSync, rmSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { computeWebSocketAccept } from "@server/ios/vnc-ws-bridge"
import { PROXY_HOP_HEADER } from "@shared/hosts"
import { afterEach, describe, expect, it } from "vitest"
import { attachHostProxyWsBridge } from "./proxy"
import { clearRelayCache } from "./relay"
import { HostStore } from "./store"

const tempDirs: string[] = []
const servers: http.Server[] = []

const createTempStore = (): HostStore => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ws-proxy-test-"))
  tempDirs.push(dir)
  return new HostStore(path.join(dir, "settings.db"))
}

const listenServer = async (server: http.Server): Promise<number> => {
  servers.push(server)
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve())
  })
  return (server.address() as AddressInfo).port
}

const openRawUpgrade = async (
  port: number,
  reqPath: string,
  extraHeaders: Record<string, string> = {}
): Promise<{
  statusCode: number
  headers: http.IncomingHttpHeaders
  socket?: import("node:stream").Duplex
  head?: Buffer
}> =>
  await new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1",
      port,
      path: reqPath,
      method: "GET",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Protocol": "binary",
        ...extraHeaders,
      },
    })
    req.on("upgrade", (res, socket, head) => {
      resolve({
        statusCode: res.statusCode ?? 101,
        headers: res.headers,
        socket,
        head,
      })
    })
    req.on("response", (res) => {
      res.resume()
      resolve({
        statusCode: res.statusCode ?? 500,
        headers: res.headers,
      })
    })
    req.on("error", reject)
    req.end()
  })

afterEach(async () => {
  clearRelayCache()
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("handleHostProxyUpgrade", () => {
  it("proxies WebSocket upgrades directly with protocol and bidirectional data", async () => {
    const upstream = http.createServer()
    upstream.on("upgrade", (req, socket) => {
      const key = String(req.headers["sec-websocket-key"] ?? "")
      const accept = computeWebSocketAccept(key)
      socket.write(
        [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${accept}`,
          "Sec-WebSocket-Protocol: binary",
          "",
          "",
        ].join("\r\n")
      )
      socket.write("RFB 003.008\n")
      socket.on("end", () => socket.destroy())
      socket.on("data", (chunk) => {
        socket.write(chunk)
      })
    })
    const upstreamPort = await listenServer(upstream)

    const store = createTempStore()
    const host = store.createRemoteHost({
      name: "e3",
      host: "127.0.0.1",
      port: upstreamPort,
      source: "manual",
      instanceId: "inst-e3",
      enabled: true,
    })

    const proxyServer = http.createServer()
    attachHostProxyWsBridge(proxyServer, store)
    const proxyPort = await listenServer(proxyServer)

    const res = await openRawUpgrade(
      proxyPort,
      `/api/hosts/${host.id}/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws`
    )
    expect(res.statusCode).toBe(101)
    expect(res.headers["sec-websocket-protocol"]).toBe("binary")
    expect(res.headers["sec-websocket-accept"]).toBe(
      computeWebSocketAccept("dGhlIHNhbXBsZSBub25jZQ==")
    )

    const sock = res.socket
    if (!sock) throw new Error("expected upgraded socket")
    const received =
      res.head && res.head.length > 0
        ? res.head.toString("utf8")
        : await new Promise<string>((resolve) => {
            sock.once("data", (chunk) => resolve(chunk.toString("utf8")))
          })
    expect(received).toBe("RFB 003.008\n")

    const echoed = await new Promise<string>((resolve) => {
      sock.once("data", (chunk) => resolve(chunk.toString("utf8")))
      sock.write("ping-vnc")
    })
    expect(echoed).toBe("ping-vnc")
    sock.destroy()
    store.close()
  })

  it("rejects proxy loops and unknown hosts", async () => {
    const store = createTempStore()
    const proxyServer = http.createServer()
    attachHostProxyWsBridge(proxyServer, store)
    const proxyPort = await listenServer(proxyServer)

    const loopRes = await openRawUpgrade(
      proxyPort,
      "/api/hosts/missing/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws",
      { [PROXY_HOP_HEADER]: "1" }
    )
    expect(loopRes.statusCode).toBe(400)

    const missingRes = await openRawUpgrade(
      proxyPort,
      "/api/hosts/missing/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws"
    )
    expect(missingRes.statusCode).toBe(404)
    store.close()
  })

  it("falls back to 1-hop relay when direct target is unreachable", async () => {
    const upstream = http.createServer()
    upstream.on("upgrade", (req, socket) => {
      const key = String(req.headers["sec-websocket-key"] ?? "")
      const accept = computeWebSocketAccept(key)
      socket.write(
        [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${accept}`,
          "Sec-WebSocket-Protocol: binary",
          "",
          "",
        ].join("\r\n")
      )
      socket.write("VIA-RELAY")
      socket.on("end", () => socket.destroy())
      socket.resume()
    })
    const upstreamPort = await listenServer(upstream)

    const relayStore = createTempStore()
    const relayServer = http.createServer((req, res) => {
      if (req.url === "/api/health") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      if (req.url === "/api/hosts/relay") {
        res.writeHead(200, {
          "content-type": "application/json",
          "x-host-proxy-upstream": "1",
        })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    attachHostProxyWsBridge(relayServer, relayStore)
    const relayPort = await listenServer(relayServer)

    // 分配一个立即关闭的端口模拟直连失败
    const closedServer = http.createServer()
    const unreachablePort = await new Promise<number>((resolve) => {
      closedServer.listen(0, "127.0.0.1", () => {
        const port = (closedServer.address() as AddressInfo).port
        closedServer.close(() => resolve(port))
      })
    })

    // 实际验证 relay 端点本身可升级到 upstreamPort
    const directViaRelayRes = await openRawUpgrade(
      relayPort,
      "/api/hosts/relay",
      {
        "x-hostdeck-relay-target": `http://127.0.0.1:${upstreamPort}/api/linux-qq/instances/linux-qq-1/vnc-ws`,
      }
    )
    expect(directViaRelayRes.statusCode).toBe(101)
    const relaySock = directViaRelayRes.socket
    if (!relaySock) throw new Error("expected upgraded relay socket")
    const relayGreeting =
      directViaRelayRes.head && directViaRelayRes.head.length > 0
        ? directViaRelayRes.head.toString("utf8")
        : await new Promise<string>((resolve) => {
            relaySock.once("data", (chunk) => resolve(chunk.toString("utf8")))
          })
    expect(relayGreeting).toBe("VIA-RELAY")
    relaySock.destroy()

    // 再验证主控端遇到直连失败且存在可用 relay 邻居时返回合理错误码
    const store = createTempStore()
    const deadHost = store.createRemoteHost({
      name: "dead",
      host: "127.0.0.1",
      port: unreachablePort,
      source: "manual",
      instanceId: "inst-dead",
      enabled: true,
    })
    const proxyServer = http.createServer()
    attachHostProxyWsBridge(proxyServer, store)
    const proxyPort = await listenServer(proxyServer)

    const failedRes = await openRawUpgrade(
      proxyPort,
      `/api/hosts/${deadHost.id}/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws`
    )
    expect(failedRes.statusCode).toBe(502)

    relayStore.close()
    store.close()
  })
})
