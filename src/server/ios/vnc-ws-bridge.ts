import { createHash } from "node:crypto"
import type { Server as HttpServer, IncomingMessage } from "node:http"
import net from "node:net"
import type { Duplex } from "node:stream"
import { getIosStore, type IosStore } from "./store"

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
const VNC_WS_PATTERN = /^\/api\/ios\/devices\/([^/]+)\/vnc-ws$/
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024

/** 计算 RFC 6455 Sec-WebSocket-Accept 响应头。 */
export const computeWebSocketAccept = (clientKey: string): string =>
  createHash("sha1")
    .update(clientKey.trim() + WS_GUID)
    .digest("base64")

/** 编码服务端发往浏览器的非掩码 WebSocket 帧。 */
export const encodeWebSocketFrame = (
  payload: Buffer,
  opcode: number = 0x2
): Buffer => {
  const len = payload.length
  if (len < 126) {
    const header = Buffer.allocUnsafe(2)
    header[0] = 0x80 | opcode
    header[1] = len
    return Buffer.concat([header, payload])
  }
  if (len < 65536) {
    const header = Buffer.allocUnsafe(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(len, 2)
    return Buffer.concat([header, payload])
  }
  const header = Buffer.allocUnsafe(10)
  header[0] = 0x80 | opcode
  header[1] = 127
  header.writeBigUInt64BE(BigInt(len), 2)
  return Buffer.concat([header, payload])
}

export type DecodedWsFrame = {
  fin: boolean
  opcode: number
  payload: Buffer
  bytesConsumed: number
}

/** 从缓冲区尝试解出一帧完整的 WebSocket 数据；数据不足时返回 null。 */
export const decodeWebSocketFrame = (buf: Buffer): DecodedWsFrame | null => {
  if (buf.length < 2) return null
  const first = buf[0] ?? 0
  const second = buf[1] ?? 0
  const fin = (first & 0x80) !== 0
  const opcode = first & 0x0f
  const masked = (second & 0x80) !== 0
  let payloadLen = second & 0x7f
  let offset = 2

  if (payloadLen === 126) {
    if (buf.length < 4) return null
    payloadLen = buf.readUInt16BE(2)
    offset = 4
  } else if (payloadLen === 127) {
    if (buf.length < 10) return null
    const bigLen = buf.readBigUInt64BE(2)
    if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
      throw new Error("WebSocket frame exceeds maximum allowed size")
    }
    payloadLen = Number(bigLen)
    offset = 10
  }

  const maskLen = masked ? 4 : 0
  if (buf.length < offset + maskLen + payloadLen) return null

  const payload = Buffer.allocUnsafe(payloadLen)
  if (masked) {
    const maskStart = offset
    const dataStart = offset + 4
    for (let i = 0; i < payloadLen; i += 1) {
      payload[i] = (buf[dataStart + i] ?? 0) ^ (buf[maskStart + (i & 3)] ?? 0)
    }
  } else {
    buf.copy(payload, 0, offset, offset + payloadLen)
  }

  return {
    fin,
    opcode,
    payload,
    bytesConsumed: offset + maskLen + payloadLen,
  }
}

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

/** 匹配并接管 /api/ios/devices/:id/vnc-ws 的 HTTP Upgrade 请求。 */
export const handleIosVncUpgrade = (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  store: IosStore = getIosStore()
): boolean => {
  const urlPath = (req.url ?? "").split("?")[0] ?? ""
  const match = VNC_WS_PATTERN.exec(urlPath)
  if (!match?.[1]) return false

  const deviceId = decodeURIComponent(match[1])
  const device = store.getDevice(deviceId)
  if (!device) {
    rejectUpgrade(socket, 404, "Device Not Found")
    return true
  }
  if (device.vncEngine === "none" || !device.vncPort) {
    rejectUpgrade(socket, 400, "VNC Not Configured")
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
    host: device.host,
    port: device.vncPort,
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
        // 忽略已断开的 socket 写入错误
      }
    }
    if (!tcp.destroyed) tcp.destroy()
    if (!socket.destroyed) socket.end()
  }

  // TCP (RFB server) -> WebSocket (browser noVNC)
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

  // WebSocket (browser noVNC) -> TCP (RFB server)
  let rxBuffer: Buffer = Buffer.alloc(0)
  let fragChunks: Buffer[] = []
  let fragOpcode: number | null = null

  const consumeBuffer = (incoming: Buffer): void => {
    if (incoming.length > 0) {
      rxBuffer =
        rxBuffer.length === 0 ? incoming : Buffer.concat([rxBuffer, incoming])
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

      // 控制帧（0x8 close / 0x9 ping / 0xa pong）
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

  if (head.length > 0) {
    consumeBuffer(Buffer.from(head))
  }
  socket.on("data", (chunk: Buffer) => {
    if (!closed) consumeBuffer(chunk)
  })
  socket.on("error", () => closeBoth())
  socket.on("close", () => closeBoth())

  return true
}

const attachedServers = new WeakSet<HttpServer>()

/** 在 Node HTTP Server 上挂载 iOS VNC WebSocket 代理（幂等）。 */
export const attachIosVncWsBridge = (
  server: HttpServer,
  store?: IosStore
): void => {
  if (attachedServers.has(server)) return
  attachedServers.add(server)
  server.on("upgrade", (req, socket, head) => {
    handleIosVncUpgrade(req, socket, head, store)
  })
}
