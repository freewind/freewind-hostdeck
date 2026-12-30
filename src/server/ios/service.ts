import net from "node:net"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type {
  IosAppsResponse,
  IosAptSourceSaveBody,
  IosAptSourcesResponse,
  IosCommandBody,
  IosCommandExecution,
  IosControlActionBody,
  IosControlActionResponse,
  IosCrashLogsResponse,
  IosDevice,
  IosDeviceInfo,
  IosDeviceProbeResult,
  IosFileActionBody,
  IosFileArchiveBody,
  IosFileContentResponse,
  IosFileExtractBody,
  IosFileListResponse,
  IosFileWriteBody,
  IosInstalledApp,
  IosNetworkOverview,
  IosPackageActionBody,
  IosPackageSearchResponse,
  IosPackagesResponse,
  IosPlistPreviewResponse,
  IosProcessesResponse,
  IosProcessKillBody,
  IosServiceActionBody,
  IosServicesResponse,
  IosSqliteQueryResponse,
  IosSqliteTablesResponse,
  IosVncActionBody,
  IosVncStatus,
} from "@shared/api-contract"
import {
  parseAptPolicy,
  parseAptSearch,
  parseArp,
  parseBatteryIoreg,
  parseCrashLogsLs,
  parseDf,
  parseDpkgQuery,
  parseIfconfig,
  parseKeyValues,
  parseLaunchctlList,
  parseLsListing,
  parseNetstat,
  parsePlistMeta,
  parseProcesses,
  parseRouteTable,
  parseStatListing,
  parseTarEntries,
  parseUptime,
  parseVmStat,
} from "./parsers"
import { execSshBuffer, execSshOrThrow, execSshRaw, shellQuote } from "./ssh"
import type { IosStore } from "./store"

const CRASH_LOG_DIR = "/var/mobile/Library/Logs/CrashReporter"
const MAX_TEXT_READ_BYTES = 512 * 1024

const PROTECTED_DELETE_PATHS = new Set([
  "/",
  "/var",
  "/var/jb",
  "/var/mobile",
  "/var/root",
  "/private",
  "/private/var",
  "/Applications",
  "/System",
  "/Library",
  "/usr",
  "/bin",
  "/sbin",
  "/etc",
  "/dev",
])

export const normalizeRemotePath = (raw: string): string => {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes("\0")) {
    throw new PublicOperationError(400, "远程路径不能为空或包含非法字符")
  }
  if (!trimmed.startsWith("/")) {
    throw new PublicOperationError(400, "远程路径必须是绝对路径（以 / 开头）")
  }
  const normalized = path.posix.normalize(trimmed)
  return normalized.length > 1 && normalized.endsWith("/")
    ? normalized.slice(0, -1)
    : normalized
}

const resolveJailbreakRoot = (
  device: IosDevice,
  detectedRootless: boolean
): { jailbreakType: "rootful" | "rootless"; jailbreakRoot: string } => {
  if (device.jailbreakType === "rootless") {
    return { jailbreakType: "rootless", jailbreakRoot: "/var/jb" }
  }
  if (device.jailbreakType === "rootful") {
    return { jailbreakType: "rootful", jailbreakRoot: "/" }
  }
  return detectedRootless
    ? { jailbreakType: "rootless", jailbreakRoot: "/var/jb" }
    : { jailbreakType: "rootful", jailbreakRoot: "/" }
}

const aptSourcesDirFor = (jailbreakType: "rootful" | "rootless"): string =>
  jailbreakType === "rootless"
    ? "/var/jb/etc/apt/sources.list.d"
    : "/etc/apt/sources.list.d"

const splitSections = (raw: string): Map<string, string> => {
  const map = new Map<string, string>()
  const lines = raw.split(/\r?\n/)
  let current: string | null = null
  let buf: string[] = []
  for (const line of lines) {
    const marker = line.match(/^@@HD_([A-Z0-9_]+)@@$/)
    if (marker?.[1]) {
      if (current) map.set(current, buf.join("\n").trim())
      current = marker[1]
      buf = []
    } else if (current) {
      buf.push(line)
    }
  }
  if (current) map.set(current, buf.join("\n").trim())
  return map
}

const parsePositiveInt = (raw: string | undefined): number | null => {
  if (!raw) return null
  const num = Number.parseInt(raw.trim(), 10)
  return Number.isFinite(num) && num >= 0 ? num : null
}

/** 轻量探测单个 iOS 设备在线状态、越狱类型与电量。 */
export const probeIosDevice = async (
  device: IosDevice
): Promise<IosDeviceProbeResult> => {
  const script = [
    'echo "@@HD_JB@@"; [ -d /var/jb/usr ] && echo rootless || echo rootful',
    'echo "@@HD_HOST@@"; sysctl -n kern.hostname 2>/dev/null || uname -n 2>/dev/null || true',
    'echo "@@HD_MODEL@@"; sysctl -n hw.machine 2>/dev/null || uname -m 2>/dev/null || true',
    'echo "@@HD_SW@@"; sw_vers -productVersion 2>/dev/null || true',
    'echo "@@HD_BAT@@"; ioreg -rn AppleARMPMUCharger -l 2>/dev/null | grep -E "CurrentCapacity|IsCharging" | head -n 6 || true',
  ].join("; ")

  const checkedAt = Date.now()
  const res = await execSshRaw(device, script, {
    timeoutMs: 7_000,
    connectTimeoutSec: 4,
  })
  if (res.timedOut || res.exitCode !== 0) {
    return {
      id: device.id,
      online: false,
      latencyMs: null,
      hostname: null,
      model: null,
      iosVersion: null,
      jailbreakType:
        device.jailbreakType === "auto" ? "unknown" : device.jailbreakType,
      batteryPercent: null,
      isCharging: null,
      error: res.timedOut
        ? "连接超时（设备可能已休眠或未连 Wi-Fi）"
        : res.stderr.trim() || `SSH 退出码 ${res.exitCode}`,
      checkedAt,
    }
  }

  const sections = splitSections(res.stdout)
  const jb = resolveJailbreakRoot(device, sections.get("JB") === "rootless")
  const battery = parseBatteryIoreg(sections.get("BAT") ?? "")
  return {
    id: device.id,
    online: true,
    latencyMs: res.durationMs,
    hostname: sections.get("HOST") || null,
    model: sections.get("MODEL") || null,
    iosVersion: sections.get("SW") || null,
    jailbreakType: jb.jailbreakType,
    batteryPercent: battery.currentCapacity,
    isCharging: battery.isCharging,
    error: null,
    checkedAt,
  }
}

