import type {
  Fail2banJail,
  SshHardening,
  WireguardPingResult,
  XrayInboundSummary,
} from "@shared/api-contract"

export type ParsedWgConfig = {
  address: string | null
  listenPort: number | null
  peerLabels: Record<string, string>
  peerAllowedIps: Record<string, string[]>
}

export type ParsedWgDumpPeer = {
  publicKey: string
  endpoint: string | null
  allowedIps: string[]
  latestHandshakeAt: number | null
  handshakeAgeSec: number | null
  online: boolean
  rxBytes: number
  txBytes: number
  persistentKeepalive: number | null
}

export type ParsedWgDumpInterface = {
  name: string
  publicKey: string | null
  listenPort: number | null
  peers: ParsedWgDumpPeer[]
}

const PEER_ONLINE_THRESHOLD_SEC = 180

const parsePositiveInt = (raw: string | undefined): number | null => {
  if (!raw) return null
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num >= 0 ? num : null
}

/** 解析 wg*.conf：只取 Address、ListenPort 与 Peer 备注/AllowedIPs，绝不保留 PrivateKey。 */
export const parseWgConfigText = (raw: string): ParsedWgConfig => {
  let section: "none" | "interface" | "peer" = "none"
  let address: string | null = null
  let listenPort: number | null = null
  let pendingComment: string | null = null
  let currentPeerLabel: string | null = null
  let currentPeerPub: string | null = null
  let currentPeerAllowed: string[] = []
  const peerLabels: Record<string, string> = {}
  const peerAllowedIps: Record<string, string[]> = {}

  const flushPeer = (): void => {
    if (currentPeerPub) {
      if (currentPeerLabel) peerLabels[currentPeerPub] = currentPeerLabel
      if (currentPeerAllowed.length > 0) {
        peerAllowedIps[currentPeerPub] = currentPeerAllowed
      }
    }
    currentPeerLabel = null
    currentPeerPub = null
    currentPeerAllowed = []
  }

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      pendingComment = null
      continue
    }
    if (line.startsWith("#")) {
      const text = line.replace(/^#+\s*/, "").trim()
      if (text) pendingComment = text
      continue
    }
    const lower = line.toLowerCase()
    if (lower === "[interface]") {
      flushPeer()
      section = "interface"
      pendingComment = null
      continue
    }
    if (lower === "[peer]") {
      flushPeer()
      section = "peer"
      currentPeerLabel = pendingComment
      pendingComment = null
      continue
    }
    const eqIdx = line.indexOf("=")
    if (eqIdx === -1) continue
    const key = line.slice(0, eqIdx).trim().toLowerCase()
    const value = line.slice(eqIdx + 1).trim()
    pendingComment = null

    if (section === "interface") {
      if (key === "address" && value) address = value
      else if (key === "listenport") listenPort = parsePositiveInt(value)
    } else if (section === "peer") {
      if (key === "publickey" && value) {
        currentPeerPub = value
      } else if (key === "allowedips" && value) {
        currentPeerAllowed = value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      }
    }
  }
  flushPeer()

  return { address, listenPort, peerLabels, peerAllowedIps }
}

/** 解析 `wg show all dump` 输出（Tab 分隔；接口行 5 列，Peer 行 9 列）。 */
export const parseWgDump = (
  raw: string,
  nowSec = Math.floor(Date.now() / 1000)
): ParsedWgDumpInterface[] => {
  const byName = new Map<string, ParsedWgDumpInterface>()

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    const cols = line.split("\t")
    const name = cols[0]?.trim()
    if (!name) continue

    if (cols.length === 5) {
      // iface, private-key, public-key, listen-port, fwmark
      const pubKey = cols[2] && cols[2] !== "(none)" ? cols[2] : null
      const port = parsePositiveInt(cols[3])
      byName.set(name, {
        name,
        publicKey: pubKey,
        listenPort: port && port > 0 ? port : null,
        peers: byName.get(name)?.peers ?? [],
      })
    } else if (cols.length >= 9) {
      // iface, pubkey, preshared-key, endpoint, allowed-ips, latest-handshake, rx, tx, keepalive
      let iface = byName.get(name)
      if (!iface) {
        iface = { name, publicKey: null, listenPort: null, peers: [] }
        byName.set(name, iface)
      }
      const endpoint = cols[3] && cols[3] !== "(none)" ? cols[3] : null
      const allowedIps =
        cols[4] && cols[4] !== "(none)"
          ? cols[4]
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
          : []
      const hs = parsePositiveInt(cols[5])
      const latestHandshakeAt = hs && hs > 0 ? hs : null
      const handshakeAgeSec =
        latestHandshakeAt !== null
          ? Math.max(0, nowSec - latestHandshakeAt)
          : null
      const rxBytes = parsePositiveInt(cols[6]) ?? 0
      const txBytes = parsePositiveInt(cols[7]) ?? 0
      const persistentKeepalive =
        cols[8] && cols[8] !== "off" ? parsePositiveInt(cols[8]) : null

      iface.peers.push({
        publicKey: cols[1] ?? "",
        endpoint,
        allowedIps,
        latestHandshakeAt,
        handshakeAgeSec,
        online:
          handshakeAgeSec !== null &&
          handshakeAgeSec <= PEER_ONLINE_THRESHOLD_SEC,
        rxBytes,
        txBytes,
        persistentKeepalive,
      })
    }
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** 从 Xray config.json 提取脱敏后的 inbound 摘要，绝不返回 privateKey / uuid / shortIds。 */
export const parseXrayConfigSummary = (raw: string): XrayInboundSummary[] => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.inbounds)) return []

  const results: XrayInboundSummary[] = []
  for (const item of parsed.inbounds) {
    if (!isRecord(item)) continue
    const protocol =
      typeof item.protocol === "string" ? item.protocol : "unknown"
    const tag = typeof item.tag === "string" ? item.tag : null
    const listen = typeof item.listen === "string" ? item.listen : null
    const port =
      typeof item.port === "number" && Number.isInteger(item.port)
        ? item.port
        : null

    let security: string | null = null
    let serverNames: string[] = []
    let minClientVer: string | null = null

    if (isRecord(item.streamSettings)) {
      if (typeof item.streamSettings.security === "string") {
        security = item.streamSettings.security
      }
      if (isRecord(item.streamSettings.realitySettings)) {
        const rs = item.streamSettings.realitySettings
        if (Array.isArray(rs.serverNames)) {
          serverNames = rs.serverNames.filter(
            (name): name is string => typeof name === "string"
          )
        }
        if (typeof rs.minClientVer === "string") {
          minClientVer = rs.minClientVer
        }
      }
    }

    results.push({
      tag,
      listen,
      port,
      protocol,
      security,
      serverNames,
      minClientVer,
    })
  }
  return results
}

