import { existsSync, realpathSync } from "node:fs"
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
  type ServiceRuntime,
  setEnabled,
  terminate,
} from "@server/common/launchd"
import { logduck } from "@server/common/logduck/client"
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
import {
  actOnSystemdService,
  listSystemdServices,
  readSystemdServiceLogs,
} from "./systemd"

const IS_LINUX = process.platform === "linux"

/** 需要 root 才能改动的服务，写操作时据此回 403。 */
export class RootRequiredError extends PublicOperationError {
  constructor(message: string) {
    super(403, message)
  }
}

export type ServiceTarget = {
  label: string
  domain: ServiceDomain
  fileName?: string
}

/** 校验客户端传入的 plist 文件名仅为单个 .plist 文件名，阻止路径穿越。 */
export const isValidPlistFileName = (fileName: string): boolean =>
  fileName.length >= 6 &&
  fileName.length <= 255 &&
  fileName.endsWith(".plist") &&
  fileName !== ".plist" &&
  fileName !== "." &&
  fileName !== ".." &&
  !fileName.includes("/") &&
  !fileName.includes("\\") &&
  !fileName.includes("\0") &&
  path.basename(fileName) === fileName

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

/** 批量解析 `ps -Ao pid=,ppid=,etime=` 输出为进程启动时间与父子进程树。 */
export const parseProcessSnapshot = (
  output: string,
  nowMs = Date.now()
): {
  startTimes: Map<number, number>
  childrenByPid: Map<number, number[]>
} => {
  const startTimes = new Map<number, number>()
  const childrenByPid = new Map<number, number[]>()
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*$/.exec(line)
    if (!match) continue
    const pid = Number(match[1])
    const ppid = Number(match[2])
    const elapsedSec = parsePsEtimeSeconds(match[3] ?? "")
    if (!Number.isInteger(pid) || pid <= 0) continue
    if (elapsedSec !== null) {
      startTimes.set(pid, nowMs - elapsedSec * 1000)
    }
    if (Number.isInteger(ppid) && ppid > 0 && ppid !== pid) {
      const children = childrenByPid.get(ppid) ?? []
      children.push(pid)
      childrenByPid.set(ppid, children)
    }
  }
  return { startTimes, childrenByPid }
}

/** 递归收集指定进程及其全部子孙进程的监听端口（去重升序，防环）。 */
export const collectSubtreeListeningPorts = (
  rootPid: number,
  childrenByPid: Map<number, number[]>,
  portsByPid: Map<number, number[]>
): number[] => {
  const visited = new Set<number>()
  const stack: number[] = [rootPid]
  const ports = new Set<number>()
  while (stack.length > 0) {
    const pid = stack.pop()
    if (pid === undefined || visited.has(pid)) continue
    visited.add(pid)
    const ownPorts = portsByPid.get(pid)
    if (ownPorts) {
      for (const port of ownPorts) ports.add(port)
    }
    const children = childrenByPid.get(pid)
    if (children) {
      for (const childPid of children) {
        if (!visited.has(childPid)) stack.push(childPid)
      }
    }
  }
  return [...ports].sort((a, b) => a - b)
}

