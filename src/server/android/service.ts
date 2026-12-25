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
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import { execText, tryExecText } from "@server/common/system-exec"
import type {
  AndroidAvdActionBody,
  AndroidAvdCreateBody,
  AndroidAvdItem,
  AndroidAvdsResponse,
  AndroidLogsResponse,
  AndroidOverview,
  AndroidRedroidActionBody,
  AndroidRedroidContainer,
  AndroidRedroidResponse,
  AndroidRedroidStartBody,
  AndroidRedroidVmStatus,
} from "@shared/api-contract"

const REDROID_VM_NAME = "redroid"
const REDROID_IMAGE = "redroid/redroid:12.0.0-latest"
const DEFAULT_SYSTEM_IMAGE =
  "system-images;android-35;google_apis_playstore;x86_64"

const homeDir = () => os.homedir()
const sdkRoot = () =>
  process.env.ANDROID_HOME || path.join(homeDir(), "Library/Android/sdk")
const avdRoot = () => path.join(homeDir(), ".android/avd")
const avdLogsDir = () => path.join(homeDir(), ".android/logs")

const javaHome = () => {
  const candidates = [
    process.env.JAVA_HOME ?? "",
    "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    path.join(homeDir(), "Library/Java/openjdk.jdk/Contents/Home"),
  ]
  return candidates.find((item) => item && existsSync(item)) ?? ""
}

const findEmulatorBin = () =>
  findCliBin("emulator", {
    candidates: [path.join(sdkRoot(), "emulator/emulator")],
  })

const findAdbBin = () =>
  findCliBin("adb", {
    candidates: [path.join(sdkRoot(), "platform-tools/adb")],
  })

const findAvdManagerBin = () =>
  findCliBin("avdmanager", {
    candidates: [
      path.join(sdkRoot(), "cmdline-tools/latest/bin/avdmanager"),
      path.join(sdkRoot(), "cmdline-tools/latest-2/bin/avdmanager"),
    ],
  })

const findScrcpyBin = () =>
  findCliBin("scrcpy", {
    candidates: [path.join(homeDir(), ".local/bin/scrcpy")],
  })

const findLimactlBin = () => findCliBin("limactl")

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

const parseIntOrNull = (val: string | undefined): number | null => {
  if (!val) return null
  const num = Number.parseInt(val, 10)
  return Number.isFinite(num) ? num : null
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

const listAdbDevices = async (): Promise<Map<string, string>> => {
  const adb = findAdbBin()
  const map = new Map<string, string>()
  if (!adb) return map
  const out = await tryExecText(adb, ["devices"], { timeoutMs: 5_000 })
  if (!out) return map
  for (const line of out.split(/\r?\n/)) {
    const match = /^(\S+)\s+(device|offline|unauthorized)/.exec(line.trim())
    if (match) {
      map.set(match[1] ?? "", match[2] ?? "")
    }
  }
  return map
}

const isAdbBootCompleted = async (serial: string): Promise<boolean> => {
  const adb = findAdbBin()
  if (!adb) return false
  const out = await tryExecText(
    adb,
    ["-s", serial, "shell", "getprop", "sys.boot_completed"],
    { timeoutMs: 4_000 }
  )
  return out?.trim() === "1"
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
  const args = ["-avd", name, "-port", String(port), "-no-boot-anim"]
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

const tailLines = (
  raw: string,
  lines: number
): { text: string; truncated: boolean } => {
  const all = raw.split(/\r?\n/)
  const truncated = all.length > lines
  return {
    text: all.slice(-lines).join("\n").trim(),
    truncated,
  }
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

const emptyVmStatus = (limaInstalled: boolean): AndroidRedroidVmStatus => ({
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
})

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
    'echo "===PS==="; sudo docker ps -a --filter "name=^/redroid-" --format "{{.Names}}|{{.State}}|{{.Status}}|{{.Ports}}" 2>/dev/null || true',
    'echo "===STATS==="; sudo docker stats --no-stream --format "{{.Name}}|{{.MemUsage}}|{{.CPUPerc}}" 2>/dev/null || true',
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

  const statsMap = new Map<string, { mem: string; cpu: string }>()
  for (const line of sections.STATS ?? []) {
    const [name, mem, cpu] = line.split("|")
    if (name) statsMap.set(name, { mem: mem ?? "", cpu: cpu ?? "" })
  }

  const containers: AndroidRedroidContainer[] = []
  for (const line of sections.PS ?? []) {
    const [name, state, status] = line.split("|")
    const idMatch = /^redroid-(\d+)$/.exec(name ?? "")
    if (!idMatch) continue
    const id = Number.parseInt(idMatch[1] ?? "0", 10)
    const port = 5554 + id
    const adbAddress = `127.0.0.1:${port}`
    const adbConnected = adbDevices.get(adbAddress) === "device"
    const isRunning = state === "running"
    const bootCompleted =
      isRunning && adbConnected ? await isAdbBootCompleted(adbAddress) : false
    const stat = statsMap.get(name ?? "")
    containers.push({
      id,
      name: name ?? `redroid-${id}`,
      status: status ?? "",
      state: state ?? "unknown",
      running: isRunning,
      port,
      adbAddress,
      adbConnected,
      bootCompleted,
      memoryUsageText: stat?.mem || null,
      cpuPercent: stat?.cpu || null,
      resolution: null,
      scrcpyCommand: `scrcpy -s ${adbAddress} --no-audio`,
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
    await execText(
      limactl,
      ["shell", REDROID_VM_NAME, "--", "sudo", "docker", "start", name],
      { timeoutMs: 30_000 }
    )
  } else {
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
  const scrcpyBin = findScrcpyBin()
  if (!scrcpyBin) {
    throw new PublicOperationError(500, "未找到 scrcpy 命令")
  }
  const port = 5554 + id
  const addr = `127.0.0.1:${port}`
  const adbBin = findAdbBin()
  if (adbBin) {
    await tryExecText(adbBin, ["connect", addr], { timeoutMs: 6_000 })
  }
  mkdirSync(avdLogsDir(), { recursive: true })
  const logFile = path.join(avdLogsDir(), `scrcpy-redroid-${id}.log`)
  const fd = openSync(logFile, "a")
  const child = spawn(scrcpyBin, ["-s", addr, "--no-audio"], {
    detached: true,
    stdio: ["ignore", fd, fd],
    env: {
      ...process.env,
      ...(adbBin ? { ADB: adbBin } : {}),
      ANDROID_HOME: sdkRoot(),
    },
  })
  child.unref()
  return { message: `已在宿主机启动 redroid-${id} 的 scrcpy 投屏（${addr}）` }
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
  const [hvSupport, avds, redroid] = await Promise.all([
    checkHvSupport(),
    readAvdsList(),
    readRedroidStatus(),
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
      scrcpy: findScrcpyBin() !== null,
      limactl: findLimactlBin() !== null,
    },
    accelAvailable: avds.accelAvailable,
    accelDetail: avds.accelDetail,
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