export const parseFail2banJailStatus = (
  jailName: string,
  raw: string
): Fail2banJail => {
  const numAfter = (label: RegExp): number => {
    const match = raw.match(label)
    return match?.[1] ? (parsePositiveInt(match[1]) ?? 0) : 0
  }
  const bannedListMatch = raw.match(/Banned IP list:\s*(.*)$/m)
  const bannedIps = bannedListMatch?.[1]
    ? bannedListMatch[1]
        .trim()
        .split(/\s+/)
        .filter((ip) => ip !== "")
    : []

  return {
    name: jailName,
    currentlyFailed: numAfter(/Currently failed:\s*(\d+)/),
    totalFailed: numAfter(/Total failed:\s*(\d+)/),
    currentlyBanned: numAfter(/Currently banned:\s*(\d+)/),
    totalBanned: numAfter(/Total banned:\s*(\d+)/),
    bannedIps,
  }
}

export const parseFail2banJailList = (raw: string): string[] => {
  const match = raw.match(/Jail list:\s*(.*)$/m)
  if (!match?.[1]) return []
  return match[1]
    .split(",")
    .map((name) => name.trim())
    .filter((name) => /^[A-Za-z0-9_-]{1,32}$/.test(name))
}

export const parseSshdEffective = (raw: string): SshHardening => {
  const map = new Map<string, string>()
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const spaceIdx = trimmed.search(/\s/)
    if (spaceIdx === -1) continue
    const key = trimmed.slice(0, spaceIdx).toLowerCase()
    const value = trimmed.slice(spaceIdx + 1).trim()
    if (!map.has(key)) map.set(key, value)
  }

  return {
    available: map.size > 0,
    addressFamily: map.get("addressfamily") ?? null,
    permitRootLogin: map.get("permitrootlogin") ?? null,
    passwordAuthentication: map.get("passwordauthentication") ?? null,
    kbdInteractiveAuthentication:
      map.get("kbdinteractiveauthentication") ?? null,
    x11Forwarding: map.get("x11forwarding") ?? null,
    maxAuthTries: parsePositiveInt(map.get("maxauthtries")),
    loginGraceTime: parsePositiveInt(map.get("logingracetime")),
    allowTcpForwarding: map.get("allowtcpforwarding") ?? null,
  }
}

export const parsePingSummary = (
  raw: string,
  target: string
): WireguardPingResult => {
  const packetMatch = raw.match(
    /(\d+)\s+packets transmitted,\s+(\d+)\s+(?:packets )?received,\s+([0-9.]+)%\s+packet loss/
  )
  const transmitted = packetMatch?.[1] ? Number.parseInt(packetMatch[1], 10) : 0
  const received = packetMatch?.[2] ? Number.parseInt(packetMatch[2], 10) : 0
  const packetLossPercent = packetMatch?.[3]
    ? Number.parseFloat(packetMatch[3])
    : 100

  const rttMatch = raw.match(
    /(?:rtt|round-trip)\s+min\/avg\/max\/(?:mdev|stddev)\s*=\s*[0-9.]+\/([0-9.]+)\/[0-9.]+\/[0-9.]+\s*ms/
  )
  const avgMs = rttMatch?.[1] ? Number.parseFloat(rttMatch[1]) : null

  const summaryLines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.includes("packets transmitted") || line.includes("min/avg/max")
    )

  return {
    target,
    reachable: received > 0,
    transmitted,
    received,
    packetLossPercent: Number.isFinite(packetLossPercent)
      ? Math.min(100, Math.max(0, packetLossPercent))
      : 100,
    avgMs: avgMs !== null && Number.isFinite(avgMs) ? avgMs : null,
    rawSummary: summaryLines.join(" | ") || raw.trim().slice(0, 240),
  }
}