/** 采集完整的 iOS 设备信息（硬件、标识、电池健康、内存、磁盘、工具能力）。 */
export const collectIosDeviceInfo = async (
  device: IosDevice
): Promise<IosDeviceInfo> => {
  const script = [
    'echo "@@HD_JB@@"; [ -d /var/jb/usr ] && echo rootless || echo rootful',
    'echo "@@HD_HOST@@"; sysctl -n kern.hostname 2>/dev/null || uname -n 2>/dev/null || true',
    'echo "@@HD_MACHINE@@"; sysctl -n hw.machine 2>/dev/null || uname -m 2>/dev/null || true',
    'echo "@@HD_NCPU@@"; sysctl -n hw.ncpu 2>/dev/null || true',
    'echo "@@HD_MEMSIZE@@"; sysctl -n hw.memsize 2>/dev/null || true',
    'echo "@@HD_SW@@"; sw_vers 2>/dev/null || true',
    'echo "@@HD_UNAME@@"; uname -sr 2>/dev/null || true',
    'echo "@@HD_UPTIME@@"; uptime 2>/dev/null || true',
    'echo "@@HD_VMSTAT@@"; vm_stat 2>/dev/null || true',
    'echo "@@HD_DF@@"; df -h / /private/var /var /var/jb /private/preboot 2>/dev/null || true',
    'echo "@@HD_BAT@@"; ioreg -rn AppleARMPMUCharger -l 2>/dev/null | grep -E "CurrentCapacity|MaxCapacity|AppleRawCurrentCapacity|AppleRawMaxCapacity|DesignCapacity|IsCharging|ExternalConnected|BatteryData|AdapterDetails" | head -n 20 || true',
    'echo "@@HD_UDID@@"; uiduid 2>/dev/null || true',
    'echo "@@HD_ECID@@"; ecidecid 2>/dev/null || true',
    'echo "@@HD_MG@@"; if command -v mgask >/dev/null 2>&1; then for k in DeviceName SerialNumber ModelNumber RegionInfo BluetoothAddress; do printf "%s: %s\\n" "$k" "$(mgask "$k" 2>/dev/null | tr -d "\\r\\n")"; done; fi',
    'echo "@@HD_CAPS@@"; for t in uiopen uialert sbreload ldrestart uicache reboot jbctl apt-get dpkg-query launchctl mgask ioreg ifconfig netstat route arp plutil sqlite3 curl jq zip unzip; do command -v "$t" >/dev/null 2>&1 && echo "$t=1" || echo "$t=0"; done',
    `echo "@@HD_PKGCOUNT@@"; dpkg-query -W -f='$` +
      `{Status}\\n' 2>/dev/null | grep -c "install ok installed" || true`,
    `echo "@@HD_CRASHCOUNT@@"; ls -1 ${CRASH_LOG_DIR} 2>/dev/null | wc -l | tr -d ' ' || true`,
  ].join("; ")

  const res = await execSshOrThrow(device, script, {
    timeoutMs: 18_000,
    connectTimeoutSec: 6,
    context: "采集 iOS 设备信息失败",
  })

  const s = splitSections(res.stdout)
  const jb = resolveJailbreakRoot(device, s.get("JB") === "rootless")
  const sw = parseKeyValues(s.get("SW") ?? "")
  const mg = parseKeyValues(s.get("MG") ?? "")
  const { uptime, loadAverage } = parseUptime(s.get("UPTIME") ?? "")
  const totalBytes = parsePositiveInt(s.get("MEMSIZE"))
  const memory = parseVmStat(s.get("VMSTAT") ?? "", totalBytes)
  const disks = parseDf(s.get("DF") ?? "")
  const battery = parseBatteryIoreg(s.get("BAT") ?? "")

  const capsMap = new Map<string, boolean>()
  for (const line of (s.get("CAPS") ?? "").split(/\r?\n/)) {
    const eq = line.indexOf("=")
    if (eq > 0) {
      capsMap.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim() === "1")
    }
  }

  return {
    deviceId: device.id,
    sampledAt: Date.now(),
    latencyMs: res.durationMs,
    hostname: s.get("HOST") || null,
    deviceName: mg.DeviceName || null,
    productType: s.get("MACHINE") || null,
    modelNumber: mg.ModelNumber || null,
    regionInfo: mg.RegionInfo || null,
    productName: sw.ProductName || null,
    iosVersion: sw.ProductVersion || null,
    buildVersion: sw.BuildVersion || null,
    kernelVersion: s.get("UNAME") || null,
    jailbreakType: jb.jailbreakType,
    jailbreakRoot: jb.jailbreakRoot,
    cpuCores: parsePositiveInt(s.get("NCPU")),
    uptime,
    loadAverage,
    serialNumber: mg.SerialNumber || null,
    udid: s.get("UDID") || null,
    ecid: s.get("ECID") || null,
    bluetoothAddress: mg.BluetoothAddress || null,
    battery,
    memory,
    disks,
    capabilities: {
      uiopen: capsMap.get("uiopen") ?? false,
      uialert: capsMap.get("uialert") ?? false,
      sbreload: capsMap.get("sbreload") ?? false,
      ldrestart: capsMap.get("ldrestart") ?? false,
      uicache: capsMap.get("uicache") ?? false,
      reboot: capsMap.get("reboot") ?? false,
      jbctl: capsMap.get("jbctl") ?? false,
      apt: capsMap.get("apt-get") ?? false,
      dpkg: capsMap.get("dpkg-query") ?? false,
      launchctl: capsMap.get("launchctl") ?? false,
      mgask: capsMap.get("mgask") ?? false,
      ioreg: capsMap.get("ioreg") ?? false,
      ifconfig: capsMap.get("ifconfig") ?? false,
      netstat: capsMap.get("netstat") ?? false,
      route: capsMap.get("route") ?? false,
      arp: capsMap.get("arp") ?? false,
      plutil: capsMap.get("plutil") ?? false,
      sqlite3: capsMap.get("sqlite3") ?? false,
      curl: capsMap.get("curl") ?? false,
      jq: capsMap.get("jq") ?? false,
      zip: capsMap.get("zip") ?? false,
      unzip: capsMap.get("unzip") ?? false,
    },
    installedPackageCount: parsePositiveInt(s.get("PKGCOUNT")),
    aptSourcesDir: aptSourcesDirFor(jb.jailbreakType),
    crashLogCount: parsePositiveInt(s.get("CRASHCOUNT")),
  }
}

