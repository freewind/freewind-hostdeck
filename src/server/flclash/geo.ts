import type { Stats } from "node:fs"
import { lstat, readFile } from "node:fs/promises"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  FlClashGeoip,
  FlClashGeosite,
  FlClashMmdb,
} from "@shared/api-contract"
import { extractGeoIpDbLabels } from "@shared/flclash-rules"
import { parseGeoipDat } from "./geo-dat"
import { pickNumber, pickString, readMmdbMeta, walkMmdb } from "./mmdb"
import { readVarint } from "./protobuf"

const GEO_PREVIEW_LIMIT = 30
const MMDB_GROUP_LIMIT = 500
const GEOSITE_DOMAIN_TYPES = ["plain", "regex", "rootdomain", "full"] as const

type GeositeDomainType = (typeof GEOSITE_DOMAIN_TYPES)[number]

type GeositeCategory = {
  code: string
  domains: { type: GeositeDomainType; value: string; attributes: string[] }[]
}

const GEO_CANDIDATES = {
  geosite: ["GeoSite.dat", "geosite.dat"],
  geoip: ["GeoIP.dat", "geoip.dat"],
  geoipDb: ["GEOIP.metadb", "geoip.metadb", "Country.mmdb"],
  asn: ["ASN.mmdb", "GeoLite2-ASN.mmdb"],
} as const

const resolveGeoFile = async (
  candidates: readonly string[],
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<{ file: string; info: Stats }> => {
  for (const name of candidates) {
    const file = path.join(dataDir, name)
    try {
      const info = await lstat(file)
      if (info.isFile()) return { file, info }
    } catch {
      // 继续尝试下一个候选文件名
    }
  }
  const tried = candidates.map((name) => path.join(dataDir, name)).join(" / ")
  throw new PublicOperationError(
    404,
    `找不到 ${candidates[0]}（已查找：${tried}；请在 FlClash / Mihomo 运行目录维护 GEO 数据）`
  )
}

/* ---------- GeoSite.dat ---------- */

let geositeCache: {
  file: string
  modified: number
  categories: GeositeCategory[]
} | null = null

const readAttributeKey = (
  buffer: Buffer,
  start: number,
  end: number
): string | null => {
  let cursor = start
  let key: string | null = null
  while (cursor < end) {
    const tag = readVarint(buffer, cursor)
    cursor = tag.next
    const kind = tag.value >> 3
    const wire = tag.value & 7
    if (wire === 0) {
      cursor = readVarint(buffer, cursor).next
    } else if (wire === 2) {
      const len = readVarint(buffer, cursor)
      cursor = len.next
      const next = Math.min(cursor + len.value, end)
      if (kind === 1) key = buffer.toString("utf8", cursor, next)
      cursor = next
    } else {
      break
    }
  }
  return key
}

const parseGeosite = (buffer: Buffer): GeositeCategory[] => {
  const categories: GeositeCategory[] = []
  let offset = 0
  while (offset < buffer.length) {
    const outer = readVarint(buffer, offset)
    offset = outer.next
    const field = outer.value >> 3
    const wire = outer.value & 7
    if (wire !== 2) break
    const length = readVarint(buffer, offset)
    offset = length.next
    const end = Math.min(offset + length.value, buffer.length)
    if (field !== 1) {
      offset = end
      continue
    }
    let code = ""
    const domains: GeositeCategory["domains"] = []
    while (offset < end) {
      const inner = readVarint(buffer, offset)
      offset = inner.next
      const innerField = inner.value >> 3
      const innerWire = inner.value & 7
      if (innerWire !== 2) {
        if (innerWire === 0) offset = readVarint(buffer, offset).next
        continue
      }
      const innerLength = readVarint(buffer, offset)
      offset = innerLength.next
      const innerEnd = Math.min(offset + innerLength.value, end)
      if (innerField === 1) {
        code = buffer.toString("utf8", offset, innerEnd)
      } else if (innerField === 2) {
        let domainType: GeositeDomainType = "plain"
        let value = ""
        const attributes: string[] = []
        let cursor = offset
        while (cursor < innerEnd) {
          const fieldTag = readVarint(buffer, cursor)
          cursor = fieldTag.next
          const wireType = fieldTag.value & 7
          const kind = fieldTag.value >> 3
          if (wireType === 0) {
            const num = readVarint(buffer, cursor)
            cursor = num.next
            if (kind === 1) {
              domainType = GEOSITE_DOMAIN_TYPES[num.value] ?? "plain"
            }
          } else if (wireType === 2) {
            const len = readVarint(buffer, cursor)
            cursor = len.next
            const nextCursor = Math.min(cursor + len.value, innerEnd)
            if (kind === 2) value = buffer.toString("utf8", cursor, nextCursor)
            else if (kind === 3) {
              const attributeKey = readAttributeKey(buffer, cursor, nextCursor)
              if (attributeKey !== null) attributes.push(attributeKey)
            }
            cursor = nextCursor
          } else {
            break
          }
        }
        if (value !== "") domains.push({ type: domainType, value, attributes })
      }
      offset = innerEnd
    }
    if (code !== "") categories.push({ code, domains })
  }
  return categories
}

export const loadGeositeCategories = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<{
  file: string
  size: number
  modified: number
  categories: GeositeCategory[]
}> => {
  const { file, info } = await resolveGeoFile(GEO_CANDIDATES.geosite, dataDir)
  const modified = Math.floor(info.mtimeMs / 1000)
  if (
    geositeCache !== null &&
    geositeCache.file === file &&
    geositeCache.modified === modified
  ) {
    return {
      file,
      size: info.size,
      modified,
      categories: geositeCache.categories,
    }
  }
  let categories: GeositeCategory[]
  try {
    categories = parseGeosite(await readFile(file))
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      400,
      `读取或解析 GEO 文件失败（${file}）：${reason}`
    )
  }
  geositeCache = { file, modified, categories }
  return { file, size: info.size, modified, categories }
}

