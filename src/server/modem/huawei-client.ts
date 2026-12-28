import { PublicOperationError } from "@server/common/public-error"
import type {
  ModemDeviceInfo,
  ModemDhcpStaticState,
  ModemDmzRule,
  ModemFirewallLevel,
  ModemFttrDevice,
  ModemFttrInfo,
  ModemLanDevice,
  ModemLanPort,
  ModemOpticInfo,
  ModemPortMapping,
  ModemSecurityState,
  ModemTemperatures,
  ModemTestResult,
  ModemWanConnection,
} from "@shared/api-contract"

const REQUEST_TIMEOUT_MS = 8_000

/** 华为前端 JS 字面量常用 \xNN 与 \uNNNN 转义（如 \x2e、\x3a、\u534e\u4e3a）。 */
export const decodeHuaweiJsString = (raw: string): string =>
  raw
    .replaceAll(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replaceAll(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replaceAll(/\\(["'\\])/g, "$1")
    .trim()

/** 解析形如 new Foo("a","b",...) 的参数列表。 */
export const parseJsCallArgs = (argsText: string): string[] => {
  const result: string[] = []
  const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g
  for (const match of argsText.matchAll(re)) {
    result.push(decodeHuaweiJsString(match[1] ?? match[2] ?? ""))
  }
  return result
}

const findFirstCallArgs = (html: string, fnName: string): string[] | null => {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = html.match(new RegExp(`new\\s+${escaped}\\(([^)]*)\\)`))
  return match ? parseJsCallArgs(match[1] ?? "") : null
}

const findAllCallArgs = (html: string, fnName: string): string[][] => {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const re = new RegExp(`new\\s+${escaped}\\(([^)]*)\\)`, "g")
  const rows: string[][] = []
  for (const match of html.matchAll(re)) {
    rows.push(parseJsCallArgs(match[1] ?? ""))
  }
  return rows
}

const readJsVar = (html: string, name: string): string | null => {
  const match = html.match(new RegExp(`var\\s+${name}\\s*=\\s*'([^']*)'`))
  return match ? decodeHuaweiJsString(match[1] ?? "") : null
}

const readNumericJsVar = (html: string, name: string): number | null => {
  const match = html.match(
    new RegExp(`var\\s+${name}\\s*=\\s*['"]?(\\d+)['"]?`)
  )
  return match ? parseOptionalInt(match[1]) : null
}

const parseOptionalInt = (raw: string | undefined): number | null => {
  if (!raw) return null
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) ? num : null
}

const extractOntToken = (html: string): string | null => {
  const match = html.match(/id="hwonttoken"\s+value="([a-fA-F0-9]+)"/)
  if (match?.[1]) return match[1]
  const alt = html.match(/name="onttoken"[^>]*value="([a-fA-F0-9]+)"/)
  return alt?.[1] ?? null
}

/** IEEE 802 locally administered bit (bit 1 of first octet) indicates private/random MAC. */
export const isRandomMacAddress = (mac: string): boolean => {
  const first = mac.split(":")[0]
  if (!first) return false
  const val = Number.parseInt(first, 16)
  return Number.isFinite(val) && (val & 0x02) !== 0
}

/** 光功率单位 0.1 μW 转 dBm。 */
export const uw01ToDbm = (raw: string | undefined): string | null => {
  const val = Number.parseFloat((raw ?? "").trim())
  if (!Number.isFinite(val) || val <= 0) return null
  return (10 * Math.log10(val / 10_000)).toFixed(2)
}

const combineUint64 = (
  lowRaw: string | undefined,
  highRaw: string | undefined
): string => {
  try {
    const low = BigInt((lowRaw ?? "0").trim() || "0")
    const high = BigInt((highRaw ?? "0").trim() || "0")
    return (high * 4294967296n + low).toString()
  } catch {
    return lowRaw ?? "0"
  }
}

const parseLoginPageMeta = (html: string) => ({
  loginTimes: parseOptionalInt(readJsVar(html, "LoginTimes") ?? undefined) ?? 0,
  lockLeftSeconds:
    parseOptionalInt(readJsVar(html, "LockLeftTime") ?? undefined) ?? 0,
  errLoginLockNum:
    parseOptionalInt(readJsVar(html, "errloginlockNum") ?? undefined) ?? 3,
  productName: readJsVar(html, "ProductName"),
  cfgMode: readJsVar(html, "CfgMode"),
  area: readJsVar(html, "CfgFtWordArea"),
})

export const parseDeviceInfo = (html: string): ModemDeviceInfo => {
  const args = findFirstCallArgs(html, "stDeviceInfo") ?? []
  return {
    modelName: args[4] || "未知型号",
    serialNumber: args[1] || "",
    mac: args[7] || "",
    hardwareVersion: args[2] || "",
    softwareVersion: args[3] || "",
    sysVersion: args[14] || "",
    releaseTime: args[6] || "",
    accessType: args[12] || "",
    vendorId: args[5] || "",
    memTotalMb: parseOptionalInt(args[15]),
    flashTotalMb: parseOptionalInt(args[16]),
    cpuCores: parseOptionalInt(args[17]),
    cpuFreqMhz: readNumericJsVar(html, "deviceCpuFrequence"),
  }
}

const EMPTY_SENSOR = {
  currentC: null,
  warnThresholdC: null,
  alarmThresholdC: null,
}

export const parseTemperatureInfo = (js: string): ModemTemperatures => {
  const dataMatch = js.match(/temperatureData\s*=\s*'([^']*)'/)
  const alarmMatch = js.match(/temperatureAlarmLog\s*=\s*'([^']*)'/)
  const raw = decodeHuaweiJsString(dataMatch?.[1] ?? "")
  const re =
    /soc:(\d+),oneThd:(\d+),two:(\d+),wifi2g:(\d+),oneThd:(\d+),twoThd:(\d+),wifi5g:(\d+),oneThd:(\d+),twoThd:(\d+),optic:(\d+),oneThd:(\d+),twoThd:(\d+)/
  const m = raw.match(re)
  if (!m) {
    return {
      soc: EMPTY_SENSOR,
      wifi2g: EMPTY_SENSOR,
      wifi5g: EMPTY_SENSOR,
      optic: EMPTY_SENSOR,
      alarmLog: decodeHuaweiJsString(alarmMatch?.[1] ?? ""),
    }
  }
  return {
    soc: {
      currentC: parseOptionalInt(m[1]),
      warnThresholdC: parseOptionalInt(m[2]),
      alarmThresholdC: parseOptionalInt(m[3]),
    },
    wifi2g: {
      currentC: parseOptionalInt(m[4]),
      warnThresholdC: parseOptionalInt(m[5]),
      alarmThresholdC: parseOptionalInt(m[6]),
    },
    wifi5g: {
      currentC: parseOptionalInt(m[7]),
      warnThresholdC: parseOptionalInt(m[8]),
      alarmThresholdC: parseOptionalInt(m[9]),
    },
    optic: {
      currentC: parseOptionalInt(m[10]),
      warnThresholdC: parseOptionalInt(m[11]),
      alarmThresholdC: parseOptionalInt(m[12]),
    },
    alarmLog: decodeHuaweiJsString(alarmMatch?.[1] ?? ""),
  }
}

export const parseOpticInfo = (html: string): ModemOpticInfo => {
  const optic = findFirstCallArgs(html, "OpticInfo")
  const stats = findFirstCallArgs(html, "stLinkStats")
  const olt = findFirstCallArgs(html, "stOLTOpticInfo")
  const ponMode = readJsVar(html, "ontPonMode")
  const normalizePower = (raw: string | undefined): string | null => {
    const val = (raw ?? "").trim()
    return val && val !== "--" ? val : null
  }
  return {
    txPowerDbm: normalizePower(optic?.[1]),
    rxPowerDbm: normalizePower(optic?.[2]),
    voltageMv: normalizePower(optic?.[3]),
    temperatureC: normalizePower(optic?.[4]),
    biasMa: normalizePower(optic?.[5]),
    txPowerUw: normalizePower(optic?.[6]),
    rxPowerUw: normalizePower(optic?.[7]),
    ponMode: ponMode || null,
    oltBudgetClass: normalizePower(olt?.[1]),
    bytesSent: stats?.[1] || null,
    bytesReceived: stats?.[2] || null,
    packetsSent: stats?.[3] || null,
    packetsReceived: stats?.[4] || null,
    receivedErrNum: stats?.[5] || null,
    receivedErrRate: stats?.[6] || null,
    lanOpticStatus: null,
  }
}

export const parseFttrInfo = (
  userOpticHtml: string,
  coverHtml: string
): ModemFttrInfo => {
  const mainOptic = findFirstCallArgs(userOpticHtml, "UserOpticInfo")
  const status = readJsVar(userOpticHtml, "opticStatus")

  const rxBySn = new Map<
    string,
    { rxDbm: string | null; auth: string | null }
  >()
  const authMatch = userOpticHtml.match(/var\s+allApAuth\s*=\s*'([^']*)'/)
  if (authMatch?.[1]) {
    try {
      const parsed = JSON.parse(decodeHuaweiJsString(authMatch[1])) as {
        List?: Array<{
          sn?: string
          dnOptRxPowerDbm?: string
          authResult?: string
        }>
      }
      for (const item of parsed.List ?? []) {
        if (!item.sn) continue
        rxBySn.set(item.sn.toLowerCase(), {
          rxDbm: uw01ToDbm(item.dnOptRxPowerDbm),
          auth: item.authResult ?? null,
        })
      }
    } catch {
      // 忽略无法解析的 JSON 片段
    }
  }

  // stApDevice(domain, type, sn, hwversion, swversion, uptime, channel, transmitepower,
  //   ApOnlineFlag, SupportedRFBand, UplinkType, GhnMacAddr, APMacAddr, ...)
  const devices: ModemFttrDevice[] = []
  for (const args of findAllCallArgs(coverHtml, "stApDevice")) {
    const sn = args[2] ?? ""
    if (!sn) continue
    const auth = rxBySn.get(sn.toLowerCase())
    devices.push({
      modelName: args[1] || "从光猫",
      serialNumber: sn,
      mac: args[12] || args[17] || "",
      hardwareVersion: args[3] || "",
      softwareVersion: args[4] || "",
      uptime: args[5] || "",
      online: args[8] === "1",
      bands: args[9] || "",
      uplinkType: args[10] || "",
      rxPowerDbm: auth?.rxDbm ?? null,
      authResult: auth?.auth ?? null,
    })
  }

  return {
    status: status || null,
    mainTxDbm: uw01ToDbm(mainOptic?.[1]),
    mainVoltageMv: mainOptic?.[2]
      ? String(Math.round(Number(mainOptic[2]) / 10))
      : null,
    mainTempC: mainOptic?.[3]
      ? String(Math.round(Number(mainOptic[3]) / 256))
      : null,
    mainBiasMa: mainOptic?.[4]
      ? String(Math.round(Number(mainOptic[4]) / 500))
      : null,
    devices,
  }
}

const ETH_SPEED_LABELS: Record<string, string> = {
  "0": "10 Mbps",
  "1": "100 Mbps",
  "2": "1000 Mbps",
  "3": "2500 Mbps",
  "4": "10000 Mbps",
  "6": "5000 Mbps",
}

const ETH_MODE_LABELS: Record<string, string> = {
  "0": "半双工",
  "1": "全双工",
}

export const parseLanPorts = (ethHtml: string): ModemLanPort[] => {
  const geList = findAllCallArgs(ethHtml, "GEInfo")
  const statsByPort = new Map<string, { tx: string; rx: string }>()
  for (const args of findAllCallArgs(ethHtml, "LANStats")) {
    const portMatch = (args[0] ?? "").match(/LANPort\.(\d+)\./)
    if (!portMatch?.[1]) continue
    statsByPort.set(portMatch[1], {
      tx: combineUint64(args[3], args[4]),
      rx: combineUint64(args[9], args[10]),
    })
  }

  const ports: ModemLanPort[] = []
  for (const args of geList) {
    const portMatch = (args[0] ?? "").match(/LANPort\.(\d+)\./)
    if (!portMatch?.[1]) continue
    const portKey = portMatch[1]
    const linked = args[3] === "1"
    const stats = statsByPort.get(portKey)
    ports.push({
      port: Number.parseInt(portKey, 10),
      linked,
      speed: linked
        ? (ETH_SPEED_LABELS[args[2] ?? ""] ?? args[2] ?? "—")
        : "未连接",
      mode: linked ? (ETH_MODE_LABELS[args[1] ?? ""] ?? args[1] ?? "—") : "—",
      txBytes: stats?.tx ?? "0",
      rxBytes: stats?.rx ?? "0",
    })
  }
  return ports.sort((a, b) => a.port - b.port)
}

export const parseLanDevices = (userDevHtml: string): ModemLanDevice[] => {
  const seen = new Set<string>()
  const rows: ModemLanDevice[] = []
  for (const args of findAllCallArgs(userDevHtml, "USERDevice")) {
    if (args.length < 10) continue
    const ipAddress = args[1] ?? ""
    const macAddress = (args[2] ?? "").toLowerCase()
    if (!ipAddress.startsWith("192.168.") || !macAddress) continue
    const key = `${ipAddress}|${macAddress}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      ipAddress,
      macAddress,
      online: args[6] === "Online",
      ipType: args[4] ?? "",
      port: args[3] ?? "",
      hostName: args[9] ?? "",
      brand: args[17] ?? "",
      isRandomMac: isRandomMacAddress(macAddress),
      lastChanged: args[19] ?? "",
    })
  }
  return rows.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1
    if (a.lastChanged !== b.lastChanged) {
      return b.lastChanged.localeCompare(a.lastChanged)
    }
    return a.ipAddress.localeCompare(b.ipAddress, undefined, { numeric: true })
  })
}

export const parseDhcpStatic = (
  dhcpStaticHtml: string,
  lanDevices: readonly ModemLanDevice[]
): ModemDhcpStaticState => {
  const maxCount = readNumericJsVar(dhcpStaticHtml, "maxBindSize") ?? 16
  const devByMac = new Map<string, ModemLanDevice>()
  for (const dev of lanDevices) {
    const prev = devByMac.get(dev.macAddress)
    if (
      !prev ||
      (dev.online && !prev.online) ||
      (dev.online === prev.online && dev.lastChanged > prev.lastChanged)
    ) {
      devByMac.set(dev.macAddress, dev)
    }
  }

  const arrayMatch = dhcpStaticHtml.match(
    /var\s+Dhcps\s*=\s*new\s+Array\([^;]+\);/
  )
  const bindings = findAllCallArgs(arrayMatch?.[0] ?? dhcpStaticHtml, "stDhcp")
    .filter((args) => (args[0] ?? "").includes("DHCPStaticAddress"))
    .map((args) => {
      const macAddress = (args[3] ?? "").toLowerCase()
      const matched = devByMac.get(macAddress)
      return {
        domain: args[0] ?? "",
        enabled: args[1] === "1",
        ipAddress: args[2] ?? "",
        macAddress,
        isRandomMac: isRandomMacAddress(macAddress),
        hostName: matched?.hostName || null,
        brand: matched?.brand || null,
        online: matched ? matched.online : null,
      }
    })
    .sort((a, b) =>
      a.ipAddress.localeCompare(b.ipAddress, undefined, { numeric: true })
    )

  return { maxCount, bindings }
}

const wanInstanceKey = (domain: string): string | null => {
  const m = domain.match(/WANConnectionDevice\.(\d+)\./)
  return m?.[1] ?? null
}

const ipv6InstanceKey = (domain: string): string | null => {
  const m = domain.match(/X_HW_ShowInterface\.(\d+)/)
  return m?.[1] ?? null
}

export const parseWanConnections = (
  wanHtml: string,
  wanV6Html: string
): ModemWanConnection[] => {
  const v6InfoByIdx = new Map<
    string,
    {
      status: string
      dns: string[]
      gateway: string
      addresses: string[]
      prefixes: string[]
    }
  >()
  const ensureV6 = (idx: string) => {
    let entry = v6InfoByIdx.get(idx)
    if (!entry) {
      entry = { status: "", dns: [], gateway: "", addresses: [], prefixes: [] }
      v6InfoByIdx.set(idx, entry)
    }
    return entry
  }

  for (const args of findAllCallArgs(wanV6Html, "IPv6WanInfo")) {
    const idx = ipv6InstanceKey(args[0] ?? "")
    if (!idx) continue
    const entry = ensureV6(idx)
    entry.status = args[2] ?? ""
    entry.dns = (args[7] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    entry.gateway = args[10] ?? ""
  }
  for (const args of findAllCallArgs(wanV6Html, "IPv6AddressInfo")) {
    const idx = ipv6InstanceKey(args[0] ?? "")
    if (!idx) continue
    const origin = args[2] ?? ""
    const addr = args[3] ?? ""
    if (!addr || origin === "LinkLocal") continue
    ensureV6(idx).addresses.push(addr)
  }
  for (const args of findAllCallArgs(wanV6Html, "IPv6PrefixInfo")) {
    const idx = ipv6InstanceKey(args[0] ?? "")
    if (!idx) continue
    const prefix = args[2] ?? ""
    if (!prefix) continue
    ensureV6(idx).prefixes.push(prefix)
  }

  const list: ModemWanConnection[] = []

  // WanIP 参数顺序取自 /html/bbsp/common/getWanDynamicData.asp
  for (const args of findAllCallArgs(wanHtml, "WanIP")) {
    const domain = args[0] ?? ""
    const idx = wanInstanceKey(domain)
    const v6 = idx ? (v6InfoByIdx.get(idx) ?? null) : null
    list.push({
      domain,
      name: args[8] || domain,
      protocol: "IPoE",
      mode: args[13] || "",
      serviceList: args[26] || "",
      status: args[5] || args[12] || "",
      lastError: args[6] || "",
      vlanId: args[21] || "",
      mac: args[4] || "",
      ipAddress: args[15] || "",
      subnetMask: args[16] || "",
      gateway: args[17] || "",
      dns: (args[20] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      natEnabled: args[18] === "1",
      mtu: args[35] || "",
      uptimeSeconds: parseOptionalInt(args[43]),
      pppoeUsername: null,
      ipv4Enabled: args[30] === "1",
      ipv6Enabled: args[31] === "1",
      ipv6:
        v6 &&
        (v6.addresses.length > 0 ||
          v6.prefixes.length > 0 ||
          v6.status === "Connected")
          ? v6
          : null,
    })
  }

  // WanPPP 参数顺序取自 /html/bbsp/common/getWanDynamicData.asp
  for (const args of findAllCallArgs(wanHtml, "WanPPP")) {
    const domain = args[0] ?? ""
    const idx = wanInstanceKey(domain)
    const v6 = idx ? (v6InfoByIdx.get(idx) ?? null) : null
    list.push({
      domain,
      name: args[8] || domain,
      protocol: "PPPoE",
      mode: args[13] || "",
      serviceList: args[27] || "",
      status: args[5] || args[12] || "",
      lastError: args[6] || "",
      vlanId: args[23] || "",
      mac: args[4] || "",
      ipAddress: args[14] || "",
      subnetMask: "",
      gateway: args[15] || "",
      dns: (args[18] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      natEnabled: args[16] === "1",
      mtu: args[37] || "",
      uptimeSeconds: parseOptionalInt(args[40]),
      pppoeUsername: args[19] || null,
      ipv4Enabled: args[32] === "1",
      ipv6Enabled: args[33] === "1",
      ipv6:
        v6 &&
        (v6.addresses.length > 0 ||
          v6.prefixes.length > 0 ||
          v6.status === "Connected")
          ? v6
          : null,
    })
  }

  return list.sort((a, b) => a.name.localeCompare(b.name))
}

export const parseSecurityState = (
  v4FwHtml: string,
  v6FwHtml: string,
  ledHtml: string,
  tr069Html: string
): ModemSecurityState => {
  const fltRaw = readJsVar(v4FwHtml, "FltsecLevel")
  let ipv4FirewallLevel: ModemFirewallLevel | null = null
  if (fltRaw === "1") ipv4FirewallLevel = "off"
  else if (fltRaw === "2") ipv4FirewallLevel = "on"
  else if (fltRaw === "3") ipv4FirewallLevel = "dos"

  const v6Raw = readJsVar(v6FwHtml, "IPv6Firewall")
  const ipv6FirewallEnabled =
    v6Raw === "1" ? true : v6Raw === "0" ? false : null

  const ledRaw = readJsVar(ledHtml, "EnableLedSwitch")
  let ledMode: "on" | "off" | "delay" | null = null
  if (ledRaw === "0") ledMode = "on"
  else if (ledRaw === "1") ledMode = "off"
  else if (ledRaw === "2") ledMode = "delay"

  const cwmp = findFirstCallArgs(tr069Html, "stCWMP")
  return {
    ipv4FirewallLevel,
    ipv4FirewallRaw: fltRaw,
    ipv6FirewallEnabled,
    ledMode,
    tr069Enabled: cwmp ? cwmp[1] === "1" : null,
    tr069Url: cwmp?.[4] || null,
    tr069Interval: parseOptionalInt(cwmp?.[2]),
  }
}

export const parseDmzRules = (
  dmzHtml: string,
  wanByDomain: Map<string, string>
): ModemDmzRule[] => {
  const rows: ModemDmzRule[] = []
  for (const args of findAllCallArgs(dmzHtml, "stDMZInfo")) {
    const domain = args[0] ?? ""
    const hostIp = args[2] ?? ""
    if (!domain || !hostIp) continue
    const wanDomain = domain.replace(/\.X_HW_DMZ.*$/, "")
    rows.push({
      domain,
      wanName: wanByDomain.get(wanDomain) ?? wanDomain,
      enabled: args[1] === "1",
      hostIp,
    })
  }
  return rows
}

export const parsePortMappings = (
  pmHtml: string,
  wanByDomain: Map<string, string>
): ModemPortMapping[] => {
  const rows: ModemPortMapping[] = []
  for (const args of findAllCallArgs(pmHtml, "stPortMap")) {
    const domain = args[0] ?? ""
    const inClient = args[9] ?? args[5] ?? ""
    if (!domain || !inClient) continue
    const wanDomain = domain.replace(/\.PortMapping\.\d+$/, "")
    rows.push({
      domain,
      wanName: wanByDomain.get(wanDomain) ?? wanDomain,
      enabled: args[1] === "1",
      protocol: (args[2] ?? "").toUpperCase(),
      externalPort: args[3] ?? "",
      internalPort: args[6] ?? "",
      internalClient: inClient,
      description: args[10] ?? "",
    })
  }
  return rows
}

export type HuaweiCredentials = {
  baseUrl: string
  username: string
  password: string
}

const fetchWithTimeout = async (
  url: string,
  init?: RequestInit
): Promise<Response> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new PublicOperationError(
        500,
        `连接光猫超时（${REQUEST_TIMEOUT_MS / 1000}s）：${url}`
      )
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `无法连接光猫（${url}）：${detail}`)
  } finally {
    clearTimeout(timer)
  }
}

const extractCookieHeader = (res: Response): string | null => {
  const list =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : []
  const rawList =
    list.length > 0
      ? list
      : (() => {
          const single = res.headers.get("set-cookie")
          return single ? [single] : []
        })()
  const pairs = rawList
    .map((item) => item.split(";")[0]?.trim() ?? "")
    .filter((item) => item.includes("="))
  return pairs.length > 0 ? pairs.join("; ") : null
}

const roleFromLandingPage = (
  landingPage: string | null
): "telecomadmin" | "useradmin" | "unknown" => {
  if (!landingPage) return "unknown"
  if (landingPage.includes("Aindex.asp")) return "telecomadmin"
  if (landingPage.includes("index.asp")) return "useradmin"
  return "unknown"
}

export class HuaweiModemSession {
  constructor(
    private readonly baseUrl: string,
    private readonly cookieHeader: string,
    readonly role: "telecomadmin" | "useradmin" | "unknown",
    readonly cfgMode: string,
    readonly area: string,
    readonly productName: string
  ) {}

  async getText(pagePath: string): Promise<string> {
    const res = await fetchWithTimeout(`${this.baseUrl}${pagePath}`, {
      headers: {
        Cookie: this.cookieHeader,
        Referer: `${this.baseUrl}/`,
      },
    })
    if (!res.ok) {
      throw new PublicOperationError(
        res.status === 403 ? 403 : 500,
        `读取光猫页面失败（HTTP ${res.status}）：${pagePath}`
      )
    }
    return (await res.text()).replace(/^\uFEFF/, "")
  }

  async postSet(
    pagePathForToken: string,
    cgiPath: string,
    params: Record<string, string>
  ): Promise<string> {
    const pageHtml = await this.getText(pagePathForToken)
    const token = extractOntToken(pageHtml)
    if (!token) {
      throw new PublicOperationError(
        500,
        `未能从光猫页面获取操作令牌（${pagePathForToken}）`
      )
    }
    const body = new URLSearchParams({
      ...params,
      "x.X_HW_Token": token,
    })
    const res = await fetchWithTimeout(`${this.baseUrl}${cgiPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: this.cookieHeader,
        Referer: `${this.baseUrl}${pagePathForToken}`,
      },
      body: body.toString(),
    })
    if (!res.ok) {
      throw new PublicOperationError(
        res.status === 403 ? 403 : 500,
        `提交光猫配置失败（HTTP ${res.status}）：${cgiPath}`
      )
    }
    return (await res.text()).replace(/^\uFEFF/, "")
  }

  async logout(): Promise<void> {
    try {
      const referer = `${this.baseUrl}/CustomApp/Aindex.asp`
      const tokenRes = await fetchWithTimeout(
        `${this.baseUrl}/html/ssmp/common/GetRandToken.asp`,
        {
          method: "POST",
          headers: {
            Cookie: this.cookieHeader,
            Referer: referer,
          },
          body: "",
        }
      )
      if (!tokenRes.ok) return
      const token = (await tokenRes.text()).replace(/^\uFEFF/, "").trim()
      if (!token) return
      const logoutRes = await fetchWithTimeout(
        `${this.baseUrl}/logout.cgi?RequestFile=html/logout.html`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Cookie: this.cookieHeader,
            Referer: referer,
          },
          body: new URLSearchParams({ "x.X_HW_Token": token }).toString(),
        }
      )
      await logoutRes.text()
    } catch {
      // 忽略登出阶段网络异常，避免覆盖主请求结果。
    }
  }
}