/** 在设备上执行任意命令并记录历史。 */
export const runIosCommand = async (
  store: IosStore,
  device: IosDevice,
  body: IosCommandBody
): Promise<IosCommandExecution> => {
  const executedAt = Date.now()
  const res = await execSshRaw(device, body.command, {
    timeoutMs: body.timeoutSec * 1000,
    connectTimeoutSec: 6,
  })
  store.recordCommandHistory({
    deviceId: device.id,
    command: body.command,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    timedOut: res.timedOut,
    executedAt,
  })
  return {
    command: body.command,
    exitCode: res.exitCode,
    stdout: res.stdout,
    stderr: res.stderr,
    durationMs: res.durationMs,
    truncated: res.truncated,
    timedOut: res.timedOut,
    executedAt,
  }
}

/** 执行系统控制操作（弹窗、打开应用/URL、注销桌面、重建缓存、软重启、重启、trustcache）。 */
export const performIosControlAction = async (
  device: IosDevice,
  body: IosControlActionBody
): Promise<IosControlActionResponse> => {
  let command = ""
  let message = ""
  let tolerateDisconnect = false
  let timeoutMs = 20_000

  switch (body.action) {
    case "sbreload":
      command =
        "if command -v sbreload >/dev/null 2>&1; then sbreload; else killall -9 SpringBoard; fi"
      message = "已触发注销桌面（Respring）"
      tolerateDisconnect = true
      break
    case "uicache":
      command = "uicache -a"
      message = "已重建应用图标缓存（uicache -a）"
      timeoutMs = 45_000
      break
    case "ldrestart":
      command = "nohup sh -c 'sleep 1; ldrestart' >/dev/null 2>&1 &"
      message = "已发起用户空间软重启（ldrestart），设备将在数秒内重连"
      tolerateDisconnect = true
      break
    case "reboot":
      command = "nohup sh -c 'sleep 1; reboot' >/dev/null 2>&1 &"
      message = "已发起设备重启，请稍后重新探测在线状态"
      tolerateDisconnect = true
      break
    case "trustcache-info":
      command = "jbctl trustcache info"
      message = "已读取越狱 TrustCache 信息"
      break
    case "open-url":
      command = `uiopen --url ${shellQuote(body.url)}`
      message = `已打开 URL：${body.url}`
      break
    case "open-bundle":
      command = `uiopen --bundleid ${shellQuote(body.bundleId)}`
      message = `已启动应用：${body.bundleId}`
      break
    case "open-app-path": {
      const normalized = normalizeRemotePath(body.appPath)
      command = `uiopen --path ${shellQuote(normalized)}`
      message = `已启动应用：${path.posix.basename(normalized)}`
      break
    }
    case "uialert": {
      const parts = ["uialert"]
      if (body.body) parts.push("-b", shellQuote(body.body))
      if (body.primaryButton) parts.push("-p", shellQuote(body.primaryButton))
      if (body.secondaryButton) {
        parts.push("-s", shellQuote(body.secondaryButton))
      }
      if (body.timeoutSec) parts.push("--timeout", String(body.timeoutSec))
      parts.push(shellQuote(body.title))
      command = parts.join(" ")
      message = `已在设备屏幕弹出提示：${body.title}`
      timeoutMs = ((body.timeoutSec ?? 30) + 10) * 1000
      break
    }
    case "debug-pid":
      command = `jbctl proc_set_debugged ${body.pid}`
      message = `已为 PID ${body.pid} 开启调试标记（proc_set_debugged）`
      break
  }

  const res = await execSshRaw(device, command, {
    timeoutMs,
    connectTimeoutSec: 6,
  })
  if (
    !tolerateDisconnect &&
    (res.timedOut || (res.exitCode !== 0 && body.action !== "uialert"))
  ) {
    throw new PublicOperationError(
      res.exitCode === 255 ? 409 : 500,
      res.timedOut
        ? "控制命令执行超时"
        : res.stderr.trim() || res.stdout.trim() || `退出码 ${res.exitCode}`
    )
  }

  return {
    action: body.action,
    message,
    output: [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join("\n"),
    exitCode: res.exitCode,
    durationMs: res.durationMs,
  }
}

/** 扫描已安装的 iOS 应用（用户、越狱、系统），并解析 XML/bplist Info.plist 元数据。 */
export const listIosApps = async (
  device: IosDevice
): Promise<IosAppsResponse> => {
  // 用 find + tar 一次性流式打包所有 Info.plist（约 0.5-1s），避免逐个启动 subshell 超时。
  const script = [
    "(find /var/containers/Bundle/Application -mindepth 3 -maxdepth 3 -name Info.plist -path '*.app/Info.plist' 2>/dev/null;",
    "[ -d /var/jb/Applications ] && find /var/jb/Applications -mindepth 2 -maxdepth 2 -name Info.plist -path '*.app/Info.plist' 2>/dev/null;",
    "find /Applications -mindepth 2 -maxdepth 2 -name Info.plist -path '*.app/Info.plist' 2>/dev/null) | tar -cf - -T - 2>/dev/null",
  ].join(" ")

  const res = await execSshBuffer(device, script, {
    timeoutMs: 25_000,
    maxBuffer: 24 * 1024 * 1024,
  })
  if (res.timedOut) {
    throw new PublicOperationError(500, "读取应用列表超时")
  }
  if (res.exitCode !== 0 && res.stdout.length === 0) {
    throw new PublicOperationError(
      res.exitCode === 255 ? 409 : 500,
      `读取应用列表失败：${res.stderr.trim() || `退出码 ${res.exitCode}`}`
    )
  }

  let detectedRootless = false
  const apps: IosInstalledApp[] = []
  for (const entry of parseTarEntries(res.stdout)) {
    const appPath = path.posix.dirname(entry.path)
    if (!appPath.endsWith(".app")) continue
    let scope: IosInstalledApp["scope"] = "system"
    if (appPath.startsWith("/var/containers/Bundle/Application/")) {
      scope = "user"
    } else if (appPath.startsWith("/var/jb/Applications/")) {
      scope = "jailbreak"
      detectedRootless = true
    }
    const fallbackName = path.posix.basename(appPath).replace(/\.app$/i, "")
    let meta = {
      bundleId: null as string | null,
      displayName: null as string | null,
      version: null as string | null,
    }
    try {
      meta = parsePlistMeta(entry.content)
    } catch {
      // 忽略个别异常 plist
    }
    apps.push({
      name: meta.displayName || fallbackName,
      bundleId: meta.bundleId,
      version: meta.version,
      appPath,
      scope,
    })
  }

  const scopeRank = { jailbreak: 0, user: 1, system: 2 } as const
  apps.sort((a, b) => {
    const rankDiff = scopeRank[a.scope] - scopeRank[b.scope]
    if (rankDiff !== 0) return rankDiff
    return a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" })
  })

  const jb = resolveJailbreakRoot(device, detectedRootless)
  return {
    sampledAt: Date.now(),
    jailbreakType: jb.jailbreakType,
    apps,
  }
}

/** 列出已安装 dpkg 软件包。 */
export const listIosPackages = async (
  device: IosDevice,
  query?: string
): Promise<IosPackagesResponse> => {
  const res = await execSshOrThrow(
    device,
    `dpkg-query -W -f='\${Package}\\t\${Version}\\t\${Status}\\t\${Section}\\t\${binary:Summary}\\n'`,
    { timeoutMs: 15_000, context: "读取 dpkg 软件包失败" }
  )
  const all = parseDpkgQuery(res.stdout)
  const trimmed = query?.trim().toLowerCase() ?? ""
  const filtered = trimmed
    ? all.filter(
        (pkg) =>
          pkg.name.toLowerCase().includes(trimmed) ||
          (pkg.summary?.toLowerCase().includes(trimmed) ?? false) ||
          (pkg.section?.toLowerCase().includes(trimmed) ?? false)
      )
    : all
  return {
    sampledAt: Date.now(),
    totalInstalled: all.length,
    packages: filtered,
  }
}

/** 搜索 APT 源内软件包。 */
export const searchIosPackages = async (
  device: IosDevice,
  query: string
): Promise<IosPackageSearchResponse> => {
  const clean = query.trim()
  if (!clean) return { query: "", items: [] }
  const res = await execSshOrThrow(
    device,
    `apt-cache search -- ${shellQuote(clean)} | head -n 120`,
    { timeoutMs: 15_000, context: "搜索软件包失败" }
  )
  return {
    query: clean,
    items: parseAptSearch(res.stdout),
  }
}

/** 执行 APT / dpkg 管理动作。 */
export const performIosPackageAction = async (
  store: IosStore,
  device: IosDevice,
  body: IosPackageActionBody
): Promise<IosCommandExecution> => {
  let command = ""
  let timeoutSec = 90
  switch (body.action) {
    case "update":
      command = "apt-get update"
      timeoutSec = 90
      break
    case "upgrade":
      command = "DEBIAN_FRONTEND=noninteractive apt-get upgrade -y"
      timeoutSec = 120
      break
    case "install":
      command = `DEBIAN_FRONTEND=noninteractive apt-get install -y -- ${shellQuote(body.packageName)}`
      timeoutSec = 120
      break
    case "remove":
      command = `DEBIAN_FRONTEND=noninteractive apt-get remove -y -- ${shellQuote(body.packageName)}`
      timeoutSec = 90
      break
    case "info":
      command = `dpkg -s -- ${shellQuote(body.packageName)} 2>/dev/null || apt-cache show -- ${shellQuote(body.packageName)}`
      timeoutSec = 20
      break
    case "install-deb": {
      const debPath = normalizeRemotePath(body.debPath)
      if (!debPath.toLowerCase().endsWith(".deb")) {
        throw new PublicOperationError(400, "请选择以 .deb 结尾的安装包路径")
      }
      command = `DEBIAN_FRONTEND=noninteractive dpkg -i -- ${shellQuote(debPath)}`
      timeoutSec = 90
      break
    }
  }
  return runIosCommand(store, device, { command, timeoutSec })
}

/** 读取 APT 软件源配置目录与 apt-cache policy。 */
export const getIosAptSources = async (
  device: IosDevice
): Promise<IosAptSourcesResponse> => {
  const script = [
    '[ -d /var/jb/usr ] && DIR="/var/jb/etc/apt/sources.list.d" || DIR="/etc/apt/sources.list.d"',
    'echo "@@HD_DIR@@"; echo "$DIR"',
    'echo "@@HD_POLICY@@"; apt-cache policy 2>/dev/null || true',
    'echo "@@HD_FILES@@"; find "$DIR" -maxdepth 1 \\( -type f -o -type l \\) \\( -name "*.sources" -o -name "*.list" \\) 2>/dev/null | sort | while IFS= read -r f; do [ -f "$f" ] || continue; echo "@@SRC_FILE:$f@@"; cat "$f" 2>/dev/null || true; echo "@@END_SRC_FILE@@"; done',
  ].join("; ")

  const res = await execSshOrThrow(device, script, {
    timeoutMs: 15_000,
    context: "读取 APT 软件源失败",
  })

  const s = splitSections(res.stdout)
  const sourcesDir =
    s.get("DIR") ||
    aptSourcesDirFor(
      device.jailbreakType === "rootless" ? "rootless" : "rootful"
    )
  const policy = parseAptPolicy(s.get("POLICY") ?? "")
  const files: IosAptSourcesResponse["files"] = []
  const fileRaw = s.get("FILES") ?? ""
  const blocks = fileRaw.split("@@SRC_FILE:")
  for (const block of blocks) {
    if (!block.trim()) continue
    const endHeader = block.indexOf("@@")
    if (endHeader <= 0) continue
    const filePath = block.slice(0, endHeader).trim()
    const rest = block.slice(endHeader + 2)
    const endFile = rest.indexOf("@@END_SRC_FILE@@")
    const content = (endFile >= 0 ? rest.slice(0, endFile) : rest).replace(
      /^\r?\n/,
      ""
    )
    files.push({
      name: path.posix.basename(filePath),
      path: filePath,
      content,
    })
  }

  return { sourcesDir, files, policy }
}

/** 保存 APT 软件源文件（自动适配 rootful / rootless 目录）。 */
export const saveIosAptSource = async (
  device: IosDevice,
  body: IosAptSourceSaveBody
): Promise<{ message: string }> => {
  const script = [
    '[ -d /var/jb/usr ] && DIR="/var/jb/etc/apt/sources.list.d" || DIR="/etc/apt/sources.list.d"',
    `mkdir -p "$DIR" && cat > "$DIR"/${shellQuote(body.name)}`,
  ].join("; ")
  await execSshOrThrow(device, script, {
    stdin: body.content,
    timeoutMs: 15_000,
    context: "保存 APT 软件源失败",
  })
  return { message: `已保存软件源 ${body.name}，建议执行 apt-get update 刷新` }
}

/** 获取运行中的进程。 */
export const listIosProcesses = async (
  device: IosDevice
): Promise<IosProcessesResponse> => {
  const res = await execSshOrThrow(
    device,
    "ps -A -o pid,ppid,pcpu,pmem,etime,comm 2>/dev/null || ps -A -o pid,pcpu,pmem,comm",
    { timeoutMs: 12_000, context: "读取进程列表失败" }
  )
  const processes = parseProcesses(res.stdout).sort(
    (a, b) => (b.cpuPercent ?? 0) - (a.cpuPercent ?? 0)
  )
  return { sampledAt: Date.now(), processes }
}

/** 终止指定 PID 进程。 */
export const killIosProcess = async (
  device: IosDevice,
  body: IosProcessKillBody
): Promise<{ message: string }> => {
  if (body.pid === 1) {
    throw new PublicOperationError(400, "拒绝终止 launchd（PID 1）")
  }
  await execSshOrThrow(device, `kill -${body.signal} ${body.pid}`, {
    timeoutMs: 10_000,
    context: `终止进程 ${body.pid} 失败`,
  })
  return { message: `已向 PID ${body.pid} 发送 SIG${body.signal}` }
}

/** 列出 launchctl 服务。 */
export const listIosServices = async (
  device: IosDevice
): Promise<IosServicesResponse> => {
  const res = await execSshOrThrow(device, "launchctl list", {
    timeoutMs: 12_000,
    context: "读取 launchctl 服务失败",
  })
  const services = parseLaunchctlList(res.stdout).sort((a, b) => {
    const aRunning = a.pid !== null ? 0 : 1
    const bRunning = b.pid !== null ? 0 : 1
    if (aRunning !== bRunning) return aRunning - bRunning
    return a.label.localeCompare(b.label)
  })
  return { sampledAt: Date.now(), services }
}

/** 启动或停止 launchctl 服务。 */
export const actOnIosService = async (
  device: IosDevice,
  body: IosServiceActionBody
): Promise<{ message: string }> => {
  await execSshOrThrow(
    device,
    `launchctl ${body.action} ${shellQuote(body.label)}`,
    {
      timeoutMs: 12_000,
      context: `${body.action === "start" ? "启动" : "停止"}服务失败`,
    }
  )
  return {
    message: `已${body.action === "start" ? "启动" : "停止"}服务 ${body.label}`,
  }
}

/** 列出 CrashReporter 崩溃日志。 */
export const listIosCrashLogs = async (
  device: IosDevice
): Promise<IosCrashLogsResponse> => {
  const res = await execSshRaw(
    device,
    `ls -lt ${CRASH_LOG_DIR} 2>/dev/null | head -n 120`,
    { timeoutMs: 12_000 }
  )
  if (res.timedOut || res.exitCode === 255) {
    throw new PublicOperationError(
      res.exitCode === 255 ? 409 : 500,
      res.stderr.trim() || "读取崩溃日志目录失败"
    )
  }
  return {
    dir: CRASH_LOG_DIR,
    logs: parseCrashLogsLs(res.stdout, CRASH_LOG_DIR),
  }
}

/** 列举远程目录内容（优先 GNU stat，回退 ls -la）。 */
export const listIosFiles = async (
  device: IosDevice,
  rawPath: string
): Promise<IosFileListResponse> => {
  const dirPath = normalizeRemotePath(rawPath)
  const quoted = shellQuote(dirPath)
  const script = `if [ ! -d ${quoted} ]; then echo "目录不存在或无权限" >&2; exit 2; fi; if stat -c '%F|%s|%Y|%a|%n' ${quoted} >/dev/null 2>&1; then echo "@@STAT@@"; find ${quoted} -mindepth 1 -maxdepth 1 -exec stat -c '%F|%s|%Y|%a|%n' {} + 2>/dev/null | head -n 500; else echo "@@LS@@"; ls -la ${quoted} 2>/dev/null | head -n 500; fi`
  const res = await execSshOrThrow(device, script, {
    timeoutMs: 15_000,
    context: `列举目录 ${dirPath} 失败`,
  })

  const lines = res.stdout.split(/\r?\n/)
  const mode = lines[0]?.trim()
  const body = lines.slice(1).join("\n")
  const entries =
    mode === "@@STAT@@"
      ? parseStatListing(body, dirPath)
      : parseLsListing(body, dirPath)

  const parentPath = dirPath === "/" ? null : path.posix.dirname(dirPath)
  return { path: dirPath, parentPath, entries }
}

/** 读取远程文本文件（限制 512 KB 防止大文件撑爆浏览器）。 */
export const readIosFileContent = async (
  device: IosDevice,
  rawPath: string
): Promise<IosFileContentResponse> => {
  const filePath = normalizeRemotePath(rawPath)
  const quoted = shellQuote(filePath)
  const sizeRes = await execSshOrThrow(
    device,
    `if [ ! -f ${quoted} ]; then echo "文件不存在或不是普通文件" >&2; exit 2; fi; wc -c < ${quoted} | tr -d ' '`,
    { timeoutMs: 10_000, context: `读取文件 ${filePath} 失败` }
  )
  const sizeBytes = Number.parseInt(sizeRes.stdout.trim(), 10) || 0
  const truncated = sizeBytes > MAX_TEXT_READ_BYTES
  const readCmd = truncated
    ? `head -c ${MAX_TEXT_READ_BYTES} ${quoted}`
    : `cat -- ${quoted}`
  const dataRes = await execSshBuffer(device, readCmd, {
    timeoutMs: 15_000,
    maxBuffer: MAX_TEXT_READ_BYTES + 64 * 1024,
  })
  if (dataRes.timedOut || dataRes.exitCode !== 0) {
    throw new PublicOperationError(
      dataRes.exitCode === 255 ? 409 : 500,
      dataRes.stderr.trim() || "读取文件内容失败"
    )
  }
  // 检查前 4KB 是否包含 NUL 字节判断二进制文件。
  const probeLen = Math.min(4096, dataRes.stdout.length)
  const isBinary = dataRes.stdout.subarray(0, probeLen).includes(0)
  return {
    path: filePath,
    sizeBytes,
    content: isBinary ? "" : dataRes.stdout.toString("utf8"),
    isBinary,
    truncated,
  }
}

/** 写入远程文本文件。 */
export const writeIosFileContent = async (
  device: IosDevice,
  body: IosFileWriteBody
): Promise<{ message: string }> => {
  const filePath = normalizeRemotePath(body.path)
  await execSshOrThrow(device, `cat > ${shellQuote(filePath)}`, {
    stdin: body.content,
    timeoutMs: 15_000,
    context: `保存文件 ${filePath} 失败`,
  })
  return { message: `已保存 ${filePath}` }
}

/** 远程目录创建、重命名与安全删除。 */
export const actOnIosFile = async (
  device: IosDevice,
  body: IosFileActionBody
): Promise<{ message: string }> => {
  switch (body.action) {
    case "mkdir": {
      const target = normalizeRemotePath(body.path)
      await execSshOrThrow(device, `mkdir -p -- ${shellQuote(target)}`, {
        timeoutMs: 10_000,
        context: "创建目录失败",
      })
      return { message: `已创建目录 ${target}` }
    }
    case "rename": {
      const fromPath = normalizeRemotePath(body.fromPath)
      const toPath = normalizeRemotePath(body.toPath)
      await execSshOrThrow(
        device,
        `mv -- ${shellQuote(fromPath)} ${shellQuote(toPath)}`,
        { timeoutMs: 10_000, context: "重命名/移动失败" }
      )
      return { message: `已移动到 ${toPath}` }
    }
    case "delete": {
      const target = normalizeRemotePath(body.path)
      if (PROTECTED_DELETE_PATHS.has(target)) {
        throw new PublicOperationError(
          400,
          `拒绝删除受保护的系统目录：${target}`
        )
      }
      await execSshOrThrow(device, `rm -rf -- ${shellQuote(target)}`, {
        timeoutMs: 20_000,
        context: "删除失败",
      })
      return { message: `已删除 ${target}` }
    }
  }
}

const VNC_LAUNCHD_LABELS = {
  trollvnc: "com.82flex.trollvnc",
  screendump: "com.julioverne.screendumpd",
} as const

/** 直接通过 TCP 探测 VNC RFB banner（不经 SSH，响应更快）。 */
export const probeTcpRfb = (
  host: string,
  port: number,
  timeoutMs = 2_500
): Promise<{
  reachable: boolean
  banner: string | null
  latencyMs: number | null
  error: string | null
}> =>
  new Promise((resolve) => {
    const startedAt = Date.now()
    const socket = net.createConnection({ host, port })
    let settled = false
    const finish = (res: {
      reachable: boolean
      banner: string | null
      latencyMs: number | null
      error: string | null
    }) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(res)
    }
    socket.setTimeout(timeoutMs)
    socket.once("data", (chunk: Buffer) => {
      const banner = chunk.toString("ascii").trim()
      finish({
        reachable: true,
        banner: banner || null,
        latencyMs: Date.now() - startedAt,
        error: null,
      })
    })
    socket.once("timeout", () => {
      finish({
        reachable: false,
        banner: null,
        latencyMs: null,
        error: `连接 ${host}:${port} 超时`,
      })
    })
    socket.once("error", (err) => {
      finish({
        reachable: false,
        banner: null,
        latencyMs: null,
        error: err.message,
      })
    })
  })

