import { execFile } from "node:child_process"
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import {
  DOCKER_VM_LOG_FILES,
  type DockerVmInstance,
  type DockerVmLogFile,
  type DockerVmLogsQuery,
  type DockerVmLogsResponse,
  type DockerVmMount,
  type DockerVmPortForward,
  type DockerVmProcess,
  type DockerVmsResponse,
} from "@shared/api-contract"
import { commandCandidates, dockerCli } from "./cli"

const execFileAsync = promisify(execFile)

const DEFAULT_LOG_MAX_BYTES = 128 * 1024
const PROFILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

type ColimaListRow = {
  name?: string
  status?: string
  arch?: string
  cpus?: number
  memory?: number
  disk?: number
  runtime?: string
}

type LimaListRow = {
  name?: string
  status?: string
  dir?: string
  vmType?: string
  arch?: string
  cpus?: number
  memory?: number
  disk?: number
  sshLocalPort?: number
  config?: {
    vmType?: string
    mounts?: Array<{ location?: string; writable?: boolean }>
    portForwards?: Array<{
      guestIP?: string
      guestPortRange?: number[]
      hostIP?: string
      hostPortRange?: number[]
      proto?: string
    }>
  }
}

const runCandidate = async (
  command: string,
  args: string[],
  timeoutMs = 10_000
): Promise<{ stdout: string; stderr: string } | null> => {
  for (const candidate of commandCandidates(command)) {
    try {
      const result = await execFileAsync(candidate, args, {
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8",
      })
      return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code
      if (code === "ENOENT") continue
      return null
    }
  }
  return null
}

const parseJsonLines = <T>(raw: string): T[] => {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const items: T[] = []
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean) continue
    try {
      items.push(JSON.parse(clean) as T)
    } catch {
      // 忽略偶发日志行，仅保留合法 JSON 对象
    }
  }
  return items
}

/** `limactl list --json` 既可能输出 NDJSON，也可能输出带缩进的连续 JSON 对象。 */
const parseJsonObjects = <T>(raw: string): T[] => {
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      return Array.isArray(parsed) ? (parsed as T[]) : []
    } catch {
      return []
    }
  }
  const singleLines = parseJsonLines<T>(trimmed)
  if (singleLines.length > 0) return singleLines
  const items: T[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === "\\") {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === "{") {
      if (depth === 0) start = i
      depth += 1
    } else if (ch === "}") {
      depth -= 1
      if (depth === 0 && start >= 0) {
        try {
          items.push(JSON.parse(trimmed.slice(start, i + 1)) as T)
        } catch {
          // 跳过无法解析的片段
        }
        start = -1
      }
    }
  }
  return items
}

const normalizeVmStatus = (raw: string): "running" | "stopped" | "other" => {
  const lower = raw.trim().toLowerCase()
  if (lower === "running") return "running"
  if (lower === "stopped" || lower === "shut off") return "stopped"
  return "other"
}

