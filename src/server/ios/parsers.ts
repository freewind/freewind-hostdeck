import path from "node:path"
import type {
  IosAptPolicyEntry,
  IosArpEntry,
  IosBatteryInfo,
  IosCrashLogItem,
  IosDiskMount,
  IosFileEntry,
  IosMemoryInfo,
  IosNetworkInterface,
  IosNetworkSocket,
  IosPackage,
  IosPackageSearchItem,
  IosProcess,
  IosRouteEntry,
  IosService,
} from "@shared/api-contract"

const toNumberOrNull = (raw: string | undefined | null): number | null => {
  if (!raw) return null
  const num = Number(raw.trim())
  return Number.isFinite(num) ? num : null
}

const toIntOrNull = (raw: string | undefined | null): number | null => {
  if (!raw) return null
  const num = Number.parseInt(raw.trim(), 10)
  return Number.isFinite(num) ? num : null
}

const toBoolOrNull = (raw: string | undefined | null): boolean | null => {
  if (!raw) return null
  const v = raw.trim().toLowerCase()
  if (v === "yes" || v === "true" || v === "1") return true
  if (v === "no" || v === "false" || v === "0") return false
  return null
}

/** 解析 sw_vers 的 key: value 输出。 */
export const parseKeyValues = (raw: string): Record<string, string> => {
  const map: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(":")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim()
    if (key) map[key] = val
  }
  return map
}

/** 从 uptime 输出提取运行时长与平均负载。 */
export const parseUptime = (
  raw: string
): { uptime: string | null; loadAverage: string | null } => {
  const trimmed = raw.trim()
  if (!trimmed) return { uptime: null, loadAverage: null }
  const upMatch = trimmed.match(/up\s+([^,]+(?:,\s*\d+:\d+|\s+\d+\s+mins?)?)/i)
  const loadMatch = trimmed.match(/load averages?:\s*(.+)$/i)
  return {
    uptime: upMatch?.[1]?.trim() ?? null,
    loadAverage: loadMatch?.[1]?.trim() ?? null,
  }
}

/** 解析 ioreg 电池详情（兼容 iPad mini 2 与 iPad Air 2）。 */
export const parseBatteryIoreg = (raw: string): IosBatteryInfo => {
  const batteryDataMatch = raw.match(
    /"BatteryData"\s*=\s*\{([^}]+(?:\{[^}]*\}[^}]*)*)\}/
  )
  const batteryData = batteryDataMatch?.[1] ?? ""
  const topLevel = batteryDataMatch ? raw.replace(batteryDataMatch[0], "") : raw

  const matchFirst = (pattern: RegExp): string | null => {
    const match = topLevel.match(pattern)
    return match?.[1] ?? null
  }
  const matchInData = (pattern: RegExp): string | null => {
    const match = batteryData.match(pattern)
    return match?.[1] ?? null
  }

  const currentCapacity = toIntOrNull(
    matchFirst(/"CurrentCapacity"\s*=\s*(\d+)/)
  )
  const maxCapacity = toIntOrNull(matchFirst(/"MaxCapacity"\s*=\s*(\d+)/))
  const rawCurrentCapacityMah = toIntOrNull(
    matchFirst(/"AppleRawCurrentCapacity"\s*=\s*(\d+)/)
  )
  const rawMaxCapacityMah =
    toIntOrNull(matchInData(/"MaxCapacity"\s*=\s*(\d+)/)) ??
    toIntOrNull(matchFirst(/"AppleRawMaxCapacity"\s*=\s*(\d+)/))
  const designCapacityMah =
    toIntOrNull(matchInData(/"DesignCapacity"\s*=\s*(\d+)/)) ??
    toIntOrNull(matchFirst(/"DesignCapacity"\s*=\s*(\d+)/))
  const cycleCount =
    toIntOrNull(matchInData(/"CycleCount"\s*=\s*(\d+)/)) ??
    toIntOrNull(matchFirst(/"CycleCount"\s*=\s*(\d+)/))
  const voltageMv =
    toIntOrNull(matchInData(/"Voltage"\s*=\s*(\d+)/)) ??
    toIntOrNull(matchFirst(/"Voltage"\s*=\s*(\d+)/))
  const isCharging = toBoolOrNull(matchFirst(/"IsCharging"\s*=\s*(Yes|No)/i))
  const externalConnected = toBoolOrNull(
    matchFirst(/"ExternalConnected"\s*=\s*(Yes|No)/i)
  )
  const adapterMatch = raw.match(/"AdapterDetails"\s*=\s*\{([^}]+)\}/)
  const adapterWatts = adapterMatch?.[1]
    ? toIntOrNull(adapterMatch[1].match(/"Watts"\s*=\s*(\d+)/)?.[1])
    : null

  const healthPercent =
    rawMaxCapacityMah !== null &&
    designCapacityMah !== null &&
    designCapacityMah > 0
      ? Math.round((rawMaxCapacityMah / designCapacityMah) * 1000) / 10
      : null

  return {
    currentCapacity,
    maxCapacity,
    rawCurrentCapacityMah,
    rawMaxCapacityMah,
    designCapacityMah,
    healthPercent,
    cycleCount,
    voltageMv,
    isCharging,
    externalConnected,
    adapterWatts,
  }
}