/** 串行执行光猫会话，避免并发请求互相挤掉登录态或触发失败计数。 */
let sessionQueue: Promise<unknown> = Promise.resolve()

const runSerialized = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = sessionQueue.then(fn, fn)
  sessionQueue = next.catch(() => undefined)
  return next
}

export const parseLoginFailureMessage = (
  authBody: string,
  meta: {
    loginTimes: number
    lockLeftSeconds: number
    errLoginLockNum: number
  }
): { status: 403 | 409; message: string } => {
  if (
    /PrompterDes\[['"]s1321['"]\]/.test(authBody) ||
    authBody.includes("已达最大用户数") ||
    authBody.includes("用户已登录")
  ) {
    return {
      status: 409,
      message:
        "光猫提示：已达最大用户数或当前账号已在其他设备/浏览器登录，请稍后或退出另一端后重试",
    }
  }
  if (meta.loginTimes >= meta.errLoginLockNum) {
    return {
      status: 403,
      message: `账号或密码错误，光猫已触发锁定（剩余 ${meta.lockLeftSeconds} 秒）`,
    }
  }
  if (meta.loginTimes > 0) {
    return {
      status: 403,
      message: `账号或密码错误（已失败 ${meta.loginTimes}/${meta.errLoginLockNum} 次）`,
    }
  }
  return {
    status: 409,
    message: `光猫未返回登录会话（失败计数 ${meta.loginTimes}/${meta.errLoginLockNum}，可能是并发会话冲突或光猫页面异常）`,
  }
}

const openSessionInternal = async (
  creds: HuaweiCredentials
): Promise<
  | { ok: true; session: HuaweiModemSession; landingPage: string | null }
  | { ok: false; status: 403 | 409; result: ModemTestResult }
> => {
  const baseUrl = creds.baseUrl.replace(/\/+$/, "")
  const loginRes = await fetchWithTimeout(`${baseUrl}/`)
  const loginHtml = (await loginRes.text()).replace(/^\uFEFF/, "")
  const meta = parseLoginPageMeta(loginHtml)

  if (meta.loginTimes >= meta.errLoginLockNum && meta.lockLeftSeconds > 0) {
    return {
      ok: false,
      status: 403,
      result: {
        ok: false,
        role: "unknown",
        landingPage: null,
        productName: meta.productName,
        area: meta.area,
        cfgMode: meta.cfgMode,
        loginTimes: meta.loginTimes,
        lockLeftSeconds: meta.lockLeftSeconds,
        message: `光猫登录已被暂时锁定，请 ${meta.lockLeftSeconds} 秒后重试`,
      },
    }
  }

  const tokenRes = await fetchWithTimeout(`${baseUrl}/asp/GetRandCount.asp`, {
    method: "POST",
    body: "",
    headers: { Referer: `${baseUrl}/` },
  })
  const randToken = (await tokenRes.text()).replace(/^\uFEFF/, "").trim()
  if (!randToken) {
    throw new PublicOperationError(500, "未能获取光猫登录随机令牌")
  }

  const form = new URLSearchParams({
    UserName: creds.username,
    PassWord: Buffer.from(creds.password, "utf8").toString("base64"),
    Language: "chinese",
    "x.X_HW_Token": randToken,
  })
  const authRes = await fetchWithTimeout(
    `${baseUrl}/login.cgi?&SubmitType=Login`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${baseUrl}/`,
        Cookie: "Cookie=body:Language:chinese:SubmitType=Login:id=-1",
      },
      body: form.toString(),
    }
  )
  const authBody = (await authRes.text()).replace(/^\uFEFF/, "")
  const cookieHeader = extractCookieHeader(authRes)
  const pageMatch = authBody.match(/var\s+pageName\s*=\s*'([^']+)'/)
  const landingPage = pageMatch?.[1] ?? null

  if (!cookieHeader) {
    const afterRes = await fetchWithTimeout(`${baseUrl}/`)
    const afterMeta = parseLoginPageMeta(await afterRes.text())
    const failure = parseLoginFailureMessage(authBody, afterMeta)
    return {
      ok: false,
      status: failure.status,
      result: {
        ok: false,
        role: "unknown",
        landingPage,
        productName: afterMeta.productName ?? meta.productName,
        area: afterMeta.area ?? meta.area,
        cfgMode: afterMeta.cfgMode ?? meta.cfgMode,
        loginTimes: afterMeta.loginTimes,
        lockLeftSeconds: afterMeta.lockLeftSeconds,
        message: failure.message,
      },
    }
  }

  const session = new HuaweiModemSession(
    baseUrl,
    cookieHeader,
    roleFromLandingPage(landingPage),
    meta.cfgMode ?? "",
    meta.area ?? "",
    meta.productName ?? ""
  )
  return { ok: true, session, landingPage }
}

export const withModemSession = <T>(
  creds: HuaweiCredentials,
  fn: (session: HuaweiModemSession) => Promise<T>
): Promise<T> =>
  runSerialized(async () => {
    const opened = await openSessionInternal(creds)
    if (!opened.ok) {
      throw new PublicOperationError(opened.status, opened.result.message)
    }
    try {
      return await fn(opened.session)
    } finally {
      await opened.session.logout()
    }
  })

export const testModemCredentials = (
  creds: HuaweiCredentials
): Promise<ModemTestResult> =>
  runSerialized(async () => {
    const opened = await openSessionInternal(creds)
    if (!opened.ok) return opened.result
    try {
      const roleLabel =
        opened.session.role === "telecomadmin"
          ? "超级管理员（telecomadmin）"
          : opened.session.role === "useradmin"
            ? "普通用户（useradmin）"
            : "已登录（角色未知）"
      return {
        ok: true,
        role: opened.session.role,
        landingPage: opened.landingPage,
        productName: opened.session.productName || null,
        area: opened.session.area || null,
        cfgMode: opened.session.cfgMode || null,
        loginTimes: 0,
        lockLeftSeconds: 0,
        message: `连接成功：${roleLabel}`,
      }
    } finally {
      await opened.session.logout()
    }
  })
