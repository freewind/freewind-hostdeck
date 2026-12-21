/**
 * 定时任务表达式解析、校验、中文可读描述与未来执行时间计算（纯函数，前后端共用）。
 *
 * 支持标准 5 段 Cron：分(0-59) 时(0-23) 日(1-31) 月(1-12) 星期(0-7，0 与 7 均代表周日)。
 * 语法支持：*、*\/n、a-b、a-b\/n、a,b,c 及月份/星期英文缩写（JAN-DEC / SUN-SAT）。
 */

export type ScheduleTriggerInput =
  | {
      triggerType: "cron"
      cronExpr: string
    }
  | {
      triggerType: "interval"
      intervalSeconds: number
    }

type ParsedField = {
  values: Set<number>
  sorted: number[]
  wildcard: boolean
}

export type ParsedCron = {
  minute: ParsedField
  hour: ParsedField
  dayOfMonth: ParsedField
  month: ParsedField
  dayOfWeek: ParsedField
  raw: string
  parts: [string, string, string, string, string]
}

const MONTH_ALIASES: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
}

const DOW_ALIASES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
}

const DOW_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

const pad2 = (value: number): string => String(value).padStart(2, "0")

const parseAtom = (
  raw: string,
  min: number,
  max: number,
  aliases?: Record<string, number>
): number | null => {
  const token = raw.trim().toUpperCase()
  if (!token) return null
  if (aliases && token in aliases) {
    return aliases[token]
  }
  if (!/^\d+$/.test(token)) return null
  const num = Number(token)
  if (!Number.isInteger(num) || num < min || num > max) return null
  return num
}

const parseCronField = (
  expr: string,
  options: {
    label: string
    min: number
    max: number
    aliases?: Record<string, number>
    normalize?: (value: number) => number
  }
): { ok: true; field: ParsedField } | { ok: false; error: string } => {
  const trimmed = expr.trim()
  if (!trimmed) {
    return { ok: false, error: `${options.label}字段不能为空` }
  }
  const values = new Set<number>()
  const add = (value: number) => {
    values.add(options.normalize ? options.normalize(value) : value)
  }
  const segments = trimmed.split(",")
  for (const seg of segments) {
    const part = seg.trim()
    if (!part) {
      return { ok: false, error: `${options.label}字段包含空项：${expr}` }
    }
    const stepSplit = part.split("/")
    if (stepSplit.length > 2) {
      return { ok: false, error: `${options.label}字段步长语法非法：${part}` }
    }
    const rangeExpr = stepSplit[0] ?? ""
    const stepRaw = stepSplit[1]
    let step = 1
    if (stepRaw !== undefined) {
      if (!/^\d+$/.test(stepRaw)) {
        return {
          ok: false,
          error: `${options.label}字段步长必须为正整数：${stepRaw}`,
        }
      }
      step = Number(stepRaw)
      if (!Number.isInteger(step) || step <= 0) {
        return {
          ok: false,
          error: `${options.label}字段步长必须大于 0：${stepRaw}`,
        }
      }
    }

    if (rangeExpr === "*") {
      for (let v = options.min; v <= options.max; v += step) {
        add(v)
      }
      continue
    }

    const rangeParts = rangeExpr.split("-")
    if (rangeParts.length === 1) {
      const single = parseAtom(
        rangeExpr,
        options.min,
        options.max,
        options.aliases
      )
      if (single === null) {
        return {
          ok: false,
          error: `${options.label}字段值无效：${rangeExpr}（允许 ${options.min}-${options.max}）`,
        }
      }
      if (stepRaw !== undefined) {
        for (let v = single; v <= options.max; v += step) {
          add(v)
        }
      } else {
        add(single)
      }
      continue
    }

    if (rangeParts.length === 2) {
      const start = parseAtom(
        rangeParts[0] ?? "",
        options.min,
        options.max,
        options.aliases
      )
      const end = parseAtom(
        rangeParts[1] ?? "",
        options.min,
        options.max,
        options.aliases
      )
      if (start === null || end === null || start > end) {
        return {
          ok: false,
          error: `${options.label}字段范围无效：${rangeExpr}（允许 ${options.min}-${options.max}）`,
        }
      }
      for (let v = start; v <= end; v += step) {
        add(v)
      }
      continue
    }

    return { ok: false, error: `${options.label}字段语法非法：${part}` }
  }

  if (values.size === 0) {
    return { ok: false, error: `${options.label}字段未匹配任何取值：${expr}` }
  }
  const sorted = [...values].sort((a, b) => a - b)
  return {
    ok: true,
    field: {
      values,
      sorted,
      wildcard: trimmed === "*",
    },
  }
}