export const readFlClashGeosite = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashGeosite> => {
  const { file, size, modified, categories } =
    await loadGeositeCategories(dataDir)
  return {
    path: file,
    size,
    modified,
    totalCategories: categories.length,
    totalDomains: categories.reduce(
      (sum, category) => sum + category.domains.length,
      0
    ),
    categories: categories.map((category) => ({
      code: category.code,
      count: category.domains.length,
      preview: category.domains.slice(0, GEO_PREVIEW_LIMIT).map((domain) => ({
        type: domain.type,
        value: domain.value,
        attributes: domain.attributes,
      })),
    })),
  }
}

/* ---------- GeoIP.dat ---------- */

let geoipCache: {
  file: string
  modified: number
  categories: ReturnType<typeof parseGeoipDat>
} | null = null

export const readFlClashGeoip = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashGeoip> => {
  const { file, info } = await resolveGeoFile(GEO_CANDIDATES.geoip, dataDir)
  const modified = Math.floor(info.mtimeMs / 1000)
  if (
    geoipCache === null ||
    geoipCache.file !== file ||
    geoipCache.modified !== modified
  ) {
    try {
      geoipCache = {
        file,
        modified,
        categories: parseGeoipDat(await readFile(file), GEO_PREVIEW_LIMIT),
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new PublicOperationError(
        400,
        `读取或解析 GEO 文件失败（${file}）：${reason}`
      )
    }
  }
  const categories = geoipCache.categories
  return {
    path: file,
    size: info.size,
    modified,
    totalCategories: categories.length,
    totalCidrs: categories.reduce((sum, item) => sum + item.count, 0),
    categories,
  }
}

/* ---------- GEOIP.metadb / Country.mmdb / ASN.mmdb ---------- */

const mmdbCache = new Map<
  string,
  {
    modified: number
    size: number
    meta: ReturnType<typeof readMmdbMeta>
    totalNetworks: number
    totalGroups: number
    groups: { key: string; label: string; count: number; preview: string[] }[]
  }
>()

const loadMmdbGroups = async (
  candidates: readonly string[],
  kind: "geoipDb" | "asn",
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashMmdb> => {
  const { file, info } = await resolveGeoFile(candidates, dataDir)
  const modified = Math.floor(info.mtimeMs / 1000)
  const cached = mmdbCache.get(file)
  if (cached !== undefined && cached.modified === modified) {
    return { path: file, ...cached }
  }

  let buffer: Buffer
  let meta: ReturnType<typeof readMmdbMeta>
  try {
    buffer = await readFile(file)
    meta = readMmdbMeta(buffer)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      400,
      `读取或解析 MMDB 文件失败（${file}）：${reason}`
    )
  }
  const accumulator = new Map<
    string | number,
    { label: string; count: number; preview: string[] }
  >()
  let totalNetworks = 0

  const addEntry = (
    key: string | number,
    label: string,
    getCidr: () => string
  ) => {
    const existing = accumulator.get(key)
    if (existing === undefined) {
      accumulator.set(key, { label, count: 1, preview: [getCidr()] })
      return
    }
    existing.count += 1
    if (existing.label === "" && label !== "") existing.label = label
    if (existing.preview.length < GEO_PREVIEW_LIMIT) {
      existing.preview.push(getCidr())
    }
  }

  walkMmdb(buffer, meta, (getCidr, data) => {
    totalNetworks += 1
    if (kind === "asn") {
      const asn = pickNumber(data, "autonomous_system_number") ?? 0
      const org = pickString(data, "autonomous_system_organization")
      addEntry(asn, org, getCidr)
      return
    }
    // GEOIP.metadb 支持单条网段挂多个标签（如 ["CN", "PRIVATE"]），逐个归组
    for (const item of extractGeoIpDbLabels(data)) {
      addEntry(item.key, item.label, getCidr)
    }
  })

  const groups = [...accumulator.entries()]
    .map(([key, item]) => ({
      key: kind === "asn" ? `AS${key}` : String(key),
      ...item,
    }))
    .sort((left, right) => right.count - left.count)
    .slice(0, MMDB_GROUP_LIMIT)

  const entry = {
    size: info.size,
    modified,
    meta,
    totalNetworks,
    totalGroups: accumulator.size,
    groups,
  }
  mmdbCache.set(file, entry)
  return { path: file, ...entry }
}

export const readFlClashGeoipDb = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashMmdb> =>
  loadMmdbGroups(GEO_CANDIDATES.geoipDb, "geoipDb", dataDir)

export const readFlClashAsn = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashMmdb> => loadMmdbGroups(GEO_CANDIDATES.asn, "asn", dataDir)