/** 获取 VNC 端口可达性、RFB banner 与对应守护进程/launchd 状态。 */
export const getIosVncStatus = async (
  device: IosDevice
): Promise<IosVncStatus> => {
  const checkedAt = Date.now()
  if (device.vncEngine === "none" || !device.vncPort) {
    return {
      deviceId: device.id,
      checkedAt,
      engine: device.vncEngine,
      rfbPort: device.vncPort,
      webPort: device.vncWebPort,
      webUrl: null,
      tcpReachable: false,
      rfbBanner: null,
      latencyMs: null,
      processPid: null,
      processCommand: null,
      launchdLabel: null,
      launchdRunning: false,
      error: "未配置 VNC 端口与引擎",
    }
  }

  const label = VNC_LAUNCHD_LABELS[device.vncEngine]
  const webUrl = device.vncWebPort
    ? `http://${device.host}:${device.vncWebPort}/novnc/vnc.html`
    : null

  const [tcpProbe, sshRes] = await Promise.all([
    probeTcpRfb(device.host, device.vncPort),
    execSshRaw(
      device,
      [
        'echo "@@HD_PROC@@"; ps -A -o pid,comm | grep -iE "trollvncserver|screendumpd" | grep -v grep | head -n 1 || true',
        `echo "@@HD_SVC@@"; launchctl list 2>/dev/null | grep -F ${shellQuote(label)} | head -n 1 || true`,
      ].join("; "),
      { timeoutMs: 8_000, connectTimeoutSec: 4 }
    ),
  ])

  let processPid: number | null = null
  let processCommand: string | null = null
  let launchdRunning = false
  if (sshRes.exitCode === 0) {
    const s = splitSections(sshRes.stdout)
    const procLine = s.get("PROC") ?? ""
    const procMatch = procLine.match(/^\s*(\d+)\s+(.+)$/)
    if (procMatch) {
      processPid = Number.parseInt(procMatch[1] ?? "0", 10)
      processCommand = (procMatch[2] ?? "").trim()
    }
    const svcLine = s.get("SVC") ?? ""
    if (svcLine) {
      const firstCol = svcLine.trim().split(/\s+/)[0]
      launchdRunning = firstCol !== undefined && firstCol !== "-"
    }
  }

  return {
    deviceId: device.id,
    checkedAt,
    engine: device.vncEngine,
    rfbPort: device.vncPort,
    webPort: device.vncWebPort,
    webUrl,
    tcpReachable: tcpProbe.reachable,
    rfbBanner: tcpProbe.banner,
    latencyMs: tcpProbe.latencyMs,
    processPid,
    processCommand,
    launchdLabel: label,
    launchdRunning,
    error: tcpProbe.error,
  }
}

