import { EdgeSwipe } from "@freewind-ui/components/edge-swipe"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@freewind-ui/primitives/collapsible"
import { Highlight } from "@freewind-ui/primitives/highlight"
import { Input } from "@freewind-ui/primitives/input"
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
import type { FeatureCapability, GlobalMenuLayout } from "@shared/api-contract"
import {
  FEATURE_LABELS,
  type FeatureKey,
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
  ChevronRight,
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
  MessagesSquare,
  MonitorCheck,
  Network,
  Package,
  Phone,
  Radio,
  Router,
  ScanSearch,
  Search,
  Server,
  ServerCog,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Users,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"

/** 功能菜单的唯一清单引用自 @shared/features。 */
export type { FeatureKey }

/** 全局统一三组：常用（常驻不折叠）、不常用（默认折叠）、不可用（按当前主机探测自动归集）。 */
export type SidebarGroupId = "pinned" | "other" | "unavailable"

export type FeatureItem = {
  key: FeatureKey
  label: string
  icon: LucideIcon
  keywords: string[]
}

const SIDEBAR_GROUPS_STORAGE_KEY = "hostdeck.sidebar-collapsed"

const readStoredCollapsedGroups = (): SidebarGroupId[] => {
  const defaults: SidebarGroupId[] = ["other", "unavailable"]
  if (typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return defaults
    return parsed.filter(
      (id): id is SidebarGroupId => id === "other" || id === "unavailable"
    )
  } catch {
    return defaults
  }
}

const saveStoredCollapsedGroups = (groups: SidebarGroupId[]): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(
      SIDEBAR_GROUPS_STORAGE_KEY,
      JSON.stringify(groups)
    )
  } catch {
    // ignore
  }
}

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
    key: "proxy-exits",
    label: FEATURE_LABELS["proxy-exits"],
    icon: Globe,
    keywords: [
      "proxy",
      "exit",
      "socks5",
      "ip",
      "出口",
      "代理",
      "aliasmode",
      "指纹",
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
    label: "Docker",
    icon: Container,
    keywords: ["docker", "colima", "container"],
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
  /** 当前主机启用的功能集合；缺省时视为全部可用。 */
  enabledFeatures?: ReadonlySet<FeatureKey>
  /** 当前主机的完整功能能力列表（用于「不可用」组展示原因）。 */
  featureCapabilities?: readonly FeatureCapability[]
  /** 全局统一菜单分组与顺序（来自 /api/global/menu-layout）。 */
  menuLayout?: GlobalMenuLayout
  /** 主机切换区，显示在 logo 下方 */
  hostSlot?: ReactNode
  /** 侧边栏底部工具条插槽 */
  footerSlot?: ReactNode
}

