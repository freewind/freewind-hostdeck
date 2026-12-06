import { existsSync } from "node:fs"
import { open, stat } from "node:fs/promises"
import path from "node:path"
import { runCommand } from "@server/common/collect"
import { moveToTrash, revealInFinder } from "@server/common/file-actions"
import {
  bootoutPlist,
  bootstrapPlist,
  kickstart,
  kickstartRestart,
  readDisabledMap,
  readRuntime,
  setEnabled,
  terminate,
} from "@server/common/launchd"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import type {
  ServiceDomain,
  ServiceLogStream,
  ServiceLogsResponse,
  ServiceState,
  ServicesResponse,
  SystemService,
} from "@shared/api-contract"
import { readPlistJson, readPlistText, toPlistFields } from "./plist"
import { directoryOf, listPlistFiles, SERVICE_DIRECTORIES } from "./scanner"

/** 需要 root 才能改动的服务，写操作时据此回 403。 */
export class RootRequiredError extends PublicOperationError {
  constructor(message: string) {
    super(403, message)
  }
}

export type ServiceTarget = {
  label: string
  domain: ServiceDomain
}

const LOG_TAIL_MAX_BYTES = 256 * 1024

/** 解析 macOS `ps -o etime=` 的时长文本（[[dd-]hh:]mm:ss）为秒数。 */
export const parsePsEtimeSeconds = (raw: string): number | null => {
  const text = raw.trim()
  if (!text) return null
  const daySplit = text.split("-")
  let days = 0
  let clock = text
  if (daySplit.length === 2) {
    days = Number(daySplit[0])
    clock = daySplit[1] ?? ""
    if (!Number.isInteger(days) || days < 0) return null
  } else if (daySplit.length > 2) {
    return null
  }
  const parts = clock.split(":").map((part) => Number(part))
  if (
    (parts.length !== 2 && parts.length !== 3) ||
    parts.some((n) => !Number.isInteger(n) || n < 0)
  ) {
    return null
  }
  const [hours, minutes, seconds] =
    parts.length === 3 ? parts : [0, parts[0] ?? 0, parts[1] ?? 0]
  return (
    ((days * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0)
  )
}

/** 批量采样运行中进程的启动时间戳（毫秒），单次调用失败则安静降级。 */
const collectProcessStartTimes = async (
  nowMs = Date.now()
): Promise<Map<number, number>> => {
  const result = new Map<number, number>()
  try {
    const output = await runCommand("/bin/ps", ["-Ao", "pid=,etime="])
    for (const line of output.split("\n")) {
      const match = /^\s*(\d+)\s+(\S+)\s*$/.exec(line)
      if (!match) continue
      const pid = Number(match[1])
      const elapsedSec = parsePsEtimeSeconds(match[2] ?? "")
      if (Number.isInteger(pid) && pid > 0 && elapsedSec !== null) {
        result.set(pid, nowMs - elapsedSec * 1000)
      }
    }
  } catch {
    // ps 不可用时降级为空，不影响列表返回
  }
  return result
}

/** 解析 `lsof -nP -iTCP -sTCP:LISTEN -Fpn` 输出，映射 pid -> 去重升序监听端口列表。 */
export const parseListeningPortsByPid = (
  output: string
): Map<number, number[]> => {
  const map = new Map<number, Set<number>>()
  let currentPid: number | null = null
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) {
      const pid = Number(line.slice(1).trim())
      currentPid = Number.isInteger(pid) && pid > 0 ? pid : null
      continue
    }
    if (line.startsWith("n") && currentPid !== null) {
      const address = line.slice(1).trim()
      const lastColon = address.lastIndexOf(":")
      if (lastColon === -1) continue
      const port = Number(address.slice(lastColon + 1))
      if (!Number.isInteger(port) || port <= 0 || port > 65535) continue
      const ports = map.get(currentPid) ?? new Set<number>()
      ports.add(port)
      map.set(currentPid, ports)
    }
  }
  const result = new Map<number, number[]>()
  for (const [pid, ports] of map.entries()) {
    result.set(
      pid,
      [...ports].sort((a, b) => a - b)
    )
  }
  return result
}

const collectListeningPorts = async (): Promise<Map<number, number[]>> => {
  try {
    const output = await runCommand("/usr/sbin/lsof", [
      "-nP",
      "-iTCP",
      "-sTCP:LISTEN",
      "-Fpn",
    ])
    return parseListeningPortsByPid(output)
  } catch {
    return new Map()
  }
}

