import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { resolveCliBin } from "@server/common/cli"
import { readDisabledMap, readRuntime } from "@server/common/launchd"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { readPlistJson, toPlistFields } from "@server/system-services/plist"
import {
  listPlistFiles,
  SERVICE_DIRECTORIES,
} from "@server/system-services/scanner"
import { runtimeForPlist } from "@server/system-services/service"
import type {
  SystemCrontabSchema,
  SystemLaunchdScheduleSchema,
  SystemSchedulesResponseSchema,
  SystemTimerSchema,
} from "@shared/api-contract/schemas/schedules"
import {
  computeNextCronRuns,
  describeCronZh,
  describeLaunchdCalendarInterval,
  formatIntervalZh,
  parseCronExpression,
} from "@shared/schedule"
import type { z } from "zod"

type SystemCrontab = z.infer<typeof SystemCrontabSchema>
type SystemCrontabEntry = SystemCrontab["entries"][number]
type SystemLaunchdSchedule = z.infer<typeof SystemLaunchdScheduleSchema>
type SystemTimer = z.infer<typeof SystemTimerSchema>
type SystemSchedulesResponse = z.infer<typeof SystemSchedulesResponseSchema>

const execText = (
  command: string,
  args: string[],
  timeout = 10_000
): Promise<
  | { ok: true; stdout: string }
  | { ok: false; stderr: string; stdout: string; message: string }
> =>
  new Promise((resolve) => {
    execFile(
      resolveCliBin(command),
      args,
      { maxBuffer: 4 * 1024 * 1024, timeout },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            ok: false,
            stdout: stdout ?? "",
            stderr: stderr ?? "",
            message: error.message,
          })
          return
        }
        resolve({ ok: true, stdout: stdout ?? "" })
      }
    )
  })

const ENV_LINE_RE = /^[A-Za-z_][A-Za-z0-9_]*\s*=/
const SHORTHAND_ENTRY_RE =
  /^(@(?:hourly|daily|midnight|weekly|monthly|yearly|annually|reboot))\s+(.+)$/i

const splitCronLine = (
  text: string
): { schedule: string; command: string } | null => {
  const trimmed = text.trim()
  if (!trimmed) return null
  const shorthand = SHORTHAND_ENTRY_RE.exec(trimmed)
  if (shorthand) {
    return {
      schedule: (shorthand[1] ?? "").trim(),
      command: (shorthand[2] ?? "").trim(),
    }
  }
  const match = /^(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.+)$/.exec(trimmed)
  if (!match) return null
  return {
    schedule: (match[1] ?? "").trim(),
    command: (match[2] ?? "").trim(),
  }
}

/** 解析用户 crontab 文本，识别启用条目、被注释掉的定时条目与环境变量行。 */
export const parseCrontabText = (
  raw: string,
  nowMs = Date.now()
): { entries: SystemCrontabEntry[]; envLines: string[] } => {
  const entries: SystemCrontabEntry[] = []
  const envLines: string[] = []
  const lines = raw.split(/\r?\n/)

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ""
    const trimmed = line.trim()
    if (!trimmed) continue

    const isComment = trimmed.startsWith("#")
    const candidate = isComment ? trimmed.replace(/^#+\s*/, "") : trimmed
    if (!candidate) continue

    if (!isComment && ENV_LINE_RE.test(candidate)) {
      envLines.push(candidate)
      continue
    }

    const split = splitCronLine(candidate)
    if (!split) continue

    // 注释行仅当开头真的是合法的 @shorthand 或 5 段 cron 表达式时才视为“已禁用的任务”，忽略普通说明注释。
    const isReboot = split.schedule.toLowerCase() === "@reboot"
    const parsed = isReboot ? null : parseCronExpression(split.schedule)
    if (isComment && !isReboot && !parsed?.ok) {
      continue
    }

    const valid = isReboot || Boolean(parsed?.ok)
    const description = isReboot
      ? "系统启动时执行"
      : parsed?.ok
        ? describeCronZh(split.schedule)
        : (parsed?.error ?? "表达式无效")
    const nextRuns =
      !isComment && !isReboot && parsed?.ok
        ? computeNextCronRuns(split.schedule, 3, nowMs)
        : []

    entries.push({
      lineIndex: i,
      raw: line,
      enabled: !isComment,
      schedule: split.schedule,
      command: split.command,
      description,
      valid,
      nextRuns,
    })
  }

  return { entries, envLines }
}

