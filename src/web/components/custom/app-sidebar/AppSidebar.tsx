import { EdgeSwipe } from "@freewind-ui/components/edge-swipe"
import { InputModeToggle } from "@freewind-ui/components/input-mode-toggle"
import { Button } from "@freewind-ui/primitives/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@freewind-ui/primitives/collapsible"
import { Input } from "@freewind-ui/primitives/input"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@freewind-ui/primitives/resizable"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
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
import { FEATURE_LABELS, type FeatureKey } from "@shared/features"
import { HighlightText } from "@web/components/custom/HighlightText"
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
  PanelLeftClose,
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
  Wifi,
  Wrench,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type {
  GroupProps,
  PanelImperativeHandle,
  PanelSize,
} from "react-resizable-panels"

/** 功能菜单的唯一清单引用自 @shared/features。 */
export type { FeatureKey }

export type SidebarGroupId = "pinned" | "ai" | "network" | "system"

type FeatureItem = {
  key: FeatureKey
  label: string
  icon: LucideIcon
  group: SidebarGroupId
  keywords: string[]
}

type GroupMeta = {
  id: SidebarGroupId
  label: string
  collapsible: boolean
  defaultOpen: boolean
}

const SIDEBAR_WIDTH_STORAGE_KEY = "hostdeck.sidebar-width"
const SIDEBAR_GROUPS_STORAGE_KEY = "hostdeck.sidebar-groups"
const DEFAULT_SIDEBAR_WIDTH_PX = 256
const MIN_SIDEBAR_WIDTH_PX = 200
const MAX_SIDEBAR_WIDTH_PX = 480

export const clampSidebarWidthPx = (widthPx: number): number => {
  if (!Number.isFinite(widthPx)) return DEFAULT_SIDEBAR_WIDTH_PX
  return Math.round(
    Math.min(MAX_SIDEBAR_WIDTH_PX, Math.max(MIN_SIDEBAR_WIDTH_PX, widthPx))
  )
}

export const readStoredSidebarWidth = (): number => {
  if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH_PX
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)
    if (!raw) return DEFAULT_SIDEBAR_WIDTH_PX
    return clampSidebarWidthPx(Number(raw))
  } catch {
    return DEFAULT_SIDEBAR_WIDTH_PX
  }
}

export const saveStoredSidebarWidth = (widthPx: number): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(
      SIDEBAR_WIDTH_STORAGE_KEY,
      String(clampSidebarWidthPx(widthPx))
    )
  } catch {
    // 禁用存储时忽略持久化
  }
}

