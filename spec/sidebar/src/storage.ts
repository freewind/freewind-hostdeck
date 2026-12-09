/**
 * Sidebar 持久化布局宽度、分组配置与搜索过滤纯规则（SSOT）。
 */

export const SIDEBAR_LIMITS = {
  defaultWidthPx: 256,
  minWidthPx: 200,
  maxWidthPx: 400,
  storageWidthKey: "computer-manager.sidebar-width",
  storageGroupsKey: "computer-manager.sidebar-groups",
} as const

export type SidebarGroupId = "pinned" | "media" | "ai" | "network" | "system"

export type SidebarNavItemSpec = {
  readonly key: string
  readonly label: string
  readonly group: SidebarGroupId
  readonly keywords: readonly string[]
}

export type SidebarGroupSpec = {
  readonly id: SidebarGroupId
  readonly label: string
  readonly collapsible: boolean
  readonly defaultOpen: boolean
}

export const SIDEBAR_GROUPS: readonly SidebarGroupSpec[] = [
  { id: "pinned", label: "常用", collapsible: false, defaultOpen: true },
  { id: "media", label: "媒体库", collapsible: true, defaultOpen: true },
  { id: "ai", label: "AI 与模型", collapsible: true, defaultOpen: true },
  { id: "network", label: "网络与服务", collapsible: true, defaultOpen: false },
  { id: "system", label: "系统与运维", collapsible: true, defaultOpen: false },
] as const

export const SIDEBAR_ITEMS: readonly SidebarNavItemSpec[] = [
  {
    key: "overview",
    label: "概览",
    group: "pinned",
    keywords: ["dashboard", "gailan", "gl"],
  },
  {
    key: "files",
    label: "文件管理",
    group: "pinned",
    keywords: ["finder", "files", "wj"],
  },
  {
    key: "processes",
    label: "进程管理",
    group: "pinned",
    keywords: ["process", "pid", "jc"],
  },
  {
    key: "traffic",
    label: "流量监控",
    group: "pinned",
    keywords: ["traffic", "net", "ll"],
  },
  {
    key: "ports",
    label: "端口管理",
    group: "pinned",
    keywords: ["ports", "lsof", "dk"],
  },

  {
    key: "photos",
    label: "图片相册",
    group: "media",
    keywords: ["photo", "image", "gallery", "xc", "tp"],
  },
  {
    key: "videos",
    label: "视频库",
    group: "media",
    keywords: ["video", "movie", "sp"],
  },
  {
    key: "music",
    label: "音乐播放器",
    group: "media",
    keywords: ["music", "audio", "song", "yy"],
  },

  {
    key: "pi",
    label: "Pi Agent",
    group: "ai",
    keywords: ["pi", "model", "provider"],
  },
  {
    key: "ai-topics",
    label: "AI 话题",
    group: "ai",
    keywords: ["topic", "chat", "ht"],
  },
  {
    key: "ai-call",
    label: "AI 通话",
    group: "ai",
    keywords: ["call", "voice", "th"],
  },
  {
    key: "mcp-servers",
    label: "MCP Servers",
    group: "ai",
    keywords: ["mcp", "tool"],
  },

  {
    key: "frp",
    label: "FRP 内网穿透",
    group: "network",
    keywords: ["frp", "frpc", "tunnel"],
  },
  {
    key: "caddy",
    label: "Caddy 网关",
    group: "network",
    keywords: ["caddy", "proxy", "gateway"],
  },
  {
    key: "flclash",
    label: "FlClash",
    group: "network",
    keywords: ["clash", "proxy", "vpn"],
  },
  {
    key: "system-services",
    label: "系统服务",
    group: "network",
    keywords: ["launchd", "service", "fw"],
  },

  {
    key: "disk-growth",
    label: "磁盘增长",
    group: "system",
    keywords: ["disk", "storage", "cp"],
  },
  {
    key: "docker",
    label: "Docker",
    group: "system",
    keywords: ["docker", "colima", "container"],
  },
  {
    key: "database",
    label: "数据库",
    group: "system",
    keywords: ["sqlite", "database", "db", "sjk"],
  },
  {
    key: "hardware",
    label: "硬件",
    group: "system",
    keywords: ["hardware", "cpu", "yj"],
  },
  {
    key: "permissions",
    label: "权限矩阵",
    group: "system",
    keywords: ["permission", "tcc", "qx"],
  },
  {
    key: "hosts",
    label: "主机设置",
    group: "system",
    keywords: ["host", "lan", "scan", "server", "zj"],
  },
] as const

export const clampSidebarWidth = (widthPx: number): number => {
  if (!Number.isFinite(widthPx)) return SIDEBAR_LIMITS.defaultWidthPx
  return Math.round(
    Math.min(
      SIDEBAR_LIMITS.maxWidthPx,
      Math.max(SIDEBAR_LIMITS.minWidthPx, widthPx)
    )
  )
}

export const filterSidebarItems = (
  items: readonly SidebarNavItemSpec[],
  query: string
): readonly SidebarNavItemSpec[] => {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return items
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(trimmed) ||
      item.key.toLowerCase().includes(trimmed) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(trimmed))
  )
}