const stateOf = (input: {
  loaded: boolean
  running: boolean
  disabled: boolean
  lastExitCode: number | null
}): ServiceState => {
  if (input.disabled) return "disabled"
  if (input.running) return "running"
  if (input.loaded && input.lastExitCode !== null && input.lastExitCode !== 0) {
    return "failed"
  }
  return "stopped"
}

/** 扫描三个目录，解析每个 plist 的元数据并补上运行时状态、启动时间与监听端口。 */
export const listSystemServices = async (): Promise<ServicesResponse> => {
  const services: SystemService[] = []
  const skipped: { path: string; reason: string }[] = []

  const [startTimes, portsByPid] = await Promise.all([
    collectProcessStartTimes(),
    collectListeningPorts(),
  ])

  for (const entry of SERVICE_DIRECTORIES) {
    const files = await listPlistFiles(entry.directory)
    if (files.length === 0) continue
    const disabledMap = await readDisabledMap(entry.domain)

    for (const name of files) {
      const filePath = path.join(entry.directory, name)
      try {
        const [plist, json] = await Promise.all([
          readPlistText(filePath),
          readPlistJson(filePath),
        ])
        const fields = toPlistFields(json)
        const label = fields.label ?? name.replace(/\.plist$/, "")
        const runtime = await readRuntime(entry.domain, label)
        const disabled = disabledMap.get(label) ?? false
        const pid = runtime.pid
        services.push({
          label,
          domain: entry.domain,
          filePath,
          exists: true,
          loaded: runtime.loaded,
          disabled,
          state: stateOf({
            loaded: runtime.loaded,
            running: runtime.running,
            disabled,
            lastExitCode: runtime.lastExitCode,
          }),
          pid,
          lastExitCode: runtime.lastExitCode,
          startedAt: pid !== null ? (startTimes.get(pid) ?? null) : null,
          program: fields.program,
          args: fields.args,
          runAtLoad: fields.runAtLoad,
          keepAlive: fields.keepAlive,
          startInterval: fields.startInterval,
          workingDirectory: fields.workingDirectory,
          stdoutPath: fields.stdoutPath,
          stderrPath: fields.stderrPath,
          environment: fields.environment,
          processType: fields.processType,
          throttleInterval: fields.throttleInterval,
          requiresRoot: entry.requiresRoot,
          listeningPorts: pid !== null ? (portsByPid.get(pid) ?? []) : [],
          plist,
        })
      } catch (error) {
        skipped.push({
          path: filePath,
          reason: publicSystemError(error).body.message,
        })
      }
    }
  }

  services.sort((left, right) => left.label.localeCompare(right.label))
  return { services, skipped }
}

/** 根据 label + domain 查证服务真实 plist 路径（允许 plist 文件名与 label 不同的场景）。 */
const findServicePlist = async (
  target: ServiceTarget
): Promise<{ filePath: string; requiresRoot: boolean }> => {
  const entry = directoryOf(target.domain)
  const direct = path.join(entry.directory, `${target.label}.plist`)
  if (existsSync(direct)) {
    return { filePath: direct, requiresRoot: entry.requiresRoot }
  }
  const files = await listPlistFiles(entry.directory)
  for (const name of files) {
    const candidate = path.join(entry.directory, name)
    try {
      const json = await readPlistJson(candidate)
      const fields = toPlistFields(json)
      if (fields.label === target.label) {
        return { filePath: candidate, requiresRoot: entry.requiresRoot }
      }
    } catch {
      // 跳过无法解析的 plist
    }
  }
  throw new PublicOperationError(
    404,
    `在 ${entry.directory} 中找不到服务 ${target.label} 的 plist`
  )
}

/** 定位服务的 plist，并挡住需要 root 的写操作。 */
const locateWritable = (
  target: ServiceTarget
): { directory: string; file: string } => {
  const entry = directoryOf(target.domain)
  if (entry.requiresRoot) {
    throw new RootRequiredError(
      `${target.label} 位于 ${entry.directory}，需要 root 权限；这里只提供查看与复制。`
    )
  }
  return {
    directory: entry.directory,
    file: path.join(entry.directory, `${target.label}.plist`),
  }
}

