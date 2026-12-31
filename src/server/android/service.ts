import { spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  bootoutPlist,
  readDisabledMap,
  setEnabled,
} from "@server/common/launchd"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { execText, tryExecText } from "@server/common/system-exec"
import {
  type AndroidAvdActionBody,
  type AndroidAvdCreateBody,
  type AndroidAvdItem,
  type AndroidAvdsResponse,
  type AndroidLogsResponse,
  type AndroidOverview,
  type AndroidRedroidActionBody,
  type AndroidRedroidContainer,
  type AndroidRedroidResponse,
  type AndroidRedroidStartBody,
  type AndroidRedroidVmStatus,
  DOCKER_RESTART_POLICIES,
  type DockerRestartPolicy,
} from "@shared/api-contract"
import {
  launchScrcpySession,
  listRunningScrcpySessions,
  readScrcpyVersion,
} from "./scrcpy-service"
import {
  avdLogsDir,
  avdRoot,
  findAdbBin,
  findAvdManagerBin,
  findEmulatorBin,
  findLimactlBin,
  findScrcpyBin,
  isAdbBootCompleted,
  javaHome,
  listAdbDeviceDetails,
  listAdbDevices,
  parseIntOrNull,
  sdkRoot,
  tailLines,
} from "./shared"

const REDROID_VM_NAME = "redroid"
const REDROID_IMAGE = "redroid/redroid:12.0.0_mindthegapps_magisk"
const DEFAULT_SYSTEM_IMAGE =
  "system-images;android-35;google_apis_playstore;x86_64"

const portForAvd = (name: string): number => {
  switch (name) {
    case "Light_1":
      return 5554
    case "Light_2":
      return 5556
    case "Light_3":
      return 5558
    case "Medium_Phone":
      return 5560
    default:
      return 5562
  }
}

const parseIni = (raw: string): Record<string, string> => {
  const map: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (key) map[key] = value
  }
  return map
}

const writeOverridesToIni = (
  filePath: string,
  overrides: Record<string, string>
): void => {
  const raw = existsSync(filePath) ? readFileSync(filePath, "utf8") : ""
  const kv = new Map<string, string>()
  const order: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim()
    if (!kv.has(key)) order.push(key)
    kv.set(key, val)
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (!kv.has(k)) order.push(k)
    kv.set(k, v)
  }
  const output = `${order.map((k) => `${k}=${kv.get(k) ?? ""}`).join("\n")}\n`
  writeFileSync(filePath, output, "utf8")
}

const listInstalledSystemImages = (): string[] => {
  const root = path.join(sdkRoot(), "system-images")
  if (!existsSync(root)) return []
  const result: string[] = []
  for (const api of readdirSync(root)) {
    const apiDir = path.join(root, api)
    if (!existsSync(apiDir)) continue
    let flavors: string[] = []
    try {
      flavors = readdirSync(apiDir)
    } catch {
      continue
    }
    for (const flavor of flavors) {
      const flavorDir = path.join(apiDir, flavor)
      let abis: string[] = []
      try {
        abis = readdirSync(flavorDir)
      } catch {
        continue
      }
      for (const abi of abis) {
        if (existsSync(path.join(flavorDir, abi, "system.img"))) {
          result.push(`system-images;${api};${flavor};${abi}`)
        }
      }
    }
  }
  return result.sort()
}

const checkHvSupport = async (): Promise<boolean> => {
  if (process.platform !== "darwin") return false
  const out = await tryExecText("sysctl", ["-n", "kern.hv_support"])
  return out?.trim() === "1"
}

const checkAccel = async (): Promise<{
  available: boolean
  detail: string
}> => {
  const bin = findEmulatorBin()
  if (!bin) return { available: false, detail: "未检测到 emulator 命令" }
  try {
    const out = await execText(bin, ["-accel-check"], { timeoutMs: 8_000 })
    const available =
      /(?:^|\n)0(?:\n|$)/.test(out) || /Hypervisor\.Framework/i.test(out)
    return { available, detail: out.replace(/\s+/g, " ").trim() }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { available: false, detail }
  }
}

type RunningEmulatorProc = {
  pid: number
  rssBytes: number
  avdName: string | null
  port: number | null
}