const CRON_SHORTHANDS: Record<string, string> = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
}

export const normalizeCronExpr = (expr: string): string => {
  const trimmed = expr.trim()
  const lower = trimmed.toLowerCase()
  return CRON_SHORTHANDS[lower] ?? trimmed.replace(/\s+/g, " ")
}

export const parseCronExpression = (
  expr: string
): { ok: true; cron: ParsedCron } | { ok: false; error: string } => {
  const normalized = normalizeCronExpr(expr)
  const parts = normalized.split(" ")
  if (parts.length !== 5) {
    return {
      ok: false,
      error: "Cron 表达式必须包含 5 个字段（分 时 日 月 星期）",
    }
  }
  const [mRaw, hRaw, domRaw, monRaw, dowRaw] = parts as [
    string,
    string,
    string,
    string,
    string,
  ]
  const minute = parseCronField(mRaw, { label: "分钟", min: 0, max: 59 })
  if (!minute.ok) return minute
  const hour = parseCronField(hRaw, { label: "小时", min: 0, max: 23 })
  if (!hour.ok) return hour
  const dayOfMonth = parseCronField(domRaw, { label: "日期", min: 1, max: 31 })
  if (!dayOfMonth.ok) return dayOfMonth
  const month = parseCronField(monRaw, {
    label: "月份",
    min: 1,
    max: 12,
    aliases: MONTH_ALIASES,
  })
  if (!month.ok) return month
  const dayOfWeek = parseCronField(dowRaw, {
    label: "星期",
    min: 0,
    max: 7,
    aliases: DOW_ALIASES,
    normalize: (value) => (value === 7 ? 0 : value),
  })
  if (!dayOfWeek.ok) return dayOfWeek

  return {
    ok: true,
    cron: {
      minute: minute.field,
      hour: hour.field,
      dayOfMonth: dayOfMonth.field,
      month: month.field,
      dayOfWeek: dayOfWeek.field,
      raw: normalized,
      parts: [mRaw, hRaw, domRaw, monRaw, dowRaw],
    },
  }
}

const matchesDay = (cron: ParsedCron, date: Date): boolean => {
  const domMatch = cron.dayOfMonth.values.has(date.getDate())
  const dowMatch = cron.dayOfWeek.values.has(date.getDay())
  if (!cron.dayOfMonth.wildcard && !cron.dayOfWeek.wildcard) {
    // 标准 cron 语义：日与星期同时受限时取并集（满足其一即触发）。
    return domMatch || dowMatch
  }
  return domMatch && dowMatch
}

/** 计算给定 Cron 在 fromMs 之后的未来 count 个触发时间（毫秒时间戳，本地时区）。 */
export const computeNextCronRuns = (
  expr: string,
  count: number,
  fromMs: number = Date.now()
): number[] => {
  if (count <= 0) return []
  const parsed = parseCronExpression(expr)
  if (!parsed.ok) return []
  const { cron } = parsed
  const results: number[] = []
  const startDate = new Date(fromMs)
  const cursor = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
    startDate.getHours(),
    startDate.getMinutes() + 1,
    0,
    0
  )
  const maxYear = startDate.getFullYear() + 5
  let guard = 0
  while (results.length < count && cursor.getFullYear() <= maxYear) {
    guard += 1
    if (guard > 100_000) break

    const month = cursor.getMonth() + 1
    if (!cron.month.values.has(month)) {
      cursor.setMonth(cursor.getMonth() + 1, 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }

    if (!matchesDay(cron, cursor)) {
      cursor.setDate(cursor.getDate() + 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }

    if (!cron.hour.values.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0)
      continue
    }

    if (!cron.minute.values.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
      continue
    }

    results.push(cursor.getTime())
    cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
  }
  return results
}

/** 计算固定间隔任务的未来 count 个触发时间。 */
export const computeNextIntervalRuns = (
  intervalSeconds: number,
  count: number,
  fromMs: number = Date.now()
): number[] => {
  if (!Number.isFinite(intervalSeconds) || intervalSeconds < 10 || count <= 0) {
    return []
  }
  const stepMs = Math.round(intervalSeconds) * 1000
  const results: number[] = []
  for (let i = 1; i <= count; i += 1) {
    results.push(fromMs + stepMs * i)
  }
  return results
}

export const computeNextRuns = (
  trigger: ScheduleTriggerInput,
  count: number,
  fromMs: number = Date.now()
): number[] =>
  trigger.triggerType === "cron"
    ? computeNextCronRuns(trigger.cronExpr, count, fromMs)
    : computeNextIntervalRuns(trigger.intervalSeconds, count, fromMs)

