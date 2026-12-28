/** 功能菜单的唯一清单；前端侧栏、路由校验与服务端能力声明共用同一来源。 */
export const FEATURE_KEYS = [
  "overview",
  "files",
  "fs-index",
  "processes",
  "traffic",
  "media",
  "downloads",
  "pi",
  "pi-daemon",
  "gemini",
  "google",
  "ai-topics",
  "ai-call",
  "mcp-servers",
  "mcp-bridge",
  "frp",
  "caddy",
  "flclash",
  "proxy-exits",
  "system-services",
  "schedules",
  "docker",
  "android",
  "database",
  "hardware",
  "hackintosh",
  "cleanup",
  "network",
  "apps",
  "store",
  "software-repo",
  "firewall",
  "wireguard",
  "xray",
  "hysteria2",
  "ssh-security",
  "permissions",
  "certificates",
  "password-vault",
  "accounts",
  "tools",
  "hosts",
  "self-inspect",
] as const

export type FeatureKey = (typeof FEATURE_KEYS)[number]

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  overview: "概览",
  files: "文件管理",
  "fs-index": "文件索引",
  processes: "进程管理",
  traffic: "流量监控",
  media: "媒体库",
  downloads: "资源下载",
  pi: "Pi Agent",
  "pi-daemon": "Pi Daemon",
  gemini: "Gemini",
  google: "Google 管理",
  "ai-topics": "AI 话题",
  "ai-call": "AI 通话",
  "mcp-servers": "MCP Servers",
  "mcp-bridge": "MCP Bridge",
  frp: "FRP 内网穿透",
  caddy: "Caddy 网关",
  flclash: "Mihomo/FLClash",
  "proxy-exits": "代理出口",
  "system-services": "系统服务",
  schedules: "定时任务",
  docker: "Docker",
  android: "Android 设备",
  database: "数据库",
  hardware: "硬件",
  hackintosh: "黑苹果体检",
  cleanup: "空间清理",
  network: "网络管理",
  apps: "应用管理",
  store: "应用商店",
  "software-repo": "软件仓库",
  firewall: "防火墙",
  wireguard: "WireGuard 组网",
  xray: "Xray 节点",
  hysteria2: "Hysteria2 节点",
  "ssh-security": "SSH 安全",
  permissions: "权限矩阵",
  certificates: "本机证书",
  "password-vault": "密码库密文",
  accounts: "账号管理",
  tools: "常用工具",
  hosts: "主机设置",
  "self-inspect": "项目分析",
}

/** 核心入口不允许在能力配置中被禁用，避免切主机后找不到回退页或设置入口。 */
export const ALWAYS_ENABLED_FEATURES: readonly FeatureKey[] = [
  "overview",
  "hosts",
]

/** 全局菜单布局（仅存常用与不常用两组；不可用由各主机当前探测状态实时归入）。 */
export type FeatureMenuLayout = {
  pinned: FeatureKey[]
  other: FeatureKey[]
  updatedAt: number
}

export const DEFAULT_MENU_LAYOUT_PINNED: readonly FeatureKey[] = [
  "overview",
  "fs-index",
  "files",
  "processes",
  "traffic",
  "media",
  "downloads",
]

export const DEFAULT_MENU_LAYOUT_OTHER: readonly FeatureKey[] =
  FEATURE_KEYS.filter((key) => !DEFAULT_MENU_LAYOUT_PINNED.includes(key))

const KNOWN_FEATURE_KEYS = new Set<string>(FEATURE_KEYS)

/** 归一化菜单布局：去重、剔除未知键、把新增但未归类的功能自动补进不常用末尾。 */
export const normalizeMenuLayout = (input?: {
  pinned?: readonly string[]
  other?: readonly string[]
  updatedAt?: number
}): FeatureMenuLayout => {
  const seen = new Set<FeatureKey>()
  const pinned: FeatureKey[] = []
  const other: FeatureKey[] = []

  for (const raw of input?.pinned ?? DEFAULT_MENU_LAYOUT_PINNED) {
    if (!KNOWN_FEATURE_KEYS.has(raw)) continue
    const key = raw as FeatureKey
    if (seen.has(key)) continue
    seen.add(key)
    pinned.push(key)
  }

  for (const raw of input?.other ?? DEFAULT_MENU_LAYOUT_OTHER) {
    if (!KNOWN_FEATURE_KEYS.has(raw)) continue
    const key = raw as FeatureKey
    if (seen.has(key)) continue
    seen.add(key)
    other.push(key)
  }

  for (const key of FEATURE_KEYS) {
    if (!seen.has(key)) {
      seen.add(key)
      other.push(key)
    }
  }

  return {
    pinned,
    other,
    updatedAt:
      typeof input?.updatedAt === "number" && Number.isFinite(input.updatedAt)
        ? Math.floor(input.updatedAt)
        : 0,
  }
}
