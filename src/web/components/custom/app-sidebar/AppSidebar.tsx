import { EdgeSwipe } from "@freewind-ui/components/edge-swipe"
import { Button } from "@freewind-ui/primitives/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import { Highlight } from "@freewind-ui/primitives/highlight"
import { Input } from "@freewind-ui/primitives/input"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@freewind-ui/primitives/sidebar"
import type { GlobalMenuLayout } from "@shared/api-contract"
import {
  FEATURE_LABELS,
  type FeatureKey,
  type FeaturePlatform,
  isFeatureSupportedOnPlatform,
  normalizeMenuLayout,
} from "@shared/features"
import {
  Activity,
  AppWindow,
  BadgeCheck,
  Blocks,
  Bot,
  Cable,
  CalendarClock,
  ChartLine,
  CircuitBoard,
  Container,
  Cpu,
  Database,
  DownloadCloud,
  FileLock2,
  Flame,
  FolderTree,
  Gauge,
  Globe,
  Images,
  Lock,
  type LucideIcon,
  MessageSquareShare,
  MessagesSquare,
  Monitor,
  MonitorCheck,
  MoreHorizontal,
  Music2,
  Network,
  Package,
  Phone,
  Radio,
  Route,
  Router,
  ScanSearch,
  Search,
  Server,
  ServerCog,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  TabletSmartphone,
  Trash2,
  UserRoundCog,
  Users,
  Video,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"

/** 功能菜单的唯一清单引用自 @shared/features。 */
export type { FeatureKey }

export type FeatureItem = {
  key: FeatureKey
  label: string
  icon: LucideIcon
  keywords: string[]
}

const compareFeatureLabel = (a: FeatureItem, b: FeatureItem): number =>
  a.label.localeCompare(b.label, "zh-Hans-CN", { sensitivity: "base" })

export const SIDEBAR_FEATURES: readonly FeatureItem[] = [
  {
    key: "overview",
    label: "概览",
    icon: Gauge,
    keywords: ["dashboard", "gailan", "gl"],
  },
  {
    key: "fs-index",
    label: "文件索引",
    icon: Database,
    keywords: ["index", "fsidx", "search", "suoyin", "sy"],
  },
  {
    key: "files",
    label: "文件管理",
    icon: FolderTree,
    keywords: [
      "files",
      "wj",
      "finder",
      "fangda",
      "fd",
      "访达",
      "disk",
      "volume",
      "mount",
      "umount",
      "eject",
      "df",
      "cp",
      "磁盘",
      "卷",
      "挂载",
      "卸载",
      "推出",
      "存储",
    ],
  },
  {
    key: "processes",
    label: "进程管理",
    icon: Cpu,
    keywords: ["process", "pid", "jc"],
  },
  {
    key: "traffic",
    label: "流量监控",
    icon: ChartLine,
    keywords: ["traffic", "net", "ll"],
  },
  {
    key: "media",
    label: "媒体库",
    icon: Images,
    keywords: [
      "media",
      "photo",
      "image",
      "gallery",
      "video",
      "movie",
      "music",
      "audio",
      "song",
      "mt",
      "tp",
      "xc",
      "sp",
      "yy",
      "图片",
      "相册",
      "视频",
      "音乐",
    ],
  },
  {
    key: "downloads",
    label: FEATURE_LABELS.downloads,
    icon: DownloadCloud,
    keywords: [
      "download",
      "downloads",
      "bt",
      "torrent",
      "magnet",
      "douyin",
      "bilibili",
      "youtube",
      "yt-dlp",
      "aria2",
      "xz",
      "zy",
      "下载",
      "磁力",
      "种子",
      "抖音",
      "资源",
    ],
  },
  {
    key: "soda-export",
    label: FEATURE_LABELS["soda-export"],
    icon: Music2,
    keywords: [
      "soda",
      "luna",
      "qishui",
      "music",
      "export",
      "汽水",
      "音乐",
      "歌单",
      "导出",
    ],
  },
  {
    key: "douyin-export",
    label: FEATURE_LABELS["douyin-export"],
    icon: Video,
    keywords: [
      "douyin",
      "video",
      "favorite",
      "ego",
      "export",
      "抖音",
      "收藏",
      "视频",
      "浏览器",
      "导出",
    ],
  },
  {
    key: "ego-lite",
    label: FEATURE_LABELS["ego-lite"],
    icon: Globe,
    keywords: [
      "ego",
      "lite",
      "browser",
      "profile",
      "taskspace",
      "chromium",
      "浏览器",
      "空间",
      "分身",
      "登录态",
    ],
  },
  {
    key: "chat-export",
    label: FEATURE_LABELS["chat-export"],
    icon: MessageSquareShare,
    keywords: [
      "chat",
      "qq",
      "ntqq",
      "group",
      "message",
      "export",
      "聊天",
      "聊天记录",
      "群",
      "导出",
    ],
  },
  {
    key: "napcat",
    label: FEATURE_LABELS.napcat,
    icon: Bot,
    keywords: [
      "napcat",
      "onebot",
      "qq",
      "bot",
      "chat",
      "group",
      "机器人",
      "私聊",
      "群聊",
      "发消息",
    ],
  },
  {
    key: "linux-qq",
    label: FEATURE_LABELS["linux-qq"],
    icon: Monitor,
    keywords: [
      "linux-qq",
      "linux qq",
      "qq",
      "vnc",
      "novnc",
      "官方qq",
      "容器qq",
      "无注入",
    ],
  },
  {
    key: "android-qq",
    label: FEATURE_LABELS["android-qq"],
    icon: Smartphone,
    keywords: [
      "android",
      "qq",
      "mi6",
      "adb",
      "手机",
      "群聊",
      "私聊",
      "引用",
      "发送",
    ],
  },
  {
    key: "pi",
    label: "Pi Agent",
    icon: Bot,
    keywords: ["pi", "model", "provider"],
  },
  {
    key: "pi-daemon",
    label: FEATURE_LABELS["pi-daemon"],
    icon: ServerCog,
    keywords: ["pi", "daemon", "harness", "process", "launchd", "守护进程"],
  },
  {
    key: "gemini",
    label: "Gemini",
    icon: Sparkles,
    keywords: ["gemini", "antigravity", "session"],
  },
  {
    key: "google",
    label: FEATURE_LABELS.google,
    icon: Globe,
    keywords: [
      "google",
      "ai studio",
      "cloud",
      "gcp",
      "billing",
      "quota",
      "rate limit",
      "docs",
      "decisions",
      "notebooklm",
      "colab",
      "vertex",
      "导航",
    ],
  },
  {
    key: "ai-topics",
    label: "AI 话题",
    icon: MessagesSquare,
    keywords: ["topic", "chat", "ht"],
  },
  {
    key: "ai-call",
    label: "AI 通话",
    icon: Phone,
    keywords: ["call", "voice", "th"],
  },
  {
    key: "ai-group",
    label: "AI 群聊",
    icon: Users,
    keywords: ["group", "chat", "meme", "ql", "qun", "群聊", "梗图"],
  },
  {
    key: "ai-personas",
    label: FEATURE_LABELS["ai-personas"],
    icon: UserRoundCog,
    keywords: [
      "persona",
      "personas",
      "role",
      "character",
      "prompt",
      "js",
      "角色",
      "人设",
      "提示词",
    ],
  },
  {
    key: "mcp-servers",
    label: "MCP Servers",
    icon: Blocks,
    keywords: ["mcp", "tool"],
  },
  {
    key: "mcp-bridge",
    label: "MCP Bridge",
    icon: Cable,
    keywords: ["mcp", "bridge", "gemini", "extension", "tool"],
  },
  {
    key: "network",
    label: FEATURE_LABELS.network,
    icon: Network,
    keywords: ["network", "ip", "dns", "nic", "wifi", "wl", "wangluo"],
  },
  {
    key: "modem",
    label: FEATURE_LABELS.modem,
    icon: Router,
    keywords: [
      "modem",
      "ont",
      "onu",
      "fttr",
      "gpon",
      "xgpon",
      "pppoe",
      "huawei",
      "hn8156",
      "optical",
      "gm",
      "guangmao",
      "光猫",
      "猫",
      "宽带",
    ],
  },
  {
    key: "route-trace",
    label: FEATURE_LABELS["route-trace"],
    icon: Route,
    keywords: [
      "route",
      "trace",
      "traceroute",
      "mtr",
      "nexttrace",
      "asn",
      "cn2",
      "9929",
      "cmi",
      "xianlu",
      "线路",
      "路由追踪",
    ],
  },
  {
    key: "firewall",
    label: FEATURE_LABELS.firewall,
    icon: Flame,
    keywords: ["firewall", "ufw", "iptables", "nft", "pf", "fhq"],
  },
  {
    key: "frp",
    label: "FRP 内网穿透",
    icon: Globe,
    keywords: ["frp", "frpc", "tunnel"],
  },
  {
    key: "caddy",
    label: "Caddy 网关",
    icon: Router,
    keywords: ["caddy", "proxy", "gateway"],
  },
  {
    key: "flclash",
    label: FEATURE_LABELS.flclash,
    icon: Wifi,
    keywords: ["clash", "mihomo", "proxy", "vpn"],
  },
  {
    key: "urlcap",
    label: FEATURE_LABELS.urlcap,
    icon: ScanSearch,
    keywords: [
      "url",
      "urlcap",
      "mitm",
      "mitmproxy",
      "capture",
      "抓包",
      "捕获",
      "证书",
    ],
  },
  {
    key: "wireguard",
    label: FEATURE_LABELS.wireguard,
    icon: Network,
    keywords: ["wireguard", "wg", "vpn", "mesh", "组网"],
  },
  {
    key: "xray",
    label: FEATURE_LABELS.xray,
    icon: Radio,
    keywords: ["xray", "vless", "reality", "vps", "节点"],
  },
  {
    key: "hysteria2",
    label: FEATURE_LABELS.hysteria2,
    icon: Zap,
    keywords: ["hysteria", "hysteria2", "hy2", "quic", "udp", "vps", "节点"],
  },
  {
    key: "ssh-security",
    label: FEATURE_LABELS["ssh-security"],
    icon: Lock,
    keywords: [
      "ssh",
      "root",
      "password",
      "hardening",
      "加固",
      "fail2ban",
      "ban",
      "jail",
      "封禁",
      "防爆破",
    ],
  },
  {
    key: "system-services",
    label: "系统服务",
    icon: Activity,
    keywords: ["launchd", "service", "fw"],
  },
  {
    key: "schedules",
    label: FEATURE_LABELS.schedules,
    icon: CalendarClock,
    keywords: [
      "cron",
      "crontab",
      "schedule",
      "timer",
      "launchd",
      "dsrw",
      "dingshi",
      "定时",
    ],
  },
  {
    key: "docker",
    label: "虚拟机",
    icon: Container,
    keywords: ["vm", "虚拟机", "qemu", "lima", "colima", "docker", "container"],
  },
  {
    key: "android",
    label: FEATURE_LABELS.android,
    icon: Smartphone,
    keywords: [
      "android",
      "adb",
      "scrcpy",
      "device",
      "avd",
      "emulator",
      "redroid",
      "lima",
      "az",
      "安卓",
      "投屏",
      "真机",
      "设备",
    ],
  },
  {
    key: "ios",
    label: FEATURE_LABELS.ios,
    icon: TabletSmartphone,
    keywords: [
      "ios",
      "ipad",
      "iphone",
      "ipados",
      "apple",
      "ssh",
      "sileo",
      "apt",
      "dpkg",
      "jailbreak",
      "dopamine",
      "chimera",
      "rootless",
      "rootful",
      "苹果",
      "越狱",
      "平板",
      "手机",
      "设备",
    ],
  },
  {
    key: "database",
    label: "数据库",
    icon: Database,
    keywords: ["sqlite", "database", "db", "sjk"],
  },
  {
    key: "hardware",
    label: "硬件",
    icon: CircuitBoard,
    keywords: ["hardware", "cpu", "yj"],
  },
  {
    key: "hackintosh",
    label: FEATURE_LABELS.hackintosh,
    icon: MonitorCheck,
    keywords: [
      "hackintosh",
      "opencore",
      "oc",
      "kext",
      "sip",
      "amdvirt",
      "rtl8852",
      "hpg",
      "黑苹果",
      "体检",
    ],
  },
  {
    key: "cleanup",
    label: FEATURE_LABELS.cleanup,
    icon: Sparkles,
    keywords: [
      "cleanup",
      "clean",
      "junk",
      "cache",
      "target",
      "rust",
      "node_modules",
      "ql",
      "lj",
      "清理",
      "垃圾",
      "缓存",
    ],
  },
  {
    key: "apps",
    label: FEATURE_LABELS.apps,
    icon: AppWindow,
    keywords: ["app", "application", "uninstall", "package", "yj"],
  },
  {
    key: "software-repo",
    label: FEATURE_LABELS["software-repo"],
    icon: Package,
    keywords: [
      "software",
      "repo",
      "installer",
      "download",
      "dmg",
      "deb",
      "exe",
      "msi",
      "apk",
      "shizuku",
      "google",
      "gapps",
      "软件",
      "仓库",
      "软件仓库",
      "安装包",
      "rjck",
    ],
  },
  {
    key: "store",
    label: FEATURE_LABELS.store,
    icon: Store,
    keywords: [
      "store",
      "appstore",
      "install",
      "update",
      "upgrade",
      "apk",
      "商店",
      "应用商店",
      "安装",
      "更新",
      "sd",
    ],
  },
  {
    key: "tools",
    label: FEATURE_LABELS.tools,
    icon: Wrench,
    keywords: [
      "tools",
      "cli",
      "cmd",
      "fd",
      "rg",
      "ripgrep",
      "ffmpeg",
      "brew",
      "apt",
      "工具",
      "命令",
      "安装",
      "gj",
    ],
  },
  {
    key: "permissions",
    label: "权限矩阵",
    icon: ShieldCheck,
    keywords: ["permission", "tcc", "qx"],
  },
  {
    key: "certificates",
    label: "本机证书",
    icon: BadgeCheck,
    keywords: ["cert", "certificate", "ssl", "tls", "ca", "keychain", "zs"],
  },
  {
    key: "accounts",
    label: FEATURE_LABELS.accounts,
    icon: Users,
    keywords: [
      "accounts",
      "account",
      "google",
      "qq",
      "wechat",
      "douyin",
      "xiaohongshu",
      "github",
      "telegram",
      "whatsapp",
      "zh",
      "zhanghao",
      "账号",
      "资产",
      "保活",
      "微信",
      "抖音",
      "小红书",
    ],
  },
  {
    key: "password-vault",
    label: FEATURE_LABELS["password-vault"],
    icon: FileLock2,
    keywords: [
      "password",
      "vault",
      "enc",
      "sync",
      "ciphertext",
      "mm",
      "mima",
      "密码",
      "密码库",
      "密文",
      "同步",
    ],
  },
  {
    key: "self-inspect",
    label: FEATURE_LABELS["self-inspect"],
    icon: ScanSearch,
    keywords: [
      "self",
      "inspect",
      "hostdeck",
      "logduck",
      "debug",
      "analysis",
      "xm",
      "fx",
      "项目",
      "分析",
      "自检",
    ],
  },
  {
    key: "hosts",
    label: "主机设置",
    icon: Server,
    keywords: ["host", "lan", "scan", "server", "zj"],
  },
]

export const SIDEBAR_FEATURE_BY_KEY = new Map<FeatureKey, FeatureItem>(
  SIDEBAR_FEATURES.map((item) => [item.key, item])
)

type AppSidebarProps = {
  active: FeatureKey
  onSelect: (key: FeatureKey) => void
  /** 当前主机所属平台类型（主机 / Android）；用于过滤仅特定平台可见的菜单项。 */
  platform?: FeaturePlatform
  /** 当前主机启用的功能集合；缺省时视为仅按平台过滤。 */
  enabledFeatures?: ReadonlySet<FeatureKey>
  /** 全局同步的最近使用列表（来自 /api/global/menu-layout）。 */
  menuLayout?: GlobalMenuLayout
  /** 从最近使用列表中移除某一项。 */
  onRemoveRecent?: (key: FeatureKey) => void
  /** 主机切换区，显示在 logo 下方 */
  hostSlot?: ReactNode
  /** 当前主机工具栏插槽，紧贴搜索框下方、菜单上方 */
  toolbarSlot?: ReactNode
  /** 侧边栏底部工具条插槽 */
  footerSlot?: ReactNode
}

export const AppSidebar = ({
  active,
  onSelect,
  platform = "host",
  enabledFeatures,
  menuLayout,
  onRemoveRecent,
  hostSlot,
  toolbarSlot,
  footerSlot,
}: AppSidebarProps) => {
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const [searchQuery, setSearchQuery] = useState("")
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = searchInputRef.current
    if (!input || input.getClientRects().length === 0) return
    input.focus()
  }, [])

  const trimmedQuery = searchQuery.trim().toLowerCase()
  const searching = trimmedQuery.length > 0

  const normalizedLayout = useMemo(
    () =>
      normalizeMenuLayout(
        menuLayout
          ? {
              recent: menuLayout.recent,
              updatedAt: menuLayout.updatedAt,
            }
          : undefined
      ),
    [menuLayout]
  )

  const { recentItems, otherItems } = useMemo(() => {
    const isVisible = (item: FeatureItem): boolean => {
      if (!isFeatureSupportedOnPlatform(item.key, platform)) return false
      if (enabledFeatures && !enabledFeatures.has(item.key)) return false
      if (
        trimmedQuery.length > 0 &&
        !item.label.toLowerCase().includes(trimmedQuery) &&
        !item.key.toLowerCase().includes(trimmedQuery) &&
        !item.keywords.some((kw) => kw.toLowerCase().includes(trimmedQuery))
      ) {
        return false
      }
      return true
    }

    const recent: FeatureItem[] = []
    const recentKeys = new Set<FeatureKey>()

    for (const key of normalizedLayout.recent) {
      const item = SIDEBAR_FEATURE_BY_KEY.get(key)
      if (!item || !isVisible(item)) continue
      recent.push(item)
      recentKeys.add(key)
    }

    const other = SIDEBAR_FEATURES.filter(
      (item) => !recentKeys.has(item.key) && isVisible(item)
    ).sort(compareFeatureLabel)

    return {
      recentItems: recent,
      otherItems: other,
    }
  }, [normalizedLayout, platform, enabledFeatures, trimmedQuery])

  const handleSelectFeature = (key: FeatureKey): void => {
    onSelect(key)
    if (isMobile) setOpenMobile(false)
  }

  const totalMatches = recentItems.length + otherItems.length

  return (
    <>
      {isMobile ? (
        <EdgeSwipe
          edge="left"
          enabled={!openMobile}
          onSwipe={() => setOpenMobile(true)}
        />
      ) : null}
      <Sidebar resizable className="border-r border-sidebar-border">
        <SidebarHeader className="border-b border-sidebar-border">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/hostdeck-icon.svg"
              alt=""
              className="size-5 shrink-0 rounded-[5px]"
            />
            <span className="truncate text-sm font-semibold tracking-tight">
              HostDeck
            </span>
          </div>

          {hostSlot}

          <Input
            ref={searchInputRef}
            size="sm"
            aria-label="搜索功能"
            placeholder="搜索功能…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onClear={() => setSearchQuery("")}
            clearLabel="清空搜索"
            startAddon={<Search aria-hidden="true" />}
            clearable
          />
        </SidebarHeader>

        {toolbarSlot}

        <SidebarContent>
          {searching && totalMatches === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              未找到匹配「{searchQuery.trim()}」的功能
            </div>
          ) : null}

          {recentItems.length > 0 ? (
            <SidebarGroup>
              <SidebarGroupLabel>最近使用</SidebarGroupLabel>
              <SidebarMenu>
                {recentItems.map((feature) => (
                  <SidebarMenuItem
                    key={feature.key}
                    className="flex items-center gap-0.5"
                  >
                    <SidebarMenuButton
                      isActive={active === feature.key}
                      tooltip={feature.label}
                      className="min-w-0 flex-1"
                      onClick={() => handleSelectFeature(feature.key)}
                    >
                      <feature.icon />
                      <Highlight query={searchQuery} inheritColor>
                        {feature.label}
                      </Highlight>
                    </SidebarMenuButton>
                    {onRemoveRecent ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="shrink-0 text-muted-foreground hover:text-foreground"
                              aria-label={`${feature.label}操作菜单`}
                              title={`${feature.label}操作菜单`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <MoreHorizontal aria-hidden="true" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end" side="bottom">
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={(event) => {
                              event.stopPropagation()
                              onRemoveRecent(feature.key)
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                            从最近使用移除
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ) : null}

          {recentItems.length > 0 && otherItems.length > 0 ? (
            <Separator className="my-1" />
          ) : null}

          {otherItems.length > 0 ? (
            <SidebarGroup>
              <SidebarMenu>
                {otherItems.map((feature) => (
                  <SidebarMenuItem key={feature.key}>
                    <SidebarMenuButton
                      isActive={active === feature.key}
                      tooltip={feature.label}
                      onClick={() => handleSelectFeature(feature.key)}
                    >
                      <feature.icon />
                      <Highlight query={searchQuery} inheritColor>
                        {feature.label}
                      </Highlight>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ) : null}
        </SidebarContent>
        {footerSlot}
      </Sidebar>
    </>
  )
}