export const AppSidebar = ({
  active,
  onSelect,
  enabledFeatures,
  featureCapabilities,
  menuLayout,
  hostSlot,
  footerSlot,
}: AppSidebarProps) => {
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const [searchQuery, setSearchQuery] = useState("")
  const [collapsedGroups, setCollapsedGroups] = useState<SidebarGroupId[]>(
    readStoredCollapsedGroups
  )
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = searchInputRef.current
    if (!input || input.getClientRects().length === 0) return
    input.focus()
  }, [])

  const trimmedQuery = searchQuery.trim().toLowerCase()
  const searching = trimmedQuery.length > 0

  const capabilityMap = useMemo(() => {
    const map = new Map<FeatureKey, FeatureCapability>()
    for (const cap of featureCapabilities ?? []) {
      map.set(cap.key, cap)
    }
    return map
  }, [featureCapabilities])

  const normalizedLayout = useMemo(
    () =>
      normalizeMenuLayout(
        menuLayout
          ? {
              pinned: menuLayout.pinned,
              other: menuLayout.other,
              updatedAt: menuLayout.updatedAt,
            }
          : undefined
      ),
    [menuLayout]
  )

  const { pinnedItems, otherItems, unavailableItems } = useMemo(() => {
    const pinned: FeatureItem[] = []
    const other: FeatureItem[] = []
    const unavailable: FeatureItem[] = []

    const pushItem = (key: FeatureKey, target: FeatureItem[]) => {
      const item = SIDEBAR_FEATURE_BY_KEY.get(key)
      if (!item) return
      if (
        trimmedQuery.length > 0 &&
        !item.label.toLowerCase().includes(trimmedQuery) &&
        !item.key.toLowerCase().includes(trimmedQuery) &&
        !item.keywords.some((kw) => kw.toLowerCase().includes(trimmedQuery))
      ) {
        return
      }
      if (!enabledFeatures || enabledFeatures.has(key)) {
        target.push(item)
      } else {
        unavailable.push(item)
      }
    }

    for (const key of normalizedLayout.pinned) {
      pushItem(key, pinned)
    }
    for (const key of normalizedLayout.other) {
      pushItem(key, other)
    }

    return {
      pinnedItems: pinned,
      otherItems: other,
      unavailableItems: unavailable,
    }
  }, [normalizedLayout, enabledFeatures, trimmedQuery])

  const toggleGroup = (groupId: "other" | "unavailable"): void => {
    setCollapsedGroups((prev) => {
      const next = prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId]
      saveStoredCollapsedGroups(next)
      return next
    })
  }

  const handleSelectFeature = (key: FeatureKey): void => {
    onSelect(key)
    if (isMobile) setOpenMobile(false)
  }

  const activeInOther = otherItems.some((item) => item.key === active)
  const otherExpanded =
    searching || activeInOther || !collapsedGroups.includes("other")
  const unavailableExpanded =
    searching || !collapsedGroups.includes("unavailable")

  const totalMatches =
    pinnedItems.length + otherItems.length + unavailableItems.length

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

        <SidebarContent>
          {searching && totalMatches === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              未找到匹配「{searchQuery.trim()}」的功能
            </div>
          ) : null}

          {/* 1. 常用组：常驻展开，不提供折叠功能 */}
          {pinnedItems.length > 0 ? (
            <SidebarGroup>
              <SidebarGroupLabel>常用</SidebarGroupLabel>
              <SidebarMenu>
                {pinnedItems.map((feature) => (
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

          {/* 2. 不常用组：默认折叠，可展开 */}
          {otherItems.length > 0 ? (
            <Collapsible
              open={otherExpanded}
              onOpenChange={() => {
                if (!searching) toggleGroup("other")
              }}
            >
              <SidebarGroup>
                <SidebarGroupLabel
                  render={
                    <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between pr-1 hover:text-foreground">
                      <span>不常用（{otherItems.length}）</span>
                      <ChevronRight
                        aria-hidden="true"
                        className={`size-3.5 transition-transform ${otherExpanded ? "rotate-90" : ""}`}
                      />
                    </CollapsibleTrigger>
                  }
                />
                <CollapsibleContent>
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
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          ) : null}

          {/* 3. 不可用组：自动归集当前主机没有对应服务或不可用的功能，默认折叠 */}
          {unavailableItems.length > 0 ? (
            <Collapsible
              open={unavailableExpanded}
              onOpenChange={() => {
                if (!searching) toggleGroup("unavailable")
              }}
            >
              <SidebarGroup>
                <SidebarGroupLabel
                  render={
                    <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between pr-1 text-muted-foreground hover:text-foreground">
                      <span>不可用（{unavailableItems.length}）</span>
                      <ChevronRight
                        aria-hidden="true"
                        className={`size-3.5 transition-transform ${unavailableExpanded ? "rotate-90" : ""}`}
                      />
                    </CollapsibleTrigger>
                  }
                />
                <CollapsibleContent>
                  <SidebarMenu>
                    {unavailableItems.map((feature) => {
                      const reason =
                        capabilityMap.get(feature.key)?.reason ??
                        "当前主机暂未安装或未开启该服务"
                      return (
                        <SidebarMenuItem key={feature.key}>
                          <SidebarMenuButton
                            isActive={active === feature.key}
                            tooltip={`${feature.label}：${reason}`}
                            title={`${feature.label}：${reason}`}
                            className="opacity-50"
                            onClick={() => handleSelectFeature(feature.key)}
                          >
                            <feature.icon />
                            <Highlight query={searchQuery} inheritColor>
                              {feature.label}
                            </Highlight>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )
                    })}
                  </SidebarMenu>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          ) : null}
        </SidebarContent>
        {footerSlot}
      </Sidebar>
    </>
  )
}
