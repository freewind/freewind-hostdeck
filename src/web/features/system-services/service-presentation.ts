import type { ServiceDomain, SystemService } from "@shared/api-contract"
import type { ServiceSortBy } from "./store"

/** 提取 plist 文件名（basename），供重复 Label 区分与精确操作。 */
export const plistFileName = (filePath: string): string => {
  const parts = filePath.split("/")
  return parts[parts.length - 1] ?? filePath
}

/** Linux systemd 单元文件（macOS 为 .plist）。 */
export const isSystemdService = (
  service: Pick<SystemService, "filePath">
): boolean => service.filePath.endsWith(".service")

/** 同域同 Label 分组键，用于检测目录内重复 Label 的 plist 冲突。 */
export const serviceLabelKey = (domain: ServiceDomain, label: string): string =>
  `${domain}:${label}`

/** 把常见反向域名 label 提取成易扫视的短名（完整 label 仍在次行保留）。 */
export const shortServiceName = (label: string): string => {
  const parts = label.split(".")
  if (parts.length <= 1) return label
  const head = (parts[0] ?? "").toLowerCase()
  if (
    ["com", "org", "net", "io", "ai", "dev", "app", "me", "cn"].includes(head)
  ) {
    if (parts.length === 2) return parts[1] ?? label
    // 例如 com.freewind.caddy -> freewind.caddy；com.carriez.RustDesk_service -> RustDesk_service
    const second = (parts[1] ?? "").toLowerCase()
    if (second === "freewind") return parts.slice(2).join(".")
    return parts.slice(2).join(".") || parts.slice(1).join(".")
  }
  return label
}

/** 识别用户自己维护的服务（例如 freewind 系列、workspace 脚本、~/bin 程序）。 */
export const isPersonalService = (service: SystemService): boolean => {
  if (service.requiresRoot) return false
  const haystack = [
    service.label,
    service.program,
    service.workingDirectory ?? "",
    ...service.args,
  ]
    .join(" ")
    .toLowerCase()
  return (
    haystack.includes("freewind") ||
    haystack.includes("/workspace/") ||
    haystack.includes("/bin/caddy") ||
    haystack.includes("/bin/frpc") ||
    haystack.includes("/.local/") ||
    haystack.includes("/paseo")
  )
}

/** 提炼直观的执行命令摘要（隐藏冗长二进制绝对路径前缀）。 */
export const commandSummary = (service: SystemService): string => {
  const tokens =
    service.args.length > 0
      ? service.args
      : service.program
        ? [service.program]
        : []
  if (tokens.length === 0) return "—"
  const first = tokens[0] ?? ""
  const base = first.split("/").pop() || first
  if (tokens.length === 1) return base
  const rest = tokens
    .slice(1)
    .map((part) => {
      // 把长绝对路径缩成最后两段，保留可读性
      if (part.startsWith("/") && part.length > 36) {
        const segs = part.split("/").filter(Boolean)
        return segs.length >= 2 ? `…/${segs.slice(-2).join("/")}` : part
      }
      return part
    })
    .join(" ")
  return `${base} ${rest}`
}

/** 完整启动命令行文本（供详情抽屉展示与一键复制）。 */
export const fullCommandLine = (service: SystemService): string => {
  const parts =
    service.args.length > 0
      ? service.args
      : service.program
        ? [service.program]
        : []
  if (parts.length === 0) return "—"
  return parts
    .map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
    .join(" ")
}

export const formatUptime = (
  startedAt: number | null,
  nowMs = Date.now()
): string | null => {
  if (startedAt === null || startedAt <= 0) return null
  const seconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000))
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}天${hours}小时`
  if (hours > 0) return `${hours}小时${minutes}分`
  if (minutes > 0) return `${minutes}分钟`
  return "<1分钟"
}

export const formatIntervalHuman = (seconds: number): string => {
  if (seconds % 3600 === 0) return `每 ${seconds / 3600} 小时`
  if (seconds % 60 === 0) return `每 ${seconds / 60} 分钟`
  return `每 ${seconds} 秒`
}

/** 把 RunAtLoad / KeepAlive / StartInterval 翻译成直白徽标，空值不输出。 */
export const policyBadges = (service: SystemService): string[] => {
  const tags: string[] = []
  if (service.runAtLoad) tags.push("开机自启")
  if (service.keepAlive) tags.push("崩溃保活")
  if (service.startInterval !== null) {
    tags.push(formatIntervalHuman(service.startInterval))
  }
  if (tags.length === 0) tags.push("手动触发")
  return tags
}

export const domainShortLabel = (domain: ServiceDomain): string => {
  switch (domain) {
    case "user":
      return "用户"
    case "global":
      return "全局"
    case "system":
      return "系统"
  }
}

export const hasAnyLogFile = (service: SystemService): boolean =>
  Boolean(service.stderrPath || service.stdoutPath)

const STATE_ORDER: Record<SystemService["state"], number> = {
  failed: 0,
  running: 1,
  stopped: 2,
  disabled: 3,
}

/**
 * 推荐排序：
 * 1. 失败/异常服务永远最先露出；
 * 2. 自建服务（我的服务）紧随其后，其中运行中优先于已停止；
 * 3. 其余用户域可操作服务；
 * 4. 系统只读服务排在最后。
 */
const smartRank = (service: SystemService): number => {
  if (service.state === "failed") return 0
  const mine = isPersonalService(service)
  if (mine && service.state === "running") return 1
  if (mine) return 2
  if (!service.requiresRoot && service.state === "running") return 3
  if (!service.requiresRoot) return 4
  if (service.state === "running") return 5
  return 6
}

const tieBreakByFilePath = (
  left: SystemService,
  right: SystemService
): number => {
  const leftCanonical = plistFileName(left.filePath) === `${left.label}.plist`
  const rightCanonical =
    plistFileName(right.filePath) === `${right.label}.plist`
  if (leftCanonical !== rightCanonical) return leftCanonical ? -1 : 1
  return left.filePath.localeCompare(right.filePath)
}

export const compareServices = (
  left: SystemService,
  right: SystemService,
  sortBy: ServiceSortBy
): number => {
  if (sortBy === "name") {
    const diff = shortServiceName(left.label).localeCompare(
      shortServiceName(right.label)
    )
    return diff !== 0 ? diff : tieBreakByFilePath(left, right)
  }
  if (sortBy === "state") {
    const diff = STATE_ORDER[left.state] - STATE_ORDER[right.state]
    if (diff !== 0) return diff
    const labelDiff = left.label.localeCompare(right.label)
    return labelDiff !== 0 ? labelDiff : tieBreakByFilePath(left, right)
  }
  const rankDiff = smartRank(left) - smartRank(right)
  if (rankDiff !== 0) return rankDiff
  const labelDiff = left.label.localeCompare(right.label)
  return labelDiff !== 0 ? labelDiff : tieBreakByFilePath(left, right)
}