/** 启停或重启 VNC 服务（TrollVNC / screendumpd）。 */
export const actOnIosVnc = async (
  device: IosDevice,
  body: IosVncActionBody
): Promise<{ message: string }> => {
  if (device.vncEngine === "none") {
    throw new PublicOperationError(400, "该设备未配置 VNC 引擎")
  }
  const label = VNC_LAUNCHD_LABELS[device.vncEngine]
  const qLabel = shellQuote(label)
  let cmd = ""
  if (body.action === "start") {
    cmd = `launchctl start ${qLabel}`
  } else if (body.action === "stop") {
    cmd = `launchctl stop ${qLabel}`
  } else {
    cmd = `launchctl stop ${qLabel} 2>/dev/null || true; sleep 1; launchctl start ${qLabel}`
  }
  await execSshOrThrow(device, cmd, {
    timeoutMs: 12_000,
    context: `VNC 服务 ${body.action} 失败`,
  })
  const actionLabel =
    body.action === "start" ? "启动" : body.action === "stop" ? "停止" : "重启"
  return { message: `已${actionLabel} ${device.vncEngine} (${label})` }
}

/** 读取 iOS 设备网络接口、监听端口、路由表与 ARP 邻居（依赖 network-cmds）。 */
export const getIosNetworkOverview = async (
  device: IosDevice
): Promise<IosNetworkOverview> => {
  const script = [
    'echo "@@HD_IFCONFIG@@"; ifconfig -a 2>/dev/null || true',
    'echo "@@HD_NETSTAT@@"; netstat -an 2>/dev/null | head -n 300 || true',
    'echo "@@HD_DEFROUTE@@"; route -n get default 2>/dev/null || true',
    'echo "@@HD_ROUTES@@"; netstat -rn 2>/dev/null | head -n 120 || true',
    'echo "@@HD_ARP@@"; arp -an 2>/dev/null | head -n 120 || true',
  ].join("; ")
  const res = await execSshOrThrow(device, script, {
    timeoutMs: 15_000,
    context: "读取网络与端口信息失败",
  })
  const s = splitSections(res.stdout)
  const defRoute = s.get("DEFROUTE") ?? ""
  const defaultGateway = defRoute.match(/gateway:\s*(\S+)/)?.[1] ?? null
  const defaultInterface = defRoute.match(/interface:\s*(\S+)/)?.[1] ?? null
  return {
    deviceId: device.id,
    sampledAt: Date.now(),
    defaultGateway,
    defaultInterface,
    interfaces: parseIfconfig(s.get("IFCONFIG") ?? ""),
    sockets: parseNetstat(s.get("NETSTAT") ?? ""),
    routes: parseRouteTable(s.get("ROUTES") ?? ""),
    arpEntries: parseArp(s.get("ARP") ?? ""),
  }
}