const listRunningEmulatorProcs = async (): Promise<RunningEmulatorProc[]> => {
  const out = await tryExecText("ps", ["-ax", "-o", "pid=,rss=,command="])
  if (!out) return []
  const procs: RunningEmulatorProc[] = []
  for (const line of out.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line)
    if (!match) continue
    const pid = Number.parseInt(match[1] ?? "", 10)
    const rssKb = Number.parseInt(match[2] ?? "", 10)
    const cmd = match[3] ?? ""
    if (!cmd.includes("qemu-system") && !cmd.includes("emulator/emulator")) {
      continue
    }
    if (!cmd.includes("-avd")) continue
    const avdMatch = /-avd\s+([A-Za-z0-9_.-]+)/.exec(cmd)
    const portMatch = /-port\s+(\d+)/.exec(cmd)
    procs.push({
      pid,
      rssBytes: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
      avdName: avdMatch?.[1] ?? null,
      port: portMatch ? Number.parseInt(portMatch[1] ?? "", 10) : null,
    })
  }
  return procs
}

export const readAvdsList = async (): Promise<AndroidAvdsResponse> => {
  const emulatorBin = findEmulatorBin()
  const adbBin = findAdbBin()
  const [accel, procs, adbDevices] = await Promise.all([
    checkAccel(),
    listRunningEmulatorProcs(),
    listAdbDevices(),
  ])

  const avdNames: string[] = []
  if (existsSync(avdRoot())) {
    for (const entry of readdirSync(avdRoot())) {
      if (entry.endsWith(".avd")) {
        avdNames.push(entry.slice(0, -4))
      }
    }
  }
  avdNames.sort()

  const avds: AndroidAvdItem[] = await Promise.all(
    avdNames.map(async (name) => {
      const cfgPath = path.join(avdRoot(), `${name}.avd`, "config.ini")
      const cfg = existsSync(cfgPath)
        ? parseIni(readFileSync(cfgPath, "utf8"))
        : {}
      const sysdir = cfg["image.sysdir.1"] ?? ""
      const apiMatch = /android-([0-9.]+)/.exec(sysdir)
      const proc = procs.find((item) => item.avdName === name) ?? null
      const port = proc?.port ?? null
      const serial = port ? `emulator-${port}` : null
      const adbOnline = serial ? adbDevices.get(serial) === "device" : false
      const bootCompleted =
        adbOnline && serial ? await isAdbBootCompleted(serial) : false
      return {
        name,
        displayName: cfg["avd.ini.displayname"] || name,
        apiLevel: apiMatch?.[1] ?? null,
        abi: cfg["abi.type"] || cfg["hw.cpu.arch"] || null,
        systemImage: sysdir || null,
        cores: parseIntOrNull(cfg["hw.cpu.ncore"]),
        ramMb: parseIntOrNull(cfg["hw.ramSize"]),
        width: parseIntOrNull(cfg["hw.lcd.width"]),
        height: parseIntOrNull(cfg["hw.lcd.height"]),
        dpi: parseIntOrNull(cfg["hw.lcd.density"]),
        gpuMode: cfg["hw.gpu.mode"] || null,
        running: proc !== null,
        serial,
        port,
        bootCompleted,
        pid: proc?.pid ?? null,
        rssBytes: proc?.rssBytes ?? null,
      }
    })
  )

  return {
    sampledAt: Date.now(),
    emulatorInstalled: emulatorBin !== null,
    adbInstalled: adbBin !== null,
    accelAvailable: accel.available,
    accelDetail: accel.detail,
    availableSystemImages: listInstalledSystemImages(),
    avds,
  }
}

export const createAvd = async (
  body: AndroidAvdCreateBody
): Promise<{ message: string }> => {
  const avdmanager = findAvdManagerBin()
  if (!avdmanager) {
    throw new PublicOperationError(500, "未找到 avdmanager 命令")
  }
  const dir = path.join(avdRoot(), `${body.name}.avd`)
  if (existsSync(dir)) {
    throw new PublicOperationError(409, `AVD「${body.name}」已存在`)
  }
  const images = listInstalledSystemImages()
  const systemImage =
    body.systemImage ??
    (images.includes(DEFAULT_SYSTEM_IMAGE) ? DEFAULT_SYSTEM_IMAGE : images[0])
  if (!systemImage) {
    throw new PublicOperationError(
      409,
      "本地没有已安装的 Android 系统镜像，请先安装 system-images"
    )
  }

  const jh = javaHome()
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      avdmanager,
      [
        "create",
        "avd",
        "-n",
        body.name,
        "-k",
        systemImage,
        "-d",
        "medium_phone",
        "--force",
      ],
      {
        env: {
          ...process.env,
          ANDROID_HOME: sdkRoot(),
          ...(jh ? { JAVA_HOME: jh } : {}),
        },
        stdio: ["pipe", "pipe", "pipe"],
      }
    )
    let stderr = ""
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk)
    })
    child.stdin.end("no\n")
    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(
          new PublicOperationError(
            500,
            `创建 AVD 失败：${stderr.trim() || `退出码 ${code}`}`
          )
        )
      }
    })
  })

  const cfgPath = path.join(dir, "config.ini")
  writeOverridesToIni(cfgPath, {
    "avd.ini.displayname": body.name,
    "hw.cpu.ncore": String(body.cores),
    "hw.ramSize": String(body.ramMb),
    "vm.heapSize": "256",
    "hw.lcd.width": String(body.width),
    "hw.lcd.height": String(body.height),
    "hw.lcd.density": String(body.dpi),
    "hw.gpu.enabled": "yes",
    "hw.gpu.mode": "auto",
    showDeviceFrame: "no",
    "skin.dynamic": "no",
    "skin.name": `${body.width}x${body.height}`,
    "disk.dataPartition.size": "4G",
  })

  return { message: `已创建轻量 AVD「${body.name}」` }
}