/** 解析 Darwin vm_stat 输出。 */
export const parseVmStat = (
  raw: string,
  totalBytes: number | null
): IosMemoryInfo => {
  const pageSizeMatch = raw.match(/page size of\s+(\d+)\s+bytes/i)
  const pageSize = pageSizeMatch?.[1]
    ? Number.parseInt(pageSizeMatch[1], 10)
    : null

  const pages = (label: string): number | null => {
    const match = raw.match(new RegExp(`${label}:\\s*(\\d+)`, "i"))
    return match?.[1] ? Number.parseInt(match[1], 10) : null
  }

  const freePages = pages("Pages free")
  const activePages = pages("Pages active")
  const inactivePages = pages("Pages inactive")
  const wiredPages = pages("Pages wired down")
  const compressedPages = pages("Pages occupied by compressor")

  const mul = (count: number | null): number | null =>
    pageSize !== null && count !== null ? count * pageSize : null

  const freeBytes = mul(freePages)
  const activeBytes = mul(activePages)
  const inactiveBytes = mul(inactivePages)
  const wiredBytes = mul(wiredPages)
  const compressedBytes = mul(compressedPages)

  const usedBytes =
    activeBytes !== null && wiredBytes !== null
      ? activeBytes + wiredBytes + (compressedBytes ?? 0)
      : null

  const usedPercent =
    usedBytes !== null && totalBytes !== null && totalBytes > 0
      ? Math.min(100, Math.round((usedBytes / totalBytes) * 1000) / 10)
      : null

  return {
    totalBytes,
    pageSizeBytes: pageSize,
    freeBytes,
    activeBytes,
    inactiveBytes,
    wiredBytes,
    compressedBytes,
    usedBytes,
    usedPercent,
  }
}

/** 解析 Darwin df -h 输出，并去重重复挂载点。 */
export const parseDf = (raw: string): IosDiskMount[] => {
  const mounts: IosDiskMount[] = []
  const seen = new Set<string>()
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("Filesystem")) continue
    const parts = trimmed.split(/\s+/)
    // 标准 iOS df -h 含 9 列：fs size used avail capacity iused ifree %iused mount...
    if (parts.length < 6) continue
    const mountPoint =
      parts.length >= 9 ? parts.slice(8).join(" ") : parts[parts.length - 1]
    if (!mountPoint || seen.has(mountPoint)) continue
    seen.add(mountPoint)
    const filesystem = parts[0] ?? ""
    const size = parts[1] ?? ""
    const used = parts[2] ?? ""
    const avail = parts[3] ?? ""
    const capacity = parts[4] ?? ""
    const capNum = Number.parseInt(capacity.replace("%", ""), 10)
    mounts.push({
      filesystem,
      size,
      used,
      avail,
      capacity,
      capacityPercent: Number.isFinite(capNum) ? capNum : null,
      mountPoint,
    })
  }
  return mounts
}

/** 解析 ps -A -o pid,ppid,pcpu,pmem,etime,comm。 */
export const parseProcesses = (raw: string): IosProcess[] => {
  const list: IosProcess[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^PID\b/i.test(trimmed)) continue
    const match = trimmed.match(
      /^(\d+)\s+(\d+)\s+([0-9.]+)\s+([0-9.]+)\s+(\S+)\s+(.+)$/
    )
    if (match) {
      list.push({
        pid: Number.parseInt(match[1] ?? "0", 10),
        ppid: Number.parseInt(match[2] ?? "0", 10),
        cpuPercent: toNumberOrNull(match[3]),
        memPercent: toNumberOrNull(match[4]),
        elapsed: match[5] ?? null,
        command: (match[6] ?? "").trim(),
      })
      continue
    }
    const fallback = trimmed.match(/^(\d+)\s+([0-9.]+)\s+([0-9.]+)\s+(.+)$/)
    if (fallback) {
      list.push({
        pid: Number.parseInt(fallback[1] ?? "0", 10),
        ppid: null,
        cpuPercent: toNumberOrNull(fallback[2]),
        memPercent: toNumberOrNull(fallback[3]),
        elapsed: null,
        command: (fallback[4] ?? "").trim(),
      })
    }
  }
  return list
}