export const formatIntervalZh = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return `${seconds} 秒`
  const rounded = Math.round(seconds)
  if (rounded % 86400 === 0) return `每 ${rounded / 86400} 天`
  if (rounded % 3600 === 0) return `每 ${rounded / 3600} 小时`
  if (rounded % 60 === 0) return `每 ${rounded / 60} 分钟`
  if (rounded >= 3600) {
    const h = Math.floor(rounded / 3600)
    const m = Math.floor((rounded % 3600) / 60)
    return m > 0 ? `每 ${h} 小时 ${m} 分钟` : `每 ${h} 小时`
  }
  if (rounded >= 60) {
    const m = Math.floor(rounded / 60)
    const s = rounded % 60
    return s > 0 ? `每 ${m} 分钟 ${s} 秒` : `每 ${m} 分钟`
  }
  return `每 ${rounded} 秒`
}

const formatDowList = (values: number[]): string => {
  const unique = [...new Set(values)].sort((a, b) => a - b)
  if (
    unique.length === 5 &&
    unique[0] === 1 &&
    unique[1] === 2 &&
    unique[2] === 3 &&
    unique[3] === 4 &&
    unique[4] === 5
  ) {
    return "工作日"
  }
  if (unique.length === 2 && unique[0] === 0 && unique[1] === 6) {
    return "周末"
  }
  return unique.map((v) => DOW_LABELS[v] ?? `周${v}`).join("、")
}

/** 把 5 段 Cron 转成简洁的中文说明。 */
export const describeCronZh = (expr: string): string => {
  const parsed = parseCronExpression(expr)
  if (!parsed.ok) return parsed.error
  const { cron } = parsed
  const [mRaw, hRaw, domRaw, monRaw, dowRaw] = cron.parts

  if (
    mRaw === "*" &&
    hRaw === "*" &&
    domRaw === "*" &&
    monRaw === "*" &&
    dowRaw === "*"
  ) {
    return "每分钟"
  }
  const minStep = /^\*\/(\d+)$/.exec(mRaw)
  if (
    minStep &&
    hRaw === "*" &&
    domRaw === "*" &&
    monRaw === "*" &&
    dowRaw === "*"
  ) {
    return `每 ${minStep[1]} 分钟`
  }
  const hourStep = /^\*\/(\d+)$/.exec(hRaw)
  if (
    /^\d+$/.test(mRaw) &&
    hourStep &&
    domRaw === "*" &&
    monRaw === "*" &&
    dowRaw === "*"
  ) {
    return `每 ${hourStep[1]} 小时（第 ${mRaw} 分）`
  }
  if (
    /^\d+$/.test(mRaw) &&
    hRaw === "*" &&
    domRaw === "*" &&
    monRaw === "*" &&
    dowRaw === "*"
  ) {
    return `每小时第 ${mRaw} 分`
  }

  const singleTime =
    cron.hour.sorted.length === 1 && cron.minute.sorted.length === 1
      ? `${pad2(cron.hour.sorted[0] ?? 0)}:${pad2(cron.minute.sorted[0] ?? 0)}`
      : null

  if (singleTime && monRaw === "*" && domRaw === "*" && dowRaw === "*") {
    return `每天 ${singleTime}`
  }
  if (
    singleTime &&
    monRaw === "*" &&
    domRaw === "*" &&
    !cron.dayOfWeek.wildcard
  ) {
    const dowText = formatDowList(cron.dayOfWeek.sorted)
    const prefix =
      dowText === "工作日" || dowText === "周末"
        ? dowText
        : `每${dowText.replace(/^每/, "")}`
    return `${prefix} ${singleTime}`
  }
  if (
    singleTime &&
    monRaw === "*" &&
    !cron.dayOfMonth.wildcard &&
    dowRaw === "*"
  ) {
    return `每月 ${cron.dayOfMonth.sorted.join("、")} 日 ${singleTime}`
  }
  if (
    singleTime &&
    !cron.month.wildcard &&
    !cron.dayOfMonth.wildcard &&
    dowRaw === "*"
  ) {
    return `每年 ${cron.month.sorted.join("、")} 月 ${cron.dayOfMonth.sorted.join("、")} 日 ${singleTime}`
  }

  const parts: string[] = []
  if (!cron.month.wildcard) parts.push(`${cron.month.sorted.join("、")} 月`)
  if (!cron.dayOfMonth.wildcard)
    parts.push(`${cron.dayOfMonth.sorted.join("、")} 日`)
  if (!cron.dayOfWeek.wildcard) parts.push(formatDowList(cron.dayOfWeek.sorted))
  if (singleTime) {
    parts.push(singleTime)
  } else {
    parts.push(hRaw === "*" ? "每小时" : `${hRaw} 时`)
    parts.push(mRaw === "*" ? "每分钟" : `${mRaw} 分`)
  }
  return parts.join(" ")
}