/** 使用设备端 plutil 将 .plist 转换为 JSON / XML / 文本预览。 */
export const previewIosPlist = async (
  device: IosDevice,
  rawPath: string,
  format: "json" | "xml" | "text"
): Promise<IosPlistPreviewResponse> => {
  const filePath = normalizeRemotePath(rawPath)
  const qPath = shellQuote(filePath)
  let cmd = ""
  if (format === "json") {
    cmd = `plutil -showjson ${qPath}`
  } else if (format === "text") {
    cmd = `plutil -show ${qPath}`
  } else {
    cmd = `TMP="/tmp/hd-plist-$$.plist"; cp -- ${qPath} "$TMP" && plutil -convert xml1 "$TMP" >/dev/null && cat "$TMP"; RC=$?; rm -f "$TMP"; exit $RC`
  }
  const res = await execSshRaw(device, cmd, {
    timeoutMs: 15_000,
    maxBuffer: 2 * 1024 * 1024,
  })
  if (res.timedOut) {
    throw new PublicOperationError(500, "解析 plist 超时")
  }
  if (res.exitCode !== 0 && !res.stdout.trim()) {
    throw new PublicOperationError(
      res.exitCode === 255 ? 409 : 500,
      `解析 plist 失败：${res.stderr.trim() || `退出码 ${res.exitCode}`}`
    )
  }
  let content = res.stdout
  if (format === "json") {
    try {
      content = JSON.stringify(JSON.parse(res.stdout), null, 2)
    } catch {
      // 个别含未转义引号的 plutil 输出直接保留原文
    }
  }
  const truncated = content.length > MAX_TEXT_READ_BYTES
  return {
    path: filePath,
    format,
    content: truncated ? content.slice(0, MAX_TEXT_READ_BYTES) : content,
    truncated,
  }
}