/** 解析 launchctl list 输出。 */
export const parseLaunchctlList = (raw: string): IosService[] => {
  const services: IosService[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("PID\t")) continue
    const parts = trimmed.split(/\s+/)
    if (parts.length < 3) continue
    const rawPid = parts[0] ?? "-"
    const rawStatus = parts[1] ?? "-"
    const label = parts.slice(2).join(" ")
    if (!label) continue
    services.push({
      pid: rawPid === "-" ? null : toIntOrNull(rawPid),
      status: rawStatus === "-" ? null : toIntOrNull(rawStatus),
      label,
    })
  }
  return services
}

/** 解析 dpkg-query -W -f='${Package}\t${Version}\t${Status}\t${Section}\t${binary:Summary}\n'。 */
export const parseDpkgQuery = (raw: string): IosPackage[] => {
  const packages: IosPackage[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    const parts = line.split("\t")
    const name = parts[0]?.trim() ?? ""
    const version = parts[1]?.trim() ?? ""
    const status = parts[2]?.trim() ?? ""
    if (!name || !status.includes("install ok installed")) continue
    packages.push({
      name,
      version,
      status: "installed",
      section: parts[3]?.trim() || null,
      summary: parts[4]?.trim() || null,
    })
  }
  return packages
}

/** 解析 apt-cache policy 输出。 */
export const parseAptPolicy = (raw: string): IosAptPolicyEntry[] => {
  const entries: IosAptPolicyEntry[] = []
  const lines = raw.split(/\r?\n/)
  let current: IosAptPolicyEntry | null = null
  for (const line of lines) {
    const header = line.match(/^\s*(\d+)\s+(https?:\/\/\S+)\s+(.*)$/)
    if (header) {
      if (current) entries.push(current)
      current = {
        priority: toIntOrNull(header[1]),
        uri: header[2] ?? "",
        suite: header[3]?.trim() || null,
        origin: null,
        label: null,
      }
      continue
    }
    if (!current) continue
    const relMatch = line.match(/^\s*release\s+(.+)$/)
    if (relMatch?.[1]) {
      for (const token of relMatch[1].split(",")) {
        const eq = token.indexOf("=")
        if (eq <= 0) continue
        const k = token.slice(0, eq).trim()
        const v = token.slice(eq + 1).trim()
        if (k === "o") current.origin = v || null
        if (k === "l") current.label = v || null
      }
    }
  }
  if (current) entries.push(current)
  return entries
}

/** 解析 apt-cache search 输出。 */
export const parseAptSearch = (raw: string): IosPackageSearchItem[] => {
  const items: IosPackageSearchItem[] = []
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(" - ")
    if (idx <= 0) continue
    const name = line.slice(0, idx).trim()
    const summary = line.slice(idx + 3).trim()
    if (!name) continue
    items.push({ name, summary })
  }
  return items
}

/** 解析 CrashReporter 目录的 ls -lt 输出。 */
export const parseCrashLogsLs = (
  raw: string,
  dir: string
): IosCrashLogItem[] => {
  const items: IosCrashLogItem[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("total ")) continue
    const match = trimmed.match(
      /^[d\-l][rwxstST-]{9}\+?\s+\d+\s+\S+\s+\S+\s+(\d+)\s+([A-Z][a-z]{2}\s+\d+\s+[\d:]+)\s+(.+)$/
    )
    if (!match) continue
    const sizeBytes = toIntOrNull(match[1])
    const modifiedAt = match[2] ?? null
    const name = (match[3] ?? "").trim()
    if (!name || name === "." || name === "..") continue
    items.push({
      name,
      path: path.posix.join(dir, name),
      sizeBytes,
      modifiedAt,
    })
  }
  return items
}