/** 批量采样运行中进程的启动时间与父子关系，单次调用失败则安静降级。 */
const collectProcessSnapshot = async (
  nowMs = Date.now()
): Promise<{
  startTimes: Map<number, number>
  childrenByPid: Map<number, number[]>
}> => {
  try {
    const psBin = existsSync("/bin/ps") ? "/bin/ps" : "/usr/bin/ps"
    const output = await runCommand(psBin, ["-Ao", "pid=,ppid=,etime="])
    return parseProcessSnapshot(output, nowMs)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`采集系统进程快照失败（ps）：${detail}`, {
      tag: "system-services",
    })
    return { startTimes: new Map(), childrenByPid: new Map() }
  }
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
  if (IS_LINUX) {
    try {
      const ssBin = existsSync("/usr/bin/ss")
        ? "/usr/bin/ss"
        : existsSync("/bin/ss")
          ? "/bin/ss"
          : "ss"
      const output = await runCommand(ssBin, ["-H", "-tlnp"])
      const map = new Map<number, Set<number>>()
      for (const line of output.split("\n")) {
        const trimmed = line.trim()
        if (!trimmed) continue
        const tokens = trimmed.split(/\s+/)
        const localAddr = tokens[3]
        if (!localAddr) continue
        const colon = localAddr.lastIndexOf(":")
        const port = colon >= 0 ? Number(localAddr.slice(colon + 1)) : 0
        if (!Number.isInteger(port) || port <= 0 || port > 65535) continue
        for (const match of trimmed.matchAll(/pid=(\d+)/g)) {
          const pid = Number(match[1])
          if (!Number.isInteger(pid) || pid <= 0) continue
          const set = map.get(pid) ?? new Set<number>()
          set.add(port)
          map.set(pid, set)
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
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`采集 Linux 监听端口失败（ss）：${detail}`, {
        tag: "system-services",
      })
      return new Map()
    }
  }
  try {
    const output = await runCommand("/usr/sbin/lsof", [
      "-nP",
      "-iTCP",
      "-sTCP:LISTEN",
      "-Fpn",
    ])
    return parseListeningPortsByPid(output)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`采集 macOS 监听端口失败（lsof）：${detail}`, {
      tag: "system-services",
    })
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

const normalizeRealPath = (targetPath: string): string => {
  const resolved = path.resolve(targetPath)
  try {
    return realpathSync(resolved)
  } catch {
    return resolved
  }
}

/** 判断 launchd 报告的加载路径是否指向当前 plist 文件（兼容符号链接）。 */
export const isSamePlistPath = (
  loadedPath: string | null,
  filePath: string
): boolean => {
  // 极少数场景若 launchctl print 未输出 path 行，保持向后兼容视为匹配；
  // 若明确输出了非绝对路径（如 `(submitted by ...)`）或其他路径，则视为非此文件。
  if (loadedPath === null) return true
  const trimmed = loadedPath.trim()
  if (!path.isAbsolute(trimmed)) return false
  return normalizeRealPath(trimmed) === normalizeRealPath(filePath)
}

/** 仅当 launchd 实际加载的就是当前 plist 文件时才保留其运行态，避免同 Label 副本误报运行中。 */
export const runtimeForPlist = (
  runtime: ServiceRuntime,
  filePath: string
): ServiceRuntime => {
  if (!runtime.loaded) return runtime
  if (isSamePlistPath(runtime.plistPath, filePath)) return runtime
  return {
    loaded: false,
    running: false,
    pid: null,
    lastExitCode: null,
    plistPath: runtime.plistPath,
  }
}

/** 扫描三个目录，解析每个 plist 的元数据并补上运行时状态、启动时间与监听端口。 */
export const listSystemServices = async (): Promise<ServicesResponse> => {
  if (IS_LINUX) {
    return listSystemdServices({
      collectProcessSnapshot: () => collectProcessSnapshot(),
      collectPortsByPid: collectListeningPorts,
      collectSubtreePorts: collectSubtreeListeningPorts,
    })
  }
  const services: SystemService[] = []
  const skipped: { path: string; reason: string }[] = []

  const [{ startTimes, childrenByPid }, portsByPid] = await Promise.all([
    collectProcessSnapshot(),
    collectListeningPorts(),
  ])

  const runtimeCache = new Map<string, ServiceRuntime>()
  const getRuntime = async (
    domain: ServiceDomain,
    label: string
  ): Promise<ServiceRuntime> => {
    const key = `${domain}:${label}`
    const cached = runtimeCache.get(key)
    if (cached) return cached
    const runtime = await readRuntime(domain, label)
    runtimeCache.set(key, runtime)
    return runtime
  }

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
        const rawRuntime = await getRuntime(entry.domain, label)
        const runtime = runtimeForPlist(rawRuntime, filePath)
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
          listeningPorts:
            pid !== null
              ? collectSubtreeListeningPorts(pid, childrenByPid, portsByPid)
              : [],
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

/**
 * 根据 domain + label（可选指定具体 plist 文件名）查证真实 plist 路径：
 * - 指定 fileName 时，校验单文件名、归属目录与文件内容中的 Label 一致；
 * - 未指定时优先 <label>.plist，再回退扫描目录匹配内部 Label。
 */
export const resolveServicePlist = async (
  target: ServiceTarget
): Promise<{ directory: string; filePath: string; requiresRoot: boolean }> => {
  const entry = directoryOf(target.domain)
  if (target.fileName !== undefined) {
    if (!isValidPlistFileName(target.fileName)) {
      throw new PublicOperationError(
        400,
        `plist 文件名非法：${target.fileName}`
      )
    }
    const candidate = path.join(entry.directory, target.fileName)
    if (path.dirname(candidate) !== entry.directory || !existsSync(candidate)) {
      throw new PublicOperationError(404, `找不到 plist 文件：${candidate}`)
    }
    const json = await readPlistJson(candidate)
    const fields = toPlistFields(json)
    const actualLabel = fields.label ?? target.fileName.replace(/\.plist$/, "")
    if (actualLabel !== target.label) {
      throw new PublicOperationError(
        409,
        `文件 ${candidate} 中的 Label（${actualLabel}）与目标 ${target.label} 不一致`
      )
    }
    return {
      directory: entry.directory,
      filePath: candidate,
      requiresRoot: entry.requiresRoot,
    }
  }

  const direct = path.join(entry.directory, `${target.label}.plist`)
  if (existsSync(direct)) {
    return {
      directory: entry.directory,
      filePath: direct,
      requiresRoot: entry.requiresRoot,
    }
  }
  const files = await listPlistFiles(entry.directory)
  for (const name of files) {
    const candidate = path.join(entry.directory, name)
    try {
      const json = await readPlistJson(candidate)
      const fields = toPlistFields(json)
      if (fields.label === target.label) {
        return {
          directory: entry.directory,
          filePath: candidate,
          requiresRoot: entry.requiresRoot,
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`解析服务 plist 失败（${candidate}）：${detail}`, {
        tag: "system-services",
      })
    }
  }
  throw new PublicOperationError(
    404,
    `在 ${entry.directory} 中找不到服务 ${target.label} 的 plist`
  )
}

/** 挡住需要 root 的写操作。 */
const assertWritableDomain = (target: ServiceTarget): void => {
  const entry = directoryOf(target.domain)
  if (entry.requiresRoot) {
    throw new RootRequiredError(
      `${target.label} 位于 ${entry.directory}，需要 root 权限；这里只提供查看与复制。`
    )
  }
}

/** 定位可写服务的真实 plist 路径，并挡住需要 root 的写操作。 */
const resolveWritablePlist = async (
  target: ServiceTarget
): Promise<{ directory: string; filePath: string }> => {
  assertWritableDomain(target)
  const resolved = await resolveServicePlist(target)
  return { directory: resolved.directory, filePath: resolved.filePath }
}

/** 检查同目录下是否还存在其他共用同一 Label 的 plist 文件。 */
const hasSiblingPlistWithSameLabel = async (
  directory: string,
  label: string,
  excludeFilePath: string
): Promise<boolean> => {
  const files = await listPlistFiles(directory)
  for (const name of files) {
    const candidate = path.join(directory, name)
    if (candidate === excludeFilePath) continue
    try {
      const json = await readPlistJson(candidate)
      const fields = toPlistFields(json)
      const candidateLabel = fields.label ?? name.replace(/\.plist$/, "")
      if (candidateLabel === label) return true
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`解析同目录 plist 失败（${candidate}）：${detail}`, {
        tag: "system-services",
      })
    }
  }
  return false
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
  fileName?: string
  stream: ServiceLogStream
  lines: number
}): Promise<ServiceLogsResponse> => {
  if (IS_LINUX) return readSystemdServiceLogs(options)
  const { filePath } = await resolveServicePlist({
    label: options.label,
    domain: options.domain,
    fileName: options.fileName,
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
  if (IS_LINUX) return actOnSystemdService("start", target)
  const { filePath } = await resolveWritablePlist(target)
  const runtime = await readRuntime(target.domain, target.label)
  if (!runtime.loaded) {
    await bootstrapPlist(target.domain, filePath)
  }
  await kickstart(target.domain, target.label)
  return `已启动 ${target.label}`
}

export const stopService = async (target: ServiceTarget): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("stop", target)
  assertWritableDomain(target)
  await terminate(target.domain, target.label)
  return `已停止 ${target.label}（若 KeepAlive 为真，launchd 会再次拉起）`
}

export const restartService = async (
  target: ServiceTarget
): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("restart", target)
  assertWritableDomain(target)
  await kickstartRestart(target.domain, target.label)
  return `已重启 ${target.label}`
}

export const loadService = async (target: ServiceTarget): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("load", target)
  const { filePath } = await resolveWritablePlist(target)
  try {
    await bootoutPlist(target.domain, filePath)
  } catch {
    // 未加载时 bootout 会失败，忽略。
  }
  await bootstrapPlist(target.domain, filePath)
  await setEnabled(target.domain, target.label, true)
  await kickstart(target.domain, target.label)
  return `已加载并启动 ${target.label}`
}

