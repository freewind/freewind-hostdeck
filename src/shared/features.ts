/** 功能菜单的唯一清单；前端侧栏、路由校验与服务端能力声明共用同一来源。 */
export const FEATURE_KEYS = [
  "overview",
  "files",
  "fs-index",
  "processes",
  "traffic",
  "media",
  "soda-export",
  "douyin-export",
  "chat-export",
  "napcat",
  "linux-qq",
  "android-qq",
  "downloads",
  "ego-lite",
  "pi",
  "pi-daemon",
  "gemini",
  "google",
  "ai-topics",
  "ai-call",
  "ai-group",
  "ai-personas",
  "mcp-servers",
  "mcp-bridge",
  "frp",
  "caddy",
  "flclash",
  "urlcap",
  "system-services",
  "schedules",
  "docker",
  "android",
  "ios",
  "database",
  "hardware",
  "hackintosh",
  "cleanup",
  "network",
  "modem",
  "route-trace",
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
  "soda-export": "汽水音乐导出",
  "douyin-export": "抖音收藏导出",
  "chat-export": "Chat 导出",
  napcat: "QQ 机器人",
  "linux-qq": "Linux QQ",
  "android-qq": "手机 QQ",
  downloads: "资源下载",
  "ego-lite": "Ego Lite",
  pi: "Pi Agent",
  "pi-daemon": "Pi Daemon",
  gemini: "Gemini",
  google: "Google 管理",
  "ai-topics": "AI 话题",
  "ai-call": "AI 通话",
  "ai-group": "AI 群聊",
  "ai-personas": "AI 角色定义",
  "mcp-servers": "MCP Servers",
  "mcp-bridge": "MCP Bridge",
  frp: "FRP 内网穿透",
  caddy: "Caddy 网关",
  flclash: "Mihomo/FLClash",
  urlcap: "URL 捕获",
  "system-services": "系统服务",
  schedules: "定时任务",
  docker: "虚拟机",
  android: "Android 设备",
  ios: "iOS 设备",
  database: "数据库",
  hardware: "硬件",
  hackintosh: "黑苹果体检",
  cleanup: "空间清理",
  network: "网络管理",
  modem: "光猫管理",
  "route-trace": "线路诊断",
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

/** 平台类型：主机（macOS/Linux）与 Android 设备。菜单顺序全局同步，显示时按平台过滤。 */
export type FeaturePlatform = "host" | "android"

/** 仅在主机（macOS/Linux）和 Android 两类平台上都支持的公共功能集合。 */
const ANDROID_SUPPORTED_FEATURES: ReadonlySet<FeatureKey> = new Set<FeatureKey>(
  [
    "overview",
    "files",
    "fs-index",
    "processes",
    "android",
    "hardware",
    "network",
    "apps",
    "store",
    "firewall",
    "hosts",
  ]
)

/** 返回某个功能适用的平台类型列表。 */
export const getFeaturePlatforms = (
  key: FeatureKey
): readonly FeaturePlatform[] =>
  ANDROID_SUPPORTED_FEATURES.has(key) ? ["host", "android"] : ["host"]

/** 把服务端上报的 platform 字符串归一化为菜单使用的平台类型。 */
export const resolveFeaturePlatform = (
  rawPlatform?: string | null
): FeaturePlatform => {
  if (rawPlatform?.toLowerCase().includes("android")) {
    return "android"
  }
  return "host"
}

/** 判断某功能是否适用于指定平台类型。 */
export const isFeatureSupportedOnPlatform = (
  key: FeatureKey,
  platform: FeaturePlatform
): boolean => getFeaturePlatforms(key).includes(platform)

/** 全局菜单最近使用列表（按最近使用倒序排列，无数量限制）。 */
export type FeatureMenuLayout = {
  recent: FeatureKey[]
  updatedAt: number
}

const KNOWN_FEATURE_KEYS = new Set<string>(FEATURE_KEYS)

/** 归一化菜单布局：去重并剔除未知功能键，保留全部合法记录（不限制数量）。 */
export const normalizeMenuLayout = (input?: {
  recent?: readonly string[]
  updatedAt?: number
}): FeatureMenuLayout => {
  const seen = new Set<FeatureKey>()
  const recent: FeatureKey[] = []

  for (const raw of input?.recent ?? []) {
    if (!KNOWN_FEATURE_KEYS.has(raw)) continue
    const key = raw as FeatureKey
    if (seen.has(key)) continue
    seen.add(key)
    recent.push(key)
  }

  return {
    recent,
    updatedAt:
      typeof input?.updatedAt === "number" && Number.isFinite(input.updatedAt)
        ? Math.floor(input.updatedAt)
        : 0,
  }
}

/** 将使用过的功能置顶到最近使用列表（去重，无数量限制）。 */
export const recordRecentFeature = (
  recent: readonly string[],
  key: FeatureKey
): FeatureKey[] => {
  const normalized = normalizeMenuLayout({ recent }).recent
  return [key, ...normalized.filter((item) => item !== key)]
}

/** 从最近使用列表中移除指定功能。 */
export const removeRecentFeature = (
  recent: readonly string[],
  key: FeatureKey
): FeatureKey[] =>
  normalizeMenuLayout({ recent }).recent.filter((item) => item !== key)
