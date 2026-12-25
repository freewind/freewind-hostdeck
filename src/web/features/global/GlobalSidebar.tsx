import { InputModeToggle } from "@freewind-ui/components/input-mode-toggle"
import { Button } from "@freewind-ui/primitives/button"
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
import {
  Activity,
  Blocks,
  CircuitBoard,
  Database,
  FolderSync,
  Gauge,
  Globe,
  HardDrive,
  LayoutGrid,
  type LucideIcon,
  PanelLeftClose,
  Plug,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Waypoints,
  Wrench,
} from "lucide-react"
import type { ReactNode } from "react"
import { GLOBAL_PAGE_LABELS, type GlobalPageKey } from "./pages"

const GLOBAL_ITEMS: readonly {
  key: GlobalPageKey
  label: string
  icon: LucideIcon
}[] = [
  { key: "overview", label: GLOBAL_PAGE_LABELS.overview, icon: LayoutGrid },
  { key: "hosts", label: GLOBAL_PAGE_LABELS.hosts, icon: SlidersHorizontal },
  { key: "hardware", label: GLOBAL_PAGE_LABELS.hardware, icon: CircuitBoard },
  { key: "disks", label: GLOBAL_PAGE_LABELS.disks, icon: HardDrive },
  { key: "files", label: GLOBAL_PAGE_LABELS.files, icon: FolderSync },
  { key: "fs-index", label: GLOBAL_PAGE_LABELS["fs-index"], icon: Database },
  { key: "network", label: GLOBAL_PAGE_LABELS.network, icon: Globe },
  { key: "services", label: GLOBAL_PAGE_LABELS.services, icon: Activity },
  { key: "ports", label: GLOBAL_PAGE_LABELS.ports, icon: Plug },
  { key: "security", label: GLOBAL_PAGE_LABELS.security, icon: ShieldCheck },
  { key: "features", label: GLOBAL_PAGE_LABELS.features, icon: Blocks },
  { key: "tools", label: GLOBAL_PAGE_LABELS.tools, icon: Wrench },
  { key: "speedtest", label: GLOBAL_PAGE_LABELS.speedtest, icon: Gauge },
  { key: "alerts", label: GLOBAL_PAGE_LABELS.alerts, icon: ShieldAlert },
  { key: "topology", label: GLOBAL_PAGE_LABELS.topology, icon: Waypoints },
]

type GlobalSidebarProps = {
  active: GlobalPageKey
  onSelect: (page: GlobalPageKey) => void
  hostSlot?: ReactNode
}

/**
 * 全局模式下的独立干净侧栏：
 * 只展示跨主机页面，不混入任何单主机功能入口。
 */
export const GlobalSidebar = ({
  active,
  onSelect,
  hostSlot,
}: GlobalSidebarProps) => {
  const { isMobile, setOpen, setOpenMobile } = useSidebar()

  const handleSelect = (page: GlobalPageKey): void => {
    onSelect(page)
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

      <SidebarContent className="overflow-hidden p-0">
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col pb-4">
            <SidebarGroup>
              <SidebarGroupLabel>全局视角</SidebarGroupLabel>
              <SidebarMenu>
                {GLOBAL_ITEMS.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      isActive={active === item.key}
                      tooltip={item.label}
                      onClick={() => handleSelect(item.key)}
                    >
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </div>
        </ScrollArea>
      </SidebarContent>
    </Sidebar>
  )
}
