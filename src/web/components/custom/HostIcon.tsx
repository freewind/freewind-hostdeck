import type { HostIconColorKey, HostIconKey } from "@shared/hosts"
import {
  Apple,
  Bot,
  Camera,
  Cast,
  CircuitBoard,
  Cloud,
  CloudCog,
  CodeXml,
  Container,
  Cpu,
  Database,
  Gamepad2,
  Globe,
  HardDrive,
  Home,
  Laptop,
  Lock,
  Monitor,
  MonitorSmartphone,
  Network,
  PcCase,
  Printer,
  RadioTower,
  Router,
  Server,
  Shield,
  Smartphone,
  Speaker,
  Tablet,
  Terminal,
  Tv,
  TvMinimalPlay,
  Usb,
  Watch,
  Wifi,
} from "lucide-react"
import type { ComponentType } from "react"

type HostIconComponent = ComponentType<{
  className?: string
  "aria-hidden"?: boolean | "true" | "false"
}>

// lucide-react 未收录 Android 品牌轮廓，这里按 Lucide 24x24 线性风格补齐。
export const AndroidIcon: HostIconComponent = ({
  className,
  "aria-hidden": hidden,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden={hidden}
  >
    <title>Android</title>
    <path d="M5 16v-1a7 7 0 0 1 14 0v1a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Z" />
    <path d="m7.5 6.5 1.5 2" />
    <path d="m16.5 6.5-1.5 2" />
    <path d="M9.5 13h.01" />
    <path d="M14.5 13h.01" />
    <path d="M5 14h14" />
  </svg>
)

export const HOST_ICON_MAP: Record<HostIconKey, HostIconComponent> = {
  server: Server,
  laptop: Laptop,
  desktop: Monitor,
  "pc-case": PcCase,
  cpu: Cpu,
  "circuit-board": CircuitBoard,
  terminal: Terminal,
  code: CodeXml,
  container: Container,
  database: Database,
  bot: Bot,
  home: Home,
  android: AndroidIcon,
  ios: Apple,
  smartphone: Smartphone,
  tablet: Tablet,
  "tv-box": TvMinimalPlay,
  tv: Tv,
  emulator: MonitorSmartphone,
  watch: Watch,
  gamepad: Gamepad2,
  camera: Camera,
  speaker: Speaker,
  printer: Printer,
  router: Router,
  wifi: Wifi,
  network: Network,
  cast: Cast,
  "radio-tower": RadioTower,
  globe: Globe,
  cloud: Cloud,
  "cloud-cog": CloudCog,
  shield: Shield,
  lock: Lock,
  "hard-drive": HardDrive,
  usb: Usb,
}

export const HOST_ICON_LABELS: Record<HostIconKey, string> = {
  server: "服务器",
  laptop: "笔记本",
  desktop: "台式机",
  "pc-case": "工作站 / 机箱",
  cpu: "主机 / 芯片",
  "circuit-board": "开发板 / 树莓派",
  terminal: "终端",
  code: "开发机",
  container: "容器 / Docker",
  database: "数据库",
  bot: "AI / 机器人",
  home: "家庭设备",
  android: "Android",
  ios: "iOS / Apple",
  smartphone: "手机",
  tablet: "平板",
  "tv-box": "电视盒子",
  tv: "电视 / 大屏",
  emulator: "模拟器 / 多端",
  watch: "手表 / 穿戴",
  gamepad: "游戏机",
  camera: "摄像头 / 监控",
  speaker: "音箱 / 音频",
  printer: "打印机",
  router: "路由器",
  wifi: "无线 / AP",
  network: "交换机 / 组网",
  cast: "投屏 / 串流",
  "radio-tower": "代理 / 基站",
  globe: "公网节点",
  cloud: "云主机",
  "cloud-cog": "云服务",
  shield: "安全 / 网关",
  lock: "加密 / VPN",
  "hard-drive": "NAS / 存储",
  usb: "外置盘 / USB",
}

export const HOST_ICON_GROUPS: ReadonlyArray<{
  label: string
  keys: readonly HostIconKey[]
}> = [
  {
    label: "电脑与服务器",
    keys: [
      "server",
      "laptop",
      "desktop",
      "pc-case",
      "cpu",
      "circuit-board",
      "terminal",
      "code",
      "container",
      "database",
      "bot",
      "home",
    ],
  },
  {
    label: "移动与影音",
    keys: [
      "android",
      "ios",
      "smartphone",
      "tablet",
      "tv-box",
      "tv",
      "emulator",
      "watch",
      "gamepad",
      "camera",
      "speaker",
      "printer",
    ],
  },
  {
    label: "网络与存储",
    keys: [
      "router",
      "wifi",
      "network",
      "cast",
      "radio-tower",
      "globe",
      "cloud",
      "cloud-cog",
      "shield",
      "lock",
      "hard-drive",
      "usb",
    ],
  },
]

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
  offline = false,
  className = "size-3.5 shrink-0",
}: {
  icon?: string | null
  iconColor?: string | null
  isLocal?: boolean
  /** 为 true 时将图标置灰褪色并叠加右下角离线红点；默认 false 不改变既有外观。 */
  offline?: boolean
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
  if (!offline) {
    return <Icon aria-hidden="true" className={`${className} ${colorClass}`} />
  }
  return (
    <span
      data-slot="host-icon-offline"
      role="img"
      aria-label="离线"
      className="relative inline-flex shrink-0 items-center justify-center"
    >
      <Icon
        aria-hidden="true"
        className={`${className} ${colorClass} opacity-40 grayscale`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-destructive ring-[1.5px] ring-background"
      />
    </span>
  )
}
