import { createHash } from "node:crypto"
import type {
  DownloadGroupKind,
  DownloadPlatform,
  DownloadResourceKind,
  TorrentFileEntry,
} from "@shared/api-contract/schemas/downloads"

export type ParsedMagnet = {
  infoHash: string
  displayName: string | null
  trackers: string[]
  exactLength: number | null
  magnetUri: string
}

export type ParsedTorrent = {
  infoHash: string
  name: string
  files: TorrentFileEntry[]
  totalSize: number
  trackers: string[]
  comment: string | null
  createdAt: string | null
  magnetUri: string
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

const decodeBase32ToHex = (input: string): string | null => {
  const cleaned = input.toUpperCase().replace(/=+$/g, "")
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]
    if (!ch) return null
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx < 0) return null
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 0xff)
    }
  }

  return Buffer.from(bytes).toString("hex").toLowerCase()
}

export const detectDownloadPlatform = (rawUrl: string): DownloadPlatform => {
  const trimmed = rawUrl.trim()
  const lower = trimmed.toLowerCase()
  if (lower.startsWith("magnet:?")) return "magnet"
  if (lower.endsWith(".torrent") || /\.torrent(\?|$)/i.test(lower)) {
    return "torrent"
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return "other"
  }

  const host = parsed.hostname.toLowerCase()
  if (
    host === "douyin.com" ||
    host.endsWith(".douyin.com") ||
    host.endsWith(".iesdouyin.com")
  ) {
    return "douyin"
  }
  if (
    host === "bilibili.com" ||
    host.endsWith(".bilibili.com") ||
    host === "b23.tv" ||
    host.endsWith(".b23.tv")
  ) {
    return "bilibili"
  }
  if (
    host === "youtube.com" ||
    host.endsWith(".youtube.com") ||
    host === "youtu.be" ||
    host.endsWith(".youtu.be")
  ) {
    return "youtube"
  }
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    return "direct"
  }
  return "other"
}

export const inferDownloadResourceKind = (
  platform: DownloadPlatform,
  rawUrl: string
): DownloadResourceKind => {
  if (platform === "magnet") return "magnet"
  if (platform === "torrent") return "torrent"
  if (
    platform === "douyin" ||
    platform === "bilibili" ||
    platform === "youtube"
  ) {
    return "video"
  }
  const clean = rawUrl.split("?")[0]?.toLowerCase() ?? ""
  if (/\.(mp4|mkv|webm|mov|avi|flv|m4v|ts)$/.test(clean)) return "video"
  if (/\.(mp3|flac|wav|m4a|aac|ogg|opus)$/.test(clean)) return "audio"
  if (/\.(jpg|jpeg|png|webp|gif|avif|heic)$/.test(clean)) return "image"
  return "file"
}

export const inferDownloadGroupKind = (
  platform: DownloadPlatform,
  rawUrl: string | null
): DownloadGroupKind => {
  if (!rawUrl) return "folder"
  const lower = rawUrl.toLowerCase()
  if (platform === "douyin") {
    if (lower.includes("/collection/") || lower.includes("/mix/")) {
      return "collection"
    }
    return "profile"
  }
  if (platform === "bilibili") {
    if (lower.includes("space.bilibili.com")) return "profile"
    if (
      lower.includes("lists") ||
      lower.includes("collection") ||
      lower.includes("favlist")
    ) {
      return "collection"
    }
    return "playlist"
  }
  if (platform === "youtube") {
    if (lower.includes("list=")) return "playlist"
    if (
      lower.includes("/@") ||
      lower.includes("/channel/") ||
      lower.includes("/c/")
    ) {
      return "channel"
    }
    return "playlist"
  }
  return "folder"
}

