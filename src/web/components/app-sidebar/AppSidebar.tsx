import { FEATURE_LABELS, type FeatureKey } from "@shared/features"
import { HighlightText } from "@web/components/HighlightText"
import { Button } from "@web/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@web/components/ui/collapsible"
import { Input } from "@web/components/ui/input"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@web/components/ui/sidebar"
import {
  Activity,
  BadgeCheck,
  Blocks,
  Bot,
  ChartLine,
  ChevronRight,
  CircuitBoard,
  Container,
  Cpu,
  Database,
  EthernetPort,
  Film,
  FolderTree,
  Gauge,
  Globe,
  Images,
  type LucideIcon,
  MessagesSquare,
  Music,
  PanelLeftClose,
  Phone,
  Router,
  Search,
  Server,
  Settings,
  ShieldCheck,
  TrendingUp,
  Wifi,
  X,
} from "lucide-react"
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useState,
} from "react"

/** 功能菜单的唯一清单引用自 @shared/features。 */
export type { FeatureKey }

export type SidebarGroupId = "pinned" | "media" | "ai" | "network" | "system"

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
const MAX_SIDEBAR_WIDTH_PX = 400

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
  { id: "media", label: "媒体库", collapsible: true, defaultOpen: true },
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
    key: "files",
    label: "文件管理",
    icon: FolderTree,
    group: "pinned",
    keywords: ["finder", "files", "wj"],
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
    key: "ports",
    label: "端口管理",
    icon: EthernetPort,
    group: "pinned",
    keywords: ["ports", "lsof", "dk"],
  },

  {
    key: "photos",
    label: "图片相册",
    icon: Images,
    group: "media",
    keywords: ["photo", "image", "gallery", "tp", "xc"],
  },
  {
    key: "videos",
    label: "视频库",
    icon: Film,
    group: "media",
    keywords: ["video", "movie", "sp"],
  },
  {
    key: "music",
    label: "音乐播放器",
    icon: Music,
    group: "media",
    keywords: ["music", "audio", "song", "yy"],
  },

  {
    key: "pi",
    label: "Pi Agent",
    icon: Bot,
    group: "ai",
    keywords: ["pi", "model", "provider"],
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
    key: "system-services",
    label: "系统服务",
    icon: Activity,
    group: "network",
    keywords: ["launchd", "service", "fw"],
  },

  {
    key: "disk-growth",
    label: "磁盘增长",
    icon: TrendingUp,
    group: "system",
    keywords: ["disk", "storage", "cp"],
  },
  {
    key: "docker",
    label: "Docker",
    icon: Container,
    group: "system",
    keywords: ["docker", "colima", "container"],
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
  widthPx: number
  onWidthChange: (widthPx: number) => void
  /** 当前主机启用的功能集合；缺省时展示全部。 */
  enabledFeatures?: ReadonlySet<FeatureKey>
  /** 主机切换区，显示在 logo 下方 */
  hostSlot?: ReactNode
}

export const AppSidebar = ({
  active,
  onSelect,
  widthPx,
  onWidthChange,
  enabledFeatures,
  hostSlot,
}: AppSidebarProps) => {
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
  const [searchQuery, setSearchQuery] = useState("")
  const [collapsedGroups, setCollapsedGroups] = useState<SidebarGroupId[]>(
    readStoredCollapsedGroups
  )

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

  const startResize = (event: ReactPointerEvent<HTMLHRElement>): void => {
    if (isMobile) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = widthPx
    const onMove = (moveEvent: PointerEvent) => {
      onWidthChange(
        clampSidebarWidthPx(startWidth + (moveEvent.clientX - startX))
      )
    }
    const onUp = (upEvent: PointerEvent) => {
      const finalWidth = clampSidebarWidthPx(
        startWidth + (upEvent.clientX - startX)
      )
      onWidthChange(finalWidth)
      saveStoredSidebarWidth(finalWidth)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }

  return (
    <Sidebar collapsible="offcanvas" className="relative">
      <SidebarHeader className="gap-2 border-b px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Settings className="size-4 shrink-0" />
            <span className="truncate text-sm font-medium">HostDeck</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label="关闭侧边栏"
            title="关闭侧边栏"
            onClick={() => (isMobile ? setOpenMobile(false) : setOpen(false))}
          >
            <PanelLeftClose className="size-4" />
          </Button>
        </div>

        {hostSlot}
      </SidebarHeader>

      <div className="border-b px-2.5 py-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="搜索功能"
            placeholder="搜索功能…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-8 pr-7 pl-8 text-xs"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearchQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <SidebarContent className="pb-4">
        {searching && filteredItems.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted-foreground">
            未找到匹配「{searchQuery.trim()}」的功能
          </div>
        ) : null}

        {GROUPS.map((group) => {
          const items = filteredItems.filter((item) => item.group === group.id)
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
      </SidebarContent>

      {!isMobile ? (
        <hr
          aria-orientation="vertical"
          aria-label="调整侧边栏宽度"
          aria-valuenow={widthPx}
          aria-valuemin={MIN_SIDEBAR_WIDTH_PX}
          aria-valuemax={MAX_SIDEBAR_WIDTH_PX}
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 24 : 8
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault()
              const delta = event.key === "ArrowRight" ? step : -step
              const nextWidth = clampSidebarWidthPx(widthPx + delta)
              onWidthChange(nextWidth)
              saveStoredSidebarWidth(nextWidth)
            }
          }}
          className="absolute inset-y-0 right-0 z-20 m-0 hidden h-auto w-1.5 cursor-col-resize border-0 bg-transparent transition-colors hover:bg-primary/25 md:block"
        />
      ) : null}
      <SidebarRail />
    </Sidebar>
  )
}
