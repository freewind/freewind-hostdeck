import { spawn } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
} from "node:fs"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import { tryExecText } from "@server/common/system-exec"
import type {
  AndroidLogsResponse,
  AndroidScrcpySession,
  AndroidScrcpyStartBody,
  AndroidScrcpyStartResponse,
  AndroidScrcpyStatus,
  AndroidScrcpyStopBody,
} from "@shared/api-contract"
import {
  avdLogsDir,
  findAdbBin,
  findScrcpyBin,
  listAdbDeviceDetails,
  sanitizeLogTarget,
  sdkRoot,
  tailLines,
} from "./shared"

const SCRCPY_LOG_PREFIX = "scrcpy-"

export const buildScrcpyArgs = (config: AndroidScrcpyStartBody): string[] => {
  const args: string[] = []
  if (config.serial) {
    args.push("-s", config.serial)
  }
  if (config.stayAwake) args.push("--stay-awake")
  if (config.turnScreenOff) args.push("--turn-screen-off")
  if (config.noAudio) args.push("--no-audio")
  if (config.powerOffOnClose) args.push("--power-off-on-close")
  if (config.alwaysOnTop) args.push("--always-on-top")
  if (config.windowBorderless) args.push("--window-borderless")
  if (config.maxSize) args.push(`--max-size=${config.maxSize}`)
  if (config.maxFps) args.push(`--max-fps=${config.maxFps}`)
  if (config.videoBitRate) args.push(`--video-bit-rate=${config.videoBitRate}`)
  if (config.videoCodec) args.push(`--video-codec=${config.videoCodec}`)
  if (config.keyboard) args.push(`--keyboard=${config.keyboard}`)
  if (config.windowTitle?.trim()) {
    args.push(`--window-title=${config.windowTitle.trim()}`)
  }
  const extra = config.extraArgs.trim()
  if (extra) {
    for (const token of extra.split(/\s+/)) {
      if (token) args.push(token)
    }
  }
  return args
}

export const formatScrcpyCommand = (args: string[]): string =>
  [
    "scrcpy",
    ...args.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg)),
  ].join(" ")

const extractSerialFromCommand = (command: string): string | null => {
  const longEq = /(?:^|\s)--serial=([^\s]+)/.exec(command)
  if (longEq?.[1]) return longEq[1]
  const longSp = /(?:^|\s)--serial\s+([^\s]+)/.exec(command)
  if (longSp?.[1]) return longSp[1]
  const shortSp = /(?:^|\s)-s\s+([^\s]+)/.exec(command)
  if (shortSp?.[1]) return shortSp[1]
  return null
}

const isScrcpyCommandLine = (command: string): boolean => {
  const tokens = command.trim().split(/\s+/)
  for (const token of tokens) {
    if (token === "env" || token.includes("=")) continue
    const base = path.basename(token)
    return base === "scrcpy"
  }
  return false
}

export const parseScrcpyProcesses = (raw: string): AndroidScrcpySession[] => {
  const sessions: AndroidScrcpySession[] = []
  for (const line of raw.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\S+)\s+(\d+)\s+(.+)$/.exec(line)
    if (!match) continue
    const pid = Number.parseInt(match[1] ?? "", 10)
    const elapsed = match[2] ?? ""
    const rssKb = Number.parseInt(match[3] ?? "", 10)
    const command = (match[4] ?? "").trim()
    if (!Number.isFinite(pid) || pid <= 0) continue
    if (!isScrcpyCommandLine(command)) continue
    const serial = extractSerialFromCommand(command)
    const logTarget = serial
      ? `${SCRCPY_LOG_PREFIX}${sanitizeLogTarget(serial)}`
      : null
    sessions.push({
      pid,
      serial,
      elapsed,
      rssBytes: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
      command,
      logTarget,
    })
  }
  return sessions
}

export const listRunningScrcpySessions = async (): Promise<
  AndroidScrcpySession[]
> => {
  const out = await tryExecText("ps", [
    "-ax",
    "-o",
    "pid=,etime=,rss=,command=",
  ])
  if (!out) return []
  return parseScrcpyProcesses(out)
}

const listScrcpyLogTargets = (): string[] => {
  const dir = avdLogsDir()
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter(
        (name) => name.startsWith(SCRCPY_LOG_PREFIX) && name.endsWith(".log")
      )
      .map((name) => name.slice(0, -4))
      .sort()
  } catch {
    return []
  }
}

export const readScrcpyVersion = async (
  scrcpyBin: string | null
): Promise<string | null> => {
  if (!scrcpyBin) return null
  const out = await tryExecText(scrcpyBin, ["--version"], { timeoutMs: 4_000 })
  const first = out?.split(/\r?\n/)[0]?.trim() ?? ""
  const match = /scrcpy\s+([^\s]+)/i.exec(first)
  return match?.[1] ?? (first || null)
}