export const uninstallService = async (
  target: ServiceTarget
): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("unload", target)
  const { directory, filePath } = await resolveWritablePlist(target)
  const baseName = path.basename(filePath)
  // 若同目录还有其他 plist 共用同一 Label，仅将当前重复文件移入废纸篓，
  // 避免 launchctl bootout 误杀同 Label 的正常服务。
  const hasSibling = await hasSiblingPlistWithSameLabel(
    directory,
    target.label,
    filePath
  )
  if (!hasSibling) {
    try {
      await bootoutPlist(target.domain, filePath)
    } catch {
      // 未加载时 bootout 会失败，不影响卸载。
    }
  }
  const message = await moveToTrash(filePath)
  if (hasSibling) {
    return `已移除重复 plist（${baseName}）：${message}（同 Label 仍有其他配置，未停止运行中的服务）`
  }
  return `已卸载 ${target.label}（${baseName}）：${message}`
}

/** 仅将 plist 文件移入系统回收站，不执行 launchctl 卸载或停止。 */
export const trashService = async (target: ServiceTarget): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("trash", target)
  const { filePath } = await resolveWritablePlist(target)
  const baseName = path.basename(filePath)
  const message = await moveToTrash(filePath)
  return `已移入回收站（${baseName}）：${message}`
}

export const setServiceEnabled = async (
  target: ServiceTarget & { disabled: boolean }
): Promise<string> => {
  if (IS_LINUX) {
    return actOnSystemdService(target.disabled ? "disable" : "enable", target)
  }
  assertWritableDomain(target)
  await setEnabled(target.domain, target.label, !target.disabled)
  return target.disabled
    ? `已禁用 ${target.label}，开机不再自动启动`
    : `已启用 ${target.label}`
}

/** 在 Finder 中显示 plist 属于只读定位，系统目录服务也允许查看。 */
export const revealService = async (target: ServiceTarget): Promise<string> => {
  if (IS_LINUX) return actOnSystemdService("reveal", target)
  const { filePath } = await resolveServicePlist(target)
  return revealInFinder(filePath)
}
