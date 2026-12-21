import type { HostIconColorKey, HostIconKey } from "@shared/hosts"
import {
  Cloud,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Home,
  Laptop,
  type LucideIcon,
  Monitor,
  Router,
  Server,
  Shield,
  Terminal,
} from "lucide-react"

export const HOST_ICON_MAP: Record<HostIconKey, LucideIcon> = {
  server: Server,
  laptop: Laptop,
  desktop: Monitor,
  cpu: Cpu,
  router: Router,
  "hard-drive": HardDrive,
  cloud: Cloud,
  globe: Globe,
  shield: Shield,
  terminal: Terminal,
  database: Database,
  home: Home,
}

export const HOST_ICON_LABELS: Record<HostIconKey, string> = {
  server: "服务器",
  laptop: "笔记本",
  desktop: "台式机",
  cpu: "主机 / 芯片",
  router: "路由器",
  "hard-drive": "NAS / 存储",
  cloud: "云主机",
  globe: "公网节点",
  shield: "安全 / 网关",
  terminal: "终端",
  database: "数据库",
  home: "家庭设备",
}

export const HOST_ICON_COLOR_CLASSES: Record<HostIconColorKey, string> = {
  default: "text-muted-foreground",
  slate: "text-slate-600 dark:text-slate-300",
  blue: "text-blue-600 dark:text-blue-400",
  sky: "text-sky-600 dark:text-sky-400",
  cyan: "text-cyan-600 dark:text-cyan-400",
  emerald: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  orange: "text-orange-600 dark:text-orange-400",
  rose: "text-rose-600 dark:text-rose-400",
  purple: "text-purple-600 dark:text-purple-400",
}

export const HOST_ICON_DOT_CLASSES: Record<HostIconColorKey, string> = {
  default: "bg-muted-foreground",
  slate: "bg-slate-500",
  blue: "bg-blue-500",
  sky: "bg-sky-500",
  cyan: "bg-cyan-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  orange: "bg-orange-500",
  rose: "bg-rose-500",
  purple: "bg-purple-500",
}

export const HOST_ICON_COLOR_LABELS: Record<HostIconColorKey, string> = {
  default: "默认",
  slate: "石板灰",
  blue: "蓝色",
  sky: "天蓝",
  cyan: "青色",
  emerald: "翠绿",
  amber: "琥珀",
  orange: "橙色",
  rose: "玫红",
  purple: "紫色",
}

export const HostIcon = ({
  icon,
  iconColor,
  isLocal = false,
  className = "size-3.5 shrink-0",
}: {
  icon?: string | null
  iconColor?: string | null
  isLocal?: boolean
  className?: string
}) => {
  const Icon =
    icon && icon in HOST_ICON_MAP
      ? HOST_ICON_MAP[icon as HostIconKey]
      : isLocal
        ? Laptop
        : Server
  const colorClass =
    iconColor && iconColor in HOST_ICON_COLOR_CLASSES
      ? HOST_ICON_COLOR_CLASSES[iconColor as HostIconColorKey]
      : HOST_ICON_COLOR_CLASSES.default
  return <Icon aria-hidden="true" className={`${className} ${colorClass}`} />
}