export const parseMagnetUri = (rawUri: string): ParsedMagnet => {
  const trimmed = rawUri.trim()
  if (!trimmed.toLowerCase().startsWith("magnet:?")) {
    throw new Error("不是有效的 magnet 磁力链接")
  }

  const query = trimmed.slice("magnet:?".length)
  const params = new URLSearchParams(query)
  const xts = params.getAll("xt")
  let infoHash = ""

  for (const xt of xts) {
    const match = /^urn:btih:([a-zA-Z0-9]+)$/i.exec(xt.trim())
    if (!match?.[1]) continue
    const rawHash = match[1]
    if (rawHash.length === 40 && /^[0-9a-fA-F]{40}$/.test(rawHash)) {
      infoHash = rawHash.toLowerCase()
      break
    }
    if (rawHash.length === 32) {
      const hex = decodeBase32ToHex(rawHash)
      if (hex && hex.length === 40) {
        infoHash = hex
        break
      }
    }
  }

  if (!infoHash) {
    throw new Error("磁力链接缺少有效的 btih infohash")
  }

  const displayNameRaw = params.get("dn")
  const displayName = displayNameRaw ? displayNameRaw.trim() || null : null
  const trackers = [
    ...new Set(
      params
        .getAll("tr")
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ]
  const xlRaw = params.get("xl")
  const xlParsed = xlRaw ? Number(xlRaw) : Number.NaN
  const exactLength =
    Number.isFinite(xlParsed) && xlParsed >= 0 ? Math.floor(xlParsed) : null

  return {
    infoHash,
    displayName,
    trackers,
    exactLength,
    magnetUri: trimmed,
  }
}

export const buildMagnetUri = (
  infoHash: string,
  name?: string | null,
  trackers?: string[]
): string => {
  const parts = [`xt=urn:btih:${infoHash.toLowerCase()}`]
  if (name) parts.push(`dn=${encodeURIComponent(name)}`)
  for (const tr of trackers ?? []) {
    if (tr.trim()) parts.push(`tr=${encodeURIComponent(tr.trim())}`)
  }
  return `magnet:?${parts.join("&")}`
}

type BencodeValue =
  | number
  | Buffer
  | BencodeValue[]
  | { [key: string]: BencodeValue }

class BencodeDecoder {
  private readonly buf: Buffer
  private offset = 0
  infoRange: { start: number; end: number } | null = null

  constructor(buf: Buffer) {
    this.buf = buf
  }

  decode(): BencodeValue {
    return this.parseValue(false)
  }

  private parseValue(isTopDictValueInfo: boolean): BencodeValue {
    if (this.offset >= this.buf.length) {
      throw new Error("种子文件解析失败：意外的文件结尾")
    }
    const start = this.offset
    const ch = this.buf[this.offset]
    if (ch === 0x69) return this.parseInt()
    if (ch === 0x6c) return this.parseList()
    if (ch === 0x64) {
      const result = this.parseDict(start === 0)
      if (isTopDictValueInfo) {
        this.infoRange = { start, end: this.offset }
      }
      return result
    }
    if (ch !== undefined && ch >= 0x30 && ch <= 0x39) {
      return this.parseBytes()
    }
    throw new Error(
      `种子文件解析失败：偏移 ${this.offset} 处存在非法标记字节 ${String(ch)}`
    )
  }

  private parseInt(): number {
    this.offset += 1
    const end = this.buf.indexOf(0x65, this.offset)
    if (end < 0) {
      throw new Error("种子文件解析失败：整数缺少结束符 'e'")
    }
    const text = this.buf.subarray(this.offset, end).toString("ascii")
    this.offset = end + 1
    const num = Number(text)
    if (!Number.isSafeInteger(num)) {
      if (/^-?\d+$/.test(text)) return num
      throw new Error(`种子文件解析失败：非法整数 '${text}'`)
    }
    return num
  }

  private parseBytes(): Buffer {
    const colon = this.buf.indexOf(0x3a, this.offset)
    if (colon < 0) {
      throw new Error("种子文件解析失败：字符串缺少 ':'")
    }
    const lenText = this.buf.subarray(this.offset, colon).toString("ascii")
    if (!/^\d+$/.test(lenText)) {
      throw new Error(`种子文件解析失败：非法长度 '${lenText}'`)
    }
    const length = Number(lenText)
    const dataStart = colon + 1
    const dataEnd = dataStart + length
    if (dataEnd > this.buf.length) {
      throw new Error("种子文件解析失败：字节串超出文件长度")
    }
    this.offset = dataEnd
    return this.buf.subarray(dataStart, dataEnd)
  }

  private parseList(): BencodeValue[] {
    this.offset += 1
    const out: BencodeValue[] = []
    while (this.offset < this.buf.length && this.buf[this.offset] !== 0x65) {
      out.push(this.parseValue(false))
    }
    if (this.buf[this.offset] !== 0x65) {
      throw new Error("种子文件解析失败：列表缺少结束符 'e'")
    }
    this.offset += 1
    return out
  }

  private parseDict(isRoot: boolean): { [key: string]: BencodeValue } {
    this.offset += 1
    const out: { [key: string]: BencodeValue } = {}
    while (this.offset < this.buf.length && this.buf[this.offset] !== 0x65) {
      const keyBuf = this.parseBytes()
      const key = keyBuf.toString("utf8")
      const value = this.parseValue(isRoot && key === "info")
      out[key] = value
    }
    if (this.buf[this.offset] !== 0x65) {
      throw new Error("种子文件解析失败：字典缺少结束符 'e'")
    }
    this.offset += 1
    return out
  }
}

const asDict = (
  value: BencodeValue | undefined
): { [key: string]: BencodeValue } | null => {
  if (
    !value ||
    typeof value !== "object" ||
    Buffer.isBuffer(value) ||
    Array.isArray(value)
  ) {
    return null
  }
  return value
}

const asString = (value: BencodeValue | undefined): string | null =>
  Buffer.isBuffer(value) ? value.toString("utf8") : null

const asNumber = (value: BencodeValue | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

export const parseTorrentBuffer = (buf: Buffer): ParsedTorrent => {
  const decoder = new BencodeDecoder(buf)
  const root = asDict(decoder.decode())
  if (!root) {
    throw new Error("种子文件根节点必须是字典")
  }
  const info = asDict(root.info)
  if (!info || !decoder.infoRange) {
    throw new Error("种子文件缺少 info 字典")
  }

  const infoBytes = buf.subarray(decoder.infoRange.start, decoder.infoRange.end)
  const infoHash = createHash("sha1")
    .update(infoBytes)
    .digest("hex")
    .toLowerCase()

  const name =
    asString(info["name.utf-8"]) ??
    asString(info.name) ??
    `torrent-${infoHash.slice(0, 8)}`

  const files: TorrentFileEntry[] = []
  let totalSize = 0

  if (Array.isArray(info.files)) {
    for (const item of info.files) {
      const fileDict = asDict(item)
      if (!fileDict) continue
      const size = asNumber(fileDict.length) ?? 0
      const pathArr = Array.isArray(fileDict["path.utf-8"])
        ? fileDict["path.utf-8"]
        : Array.isArray(fileDict.path)
          ? fileDict.path
          : []
      const segments = pathArr.map((p) => asString(p) ?? "").filter(Boolean)
      const filePath = segments.join("/") || name
      files.push({ path: filePath, size })
      totalSize += size
    }
  } else {
    const length = asNumber(info.length) ?? 0
    files.push({ path: name, size: length })
    totalSize = length
  }

  const trackerSet = new Set<string>()
  const singleAnnounce = asString(root.announce)
  if (singleAnnounce?.trim()) trackerSet.add(singleAnnounce.trim())
  if (Array.isArray(root["announce-list"])) {
    for (const tier of root["announce-list"]) {
      if (!Array.isArray(tier)) continue
      for (const item of tier) {
        const tr = asString(item)
        if (tr?.trim()) trackerSet.add(tr.trim())
      }
    }
  }
  const trackers = [...trackerSet]

  const comment = asString(root["comment.utf-8"]) ?? asString(root.comment)
  const creationDate = asNumber(root["creation date"])
  const createdAt =
    creationDate && creationDate > 0
      ? new Date(creationDate * 1000).toISOString()
      : null

  return {
    infoHash,
    name,
    files,
    totalSize,
    trackers,
    comment,
    createdAt,
    magnetUri: buildMagnetUri(infoHash, name, trackers),
  }
}

export const extractFilenameFromUrl = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl)
    const segment = parsed.pathname.split("/").filter(Boolean).pop()
    if (segment) return decodeURIComponent(segment)
    return parsed.hostname
  } catch {
    return rawUrl.slice(0, 80)
  }
}