const isNoCrontabMessage = (text: string): boolean =>
  /no crontab for/i.test(text)

export const readSystemCrontab = async (
  nowMs = Date.now()
): Promise<SystemCrontab> => {
  const result = await execText("/usr/bin/crontab", ["-l"])
  if (!result.ok) {
    const combined = `${result.stderr}\n${result.stdout}\n${result.message}`
    if (isNoCrontabMessage(combined)) {
      return {
        supported: true,
        raw: "",
        entries: [],
        envLines: [],
        error: null,
      }
    }
    return {
      supported: !/ENOENT|not found/i.test(combined),
      raw: "",
      entries: [],
      envLines: [],
      error: result.stderr.trim() || result.message,
    }
  }
  const parsed = parseCrontabText(result.stdout, nowMs)
  return {
    supported: true,
    raw: result.stdout,
    entries: parsed.entries,
    envLines: parsed.envLines,
    error: null,
  }
}

/** 写入用户 crontab：空内容时移除 crontab；非空时通过临时文件交给 crontab 命令原子校验安装。 */
export const writeSystemCrontab = async (
  raw: string
): Promise<SystemCrontab> => {
  const normalized = raw.replace(/\r\n/g, "\n")
  if (normalized.trim().length === 0) {
    const removeResult = await execText("/usr/bin/crontab", ["-r"])
    if (!removeResult.ok) {
      const combined = `${removeResult.stderr}\n${removeResult.stdout}`
      if (!isNoCrontabMessage(combined)) {
        throw new PublicOperationError(
          400,
          `清空 crontab 失败：${removeResult.stderr.trim() || removeResult.message}`
        )
      }
    }
    return {
      supported: true,
      raw: "",
      entries: [],
      envLines: [],
      error: null,
    }
  }

  const finalContent = normalized.endsWith("\n")
    ? normalized
    : `${normalized}\n`
  const dir = await mkdtemp(path.join(tmpdir(), "hostdeck-crontab-"))
  const tmpFile = path.join(dir, "crontab.txt")
  try {
    await writeFile(tmpFile, finalContent, "utf8")
    const install = await execText("/usr/bin/crontab", [tmpFile])
    if (!install.ok) {
      throw new PublicOperationError(
        400,
        `保存 crontab 失败：${install.stderr.trim() || install.message}`
      )
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  return readSystemCrontab()
}

const stateOfLaunchd = (input: {
  loaded: boolean
  running: boolean
  disabled: boolean
  lastExitCode: number | null
}): SystemLaunchdSchedule["state"] => {
  if (input.disabled) return "disabled"
  if (input.running) return "running"
  if (input.loaded && input.lastExitCode !== null && input.lastExitCode !== 0) {
    return "failed"
  }
  return "stopped"
}

const buildLaunchdScheduleLabel = (
  startInterval: number | null,
  calendarInterval: unknown
): string => {
  const parts: string[] = []
  if (startInterval !== null && startInterval > 0) {
    parts.push(formatIntervalZh(startInterval))
  }
  if (calendarInterval !== undefined && calendarInterval !== null) {
    parts.push(describeLaunchdCalendarInterval(calendarInterval))
  }
  return parts.join("；") || "定时触发"
}

/** 扫描 macOS launchd 目录中带 StartInterval 或 StartCalendarInterval 的定时项。 */
export const listLaunchdSchedules = async (): Promise<
  SystemLaunchdSchedule[]
> => {
  if (process.platform !== "darwin") return []
  const items: SystemLaunchdSchedule[] = []

  for (const entry of SERVICE_DIRECTORIES) {
    const files = await listPlistFiles(entry.directory)
    if (files.length === 0) continue
    const disabledMap = await readDisabledMap(entry.domain)

    for (const name of files) {
      const filePath = path.join(entry.directory, name)
      try {
        const json = await readPlistJson(filePath)
        const hasInterval =
          typeof json.StartInterval === "number" && json.StartInterval > 0
        const hasCalendar = json.StartCalendarInterval !== undefined
        if (!hasInterval && !hasCalendar) continue

        const fields = toPlistFields(json)
        const label = fields.label ?? name.replace(/\.plist$/, "")
        const rawRuntime = await readRuntime(entry.domain, label)
        const runtime = runtimeForPlist(rawRuntime, filePath)
        const disabled = disabledMap.get(label) ?? false
        items.push({
          label,
          domain: entry.domain,
          filePath,
          requiresRoot: entry.requiresRoot,
          loaded: runtime.loaded,
          disabled,
          state: stateOfLaunchd({
            loaded: runtime.loaded,
            running: runtime.running,
            disabled,
            lastExitCode: runtime.lastExitCode,
          }),
          pid: runtime.pid,
          lastExitCode: runtime.lastExitCode,
          program: fields.program,
          args: fields.args,
          startInterval: fields.startInterval,
          hasCalendarInterval: hasCalendar,
          scheduleLabel: buildLaunchdScheduleLabel(
            fields.startInterval,
            json.StartCalendarInterval
          ),
          hasLogs: Boolean(fields.stdoutPath || fields.stderrPath),
        })
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        logduck.warn(`解析定时任务 plist 失败（${filePath}）：${detail}`, {
          tag: "schedules",
        })
      }
    }
  }

  items.sort((a, b) => a.label.localeCompare(b.label))
  return items
}

const parseSystemdTimestamp = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // systemd JSON 时间戳单位通常是微秒
    return Math.round(value > 1e14 ? value / 1000 : value)
  }
  return null
}

