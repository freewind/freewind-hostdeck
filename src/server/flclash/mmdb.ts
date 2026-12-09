import { formatCidr } from "./geo-dat"

/**
 * MaxMind DB（mmdb / metadb）的只读遍历解析：
 * GEOIP.metadb、Country.mmdb 与 ASN.mmdb 均采用同一套二叉树编码。
 */

const METADATA_MARKER = Buffer.from("\xab\xcd\xefMaxMind.com", "latin1")
const METADATA_WINDOW = 128 * 1024
const DATA_SECTION_SEPARATOR = 16

export type MmdbMeta = {
  databaseType: string
  buildTime: number
  nodeCount: number
  recordSize: number
  ipVersion: number
  languages: string[]
}

export type MmdbValue =
  | string
  | number
  | boolean
  | Buffer
  | MmdbValue[]
  | { [key: string]: MmdbValue }

type Context = { buffer: Buffer; dataStart: number }

const readSize = (
  buffer: Buffer,
  start: number,
  size: number
): { size: number; next: number } => {
  if (size === 29) return { size: 29 + (buffer[start] ?? 0), next: start + 1 }
  if (size === 30) {
    return { size: 285 + buffer.readUInt16BE(start), next: start + 2 }
  }
  if (size === 31) {
    return { size: 65821 + buffer.readUIntBE(start, 3), next: start + 3 }
  }
  return { size, next: start }
}

const readUnsigned = (buffer: Buffer, start: number, size: number): number => {
  let value = 0
  for (let index = 0; index < size; index += 1) {
    value = value * 256 + (buffer[start + index] ?? 0)
  }
  return value
}

const readSigned = (buffer: Buffer, start: number, size: number): number => {
  const value = readUnsigned(buffer, start, size)
  const limit = 2 ** (size * 8)
  return value >= limit / 2 ? value - limit : value
}

const decode = (
  context: Context,
  offset: number,
  depth: number
): { value: MmdbValue; next: number } => {
  const { buffer } = context
  if (depth > 32) return { value: "", next: offset }
  const ctrl = buffer[offset] ?? 0
  let cursor = offset + 1
  let type = ctrl >> 5
  if (type === 0) {
    type = (buffer[cursor] ?? 0) + 7
    cursor += 1
  }

  if (type === 1) {
    const pointerSize = ((ctrl >> 3) & 0x3) + 1
    let value = ctrl & 0x7
    for (let index = 0; index < pointerSize; index += 1) {
      value = value * 256 + (buffer[cursor] ?? 0)
      cursor += 1
    }
    const target = decode(context, context.dataStart + value, depth + 1)
    return { value: target.value, next: cursor }
  }

  const sized = readSize(buffer, cursor, ctrl & 0x1f)
  cursor = sized.next
  const size = sized.size

  if (type === 2) {
    return {
      value: buffer.toString("utf8", cursor, cursor + size),
      next: cursor + size,
    }
  }
  if (type === 3) {
    return { value: buffer.readDoubleBE(cursor), next: cursor + 8 }
  }
  if (type === 4) {
    return {
      value: buffer.subarray(cursor, cursor + size),
      next: cursor + size,
    }
  }
  if (type === 5 || type === 6 || type === 9) {
    return { value: readUnsigned(buffer, cursor, size), next: cursor + size }
  }
  if (type === 8) {
    return { value: readSigned(buffer, cursor, size), next: cursor + size }
  }
  if (type === 10) {
    return { value: Buffer.alloc(0), next: cursor + size }
  }
  if (type === 15) {
    return { value: buffer.readFloatBE(cursor), next: cursor + 4 }
  }
  if (type === 14) {
    return { value: (ctrl & 0x1f) !== 0, next: cursor }
  }
  if (type === 7) {
    const map: { [key: string]: MmdbValue } = {}
    for (let index = 0; index < size; index += 1) {
      const key = decode(context, cursor, depth + 1)
      cursor = key.next
      const value = decode(context, cursor, depth + 1)
      cursor = value.next
      map[String(key.value)] = value.value
    }
    return { value: map, next: cursor }
  }
  if (type === 11) {
    const items: MmdbValue[] = []
    for (let index = 0; index < size; index += 1) {
      const item = decode(context, cursor, depth + 1)
      cursor = item.next
      items.push(item.value)
    }
    return { value: items, next: cursor }
  }
  return { value: "", next: cursor + size }
}