const readStoredCollapsedGroups = (): SidebarGroupId[] => {
  const defaults = GROUPS.filter((g) => !g.defaultOpen).map((g) => g.id)
  if (typeof window === "undefined") return defaults
  try {
    const raw = window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return defaults
    return parsed.filter(
      (id): id is SidebarGroupId =>
        typeof id === "string" &&
        GROUPS.some((g) => g.id === id && g.collapsible)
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

const GROUPS: readonly GroupMeta[] = [
  { id: "pinned", label: "常用", collapsible: false, defaultOpen: true },
  { id: "ai", label: "AI 与模型", collapsible: true, defaultOpen: true },
  { id: "network", label: "网络与服务", collapsible: true, defaultOpen: false },
  { id: "system", label: "系统与运维", collapsible: true, defaultOpen: false },
]

const FEATURES: readonly FeatureItem[] = [
  {
    key: "overview",
    label: "概览",
    icon: Gauge,
    group: "pinned",
    keywords: ["dashboard", "gailan", "gl"],
  },
  {
    key: "fs-index",
    label: "文件索引",
    icon: Database,
    group: "pinned",
    keywords: ["index", "fsidx", "search", "suoyin", "sy"],
  },
  {
    key: "files",
    label: "文件管理",
    icon: FolderTree,
    group: "pinned",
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
    group: "pinned",
    keywords: ["process", "pid", "jc"],
  },
  {
    key: "traffic",
    label: "流量监控",
    icon: ChartLine,
    group: "pinned",
    keywords: ["traffic", "net", "ll"],
  },

  {
    key: "media",
    label: "媒体库",
    icon: Images,
    group: "pinned",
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
    key: "pi",
    label: "Pi Agent",
    icon: Bot,
    group: "ai",
    keywords: ["pi", "model", "provider"],
  },
  {
    key: "pi-daemon",
    label: FEATURE_LABELS["pi-daemon"],
    icon: ServerCog,
    group: "ai",
    keywords: ["pi", "daemon", "harness", "process", "launchd", "守护进程"],
  },
  {
    key: "gemini",
    label: "Gemini",
    icon: Sparkles,
    group: "ai",
    keywords: ["gemini", "antigravity", "session"],
  },
  {
    key: "ai-topics",
    label: "AI 话题",
    icon: MessagesSquare,
    group: "ai",
    keywords: ["topic", "chat", "ht"],
  },
  {
    key: "ai-call",
    label: "AI 通话",
    icon: Phone,
    group: "ai",
    keywords: ["call", "voice", "th"],
  },
  {
    key: "mcp-servers",
    label: "MCP Servers",
    icon: Blocks,
    group: "ai",
    keywords: ["mcp", "tool"],
  },
  {
    key: "mcp-bridge",
    label: "MCP Bridge",
    icon: Cable,
    group: "ai",
    keywords: ["mcp", "bridge", "gemini", "extension", "tool"],
  },

  {
    key: "network",
    label: FEATURE_LABELS.network,
    icon: Network,
    group: "network",
    keywords: ["network", "ip", "dns", "nic", "wifi", "wl", "wangluo"],
  },
  {
    key: "firewall",
    label: FEATURE_LABELS.firewall,
    icon: Flame,
    group: "network",
    keywords: ["firewall", "ufw", "iptables", "nft", "pf", "fhq"],
  },
  {
    key: "frp",
    label: "FRP 内网穿透",
    icon: Globe,
    group: "network",
    keywords: ["frp", "frpc", "tunnel"],
  },
  {
    key: "caddy",
    label: "Caddy 网关",
    icon: Router,
    group: "network",
    keywords: ["caddy", "proxy", "gateway"],
  },
  {
    key: "flclash",
    label: FEATURE_LABELS.flclash,
    icon: Wifi,
    group: "network",
    keywords: ["clash", "mihomo", "proxy", "vpn"],
  },
  {
    key: "wireguard",
    label: FEATURE_LABELS.wireguard,
    icon: Network,
    group: "network",
    keywords: ["wireguard", "wg", "vpn", "mesh", "组网"],
  },
  {
    key: "xray",
    label: FEATURE_LABELS.xray,
    icon: Radio,
    group: "network",
    keywords: ["xray", "vless", "reality", "vps", "节点"],
  },
  {
    key: "ssh-security",
    label: FEATURE_LABELS["ssh-security"],
    icon: Lock,
    group: "network",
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
    group: "network",
    keywords: ["launchd", "service", "fw"],
  },

  {
    key: "schedules",
    label: FEATURE_LABELS.schedules,
    icon: CalendarClock,
    group: "system",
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
    group: "system",
    keywords: ["docker", "colima", "container"],
  },
  {
    key: "android",
    label: FEATURE_LABELS.android,
    icon: Smartphone,
    group: "system",
    keywords: [
      "android",
      "avd",
      "emulator",
      "redroid",
      "scrcpy",
      "lima",
      "az",
      "安卓",
    ],
  },
  {
    key: "database",
    label: "数据库",
    icon: Database,
    group: "system",
    keywords: ["sqlite", "database", "db", "sjk"],
  },
  {
    key: "hardware",
    label: "硬件",
    icon: CircuitBoard,
    group: "system",
    keywords: ["hardware", "cpu", "yj"],
  },
  {
    key: "hackintosh",
    label: FEATURE_LABELS.hackintosh,
    icon: MonitorCheck,
    group: "system",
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
    group: "system",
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
    group: "system",
    keywords: ["app", "application", "uninstall", "package", "yj"],
  },
  {
    key: "tools",
    label: FEATURE_LABELS.tools,
    icon: Wrench,
    group: "system",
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
    group: "system",
    keywords: ["permission", "tcc", "qx"],
  },
  {
    key: "certificates",
    label: "本机证书",
    icon: BadgeCheck,
    group: "system",
    keywords: ["cert", "certificate", "ssl", "tls", "ca", "keychain", "zs"],
  },
  {
    key: "self-inspect",
    label: FEATURE_LABELS["self-inspect"],
    icon: ScanSearch,
    group: "system",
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
    group: "system",
    keywords: ["host", "lan", "scan", "server", "zj"],
  },
]

type AppSidebarProps = {
  active: FeatureKey
  onSelect: (key: FeatureKey) => void
  /** 当前主机启用的功能集合；缺省时展示全部。 */
  enabledFeatures?: ReadonlySet<FeatureKey>
  /** 主机切换区，显示在 logo 下方 */
  hostSlot?: ReactNode
}

export const AppSidebar = ({
  active,
  onSelect,
  enabledFeatures,
  hostSlot,
}: AppSidebarProps) => {
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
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

  const visibleFeatures = enabledFeatures
    ? FEATURES.filter((item) => enabledFeatures.has(item.key))
    : FEATURES

  const filteredItems = searching
    ? visibleFeatures.filter(
        (item) =>
          item.label.toLowerCase().includes(trimmedQuery) ||
          item.key.toLowerCase().includes(trimmedQuery) ||
          item.keywords.some((kw) => kw.toLowerCase().includes(trimmedQuery))
      )
    : visibleFeatures

  const toggleGroup = (groupId: SidebarGroupId): void => {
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

  return (
    <Sidebar
      collapsible={isMobile ? "offcanvas" : "none"}
      className={isMobile ? undefined : "w-full min-w-0"}
    >
      <SidebarHeader className="gap-2 border-b px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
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
          <div className="flex shrink-0 items-center gap-1">
            <InputModeToggle size="sm" className="shrink-0" />
            <Button
              type="button"
              variant="ghost"
              size="icon-md"
              className="size-7 shrink-0"
              aria-label="关闭侧边栏"
              title="关闭侧边栏"
              onClick={() => (isMobile ? setOpenMobile(false) : setOpen(false))}
            >
              <PanelLeftClose className="size-4" />
            </Button>
          </div>
        </div>

        {hostSlot}
      </SidebarHeader>

      <div className="border-b px-2.5 py-2">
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
      </div>

      <SidebarContent className="overflow-hidden p-0">
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col pb-4">
            {searching && filteredItems.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                未找到匹配「{searchQuery.trim()}」的功能
              </div>
            ) : null}

            {GROUPS.map((group) => {
              const items = filteredItems.filter(
                (item) => item.group === group.id
              )
              if (items.length === 0) return null

              const activeInGroup = items.some((item) => item.key === active)
              const expanded =
                searching ||
                !group.collapsible ||
                activeInGroup ||
                !collapsedGroups.includes(group.id)

              if (!group.collapsible) {
                return (
                  <SidebarGroup key={group.id}>
                    <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                    <SidebarMenu>
                      {items.map((feature) => (
                        <SidebarMenuItem key={feature.key}>
                          <SidebarMenuButton
                            isActive={active === feature.key}
                            tooltip={feature.label}
                            onClick={() => handleSelectFeature(feature.key)}
                          >
                            <feature.icon />
                            <HighlightText
                              text={feature.label}
                              keyword={searchQuery}
                            />
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroup>
                )
              }

              return (
                <Collapsible
                  key={group.id}
                  open={expanded}
                  onOpenChange={() => {
                    if (!searching) toggleGroup(group.id)
                  }}
                >
                  <SidebarGroup>
                    <SidebarGroupLabel
                      render={
                        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between pr-1 hover:text-foreground">
                          <span>{group.label}</span>
                          <ChevronRight
                            aria-hidden="true"
                            className={`size-3.5 transition-transform ${expanded ? "rotate-90" : ""}`}
                          />
                        </CollapsibleTrigger>
                      }
                    />
                    <CollapsibleContent>
                      <SidebarMenu>
                        {items.map((feature) => (
                          <SidebarMenuItem key={feature.key}>
                            <SidebarMenuButton
                              isActive={active === feature.key}
                              tooltip={feature.label}
                              onClick={() => handleSelectFeature(feature.key)}
                            >
                              <feature.icon />
                              <HighlightText
                                text={feature.label}
                                keyword={searchQuery}
                              />
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        ))}
                      </SidebarMenu>
                    </CollapsibleContent>
                  </SidebarGroup>
                </Collapsible>
              )
            })}
          </div>
        </ScrollArea>
      </SidebarContent>
    </Sidebar>
  )
}

type AppSidebarLayoutProps = {
  sidebar: ReactNode
  children: ReactNode
}

/**
 * 侧边栏与主内容区的分栏布局：
 * - 移动端沿用 Sidebar 的 Sheet 抽屉，直接并排渲染。
 * - 桌面端使用 shadcn Resizable 组件实现平滑拖拽调宽与拖至极窄自动收起，并与 SidebarProvider 的 open 状态双向同步。
 */
export const AppSidebarLayout = ({
  sidebar,
  children,
}: AppSidebarLayoutProps) => {
  const { isMobile, open, openMobile, setOpen, setOpenMobile } = useSidebar()
  const [defaultWidthPx] = useState(readStoredSidebarWidth)
  const sidebarPanelRef = useRef<PanelImperativeHandle | null>(null)
  const lastValidWidthRef = useRef(defaultWidthPx)

  useEffect(() => {
    if (isMobile) return
    const panel = sidebarPanelRef.current
    if (!panel) return
    if (open && panel.isCollapsed()) {
      panel.expand()
    } else if (!open && !panel.isCollapsed()) {
      panel.collapse()
    }
  }, [isMobile, open])

  if (isMobile) {
    return (
      <>
        <EdgeSwipe
          edge="left"
          enabled={!openMobile}
          onSwipe={() => setOpenMobile(true)}
        />
        {sidebar}
        {children}
      </>
    )
  }

  const handleSidebarResize = (panelSize: PanelSize): void => {
    const nextWidth = Math.round(panelSize.inPixels)
    if (nextWidth <= 0) {
      if (open) setOpen(false)
      return
    }
    if (!open) setOpen(true)
    lastValidWidthRef.current = clampSidebarWidthPx(nextWidth)
  }

  const handleLayoutChanged: NonNullable<GroupProps["onLayoutChanged"]> = (
    layout,
    meta
  ) => {
    if (!meta.isUserInteraction) return
    const sidebarPercent = layout.sidebar
    if (typeof sidebarPercent === "number" && sidebarPercent > 0) {
      saveStoredSidebarWidth(lastValidWidthRef.current)
    }
  }

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      onLayoutChanged={handleLayoutChanged}
      className="h-full w-full"
    >
      <ResizablePanel
        id="sidebar"
        panelRef={sidebarPanelRef}
        defaultSize={defaultWidthPx}
        minSize={MIN_SIDEBAR_WIDTH_PX}
        maxSize={MAX_SIDEBAR_WIDTH_PX}
        collapsible
        collapsedSize={0}
        onResize={handleSidebarResize}
        className="min-h-0 min-w-0 overflow-hidden"
      >
        {sidebar}
      </ResizablePanel>
      <ResizableHandle aria-label="调整侧边栏宽度" />
      <ResizablePanel
        id="content"
        minSize={0}
        className="min-h-0 min-w-0 overflow-hidden"
      >
        {children}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
