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
} from "@web/components/ui/sidebar"
import {
  Activity,
  Blocks,
  Bot,
  ChartLine,
  CircuitBoard,
  Container,
  Cpu,
  Database,
  EthernetPort,
  FolderTree,
  Gauge,
  Globe,
  type LucideIcon,
  MessagesSquare,
  Phone,
  Router,
  Server,
  Settings,
  ShieldCheck,
  TrendingUp,
  Wifi,
} from "lucide-react"

/** 功能菜单的唯一清单；新增功能只在这里加一项。 */
export type FeatureKey =
  | "overview"
  | "files"
  | "disk-growth"
  | "processes"
  | "traffic"
  | "ports"
  | "frp"
  | "caddy"
  | "system-services"
  | "pi"
  | "flclash"
  | "docker"
  | "database"
  | "hardware"
  | "mcp-servers"
  | "ai-topics"
  | "ai-call"
  | "permissions"
  | "hosts"

type FeatureItem = {
  key: FeatureKey
  label: string
  icon: LucideIcon
}

/** 所有功能统一作为一级菜单平铺展示。 */
const FEATURES: FeatureItem[] = [
  { key: "overview", label: "概览", icon: Gauge },
  { key: "files", label: "文件管理", icon: FolderTree },
  { key: "disk-growth", label: "磁盘增长", icon: TrendingUp },
  { key: "processes", label: "进程管理", icon: Cpu },
  { key: "traffic", label: "流量监控", icon: ChartLine },
  { key: "ports", label: "端口管理", icon: EthernetPort },
  { key: "docker", label: "Docker", icon: Container },
  { key: "database", label: "数据库", icon: Database },
  { key: "pi", label: "Pi Agent", icon: Bot },
  { key: "ai-topics", label: "AI 话题", icon: MessagesSquare },
  { key: "ai-call", label: "AI 通话", icon: Phone },
  { key: "mcp-servers", label: "MCP Servers", icon: Blocks },
  { key: "hardware", label: "硬件", icon: CircuitBoard },
  { key: "frp", label: "FRP 内网穿透", icon: Globe },
  { key: "caddy", label: "Caddy 网关", icon: Router },
  { key: "system-services", label: "系统服务", icon: Activity },
  { key: "permissions", label: "权限矩阵", icon: ShieldCheck },
  { key: "flclash", label: "FlClash", icon: Wifi },
  { key: "hosts", label: "主机设置", icon: Server },
]

type AppSidebarProps = {
  active: FeatureKey
  onSelect: (key: FeatureKey) => void
}

export const AppSidebar = (props: AppSidebarProps) => {
  const { active, onSelect } = props

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Settings className="size-4" />
          <span className="text-sm font-medium group-data-[collapsible=icon]:hidden">
            Computer Manager
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>功能</SidebarGroupLabel>
          <SidebarMenu>
            {FEATURES.map((feature) => (
              <SidebarMenuItem key={feature.key}>
                <SidebarMenuButton
                  isActive={active === feature.key}
                  tooltip={feature.label}
                  onClick={() => onSelect(feature.key)}
                >
                  <feature.icon />
                  <span>{feature.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