export const describeScheduleZh = (trigger: ScheduleTriggerInput): string =>
  trigger.triggerType === "cron"
    ? describeCronZh(trigger.cronExpr)
    : `${formatIntervalZh(trigger.intervalSeconds)}（固定间隔）`

export type CronPreset = {
  id: string
  label: string
  cronExpr: string
}

export const CRON_PRESETS: readonly CronPreset[] = [
  { id: "every-5m", label: "每 5 分钟", cronExpr: "*/5 * * * *" },
  { id: "every-30m", label: "每 30 分钟", cronExpr: "*/30 * * * *" },
  { id: "hourly", label: "每小时整点", cronExpr: "0 * * * *" },
  { id: "daily-3am", label: "每天 03:00", cronExpr: "0 3 * * *" },
  { id: "daily-9am", label: "每天 09:00", cronExpr: "0 9 * * *" },
  { id: "weekdays-9am", label: "工作日 09:00", cronExpr: "0 9 * * 1-5" },
  { id: "weekly-mon", label: "每周一 09:00", cronExpr: "0 9 * * 1" },
  { id: "monthly-1st", label: "每月 1 日 04:00", cronExpr: "0 4 1 * *" },
]

export type IntervalPreset = {
  id: string
  label: string
  intervalSeconds: number
}

export const INTERVAL_PRESETS: readonly IntervalPreset[] = [
  { id: "1m", label: "1 分钟", intervalSeconds: 60 },
  { id: "5m", label: "5 分钟", intervalSeconds: 300 },
  { id: "15m", label: "15 分钟", intervalSeconds: 900 },
  { id: "30m", label: "30 分钟", intervalSeconds: 1800 },
  { id: "1h", label: "1 小时", intervalSeconds: 3600 },
  { id: "6h", label: "6 小时", intervalSeconds: 21600 },
  { id: "1d", label: "1 天", intervalSeconds: 86400 },
]

/** 校验并把 launchd 的 StartCalendarInterval 描述成中文。 */
export const describeLaunchdCalendarInterval = (value: unknown): string => {
  const describeSingle = (item: Record<string, unknown>): string => {
    const month = typeof item.Month === "number" ? item.Month : null
    const day = typeof item.Day === "number" ? item.Day : null
    const weekday = typeof item.Weekday === "number" ? item.Weekday : null
    const hour = typeof item.Hour === "number" ? item.Hour : null
    const minute = typeof item.Minute === "number" ? item.Minute : null

    const parts: string[] = []
    if (month !== null) parts.push(`${month} 月`)
    if (day !== null) parts.push(`${day} 日`)
    if (weekday !== null)
      parts.push(`每${DOW_LABELS[weekday % 7] ?? `周${weekday}`}`)
    if (month === null && day === null && weekday === null && hour !== null) {
      parts.push("每天")
    }
    if (hour !== null && minute !== null) {
      parts.push(`${pad2(hour)}:${pad2(minute)}`)
    } else if (hour !== null) {
      parts.push(`${pad2(hour)}:00`)
    } else if (minute !== null) {
      parts.push(`每小时第 ${minute} 分`)
    }
    return parts.length > 0 ? parts.join(" ") : "按日历周期触发"
  }

  if (Array.isArray(value)) {
    const items = value.filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === "object" && entry !== null && !Array.isArray(entry)
    )
    if (items.length === 0) return "按日历周期触发"
    if (items.length <= 2) return items.map(describeSingle).join("；")
    return `${describeSingle(items[0] ?? {})} 等 ${items.length} 个时段`
  }
  if (typeof value === "object" && value !== null) {
    return describeSingle(value as Record<string, unknown>)
  }
  return "按日历周期触发"
}

/** 格式化下次执行时间为简洁相对说明。 */
export const formatRelativeUntil = (
  targetMs: number,
  nowMs: number = Date.now()
): string => {
  const diffSec = Math.round((targetMs - nowMs) / 1000)
  if (diffSec <= 0) return "即将执行"
  if (diffSec < 60) return `${diffSec} 秒后`
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return `${diffMin} 分钟后`
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return `${diffHour} 小时后`
  const diffDay = Math.round(diffHour / 24)
  return `${diffDay} 天后`
}