export const readScrcpyStatus = async (): Promise<AndroidScrcpyStatus> => {
  const scrcpyPath = findScrcpyBin()
  const adbPath = findAdbBin()
  const [scrcpyVersion, devices, sessions] = await Promise.all([
    readScrcpyVersion(scrcpyPath),
    listAdbDeviceDetails(),
    listRunningScrcpySessions(),
  ])
  return {
    sampledAt: Date.now(),
    scrcpyInstalled: scrcpyPath !== null,
    scrcpyPath,
    scrcpyVersion,
    adbInstalled: adbPath !== null,
    devices,
    sessions,
    logTargets: listScrcpyLogTargets(),
  }
}

export const launchScrcpySession = async (
  body: AndroidScrcpyStartBody
): Promise<AndroidScrcpyStartResponse> => {
  const scrcpyBin = findScrcpyBin()
  if (!scrcpyBin) {
    throw new PublicOperationError(500, "未找到 scrcpy 命令")
  }
  const adbBin = findAdbBin()
  if (body.serial?.includes(":") && adbBin) {
    await tryExecText(adbBin, ["connect", body.serial], { timeoutMs: 6_000 })
  }

  const args = buildScrcpyArgs(body)
  const logTarget = body.serial
    ? `${SCRCPY_LOG_PREFIX}${sanitizeLogTarget(body.serial)}`
    : `${SCRCPY_LOG_PREFIX}default`

  mkdirSync(avdLogsDir(), { recursive: true })
  const logFile = path.join(avdLogsDir(), `${logTarget}.log`)
  const fd = openSync(logFile, "a")

  const child = spawn(scrcpyBin, args, {
    detached: true,
    stdio: ["ignore", fd, fd],
    env: {
      ...process.env,
      ...(adbBin ? { ADB: adbBin } : {}),
      ANDROID_HOME: sdkRoot(),
    },
  })

  const pid = await new Promise<number>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      if (child.pid) {
        resolve(child.pid)
      } else {
        reject(new PublicOperationError(500, "scrcpy 进程未能启动"))
      }
    }, 250)
    child.once("error", (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(
        new PublicOperationError(500, `启动 scrcpy 失败：${error.message}`)
      )
    })
  })

  child.unref()
  const command = formatScrcpyCommand(args)
  return {
    message: body.serial
      ? `已启动 scrcpy 投屏（${body.serial}，PID ${pid}）`
      : `已启动 scrcpy 投屏（PID ${pid}）`,
    pid,
    serial: body.serial ?? null,
    command,
    logTarget,
  }
}

export const stopScrcpySessions = async (
  body: AndroidScrcpyStopBody
): Promise<{ message: string }> => {
  const sessions = await listRunningScrcpySessions()
  const signal = body.force ? "SIGKILL" : "SIGTERM"

  if (body.action === "stop-all") {
    if (sessions.length === 0) {
      return { message: "当前没有运行中的 scrcpy 会话" }
    }
    let stopped = 0
    for (const item of sessions) {
      try {
        process.kill(item.pid, signal)
        stopped += 1
      } catch {
        // 进程可能已退出，忽略 ESRCH。
      }
    }
    return { message: `已向 ${stopped} 个 scrcpy 会话发送 ${signal}` }
  }

  const target = sessions.find((item) => item.pid === body.pid)
  if (!target) {
    throw new PublicOperationError(
      404,
      `未找到运行中的 scrcpy 进程 PID ${body.pid}`
    )
  }
  try {
    process.kill(target.pid, signal)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `停止 scrcpy 失败：${detail}`)
  }
  return {
    message: target.serial
      ? `已停止 ${target.serial} 的 scrcpy 会话（PID ${target.pid}）`
      : `已停止 scrcpy 会话（PID ${target.pid}）`,
  }
}

export const readScrcpyLogs = (
  target: string,
  lines: number
): AndroidLogsResponse => {
  const safe = sanitizeLogTarget(target)
  const logFile = path.join(avdLogsDir(), `${safe}.log`)
  if (!existsSync(logFile)) {
    return { target: safe, text: "暂无日志文件", truncated: false }
  }
  const raw = readFileSync(logFile, "utf8")
  const slice = raw.length > 256 * 1024 ? raw.slice(-256 * 1024) : raw
  const tailed = tailLines(slice, lines)
  return {
    target: safe,
    text: tailed.text || "日志为空",
    truncated: tailed.truncated || raw.length > 256 * 1024,
  }
}
