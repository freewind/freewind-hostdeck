import { EdgeSwipe } from "@freewind-ui/components/edge-swipe"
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
import {
  Activity,
  ArrowLeftRight,
  Blocks,
  CircuitBoard,
  Clapperboard,
  Database,
  FolderHeart,
  FolderSync,
  Gauge,
  Globe,
  HardDrive,
  LayoutGrid,
  type LucideIcon,
  Plug,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Waypoints,
  Wrench,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { GLOBAL_PAGE_LABELS, type GlobalPageKey } from "./pages"

const GLOBAL_ITEMS: readonly {
  key: GlobalPageKey
  label: string
  icon: LucideIcon
  keywords: readonly string[]
}[] = [
  {
    key: "overview",
    label: GLOBAL_PAGE_LABELS.overview,
    icon: LayoutGrid,
    keywords: ["overview", "zonglan", "zl", "dashboard"],
  },
  {
    key: "hosts",
    label: GLOBAL_PAGE_LABELS.hosts,
    icon: SlidersHorizontal,
    keywords: ["hosts", "zhuji", "zj", "guanli", "gl"],
  },
  {
    key: "hardware",
    label: GLOBAL_PAGE_LABELS.hardware,
    icon: CircuitBoard,
    keywords: ["hardware", "yingjian", "yj", "cpu", "mem"],
  },
  {
    key: "disks",
    label: GLOBAL_PAGE_LABELS.disks,
    icon: HardDrive,
    keywords: ["disks", "disk", "yingpan", "yp", "kongjian", "storage", "df"],
  },
  {
    key: "files",
    label: GLOBAL_PAGE_LABELS.files,
    icon: FolderSync,
    keywords: ["files", "wenjian", "wj", "sync"],
  },
  {
    key: "file-sync",
    label: GLOBAL_PAGE_LABELS["file-sync"],
    icon: FolderHeart,
    keywords: [
      "file-sync",
      "backup",
      "archive",
      "photo",
      "video",
      "zhongyao",
      "ziliao",
      "zy",
      "zl",
      "beifen",
      "bf",
      "tongbu",
      "tb",
      "重要资料",
      "资料",
      "照片",
      "视频",
      "备份",
      "同步",
    ],
  },
  {
    key: "fs-index",
    label: GLOBAL_PAGE_LABELS["fs-index"],
    icon: Database,
    keywords: ["index", "fsidx", "suoyin", "sy", "search"],
  },
  {
    key: "network",
    label: GLOBAL_PAGE_LABELS.network,
    icon: Globe,
    keywords: ["network", "net", "wangluo", "wl", "dns", "ip"],
  },
  {
    key: "services",
    label: GLOBAL_PAGE_LABELS.services,
    icon: Activity,
    keywords: ["services", "fuwu", "fw", "juzhen"],
  },
  {
    key: "ports",
    label: GLOBAL_PAGE_LABELS.ports,
    icon: Plug,
    keywords: ["ports", "port", "duankou", "dk", "juzhen"],
  },
  {
    key: "security",
    label: GLOBAL_PAGE_LABELS.security,
    icon: ShieldCheck,
    keywords: ["security", "anquan", "aq", "jixian"],
  },
  {
    key: "features",
    label: GLOBAL_PAGE_LABELS.features,
    icon: Blocks,
    keywords: ["features", "gongneng", "gn", "juzhen"],
  },
  {
    key: "store",
    label: GLOBAL_PAGE_LABELS.store,
    icon: Store,
    keywords: [
      "store",
      "appstore",
      "shangdian",
      "yingyong",
      "sd",
      "yy",
      "apk",
      "install",
      "update",
      "商店",
      "应用商店",
      "安装",
      "更新",
    ],
  },
  {
    key: "tools",
    label: GLOBAL_PAGE_LABELS.tools,
    icon: Wrench,
    keywords: ["tools", "gongju", "gj", "cli"],
  },
  {
    key: "speedtest",
    label: GLOBAL_PAGE_LABELS.speedtest,
    icon: Gauge,
    keywords: ["speedtest", "speed", "cesu", "cs"],
  },
  {
    key: "alerts",
    label: GLOBAL_PAGE_LABELS.alerts,
    icon: ShieldAlert,
    keywords: ["alerts", "alert", "gaojing", "gj", "yichang"],
  },
  {
    key: "topology",
    label: GLOBAL_PAGE_LABELS.topology,
    icon: Waypoints,
    keywords: ["topology", "topo", "tuopu", "tp", "wangluo"],
  },
  {
    key: "data-sync",
    label: GLOBAL_PAGE_LABELS["data-sync"],
    icon: ArrowLeftRight,
    keywords: [
      "sync",
      "data",
      "vault",
      "password",
      "enc",
      "deploy",
      "update",
      "version",
      "hostdeck",
      "android",
      "tongbu",
      "tb",
      "shuju",
      "sj",
      "bushu",
      "bs",
      "banben",
      "bb",
      "密码",
      "密码库",
      "同步",
      "数据",
      "程序",
      "部署",
      "更新",
    ],
  },
  {
    key: "group-stage",
    label: GLOBAL_PAGE_LABELS["group-stage"],
    icon: Clapperboard,
    keywords: [
      "group",
      "stage",
      "qq",
      "napcat",
      "android",
      "bot",
      "script",
      "qunliao",
      "bianpai",
      "juchang",
      "juben",
      "daobo",
      "qifenzu",
      "群聊",
      "编排",
      "剧本",
      "剧场",
      "导播台",
      "气氛组",
      "冷启动",
      "机器人",
    ],
  },
]

type GlobalSidebarProps = {
  active: GlobalPageKey
  onSelect: (page: GlobalPageKey) => void
  hostSlot?: ReactNode
  footerSlot?: ReactNode
}

/**
 * 全局模式下的独立干净侧栏：
 * 只展示跨主机页面，不混入任何单主机功能入口。
 */
export const GlobalSidebar = ({
  active,
  onSelect,
  hostSlot,
  footerSlot,
}: GlobalSidebarProps) => {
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
  const filteredItems = searching
    ? GLOBAL_ITEMS.filter(
        (item) =>
          item.label.toLowerCase().includes(trimmedQuery) ||
          item.key.toLowerCase().includes(trimmedQuery) ||
          item.keywords.some((kw) => kw.toLowerCase().includes(trimmedQuery))
      )
    : GLOBAL_ITEMS

  const handleSelect = (page: GlobalPageKey): void => {
    onSelect(page)
    if (isMobile) setOpenMobile(false)
  }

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
            aria-label="搜索页面"
            placeholder="搜索页面…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onClear={() => setSearchQuery("")}
            clearLabel="清空搜索"
            startAddon={<Search aria-hidden="true" />}
            clearable
          />
        </SidebarHeader>

        <SidebarContent>
          {searching && filteredItems.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              未找到匹配「{searchQuery.trim()}」的页面
            </div>
          ) : (
            <SidebarGroup>
              <SidebarGroupLabel>全局视角</SidebarGroupLabel>
              <SidebarMenu>
                {filteredItems.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      isActive={active === item.key}
                      tooltip={item.label}
                      onClick={() => handleSelect(item.key)}
                    >
                      <item.icon />
                      <Highlight query={searchQuery} inheritColor>
                        {item.label}
                      </Highlight>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          )}
        </SidebarContent>
        {footerSlot}
      </Sidebar>
    </>
  )
}