const launchAvdProcess = (
  emulatorBin: string,
  name: string,
  port: number,
  headless: boolean
): void => {
  mkdirSync(avdLogsDir(), { recursive: true })
  const logFile = path.join(avdLogsDir(), `${name}.log`)
  const fd = openSync(logFile, "a")
  // 本机 AMDVirt 下加载 Quick Boot 快照可能卡死在 BIOS（VMX exit 13 / INVD），
  // 且无头/带窗口切换复用快照会触发 renderer 不一致，默认冷启动跳过快照加载。
  const args = [
    "-avd",
    name,
    "-port",
    String(port),
    "-no-boot-anim",
    "-no-snapshot-load",
  ]
  if (headless) args.push("-no-window", "-no-audio")
  const child = spawn(emulatorBin, args, {
    detached: true,
    stdio: ["ignore", fd, fd],
    env: {
      ...process.env,
      ANDROID_HOME: sdkRoot(),
    },
  })
  child.unref()
}

export const performAvdAction = async (
  body: AndroidAvdActionBody
): Promise<{ message: string }> => {
  const emulatorBin = findEmulatorBin()
  const adbBin = findAdbBin()

  if (body.action === "start") {
    if (!emulatorBin) {
      throw new PublicOperationError(500, "未找到 emulator 命令")
    }
    const cfgPath = path.join(avdRoot(), `${body.name}.avd`, "config.ini")
    if (!existsSync(cfgPath)) {
      throw new PublicOperationError(404, `AVD「${body.name}」不存在`)
    }
    const procs = await listRunningEmulatorProcs()
    if (procs.some((item) => item.avdName === body.name)) {
      throw new PublicOperationError(409, `AVD「${body.name}」已在运行`)
    }
    const port = body.port ?? portForAvd(body.name)
    launchAvdProcess(emulatorBin, body.name, port, body.headless === true)
    return {
      message: `已启动 ${body.name}（端口 ${port}${body.headless ? "，无头模式" : ""}）`,
    }
  }

  if (!adbBin) {
    throw new PublicOperationError(500, "未找到 adb 命令")
  }

  if (body.action === "stop-all") {
    const procs = await listRunningEmulatorProcs()
    const stopped: string[] = []
    for (const proc of procs) {
      if (proc.port) {
        await tryExecText(adbBin, [
          "-s",
          `emulator-${proc.port}`,
          "emu",
          "kill",
        ])
        stopped.push(proc.avdName ?? `emulator-${proc.port}`)
      }
    }
    return {
      message:
        stopped.length > 0
          ? `已发送停止指令：${stopped.join("、")}`
          : "当前没有运行中的 AVD",
    }
  }

  const procs = await listRunningEmulatorProcs()
  const target = procs.find((item) => item.avdName === body.name)
  if (!target?.port) {
    throw new PublicOperationError(409, `AVD「${body.name}」未在运行`)
  }
  await execText(adbBin, ["-s", `emulator-${target.port}`, "emu", "kill"], {
    timeoutMs: 10_000,
  })
  return { message: `已停止 ${body.name}（emulator-${target.port}）` }
}

export const readAvdLogs = (
  name: string,
  lines: number
): AndroidLogsResponse => {
  const logFile = path.join(avdLogsDir(), `${name}.log`)
  if (!existsSync(logFile)) {
    return { target: name, text: "暂无日志文件", truncated: false }
  }
  const raw = readFileSync(logFile, "utf8")
  const slice = raw.length > 256 * 1024 ? raw.slice(-256 * 1024) : raw
  const tailed = tailLines(slice, lines)
  return {
    target: name,
    text: tailed.text || "日志为空",
    truncated: tailed.truncated || raw.length > 256 * 1024,
  }
}

type LimaListEntry = {
  name?: string
  status?: string
  vmType?: string
  cpus?: number
  memory?: number
  disk?: number
}