/** 解析 GNU `stat -c '%F|%s|%Y|%a|%n'` 的目录列举结果。 */
export const parseStatListing = (
  raw: string,
  dirPath: string
): IosFileEntry[] => {
  const entries: IosFileEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    const parts = line.split("|")
    if (parts.length < 5) continue
    const typeLabel = (parts[0] ?? "").toLowerCase()
    const sizeBytes = toIntOrNull(parts[1])
    const mtimeSec = toIntOrNull(parts[2])
    const mode = parts[3]?.trim() || null
    const fullPath = parts.slice(4).join("|").trim()
    if (!fullPath) continue
    const name = path.posix.basename(fullPath)
    if (!name || name === "." || name === "..") continue
    let kind: IosFileEntry["kind"] = "other"
    if (typeLabel.includes("directory")) kind = "directory"
    else if (typeLabel.includes("regular")) kind = "file"
    else if (typeLabel.includes("symbolic link")) kind = "symlink"
    entries.push({
      name,
      path: fullPath.startsWith("/")
        ? fullPath
        : path.posix.join(dirPath, name),
      kind,
      sizeBytes: kind === "directory" ? null : sizeBytes,
      modifiedAt: mtimeSec !== null ? mtimeSec * 1000 : null,
      mode,
    })
  }
  return entries.sort((a, b) => {
    if (a.kind === "directory" && b.kind !== "directory") return -1
    if (a.kind !== "directory" && b.kind === "directory") return 1
    return a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" })
  })
}

/** 回退解析 `ls -la` 目录列举（兼容无 GNU stat 的老越狱环境）。 */
export const parseLsListing = (
  raw: string,
  dirPath: string
): IosFileEntry[] => {
  const entries: IosFileEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("total ")) continue
    const match = trimmed.match(
      /^([d\-lbcps][rwxstST-]{9}\+?)\s+\d+\s+\S+\s+\S+\s+(\d+)\s+[A-Z][a-z]{2}\s+\d+\s+[\d:]+\s+(.+)$/
    )
    if (!match) continue
    const mode = match[1] ?? ""
    const sizeBytes = toIntOrNull(match[2])
    let rawName = (match[3] ?? "").trim()
    let kind: IosFileEntry["kind"] = "other"
    if (mode.startsWith("d")) kind = "directory"
    else if (mode.startsWith("-")) kind = "file"
    else if (mode.startsWith("l")) {
      kind = "symlink"
      const arrow = rawName.indexOf(" -> ")
      if (arrow > 0) rawName = rawName.slice(0, arrow)
    }
    if (!rawName || rawName === "." || rawName === "..") continue
    entries.push({
      name: rawName,
      path: path.posix.join(dirPath, rawName),
      kind,
      sizeBytes: kind === "directory" ? null : sizeBytes,
      modifiedAt: null,
      mode: mode || null,
    })
  }
  return entries.sort((a, b) => {
    if (a.kind === "directory" && b.kind !== "directory") return -1
    if (a.kind !== "directory" && b.kind === "directory") return 1
    return a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" })
  })
}

const decodeXmlEntities = (value: string): string =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")

/** 提取 XML Info.plist 的字符串键值（仅提取应用展示必需字段）。 */
export const parseXmlPlistStrings = (xml: string): Record<string, string> => {
  const result: Record<string, string> = {}
  const pattern = /<key>([^<]+)<\/key>\s*<string>([^<]*)<\/string>/g
  for (const match of xml.matchAll(pattern)) {
    const key = match[1]?.trim()
    if (!key || key in result) continue
    result[key] = decodeXmlEntities((match[2] ?? "").trim())
  }
  return result
}

const readUnsignedInt = (
  buf: Buffer,
  offset: number,
  byteLength: number
): number => {
  let value = 0
  for (let i = 0; i < byteLength; i += 1) {
    value = value * 256 + (buf[offset + i] ?? 0)
  }
  return value
}