const readPidFile = (filePath: string): number | null => {
  if (!existsSync(filePath)) return null
  try {
    const pid = Number.parseInt(readFileSync(filePath, "utf8").trim(), 10)
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

const readSshPort = (sshConfigPath: string): number | null => {
  if (!existsSync(sshConfigPath)) return null
  try {
    const text = readFileSync(sshConfigPath, "utf8")
    const match = /^\s*Port\s+(\d+)\s*$/m.exec(text)
    if (!match?.[1]) return null
    const port = Number.parseInt(match[1], 10)
    return Number.isInteger(port) && port > 0 ? port : null
  } catch {
    return null
  }
}

const listAvailableLogs = (instanceDir: string): DockerVmLogFile[] =>
  DOCKER_VM_LOG_FILES.filter((file) => existsSync(path.join(instanceDir, file)))

const readDirUsedBytes = async (dirs: string[]): Promise<number | null> => {
  const existing = dirs.filter((dir) => existsSync(dir))
  if (existing.length === 0) return null
  try {
    const { stdout } = await execFileAsync(
      "/usr/bin/du",
      ["-sk", ...existing],
      {
        timeout: 5_000,
        encoding: "utf8",
      }
    )
    let totalKb = 0
    for (const line of stdout.trim().split(/\r?\n/)) {
      const kb = Number.parseInt(line.trim().split(/\s+/)[0] ?? "", 10)
      if (Number.isFinite(kb) && kb >= 0) totalKb += kb
    }
    return totalKb * 1024
  } catch {
    return null
  }
}

const formatPortRange = (range?: number[]): string => {
  if (!range || range.length === 0) return "—"
  const [start, end] = range
  if (start === undefined) return "—"
  if (end === undefined || start === end) return String(start)
  return `${start}-${end}`
}

/** 从 lima.yaml 提取 vmType、挂载目录与端口转发（避免引入 YAML 依赖）。 */
const parseLimaYamlSummary = (
  yamlPath: string
): {
  vmType: string | null
  mounts: DockerVmMount[]
  portForwards: DockerVmPortForward[]
} => {
  if (!existsSync(yamlPath)) {
    return { vmType: null, mounts: [], portForwards: [] }
  }
  let text = ""
  try {
    text = readFileSync(yamlPath, "utf8")
  } catch {
    return { vmType: null, mounts: [], portForwards: [] }
  }

  const vmTypeMatch = /^vmType:\s*["']?([A-Za-z0-9_-]+)["']?\s*$/m.exec(text)
  const vmType = vmTypeMatch?.[1] ?? null

  const mounts: DockerVmMount[] = []
  const portForwards: DockerVmPortForward[] = []
  const lines = text.split(/\r?\n/)
  let section: "none" | "mounts" | "portForwards" = "none"
  let currentMount: { location: string; writable: boolean } | null = null
  let currentForward: {
    guestIp: string | null
    guestSocket: string | null
    guestPortRange: number[]
    hostIp: string | null
    hostSocket: string | null
    hostPortRange: number[]
    proto: string
  } | null = null
  let activeRange: "guest" | "host" | null = null

  const flushMount = (): void => {
    if (currentMount?.location) mounts.push(currentMount)
    currentMount = null
  }
  const flushForward = (): void => {
    if (!currentForward) return
    const guestPort =
      currentForward.guestSocket ??
      formatPortRange(currentForward.guestPortRange)
    const hostPort =
      currentForward.hostSocket ?? formatPortRange(currentForward.hostPortRange)
    if (guestPort !== "0" || hostPort !== "0") {
      portForwards.push({
        guestIp: currentForward.guestIp,
        guestPort,
        hostIp: currentForward.hostIp,
        hostPort,
        proto: currentForward.proto,
      })
    }
    currentForward = null
    activeRange = null
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const indent = rawLine.search(/\S/)
    if (indent === 0) {
      if (section === "mounts") flushMount()
      if (section === "portForwards") flushForward()
      if (trimmed === "mounts:") section = "mounts"
      else if (trimmed === "portForwards:") section = "portForwards"
      else section = "none"
      continue
    }

    if (section === "mounts") {
      const locMatch = /^-\s*location:\s*["']?(.+?)["']?\s*$/.exec(trimmed)
      if (locMatch?.[1]) {
        flushMount()
        currentMount = { location: locMatch[1], writable: false }
        continue
      }
      if (currentMount) {
        const writableMatch = /^writable:\s*(true|false)\s*$/i.exec(trimmed)
        if (writableMatch?.[1]) {
          currentMount.writable = writableMatch[1].toLowerCase() === "true"
        }
      }
    } else if (section === "portForwards") {
      if (trimmed.startsWith("- ")) {
        flushForward()
        currentForward = {
          guestIp: null,
          guestSocket: null,
          guestPortRange: [],
          hostIp: null,
          hostSocket: null,
          hostPortRange: [],
          proto: "tcp",
        }
        const inline = trimmed.slice(2).trim()
        const guestIpInline = /^guestIP:\s*["']?(.+?)["']?$/.exec(inline)
        if (guestIpInline?.[1]) currentForward.guestIp = guestIpInline[1]
        if (inline === "guestPortRange:") activeRange = "guest"
        continue
      }
      if (!currentForward) continue
      if (trimmed === "guestPortRange:") {
        activeRange = "guest"
        continue
      }
      if (trimmed === "hostPortRange:") {
        activeRange = "host"
        continue
      }
      if (trimmed.startsWith("- ") && activeRange) {
        const num = Number.parseInt(trimmed.slice(2).trim(), 10)
        if (Number.isInteger(num)) {
          if (activeRange === "guest") currentForward.guestPortRange.push(num)
          else currentForward.hostPortRange.push(num)
        }
        continue
      }
      activeRange = null
      const kv = /^([A-Za-z]+):\s*["']?(.+?)["']?\s*$/.exec(trimmed)
      if (!kv?.[1] || kv[2] === undefined) continue
      switch (kv[1]) {
        case "guestIP":
          currentForward.guestIp = kv[2]
          break
        case "guestSocket":
          currentForward.guestSocket = kv[2]
          break
        case "hostIP":
          currentForward.hostIp = kv[2]
          break
        case "hostSocket":
          currentForward.hostSocket = kv[2]
          break
        case "proto":
          currentForward.proto = kv[2]
          break
      }
    }
  }
  if (section === "mounts") flushMount()
  if (section === "portForwards") flushForward()

  return { vmType, mounts, portForwards }
}

/** 一次 `ps` 收集宿主机全部存活的 qemu-system-* 进程。 */
const listQemuProcesses = async (): Promise<Map<number, DockerVmProcess>> => {
  const result = new Map<number, DockerVmProcess>()
  try {
    const { stdout } = await execFileAsync(
      "/bin/ps",
      ["-ww", "-ax", "-o", "pid=,pcpu=,rss=,etime=,args="],
      { timeout: 5_000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" }
    )
    for (const line of stdout.split(/\r?\n/)) {
      const match = /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line)
      if (!match?.[1] || !match[2] || !match[3] || !match[4] || !match[5]) {
        continue
      }
      const command = match[5].trim()
      if (!/qemu-system-/i.test(command)) continue
      const pid = Number.parseInt(match[1], 10)
      const cpuPercent = Number.parseFloat(match[2])
      const rssKb = Number.parseInt(match[3], 10)
      if (!Number.isInteger(pid) || pid <= 0) continue
      result.set(pid, {
        pid,
        cpuPercent: Number.isFinite(cpuPercent) ? cpuPercent : 0,
        rssBytes: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
        elapsed: match[4],
        command,
      })
    }
  } catch {
    // ps 失败时返回空表，不影响主列表
  }
  return result
}

const parseStandaloneQemuMeta = (command: string) => {
  const nameMatch = /-name\s+([^\s,]+)/.exec(command)
  const memMatch = /-m\s+(\d+)([GMgm])?/.exec(command)
  const smpMatch = /-smp\s+(\d+)/.exec(command)
  const archMatch = /qemu-system-([A-Za-z0-9_]+)/.exec(command)
  const accelMatch = /accel=([A-Za-z0-9_-]+)/.exec(command)
  let memoryBytes: number | null = null
  if (memMatch?.[1]) {
    const num = Number.parseInt(memMatch[1], 10)
    const unit = (memMatch[2] ?? "M").toUpperCase()
    memoryBytes = unit === "G" ? num * 1024 ** 3 : num * 1024 ** 2
  }
  return {
    name: nameMatch?.[1] ?? "qemu-vm",
    cpus: smpMatch?.[1] ? Number.parseInt(smpMatch[1], 10) : null,
    memoryBytes,
    arch: archMatch?.[1] ?? null,
    vmType: accelMatch?.[1] ? `qemu (${accelMatch[1]})` : "qemu",
  }
}

export const listHostVms = async (): Promise<DockerVmsResponse> => {
  const checkedAt = Date.now()
  const qemuByPid = await listQemuProcesses()
  const claimedPids = new Set<number>()
  const vms: DockerVmInstance[] = []

  let colimaInstalled = false
  let limaInstalled = false

  if (process.platform === "darwin") {
    const home = os.homedir()
    const [colimaOut, limaOut, defaultAutoStart] = await Promise.all([
      runCandidate("colima", ["list", "--json"]),
      runCandidate("limactl", ["list", "--json"]),
      dockerCli.readColimaAutoStart().catch(() => null),
    ])

    if (colimaOut !== null) {
      colimaInstalled = true
      const profiles = parseJsonLines<ColimaListRow>(colimaOut.stdout)
      const colimaVms = await Promise.all(
        profiles.map(async (row): Promise<DockerVmInstance | null> => {
          const profile = row.name?.trim()
          if (!profile || !PROFILE_PATTERN.test(profile)) return null
          const limaName =
            profile === "default" ? "colima" : `colima-${profile}`
          const instanceDir = path.join(home, ".colima", "_lima", limaName)
          const dataDiskDir = path.join(
            home,
            ".colima",
            "_lima",
            "_disks",
            limaName
          )
          const socketPath =
            row.runtime === "docker"
              ? path.join(home, ".colima", profile, "docker.sock")
              : null
          const yaml = parseLimaYamlSummary(path.join(instanceDir, "lima.yaml"))
          const pid = readPidFile(path.join(instanceDir, "qemu.pid"))
          const proc = pid ? (qemuByPid.get(pid) ?? null) : null
          if (proc) claimedPids.add(proc.pid)
          const diskUsedBytes = await readDirUsedBytes([
            instanceDir,
            dataDiskDir,
          ])
          const rawStatus = row.status?.trim() || "Unknown"
          const status = normalizeVmStatus(rawStatus)
          return {
            id: `colima:${profile}`,
            kind: "colima",
            name:
              profile === "default" ? "colima-default" : `colima-${profile}`,
            profile,
            instanceDir: existsSync(instanceDir) ? instanceDir : null,
            status,
            rawStatus,
            vmType: yaml.vmType,
            runtime: row.runtime ?? null,
            arch: row.arch ?? null,
            cpus: typeof row.cpus === "number" ? row.cpus : null,
            memoryBytes: typeof row.memory === "number" ? row.memory : null,
            diskBytes: typeof row.disk === "number" ? row.disk : null,
            diskUsedBytes,
            socketPath,
            sshPort: readSshPort(path.join(instanceDir, "ssh.config")),
            autoStart: profile === "default" ? defaultAutoStart : null,
            process: proc,
            mounts: yaml.mounts,
            portForwards: yaml.portForwards,
            availableLogs: existsSync(instanceDir)
              ? listAvailableLogs(instanceDir)
              : [],
            manageable: true,
            dockerAvailable:
              row.runtime === "docker" &&
              status === "running" &&
              socketPath !== null &&
              existsSync(socketPath),
          }
        })
      )
      for (const item of colimaVms) {
        if (item) vms.push(item)
      }
    }

    if (limaOut !== null) {
      limaInstalled = true
      const instances = parseJsonObjects<LimaListRow>(limaOut.stdout)
      const limaVms = await Promise.all(
        instances.map(async (row): Promise<DockerVmInstance | null> => {
          const name = row.name?.trim()
          if (!name || !PROFILE_PATTERN.test(name)) return null
          const instanceDir =
            row.dir && existsSync(row.dir)
              ? row.dir
              : path.join(home, ".lima", name)
          const pid = readPidFile(path.join(instanceDir, "qemu.pid"))
          const proc = pid ? (qemuByPid.get(pid) ?? null) : null
          if (proc) claimedPids.add(proc.pid)
          const diskUsedBytes = await readDirUsedBytes([instanceDir])
          const rawStatus = row.status?.trim() || "Unknown"
          const status = normalizeVmStatus(rawStatus)
          const mounts: DockerVmMount[] = (row.config?.mounts ?? [])
            .filter((item): item is { location: string; writable?: boolean } =>
              Boolean(item.location)
            )
            .map((item) => ({
              location: item.location,
              writable: item.writable === true,
            }))
          const portForwards: DockerVmPortForward[] = (
            row.config?.portForwards ?? []
          ).map((item) => ({
            guestIp: item.guestIP ?? null,
            guestPort: formatPortRange(item.guestPortRange),
            hostIp: item.hostIP ?? null,
            hostPort: formatPortRange(item.hostPortRange),
            proto: item.proto ?? "tcp",
          }))
          return {
            id: `lima:${name}`,
            kind: "lima",
            name,
            profile: null,
            instanceDir: existsSync(instanceDir) ? instanceDir : null,
            status,
            rawStatus,
            vmType: row.vmType ?? row.config?.vmType ?? null,
            runtime: null,
            arch: row.arch ?? null,
            cpus: typeof row.cpus === "number" ? row.cpus : null,
            memoryBytes: typeof row.memory === "number" ? row.memory : null,
            diskBytes: typeof row.disk === "number" ? row.disk : null,
            diskUsedBytes,
            socketPath: null,
            sshPort:
              typeof row.sshLocalPort === "number" && row.sshLocalPort > 0
                ? row.sshLocalPort
                : readSshPort(path.join(instanceDir, "ssh.config")),
            autoStart: null,
            process: proc,
            mounts,
            portForwards,
            availableLogs: existsSync(instanceDir)
              ? listAvailableLogs(instanceDir)
              : [],
            manageable: false,
            dockerAvailable: false,
          }
        })
      )
      for (const item of limaVms) {
        if (item) vms.push(item)
      }
    }
  }

  for (const proc of qemuByPid.values()) {
    if (claimedPids.has(proc.pid)) continue
    const meta = parseStandaloneQemuMeta(proc.command)
    vms.push({
      id: `qemu:${proc.pid}`,
      kind: "qemu",
      name: `${meta.name} (PID ${proc.pid})`,
      profile: null,
      instanceDir: null,
      status: "running",
      rawStatus: "Running",
      vmType: meta.vmType,
      runtime: null,
      arch: meta.arch,
      cpus: meta.cpus,
      memoryBytes: meta.memoryBytes,
      diskBytes: null,
      diskUsedBytes: null,
      socketPath: null,
      sshPort: null,
      autoStart: null,
      process: proc,
      mounts: [],
      portForwards: [],
      availableLogs: [],
      manageable: false,
      dockerAvailable: false,
    })
  }

  // 运行中优先，其次按 kind（colima -> lima -> qemu）与名称排序
  const kindOrder: Record<DockerVmInstance["kind"], number> = {
    colima: 0,
    lima: 1,
    qemu: 2,
  }
  vms.sort((a, b) => {
    if (a.status !== b.status) {
      if (a.status === "running") return -1
      if (b.status === "running") return 1
    }
    if (a.kind !== b.kind) return kindOrder[a.kind] - kindOrder[b.kind]
    return a.name.localeCompare(b.name)
  })

  return {
    platform: process.platform,
    colimaInstalled,
    limaInstalled,
    vms,
    checkedAt,
  }
}

export const readVmLogTail = (
  query: DockerVmLogsQuery
): DockerVmLogsResponse => {
  const home = os.homedir()
  const baseDir =
    query.kind === "colima"
      ? path.join(home, ".colima", "_lima")
      : path.join(home, ".lima")
  const dirName =
    query.kind === "colima"
      ? query.name === "default"
        ? "colima"
        : `colima-${query.name}`
      : query.name
  const resolvedBase = path.resolve(baseDir)
  const targetPath = path.resolve(baseDir, dirName, query.file)
  if (!targetPath.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new PublicOperationError(400, "日志文件路径非法")
  }
  if (!existsSync(targetPath)) {
    throw new PublicOperationError(404, `未找到日志文件 ${query.file}`)
  }
  const stat = statSync(targetPath)
  const maxBytes = query.maxBytes ?? DEFAULT_LOG_MAX_BYTES
  const sizeBytes = stat.size
  const readSize = Math.min(sizeBytes, maxBytes)
  const start = Math.max(0, sizeBytes - readSize)
  const buffer = Buffer.alloc(readSize)
  const fd = openSync(targetPath, "r")
  try {
    readSync(fd, buffer, 0, readSize, start)
  } finally {
    closeSync(fd)
  }
  let text = buffer.toString("utf8")
  const truncated = start > 0
  if (truncated) {
    // 丢弃首行可能被字节边界截断的半行
    const firstNewline = text.indexOf("\n")
    if (firstNewline >= 0) text = text.slice(firstNewline + 1)
  }
  const lines = text.length > 0 ? text.split(/\r?\n/) : []
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  return {
    id: `${query.kind}:${query.name}`,
    name: query.name,
    file: query.file,
    lines,
    truncated,
    sizeBytes,
    fetchedAt: Date.now(),
  }
}