const parseLimaEntry = (raw: string | null): LimaListEntry | null => {
  if (!raw) return null
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith("{")) continue
    try {
      const parsed = JSON.parse(trimmed) as LimaListEntry
      if (parsed.name === REDROID_VM_NAME) return parsed
    } catch {}
  }
  return null
}

const REDROID_LAUNCHD_LABEL = "com.freewind.lima.redroid"
const VALID_RESTART_POLICIES = new Set<string>(DOCKER_RESTART_POLICIES)

const parseRestartPolicy = (value: string | undefined): DockerRestartPolicy => {
  const name = value?.trim() ?? ""
  return VALID_RESTART_POLICIES.has(name) ? (name as DockerRestartPolicy) : "no"
}

const redroidPlistPath = (): string =>
  path.join(
    os.homedir(),
    "Library",
    "LaunchAgents",
    `${REDROID_LAUNCHD_LABEL}.plist`
  )

const xmlEscape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

const buildRedroidLaunchdPlist = (limactlBin: string): string => {
  const logFile = path.join(
    os.homedir(),
    "Library",
    "Logs",
    "freewind-lima-redroid.log"
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${REDROID_LAUNCHD_LABEL}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(limactlBin)}</string>
    <string>start</string>
    <string>--foreground</string>
    <string>${xmlEscape(REDROID_VM_NAME)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>StandardOutPath</key>
  <string>${xmlEscape(logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(logFile)}</string>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(os.homedir())}</string>
</dict>
</plist>
`
}

const readRedroidVmAutoStart = async (): Promise<boolean | null> => {
  if (process.platform !== "darwin") return null
  const plistFile = redroidPlistPath()
  if (!existsSync(plistFile)) return false
  try {
    const content = readFileSync(plistFile, "utf8")
    const runAtLoad = /<key>RunAtLoad<\/key>\s*<true\s*\/>/i.test(content)
    if (!runAtLoad) return false
    const disabledMap = await readDisabledMap("user")
    return disabledMap.get(REDROID_LAUNCHD_LABEL) !== true
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`读取 Redroid 自启状态失败：${detail}`, { tag: "android" })
    throw error
  }
}

export const setRedroidVmAutoStart = async (
  enabled: boolean
): Promise<{ message: string }> => {
  if (process.platform !== "darwin") {
    throw new PublicOperationError(
      409,
      "当前系统不使用 LaunchAgent，请通过 systemd 管理 Redroid 服务开机自启"
    )
  }
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(409, "宿主机未安装 limactl 命令")
  }
  const current = await readRedroidStatus()
  if (!current.vm.exists) {
    throw new PublicOperationError(409, `Lima VM「${REDROID_VM_NAME}」尚未创建`)
  }
  const plistFile = redroidPlistPath()
  if (enabled) {
    mkdirSync(path.dirname(plistFile), { recursive: true })
    mkdirSync(path.join(os.homedir(), "Library", "Logs"), { recursive: true })
    writeFileSync(plistFile, buildRedroidLaunchdPlist(limactl), "utf8")
    await setEnabled("user", REDROID_LAUNCHD_LABEL, true)
  } else {
    await setEnabled("user", REDROID_LAUNCHD_LABEL, false)
    if (existsSync(plistFile)) {
      try {
        await bootoutPlist("user", plistFile)
      } catch {
        // 未加载时 bootout 会报错，忽略；已 disable 后下次登录不再拉起。
      }
    }
  }
  const disabledMap = await readDisabledMap("user")
  const actuallyDisabled = disabledMap.get(REDROID_LAUNCHD_LABEL) === true
  if (enabled && actuallyDisabled) {
    throw new PublicOperationError(
      500,
      `已写入自启配置，但 ${REDROID_LAUNCHD_LABEL} 仍处于禁用状态`
    )
  }
  if (!enabled && !actuallyDisabled) {
    throw new PublicOperationError(
      500,
      `已执行禁用命令，但 ${REDROID_LAUNCHD_LABEL} 仍处于启用状态`
    )
  }
  return {
    message: enabled
      ? `已开启 Lima VM「${REDROID_VM_NAME}」开机自启（下次登录后自动拉起）`
      : `已关闭 Lima VM「${REDROID_VM_NAME}」开机自启（当前运行中的 VM 不受影响）`,
  }
}

const emptyVmStatus = (
  limaInstalled: boolean,
  autoStart: boolean | null = null
): AndroidRedroidVmStatus => ({
  limaInstalled,
  vmName: REDROID_VM_NAME,
  exists: false,
  running: false,
  status: limaInstalled ? "NotCreated" : "NotInstalled",
  vmType: null,
  cpus: null,
  memoryTotalBytes: null,
  memoryUsedBytes: null,
  memoryAvailableBytes: null,
  diskBytes: null,
  dockerReady: false,
  binderReady: false,
  binderDevices: [],
  imageInstalled: false,
  imageName: REDROID_IMAGE,
  autoStart,
})

const parseJsonLinesSafe = (lines: string[]): Record<string, unknown>[] => {
  const items: Record<string, unknown>[] = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line.startsWith("{")) continue
    try {
      const parsed: unknown = JSON.parse(line)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        items.push(parsed as Record<string, unknown>)
      }
    } catch {
      // 忽略异常输出行
    }
  }
  return items
}

export const parseRedroidDockerSections = (
  sections: Record<string, string[]>
): {
  psContainers: Array<{ name: string; state: string; status: string }>
  restartMap: Map<string, DockerRestartPolicy>
  statsMap: Map<string, { mem: string; cpu: string }>
} => {
  const restartMap = new Map<string, DockerRestartPolicy>()
  const inspectRaw = (sections.RESTART ?? []).join("\n").trim()
  if (inspectRaw) {
    try {
      const inspected: unknown = JSON.parse(inspectRaw)
      if (Array.isArray(inspected)) {
        for (const entry of inspected) {
          if (!entry || typeof entry !== "object") continue
          const item = entry as {
            Name?: unknown
            HostConfig?: { RestartPolicy?: { Name?: unknown } }
          }
          const cleanName =
            typeof item.Name === "string"
              ? item.Name.replace(/^\//, "").trim()
              : ""
          const rawPolicy = item.HostConfig?.RestartPolicy?.Name
          if (cleanName) {
            restartMap.set(
              cleanName,
              parseRestartPolicy(
                typeof rawPolicy === "string" ? rawPolicy : undefined
              )
            )
          }
        }
      }
    } catch {
      // 忽略异常输出
    }
  }

  const statsMap = new Map<string, { mem: string; cpu: string }>()
  for (const item of parseJsonLinesSafe(sections.STATS ?? [])) {
    const name = typeof item.Name === "string" ? item.Name.trim() : ""
    if (!name) continue
    statsMap.set(name, {
      mem: typeof item.MemUsage === "string" ? item.MemUsage.trim() : "",
      cpu: typeof item.CPUPerc === "string" ? item.CPUPerc.trim() : "",
    })
  }

  const psContainers: Array<{ name: string; state: string; status: string }> =
    []
  for (const item of parseJsonLinesSafe(sections.PS ?? [])) {
    const name = typeof item.Names === "string" ? item.Names.trim() : ""
    if (!name) continue
    psContainers.push({
      name,
      state: typeof item.State === "string" ? item.State.trim() : "unknown",
      status: typeof item.Status === "string" ? item.Status.trim() : "",
    })
  }

  return { psContainers, restartMap, statsMap }
}

export const readRedroidStatus = async (): Promise<AndroidRedroidResponse> => {
  const limactl = findLimactlBin()
  const scrcpyBin = findScrcpyBin()
  const adbBin = findAdbBin()

  if (!limactl) {
    return {
      sampledAt: Date.now(),
      scrcpyInstalled: scrcpyBin !== null,
      adbInstalled: adbBin !== null,
      vm: emptyVmStatus(false),
      containers: [],
    }
  }

  const limaRaw = await tryExecText(
    limactl,
    ["list", "--json", REDROID_VM_NAME],
    { timeoutMs: 8_000 }
  )
  const entry = parseLimaEntry(limaRaw)
  if (!entry) {
    return {
      sampledAt: Date.now(),
      scrcpyInstalled: scrcpyBin !== null,
      adbInstalled: adbBin !== null,
      vm: emptyVmStatus(true),
      containers: [],
    }
  }

  const running = entry.status === "Running"
  const autoStart = await readRedroidVmAutoStart()
  const vm: AndroidRedroidVmStatus = {
    limaInstalled: true,
    vmName: REDROID_VM_NAME,
    exists: true,
    running,
    status: entry.status ?? "Unknown",
    vmType: entry.vmType ?? null,
    cpus: entry.cpus ?? null,
    memoryTotalBytes: entry.memory ?? null,
    memoryUsedBytes: null,
    memoryAvailableBytes: null,
    diskBytes: entry.disk ?? null,
    dockerReady: false,
    binderReady: false,
    binderDevices: [],
    imageInstalled: false,
    imageName: REDROID_IMAGE,
    autoStart,
  }

  if (!running) {
    return {
      sampledAt: Date.now(),
      scrcpyInstalled: scrcpyBin !== null,
      adbInstalled: adbBin !== null,
      vm,
      containers: [],
    }
  }

  const probeScript = [
    'echo "===DOCKER==="; systemctl is-active docker || true',
    'echo "===BINDER==="; ls -1 /dev/binderfs/binder /dev/binderfs/hwbinder /dev/binderfs/vndbinder /dev/binder 2>/dev/null || true',
    "echo \"===MEM===\"; free -b | awk '/^Mem:/{print $2,$3,$7}'",
    `echo "===IMG==="; sudo docker images -q "${REDROID_IMAGE}" 2>/dev/null || true`,
    'echo "===PS==="; sudo docker ps -a --filter "name=^/redroid-" --format json 2>/dev/null || true',
    'echo "===RESTART==="; sudo docker ps -a --filter "name=^/redroid-" -q | xargs -r sudo docker inspect 2>/dev/null || true',
    'echo "===STATS==="; sudo docker stats --no-stream --format json 2>/dev/null || true',
  ].join("\n")

  const [probeOut, adbDevices] = await Promise.all([
    tryExecText(
      limactl,
      ["shell", REDROID_VM_NAME, "--", "bash", "-lc", probeScript],
      {
        timeoutMs: 15_000,
      }
    ),
    listAdbDevices(),
  ])

  const sections: Record<string, string[]> = {}
  let current = ""
  for (const line of (probeOut ?? "").split(/\r?\n/)) {
    const marker = /^===([A-Z]+)===$/.exec(line.trim())
    if (marker) {
      current = marker[1] ?? ""
      sections[current] = []
    } else if (current && line.trim()) {
      sections[current]?.push(line.trim())
    }
  }

  vm.dockerReady = sections.DOCKER?.[0] === "active"
  const binderDevs = [...new Set(sections.BINDER ?? [])]
  vm.binderDevices = binderDevs
  vm.binderReady =
    binderDevs.some((d) => d.endsWith("/binder")) &&
    (binderDevs.length === 1 || binderDevs.some((d) => d.endsWith("/hwbinder")))
  const memParts = (sections.MEM?.[0] ?? "").split(/\s+/)
  if (memParts.length === 3) {
    vm.memoryTotalBytes = parseIntOrNull(memParts[0]) ?? vm.memoryTotalBytes
    vm.memoryUsedBytes = parseIntOrNull(memParts[1])
    vm.memoryAvailableBytes = parseIntOrNull(memParts[2])
  }
  vm.imageInstalled = (sections.IMG?.length ?? 0) > 0

  const { psContainers, restartMap, statsMap } =
    parseRedroidDockerSections(sections)

  const containers: AndroidRedroidContainer[] = []
  for (const item of psContainers) {
    const idMatch = /^redroid-(\d+)$/.exec(item.name)
    if (!idMatch) continue
    const id = Number.parseInt(idMatch[1] ?? "0", 10)
    const port = 5554 + id
    const adbAddress = `127.0.0.1:${port}`
    const adbConnected = adbDevices.get(adbAddress) === "device"
    const isRunning = item.state === "running"
    const bootCompleted =
      isRunning && adbConnected ? await isAdbBootCompleted(adbAddress) : false
    const stat = statsMap.get(item.name)
    containers.push({
      id,
      name: item.name,
      status: item.status,
      state: item.state,
      running: isRunning,
      port,
      adbAddress,
      adbConnected,
      bootCompleted,
      memoryUsageText: stat?.mem || null,
      cpuPercent: stat?.cpu || null,
      resolution: null,
      restartPolicy: restartMap.get(item.name) ?? "no",
      scrcpyCommand: `scrcpy -s ${adbAddress} --no-audio --keyboard=sdk`,
      adbCommand: `adb connect ${adbAddress}`,
    })
  }
  containers.sort((a, b) => a.id - b.id)

  return {
    sampledAt: Date.now(),
    scrcpyInstalled: scrcpyBin !== null,
    adbInstalled: adbBin !== null,
    vm,
    containers,
  }
}

export const performRedroidVmAction = async (
  action: "start" | "stop"
): Promise<{ message: string }> => {
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(500, "未找到 limactl 命令")
  }
  if (action === "start") {
    await execText(limactl, ["start", "--tty=false", REDROID_VM_NAME], {
      timeoutMs: 90_000,
    })
    return { message: `已启动 Lima VM「${REDROID_VM_NAME}」` }
  }
  await execText(limactl, ["stop", REDROID_VM_NAME], { timeoutMs: 45_000 })
  return {
    message: `已停止 Lima VM「${REDROID_VM_NAME}」，内存已归还 macOS`,
  }
}

export const startRedroidContainer = async (
  body: AndroidRedroidStartBody
): Promise<{ message: string }> => {
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(500, "未找到 limactl 命令")
  }
  const current = await readRedroidStatus()
  if (!current.vm.exists) {
    throw new PublicOperationError(409, `Lima VM「${REDROID_VM_NAME}」尚未创建`)
  }
  if (!current.vm.running) {
    await execText(limactl, ["start", "--tty=false", REDROID_VM_NAME], {
      timeoutMs: 90_000,
    })
  }

  const name = `redroid-${body.id}`
  const port = 5554 + body.id
  const existsOut = await tryExecText(limactl, [
    "shell",
    REDROID_VM_NAME,
    "--",
    "sudo",
    "docker",
    "ps",
    "-a",
    "--format",
    "{{.Names}}",
  ])
  const exists = (existsOut ?? "")
    .split(/\r?\n/)
    .some((line) => line.trim() === name)

  if (exists) {
    if (body.autoStart !== undefined) {
      const policy: DockerRestartPolicy = body.autoStart
        ? "unless-stopped"
        : "no"
      await execText(
        limactl,
        [
          "shell",
          REDROID_VM_NAME,
          "--",
          "sudo",
          "docker",
          "update",
          `--restart=${policy}`,
          name,
        ],
        { timeoutMs: 20_000 }
      )
    }
    await execText(
      limactl,
      ["shell", REDROID_VM_NAME, "--", "sudo", "docker", "start", name],
      { timeoutMs: 30_000 }
    )
  } else {
    const restartArgs =
      body.autoStart === true ? ["--restart=unless-stopped"] : []
    await execText(
      limactl,
      [
        "shell",
        REDROID_VM_NAME,
        "--",
        "sudo",
        "docker",
        "run",
        "-itd",
        "--privileged",
        ...restartArgs,
        "--name",
        name,
        "-v",
        `/var/lib/redroid/data-${body.id}:/data`,
        "-p",
        `127.0.0.1:${port}:5555`,
        REDROID_IMAGE,
        `androidboot.redroid_width=${body.width}`,
        `androidboot.redroid_height=${body.height}`,
        `androidboot.redroid_dpi=${body.dpi}`,
        "androidboot.redroid_gpu_mode=guest",
      ],
      { timeoutMs: 60_000 }
    )
  }

  const adbBin = findAdbBin()
  if (adbBin) {
    await tryExecText(adbBin, ["connect", `127.0.0.1:${port}`], {
      timeoutMs: 6_000,
    })
  }

  return {
    message: exists
      ? `已启动容器 ${name}（127.0.0.1:${port}）`
      : `已创建并启动容器 ${name}（127.0.0.1:${port}，${body.width}×${body.height}）`,
  }
}

export const updateRedroidContainerRestartPolicy = async (
  id: number,
  restartPolicy: DockerRestartPolicy
): Promise<{ message: string }> => {
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(500, "未找到 limactl 命令")
  }
  const name = `redroid-${id}`
  await execText(
    limactl,
    [
      "shell",
      REDROID_VM_NAME,
      "--",
      "sudo",
      "docker",
      "update",
      `--restart=${restartPolicy}`,
      name,
    ],
    { timeoutMs: 20_000 }
  )
  const inspected = await tryExecText(
    limactl,
    [
      "shell",
      REDROID_VM_NAME,
      "--",
      "sudo",
      "docker",
      "inspect",
      "--format",
      "{{.HostConfig.RestartPolicy.Name}}",
      name,
    ],
    { timeoutMs: 10_000 }
  )
  const actual = parseRestartPolicy(inspected ?? undefined)
  if (actual !== restartPolicy) {
    throw new PublicOperationError(
      500,
      `容器 ${name} 当前策略仍为 ${actual}，修改未生效`
    )
  }
  return {
    message: `已将 ${name} 重启策略更新为 ${restartPolicy}`,
  }
}

export const performRedroidContainerAction = async (
  body: AndroidRedroidActionBody
): Promise<{ message: string }> => {
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(500, "未找到 limactl 命令")
  }
  const name = `redroid-${body.id}`
  const port = 5554 + body.id
  const adbBin = findAdbBin()
  if (adbBin) {
    await tryExecText(adbBin, ["disconnect", `127.0.0.1:${port}`], {
      timeoutMs: 4_000,
    })
  }
  if (body.action === "stop") {
    await execText(
      limactl,
      ["shell", REDROID_VM_NAME, "--", "sudo", "docker", "stop", name],
      { timeoutMs: 30_000 }
    )
    return { message: `已停止容器 ${name}` }
  }
  await execText(
    limactl,
    ["shell", REDROID_VM_NAME, "--", "sudo", "docker", "rm", "-f", name],
    { timeoutMs: 30_000 }
  )
  return {
    message: `已删除容器 ${name}（数据目录保留于 VM /var/lib/redroid/data-${body.id}）`,
  }
}

export const launchRedroidScrcpy = async (
  id: number
): Promise<{ message: string }> => {
  const port = 5554 + id
  const addr = `127.0.0.1:${port}`
  const res = await launchScrcpySession({
    serial: addr,
    stayAwake: true,
    turnScreenOff: false,
    noAudio: true,
    powerOffOnClose: false,
    alwaysOnTop: false,
    windowBorderless: false,
    maxSize: null,
    maxFps: null,
    videoBitRate: null,
    videoCodec: null,
    // redroid 容器的 /dev/uhid 当前为 root:root 600，shell 无权限，显式用 sdk。
    keyboard: "sdk",
    windowTitle: `redroid-${id}`,
    extraArgs: "",
  })
  return {
    message: `已在宿主机启动 redroid-${id} 的 scrcpy 投屏（${addr}，PID ${res.pid}）`,
  }
}

export const readRedroidLogs = async (
  id: number,
  lines: number
): Promise<AndroidLogsResponse> => {
  const limactl = findLimactlBin()
  if (!limactl) {
    throw new PublicOperationError(500, "未找到 limactl 命令")
  }
  const name = `redroid-${id}`
  const raw = await tryExecText(
    limactl,
    [
      "shell",
      REDROID_VM_NAME,
      "--",
      "sudo",
      "docker",
      "logs",
      "--tail",
      String(lines),
      name,
    ],
    { timeoutMs: 10_000 }
  )
  return {
    target: name,
    text: raw?.trim() || "暂无日志",
    truncated: false,
  }
}

export const readAndroidOverview = async (): Promise<AndroidOverview> => {
  const scrcpyBin = findScrcpyBin()
  const [hvSupport, avds, redroid, adbDevices, scrcpySessions, scrcpyVersion] =
    await Promise.all([
      checkHvSupport(),
      readAvdsList(),
      readRedroidStatus(),
      listAdbDeviceDetails(),
      listRunningScrcpySessions(),
      readScrcpyVersion(scrcpyBin),
    ])
  const apiLevels = [
    ...new Set(
      avds.avds
        .map((item) => item.apiLevel)
        .filter((item): item is string => Boolean(item))
    ),
  ].sort()
  const ramValues = avds.avds
    .map((item) => item.ramMb)
    .filter((item): item is number => item !== null)
    .sort((a, b) => a - b)
  const ramRangeMb =
    ramValues.length === 0
      ? null
      : ramValues[0] === ramValues[ramValues.length - 1]
        ? `${ramValues[0]} MB`
        : `${ramValues[0]}–${ramValues[ramValues.length - 1]} MB`
  return {
    sampledAt: Date.now(),
    platform: process.platform,
    hvSupport,
    tools: {
      emulator: findEmulatorBin() !== null,
      adb: findAdbBin() !== null,
      avdmanager: findAvdManagerBin() !== null,
      scrcpy: scrcpyBin !== null,
      limactl: findLimactlBin() !== null,
    },
    accelAvailable: avds.accelAvailable,
    accelDetail: avds.accelDetail,
    adbSummary: {
      total: adbDevices.length,
      online: adbDevices.filter((item) => item.state === "device").length,
      unauthorized: adbDevices.filter((item) => item.state === "unauthorized")
        .length,
      offline: adbDevices.filter((item) => item.state === "offline").length,
      usb: adbDevices.filter((item) => item.transport === "usb").length,
      tcp: adbDevices.filter((item) => item.transport === "tcp").length,
      emulator: adbDevices.filter((item) => item.transport === "emulator")
        .length,
    },
    scrcpySummary: {
      activeSessions: scrcpySessions.length,
      version: scrcpyVersion,
    },
    avdSummary: {
      total: avds.avds.length,
      running: avds.avds.filter((item) => item.running).length,
      totalRssBytes: avds.avds.reduce(
        (sum, item) => sum + (item.rssBytes ?? 0),
        0
      ),
      apiLevels,
      ramRangeMb,
    },
    redroidSummary: {
      vmExists: redroid.vm.exists,
      vmRunning: redroid.vm.running,
      binderReady: redroid.vm.binderReady,
      dockerReady: redroid.vm.dockerReady,
      totalContainers: redroid.containers.length,
      runningContainers: redroid.containers.filter((item) => item.running)
        .length,
      memoryUsedBytes: redroid.vm.memoryUsedBytes,
      memoryTotalBytes: redroid.vm.memoryTotalBytes,
      imageName: redroid.vm.imageName,
      imageInstalled: redroid.vm.imageInstalled,
      cpus: redroid.vm.cpus,
    },
  }
}
