import { PublicOperationError } from "@server/common/public-error"
import type {
  ModemDeviceInfo,
  ModemDmzRule,
  ModemFirewallLevel,
  ModemOpticInfo,
  ModemPortMapping,
  ModemSecurityState,
  ModemTestResult,
  ModemWanConnection,
} from "@shared/api-contract"

const REQUEST_TIMEOUT_MS = 8_000

/** 华为前端 JS 字面量常用 \xNN 转义（如 \x2e、\x3a、\x5f、\x2d）。 */
export const decodeHuaweiJsString = (raw: string): string =>
  raw
    .replaceAll(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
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
  }
}

export const parseOpticInfo = (html: string): ModemOpticInfo => {
  const optic = findFirstCallArgs(html, "OpticInfo")
  const stats = findFirstCallArgs(html, "stLinkStats")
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
    bytesSent: stats?.[1] || null,
    bytesReceived: stats?.[2] || null,
    lanOpticStatus: null,
  }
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
      await fetchWithTimeout(`${this.baseUrl}/logout.cgi`, {
        headers: {
          Cookie: this.cookieHeader,
          Referer: `${this.baseUrl}/`,
        },
      })
    } catch {
      // 光猫 logout.cgi 常直接关闭连接，忽略登出阶段异常。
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

const openSessionInternal = async (
  creds: HuaweiCredentials
): Promise<
  | { ok: true; session: HuaweiModemSession; landingPage: string | null }
  | { ok: false; result: ModemTestResult }
> => {
  const baseUrl = creds.baseUrl.replace(/\/+$/, "")
  const loginRes = await fetchWithTimeout(`${baseUrl}/`)
  const loginHtml = (await loginRes.text()).replace(/^\uFEFF/, "")
  const meta = parseLoginPageMeta(loginHtml)

  if (meta.loginTimes >= meta.errLoginLockNum && meta.lockLeftSeconds > 0) {
    return {
      ok: false,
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
        Cookie: "body:Language:chinese:id=-1",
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
    return {
      ok: false,
      result: {
        ok: false,
        role: "unknown",
        landingPage,
        productName: afterMeta.productName ?? meta.productName,
        area: afterMeta.area ?? meta.area,
        cfgMode: afterMeta.cfgMode ?? meta.cfgMode,
        loginTimes: afterMeta.loginTimes,
        lockLeftSeconds: afterMeta.lockLeftSeconds,
        message:
          afterMeta.loginTimes >= afterMeta.errLoginLockNum
            ? `账号或密码错误，光猫已触发锁定（剩余 ${afterMeta.lockLeftSeconds} 秒）`
            : `账号或密码错误（已失败 ${afterMeta.loginTimes}/${afterMeta.errLoginLockNum} 次）`,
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
      throw new PublicOperationError(403, opened.result.message)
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