/** 使用设备端 sqlite3 只读列出数据库表名。 */
export const listIosSqliteTables = async (
  device: IosDevice,
  rawPath: string
): Promise<IosSqliteTablesResponse> => {
  const filePath = normalizeRemotePath(rawPath)
  const res = await execSshOrThrow(
    device,
    `sqlite3 -readonly ${shellQuote(filePath)} "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"`,
    { timeoutMs: 12_000, context: "读取 SQLite 表清单失败" }
  )
  const tables = res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return { path: filePath, tables }
}

/** 使用设备端 sqlite3 只读预览指定表的数据（最多 200 行）。 */
export const queryIosSqliteTable = async (
  device: IosDevice,
  rawPath: string,
  table: string,
  limit: number
): Promise<IosSqliteQueryResponse> => {
  const filePath = normalizeRemotePath(rawPath)
  const safeLimit = Math.max(1, Math.min(200, limit))
  // table 已由 schema 正则校验为 /^[a-zA-Z0-9_$-]+$/
  const qPath = shellQuote(filePath)
  const countSql = `SELECT COUNT(*) FROM "${table}";`
  const dataSql = `SELECT * FROM "${table}" LIMIT ${safeLimit};`
  const script = [
    `echo "@@HD_COUNT@@"; sqlite3 -readonly ${qPath} ${shellQuote(countSql)} 2>/dev/null || true`,
    `echo "@@HD_ROWS@@"; sqlite3 -readonly -json ${qPath} ${shellQuote(dataSql)}`,
  ].join("; ")

  const res = await execSshOrThrow(device, script, {
    timeoutMs: 15_000,
    maxBuffer: 2 * 1024 * 1024,
    context: `查询 SQLite 表 ${table} 失败`,
  })
  const s = splitSections(res.stdout)
  const totalCount = parsePositiveInt(s.get("COUNT"))
  const rowsRaw = (s.get("ROWS") ?? "").trim()
  let rows: Array<Record<string, unknown>> = []
  if (rowsRaw) {
    try {
      const parsed = JSON.parse(rowsRaw) as unknown
      if (!Array.isArray(parsed)) {
        throw new Error("sqlite3 -json 返回非数组")
      }
      rows = parsed.filter(
        (item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null && !Array.isArray(item)
      )
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`解析 iOS SQLite 查询结果失败（${table}）：${detail}`, {
        tag: "ios",
      })
      throw new PublicOperationError(
        500,
        `解析 SQLite 表 ${table} 输出失败：${detail}`
      )
    }
  }
  const columnsSet = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) columnsSet.add(key)
  }
  return {
    path: filePath,
    table,
    columns: Array.from(columnsSet),
    rows,
    totalCount,
    truncated: totalCount !== null ? totalCount > rows.length : false,
  }
}