/** Linux 下读取 systemd timers（只读）。 */
export const listSystemdTimers = async (): Promise<{
  timers: SystemTimer[]
  error: string | null
}> => {
  if (process.platform !== "linux") {
    return { timers: [], error: null }
  }
  const result = await execText("systemctl", [
    "list-timers",
    "--all",
    "--output=json",
    "--no-pager",
  ])
  if (!result.ok) {
    return { timers: [], error: result.stderr.trim() || result.message }
  }
  try {
    const parsed = JSON.parse(result.stdout) as unknown
    if (!Array.isArray(parsed)) {
      return { timers: [], error: "systemctl list-timers 输出格式异常" }
    }
    const timers: SystemTimer[] = parsed
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null
      )
      .map((item) => {
        const nextMs = parseSystemdTimestamp(item.next)
        const lastMs = parseSystemdTimestamp(item.last)
        return {
          unit: typeof item.unit === "string" ? item.unit : "",
          activates: typeof item.activates === "string" ? item.activates : "",
          nextRunAt: nextMs,
          lastRunAt: lastMs,
          rawNext: nextMs ? new Date(nextMs).toLocaleString("zh-CN") : "—",
          rawLast: lastMs ? new Date(lastMs).toLocaleString("zh-CN") : "—",
        }
      })
      .filter((item) => item.unit.length > 0)
    return { timers, error: null }
  } catch (error) {
    return {
      timers: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export const listSystemSchedules =
  async (): Promise<SystemSchedulesResponse> => {
    const now = Date.now()
    const [crontab, launchd, systemd] = await Promise.all([
      readSystemCrontab(now),
      listLaunchdSchedules(),
      listSystemdTimers(),
    ])
    return {
      platform: process.platform,
      crontab,
      launchd,
      systemdTimers: systemd.timers,
      systemdError: systemd.error,
      now,
    }
  }