/** 轻量纯 TS bplist00 顶层字典解析器（仅抽取字符串字段，避免依赖 macOS 专属 plutil）。 */
export const parseBplistStrings = (buf: Buffer): Record<string, string> => {
  if (buf.length < 40 || buf.subarray(0, 8).toString("ascii") !== "bplist00") {
    return {}
  }
  const trailer = buf.subarray(buf.length - 32)
  const offsetIntSize = trailer[6] ?? 0
  const objectRefSize = trailer[7] ?? 0
  const numObjects = Number(trailer.readBigUInt64BE(8))
  const topObject = Number(trailer.readBigUInt64BE(16))
  const offsetTableOffset = Number(trailer.readBigUInt64BE(24))
  if (
    offsetIntSize <= 0 ||
    objectRefSize <= 0 ||
    numObjects <= 0 ||
    offsetTableOffset + numObjects * offsetIntSize > buf.length - 32
  ) {
    return {}
  }

  const getOffset = (objIndex: number): number =>
    readUnsignedInt(
      buf,
      offsetTableOffset + objIndex * offsetIntSize,
      offsetIntSize
    )

  const readStringAt = (objIndex: number): string | null => {
    if (objIndex < 0 || objIndex >= numObjects) return null
    const off = getOffset(objIndex)
    const marker = buf[off]
    if (marker === undefined) return null
    const objType = marker >> 4
    if (objType !== 0x5 && objType !== 0x6) return null
    let len = marker & 0x0f
    let headerSize = 1
    if (len === 0x0f) {
      const lenMarker = buf[off + 1]
      if (lenMarker === undefined || lenMarker >> 4 !== 0x1) return null
      const lenBytes = 1 << (lenMarker & 0x0f)
      len = readUnsignedInt(buf, off + 2, lenBytes)
      headerSize = 2 + lenBytes
    }
    const start = off + headerSize
    if (objType === 0x5) {
      return buf.subarray(start, start + len).toString("ascii")
    }
    const utf16 = buf.subarray(start, start + len * 2)
    // bplist UTF-16 为大端序，转成小端序再解码。
    const swapped = Buffer.allocUnsafe(utf16.length)
    for (let i = 0; i + 1 < utf16.length; i += 2) {
      swapped[i] = utf16[i + 1] ?? 0
      swapped[i + 1] = utf16[i] ?? 0
    }
    return swapped.toString("utf16le")
  }

  const rootOff = getOffset(topObject)
  const marker = buf[rootOff]
  if (marker === undefined || marker >> 4 !== 0xd) return {}
  let count = marker & 0x0f
  let headerSize = 1
  if (count === 0x0f) {
    const lenMarker = buf[rootOff + 1]
    if (lenMarker === undefined || lenMarker >> 4 !== 0x1) return {}
    const lenBytes = 1 << (lenMarker & 0x0f)
    count = readUnsignedInt(buf, rootOff + 2, lenBytes)
    headerSize = 2 + lenBytes
  }
  const keysStart = rootOff + headerSize
  const valsStart = keysStart + count * objectRefSize
  const result: Record<string, string> = {}
  for (let i = 0; i < count; i += 1) {
    const keyRef = readUnsignedInt(
      buf,
      keysStart + i * objectRefSize,
      objectRefSize
    )
    const valRef = readUnsignedInt(
      buf,
      valsStart + i * objectRefSize,
      objectRefSize
    )
    const key = readStringAt(keyRef)
    const val = readStringAt(valRef)
    if (key && val !== null) result[key] = val
  }
  return result
}

export const parsePlistMeta = (
  raw: Buffer
): {
  bundleId: string | null
  displayName: string | null
  version: string | null
} => {
  const dict =
    raw.subarray(0, 8).toString("ascii") === "bplist00"
      ? parseBplistStrings(raw)
      : parseXmlPlistStrings(raw.toString("utf8"))
  return {
    bundleId: dict.CFBundleIdentifier || null,
    displayName: dict.CFBundleDisplayName || dict.CFBundleName || null,
    version: dict.CFBundleShortVersionString || dict.CFBundleVersion || null,
  }
}

const readTarString = (buf: Buffer, start: number, len: number): string => {
  const slice = buf.subarray(start, start + len)
  const nul = slice.indexOf(0)
  return (nul >= 0 ? slice.subarray(0, nul) : slice).toString("utf8").trim()
}