export const readMmdbMeta = (buffer: Buffer): MmdbMeta => {
  const from = Math.max(0, buffer.length - METADATA_WINDOW)
  const marker = buffer.lastIndexOf(METADATA_MARKER, buffer.length)
  if (marker < from) throw new Error("不是 MaxMind DB 文件：缺少 metadata 标记")
  const start = marker + METADATA_MARKER.length
  const { value } = decode({ buffer, dataStart: start }, start, 0)
  const record = value as { [key: string]: MmdbValue }
  const number = (key: string): number =>
    typeof record[key] === "number" ? (record[key] as number) : 0
  const languages = Array.isArray(record.languages)
    ? (record.languages as MmdbValue[]).map(String)
    : []
  return {
    databaseType:
      typeof record.database_type === "string"
        ? (record.database_type as string)
        : "unknown",
    buildTime: number("build_epoch"),
    nodeCount: number("node_count"),
    recordSize: number("record_size"),
    ipVersion: number("ip_version"),
    languages,
  }
}

const dataStartOf = (meta: MmdbMeta): number =>
  (meta.nodeCount * meta.recordSize * 2) / 8 + DATA_SECTION_SEPARATOR

const readRecord = (
  buffer: Buffer,
  meta: MmdbMeta,
  node: number,
  bit: number
): number => {
  if (meta.recordSize === 24) {
    const offset = node * 6 + bit * 3
    return buffer.readUIntBE(offset, 3)
  }
  if (meta.recordSize === 28) {
    const offset = node * 7
    const middle = buffer[offset + 3] ?? 0
    return bit === 0
      ? (buffer.readUIntBE(offset, 3) << 4) | (middle >> 4)
      : (middle & 0x0f) * 0x1000000 + buffer.readUIntBE(offset + 4, 3)
  }
  const offset = node * 8 + bit * 4
  return buffer.readUInt32BE(offset)
}

const bitsToBytes = (bits: number[], byteLength: number): Buffer => {
  const bytes = Buffer.alloc(byteLength)
  bits.forEach((bit, index) => {
    if (bit === 1) bytes[Math.floor(index / 8)] |= 0x80 >> (index % 8)
  })
  return bytes
}

export const pickString = (value: MmdbValue, path: string): string => {
  let current: MmdbValue | undefined = value
  for (const key of path.split(".")) {
    if (
      typeof current !== "object" ||
      current === null ||
      Array.isArray(current)
    ) {
      return ""
    }
    current = (current as { [key: string]: MmdbValue })[key]
  }
  return typeof current === "string" ? current : ""
}

export const pickNumber = (value: MmdbValue, path: string): number | null => {
  let current: MmdbValue | undefined = value
  for (const key of path.split(".")) {
    if (
      typeof current !== "object" ||
      current === null ||
      Array.isArray(current)
    ) {
      return null
    }
    current = (current as { [key: string]: MmdbValue })[key]
  }
  return typeof current === "number" ? current : null
}

export const walkMmdb = (
  buffer: Buffer,
  meta: MmdbMeta,
  onRecord: (getCidr: () => string, data: MmdbValue) => void
): void => {
  const context: Context = { buffer, dataStart: dataStartOf(meta) }
  const totalBits = meta.ipVersion === 6 ? 128 : 32
  const path: number[] = []
  const cache = new Map<number, MmdbValue>()
  let prefixNonZero = 0

  const dataAt = (offset: number): MmdbValue => {
    const cached = cache.get(offset)
    if (cached !== undefined) return cached
    const { value } = decode(context, context.dataStart + offset, 0)
    cache.set(offset, value)
    return value
  }

  const visit = (node: number, depth: number): void => {
    for (const bit of [0, 1]) {
      const bitIndex = path.length
      if (bit === 1 && bitIndex < 96) prefixNonZero += 1
      path.push(bit)
      const record = readRecord(buffer, meta, node, bit)
      if (record === meta.nodeCount) {
        // 空记录
      } else if (record > meta.nodeCount) {
        const offset = record - meta.nodeCount - DATA_SECTION_SEPARATOR
        const value = dataAt(offset)
        const isIpv4 =
          meta.ipVersion === 6 && path.length >= 96 && prefixNonZero === 0
        let cachedCidr: string | null = null
        // 仅在调用方确实需要展示预览网段时才分配 Buffer 并格式化 CIDR
        const snapshot = isIpv4 ? path.slice(96) : path.slice()
        const getCidr = (): string => {
          if (cachedCidr !== null) return cachedCidr
          cachedCidr = isIpv4
            ? formatCidr(bitsToBytes(snapshot, 4), snapshot.length)
            : formatCidr(bitsToBytes(snapshot, 16), snapshot.length)
          return cachedCidr
        }
        onRecord(getCidr, value)
      } else if (depth + 1 < totalBits) {
        visit(record, depth + 1)
      }
      path.pop()
      if (bit === 1 && bitIndex < 96) prefixNonZero -= 1
    }
  }

  visit(0, 0)
}