/** 打包压缩远程文件或目录为 zip / tar.gz。 */
export const archiveIosPath = async (
  device: IosDevice,
  body: IosFileArchiveBody
): Promise<{ message: string }> => {
  const sourcePath = normalizeRemotePath(body.path)
  if (sourcePath === "/") {
    throw new PublicOperationError(400, "不支持直接打包根目录 /")
  }
  const parentDir = path.posix.dirname(sourcePath)
  const baseName = path.posix.basename(sourcePath)
  const defaultOut =
    body.format === "zip" ? `${sourcePath}.zip` : `${sourcePath}.tar.gz`
  const outputPath = normalizeRemotePath(body.outputPath?.trim() || defaultOut)
  const cmd =
    body.format === "zip"
      ? `cd ${shellQuote(parentDir)} && zip -rq ${shellQuote(outputPath)} -- ${shellQuote(baseName)}`
      : `tar -czf ${shellQuote(outputPath)} -C ${shellQuote(parentDir)} -- ${shellQuote(baseName)}`
  await execSshOrThrow(device, cmd, {
    timeoutMs: 60_000,
    context: "打包压缩失败",
  })
  return { message: `已打包生成 ${outputPath}` }
}

/** 解压远程 zip / tar / tar.gz / tgz 文件。 */
export const extractIosArchive = async (
  device: IosDevice,
  body: IosFileExtractBody
): Promise<{ message: string }> => {
  const archivePath = normalizeRemotePath(body.path)
  const destDir = normalizeRemotePath(
    body.destDir?.trim() || path.posix.dirname(archivePath)
  )
  const lower = archivePath.toLowerCase()
  let cmd = ""
  if (lower.endsWith(".zip")) {
    cmd = `mkdir -p -- ${shellQuote(destDir)} && unzip -oq ${shellQuote(archivePath)} -d ${shellQuote(destDir)}`
  } else if (
    lower.endsWith(".tar.gz") ||
    lower.endsWith(".tgz") ||
    lower.endsWith(".tar")
  ) {
    cmd = `mkdir -p -- ${shellQuote(destDir)} && tar -xf ${shellQuote(archivePath)} -C ${shellQuote(destDir)}`
  } else {
    throw new PublicOperationError(
      400,
      "仅支持解压 .zip / .tar / .tar.gz / .tgz 压缩包"
    )
  }
  await execSshOrThrow(device, cmd, {
    timeoutMs: 60_000,
    context: "解压失败",
  })
  return { message: `已解压到 ${destDir}` }
}