/** 轻量纯 TS POSIX/GNU tar 解析器（支持 ustar prefix 与 GNU LongLink 长路径）。 */
export const parseTarEntries = (
  buf: Buffer
): Array<{ path: string; content: Buffer }> => {
  const entries: Array<{ path: string; content: Buffer }> = []
  let offset = 0
  let pendingLongName: string | null = null

  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512)
    // 连续全零块表示归档结束
    if (header.every((byte) => byte === 0)) break

    const rawName = readTarString(header, 0, 100)
    const sizeText = readTarString(header, 124, 12)
    const size = Number.parseInt(sizeText, 8) || 0
    const typeFlag = String.fromCharCode(header[156] ?? 0)
    const prefix = readTarString(header, 345, 155)
    const dataStart = offset + 512
    const dataEnd = Math.min(buf.length, dataStart + size)
    const nextOffset = dataStart + Math.ceil(size / 512) * 512

    if (typeFlag === "L") {
      pendingLongName = buf
        .subarray(dataStart, dataEnd)
        .toString("utf8")
        .replace(/\0+$/, "")
    } else if (typeFlag === "0" || typeFlag === "\0") {
      const fullPath =
        pendingLongName ?? (prefix ? `${prefix}/${rawName}` : rawName)
      pendingLongName = null
      if (fullPath) {
        entries.push({
          path: fullPath.startsWith("/") ? fullPath : `/${fullPath}`,
          content: buf.subarray(dataStart, dataEnd),
        })
      }
    } else {
      pendingLongName = null
    }

    offset = nextOffset
  }

  return entries
}

/** 解析 Darwin `ifconfig -a` 输出为结构化网卡列表。 */
export const parseIfconfig = (raw: string): IosNetworkInterface[] => {
  const result: IosNetworkInterface[] = []
  let current: IosNetworkInterface | null = null
  for (const line of raw.split(/\r?\n/)) {
    const header = line.match(
      /^([a-zA-Z0-9._-]+):\s+flags=[^\s<]*<([^>]*)>(?:.*mtu\s+(\d+))?/
    )
    if (header?.[1]) {
      if (current) result.push(current)
      current = {
        name: header[1],
        flags: header[2] || null,
        mtu: toIntOrNull(header[3]),
        mac: null,
        ipv4: [],
        ipv6: [],
        status: null,
      }
      continue
    }
    if (!current) continue
    const ether = line.match(/^\s+ether\s+([0-9a-fA-F:]+)/)
    if (ether?.[1]) {
      current.mac = ether[1]
      continue
    }
    const inet = line.match(/^\s+inet\s+(\d+\.\d+\.\d+\.\d+)/)
    if (inet?.[1]) {
      current.ipv4.push(inet[1])
      continue
    }
    const inet6 = line.match(/^\s+inet6\s+(\S+)/)
    if (inet6?.[1]) {
      current.ipv6.push(inet6[1])
      continue
    }
    const status = line.match(/^\s+status:\s+(.+)$/)
    if (status?.[1]) {
      current.status = status[1].trim()
    }
  }
  if (current) result.push(current)
  return result
}

/** 解析 Darwin `netstat -an` 输出（TCP/UDP 监听与连接）。 */
export const parseNetstat = (raw: string): IosNetworkSocket[] => {
  const sockets: IosNetworkSocket[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!/^(tcp|udp)[46]?(\s|$)/i.test(trimmed)) continue
    const parts = trimmed.split(/\s+/)
    if (parts.length < 5) continue
    const proto = parts[0] ?? ""
    const localAddress = parts[3] ?? ""
    const foreignAddress = parts[4] ?? ""
    const state =
      parts[5] ?? (proto.toLowerCase().startsWith("udp") ? "UDP" : "")
    if (!localAddress) continue
    sockets.push({ proto, localAddress, foreignAddress, state })
  }
  return sockets
}

/** 解析 Darwin `netstat -rn` 路由表输出。 */
export const parseRouteTable = (raw: string): IosRouteEntry[] => {
  const routes: IosRouteEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (
      !trimmed ||
      trimmed.startsWith("Routing tables") ||
      trimmed.startsWith("Internet") ||
      trimmed.startsWith("Destination")
    ) {
      continue
    }
    const parts = trimmed.split(/\s+/)
    if (parts.length < 4) continue
    routes.push({
      destination: parts[0] ?? "",
      gateway: parts[1] ?? "",
      flags: parts[2] ?? "",
      iface: parts[3] ?? "",
    })
  }
  return routes
}

/** 解析 Darwin `arp -an` 邻居表输出。 */
export const parseArp = (raw: string): IosArpEntry[] => {
  const entries: IosArpEntry[] = []
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(
      /\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-fA-F:]+|\(incomplete\))\s+on\s+(\S+)(.*)$/
    )
    if (!match) continue
    const ip = match[1] ?? ""
    const mac = match[2] ?? ""
    const iface = match[3] ?? ""
    const rest = match[4] ?? ""
    if (ip) {
      entries.push({
        ip,
        mac,
        iface,
        permanent: rest.includes("permanent"),
      })
    }
  }
  return entries
}
