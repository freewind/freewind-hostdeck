import type { Server as HttpServer, IncomingMessage } from "node:http"
import net from "node:net"
import type { Duplex } from "node:stream"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import {
  computeWebSocketAccept,
  type DecodedWsFrame,
  decodeWebSocketFrame,
  encodeWebSocketFrame,
} from "@server/ios/vnc-ws-bridge"
import { resolveLinuxQqVncPort } from "./service"

const VNC_WS_PATTERN = /^\/api\/linux-qq\/instances\/([^/]+)\/vnc-ws$/
const SAFE_INSTANCE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/

const rejectUpgrade = (
  socket: Duplex,
  statusCode: number,
  message: string
): void => {
  if (!socket.destroyed) {
    socket.write(
      `HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
    )
    socket.destroy()
  }
}

/**
 * 匹配并接管 /api/linux-qq/instances/:name/vnc-ws 的 HTTP Upgrade 请求。
 * 仅允许代理到本机 127.0.0.1 映射的容器 VNC 端口，避免将无密码 VNC 暴露到局域网。
 */
export const handleLinuxQqVncUpgrade = (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer
): boolean => {
  const urlPath = (req.url ?? "").split("?")[0] ?? ""
  const match = VNC_WS_PATTERN.exec(urlPath)
  if (!match?.[1]) return false

  let name = ""
  try {
    name = decodeURIComponent(match[1])
  } catch {
    rejectUpgrade(socket, 400, "Invalid Instance Name")
    return true
  }
  if (!SAFE_INSTANCE_NAME.test(name)) {
    rejectUpgrade(socket, 400, "Invalid Instance Name")
    return true
  }

  const clientKey = req.headers["sec-websocket-key"]
  if (typeof clientKey !== "string" || !clientKey.trim()) {
    rejectUpgrade(socket, 400, "Missing WebSocket Key")
    return true
  }

  const requestedProtocol = req.headers["sec-websocket-protocol"]
  const hasBinaryProto =
    typeof requestedProtocol === "string" &&
    requestedProtocol
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .includes("binary")

  void resolveLinuxQqVncPort(name)
    .then((vncPort) => {
      if (socket.destroyed) return
      if (!vncPort) {
        rejectUpgrade(socket, 404, "Linux QQ VNC Not Running")
        return
      }
      const accept = computeWebSocketAccept(clientKey)
      const responseHeaders = [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        ...(hasBinaryProto ? ["Sec-WebSocket-Protocol: binary"] : []),
        "\r\n",
      ]
      socket.write(responseHeaders.join("\r\n"))

      const tcp = net.createConnection({
        host: "127.0.0.1",
        port: vncPort,
      })
      tcp.setNoDelay(true)
      if ("setNoDelay" in socket && typeof socket.setNoDelay === "function") {
        socket.setNoDelay(true)
      }

      let closed = false
      const closeBoth = (wsCloseCode?: number): void => {
        if (closed) return
        closed = true
        if (wsCloseCode && !socket.destroyed) {
          const codeBuf = Buffer.allocUnsafe(2)
          codeBuf.writeUInt16BE(wsCloseCode, 0)
          try {
            socket.write(encodeWebSocketFrame(codeBuf, 0x8))
          } catch {
            // 忽略已断开 socket 的写入错误
          }
        }
        if (!tcp.destroyed) tcp.destroy()
        if (!socket.destroyed) socket.end()
      }

      tcp.on("data", (chunk: Buffer) => {
        if (closed || socket.destroyed) return
        const ok = socket.write(encodeWebSocketFrame(chunk, 0x2))
        if (!ok) {
          tcp.pause()
          socket.once("drain", () => {
            if (!closed && !tcp.destroyed) tcp.resume()
          })
        }
      })
      tcp.on("error", () => closeBoth(1011))
      tcp.on("close", () => closeBoth(1000))

      let rxBuffer: Buffer = Buffer.alloc(0)
      let fragChunks: Buffer[] = []
      let fragOpcode: number | null = null

      const consumeBuffer = (incoming: Buffer): void => {
        if (incoming.length > 0) {
          rxBuffer =
            rxBuffer.length === 0
              ? incoming
              : Buffer.concat([rxBuffer, incoming])
        }
        for (;;) {
          let frame: DecodedWsFrame | null
          try {
            frame = decodeWebSocketFrame(rxBuffer)
          } catch {
            closeBoth(1009)
            return
          }
          if (!frame) break
          rxBuffer = rxBuffer.subarray(frame.bytesConsumed)

          if (frame.opcode === 0x8) {
            closeBoth(1000)
            return
          }
          if (frame.opcode === 0x9) {
            if (!socket.destroyed) {
              socket.write(encodeWebSocketFrame(frame.payload, 0xa))
            }
            continue
          }
          if (frame.opcode === 0xa) continue

          if (frame.opcode === 0x0) {
            if (fragOpcode !== null) {
              fragChunks.push(frame.payload)
              if (frame.fin) {
                const merged = Buffer.concat(fragChunks)
                fragChunks = []
                fragOpcode = null
                if (!tcp.destroyed) tcp.write(merged)
              }
            }
            continue
          }

          if (!frame.fin) {
            fragOpcode = frame.opcode
            fragChunks = [frame.payload]
            continue
          }

          if (!tcp.destroyed) {
            const ok = tcp.write(frame.payload)
            if (!ok) {
              socket.pause()
              tcp.once("drain", () => {
                if (!closed && !socket.destroyed) socket.resume()
              })
            }
          }
        }
      }

      if (head.length > 0) consumeBuffer(Buffer.from(head))
      socket.on("data", (chunk: Buffer) => {
        if (!closed) consumeBuffer(chunk)
      })
      socket.on("error", () => closeBoth())
      socket.on("close", () => closeBoth())
    })
    .catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`解析 Linux QQ(${name}) VNC 端口失败：${detail}`, {
        tag: "linux-qq",
        extra: { instance: name },
      })
      const status =
        error instanceof PublicOperationError &&
        (error.status === 403 || error.status === 404)
          ? error.status
          : 502
      rejectUpgrade(socket, status, "Failed To Resolve VNC Port")
    })

  return true
}

const attachedServers = new WeakSet<HttpServer>()

/** 在 Node HTTP Server 上挂载 Linux QQ VNC WebSocket 代理（幂等）。 */
export const attachLinuxQqVncWsBridge = (server: HttpServer): void => {
  if (attachedServers.has(server)) return
  attachedServers.add(server)
  server.on("upgrade", (req, socket, head) => {
    handleLinuxQqVncUpgrade(req, socket, head)
  })
}