/** 读取文件末尾最多 maxBytes 字节，并截取最后 maxLines 行。 */
export const readFileTailLines = async (
  filePath: string,
  maxLines: number,
  maxBytes = LOG_TAIL_MAX_BYTES
): Promise<{
  size: number
  modified: number
  truncated: boolean
  content: string
}> => {
  const info = await stat(filePath)
  if (!info.isFile()) {
    throw new PublicOperationError(400, `日志路径不是普通文件：${filePath}`)
  }
  const size = info.size
  const modified = Math.floor(info.mtimeMs / 1000)
  const readSize = Math.min(size, maxBytes)
  const start = Math.max(0, size - readSize)
  const buffer = Buffer.alloc(readSize)
  if (readSize > 0) {
    const handle = await open(filePath, "r")
    try {
      await handle.read(buffer, 0, readSize, start)
    } finally {
      await handle.close()
    }
  }
  let text = buffer.toString("utf8")
  let truncated = start > 0
  if (start > 0) {
    // 丢掉被字节截断的首行残片
    const firstNewline = text.indexOf("\n")
    if (firstNewline !== -1) text = text.slice(firstNewline + 1)
  }
  const allLines = text.split("\n")
  if (allLines.length > maxLines) {
    truncated = true
    text = allLines.slice(-maxLines).join("\n")
  }
  return { size, modified, truncated, content: text }
}

/**
 * 读取服务的 stderr / stdout 尾日志：
 * 日志路径完全由服务端从该服务的 plist 读取，不接受客户端传入任意路径。
 */
export const readServiceLogs = async (options: {
  label: string
  domain: ServiceDomain
  stream: ServiceLogStream
  lines: number
}): Promise<ServiceLogsResponse> => {
  const { filePath } = await findServicePlist({
    label: options.label,
    domain: options.domain,
  })
  const fields = toPlistFields(await readPlistJson(filePath))
  const logPath =
    options.stream === "stderr" ? fields.stderrPath : fields.stdoutPath

  if (!logPath) {
    return {
      label: options.label,
      domain: options.domain,
      stream: options.stream,
      path: null,
      exists: false,
      size: 0,
      modified: null,
      truncated: false,
      content: "",
    }
  }

  try {
    const tail = await readFileTailLines(logPath, options.lines)
    return {
      label: options.label,
      domain: options.domain,
      stream: options.stream,
      path: logPath,
      exists: true,
      size: tail.size,
      modified: tail.modified,
      truncated: tail.truncated,
      content: tail.content,
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {
        label: options.label,
        domain: options.domain,
        stream: options.stream,
        path: logPath,
        exists: false,
        size: 0,
        modified: null,
        truncated: false,
        content: "",
      }
    }
    throw error
  }
}

export const startService = async (target: ServiceTarget): Promise<string> => {
  const { file } = locateWritable(target)
  const runtime = await readRuntime(target.domain, target.label)
  if (!runtime.loaded) {
    if (!existsSync(file)) {
      throw new Error(`找不到 plist 文件：${file}`)
    }
    await bootstrapPlist(target.domain, file)
  }
  await kickstart(target.domain, target.label)
  return `已启动 ${target.label}`
}

export const stopService = async (target: ServiceTarget): Promise<string> => {
  locateWritable(target)
  await terminate(target.domain, target.label)
  return `已停止 ${target.label}（若 KeepAlive 为真，launchd 会再次拉起）`
}

export const restartService = async (
  target: ServiceTarget
): Promise<string> => {
  locateWritable(target)
  await kickstartRestart(target.domain, target.label)
  return `已重启 ${target.label}`
}

export const loadService = async (target: ServiceTarget): Promise<string> => {
  const { file } = locateWritable(target)
  if (!existsSync(file)) {
    throw new Error(`找不到 plist 文件：${file}`)
  }
  try {
    await bootoutPlist(target.domain, file)
  } catch {
    // 未加载时 bootout 会失败，忽略。
  }
  await bootstrapPlist(target.domain, file)
  await setEnabled(target.domain, target.label, true)
  await kickstart(target.domain, target.label)
  return `已加载并启动 ${target.label}`
}

export const uninstallService = async (
  target: ServiceTarget
): Promise<string> => {
  const { file } = locateWritable(target)
  if (!existsSync(file)) {
    throw new Error(`plist 已不在原处：${file}`)
  }
  try {
    await bootoutPlist(target.domain, file)
  } catch {
    // 未加载时 bootout 会失败，不影响卸载。
  }
  const message = await moveToTrash(file)
  return `已卸载 ${target.label}：${message}`
}

export const setServiceEnabled = async (
  target: ServiceTarget & { disabled: boolean }
): Promise<string> => {
  locateWritable(target)
  await setEnabled(target.domain, target.label, !target.disabled)
  return target.disabled
    ? `已禁用 ${target.label}，开机不再自动启动`
    : `已启用 ${target.label}`
}

/** 在 Finder 中显示 plist 属于只读定位，系统目录服务也允许查看。 */
export const revealService = async (target: ServiceTarget): Promise<string> => {
  const { filePath } = await findServicePlist(target)
  return revealInFinder(filePath)
}
