import { Badge } from "@freewind-ui/primitives/badge"
import type { XrayInboundSummary } from "@shared/api-contract"
import { CheckCircle2, Shield, ShieldAlert } from "lucide-react"

export const formatAge = (seconds: number | null): string => {
  if (seconds === null) return "从未握手"
  if (seconds < 60) return `${seconds} 秒前`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`
  return `${Math.floor(seconds / 86400)} 天前`
}

export const serviceBadgeVariant = (
  state: string
): "default" | "secondary" | "destructive" | "outline" => {
  if (state === "active") return "default"
  if (state === "failed") return "destructive"
  return "secondary"
}

export const serviceStateLabel = (state: string): string => {
  switch (state) {
    case "active":
      return "运行中"
    case "inactive":
      return "未运行"
    case "failed":
      return "异常"
    case "not_installed":
      return "未安装"
    default:
      return state
  }
}

const isPrivateAddress = (address: string | null): boolean => {
  if (!address) return false
  return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
}

export const explainInbound = (inbound: XrayInboundSummary): string => {
  if (inbound.protocol === "vless" && inbound.security === "reality") {
    const isV6 = inbound.listen?.includes(":")
    return isV6
      ? "加密代理节点（VLESS + REALITY），仅监听 IPv6，公网 IPv4 无法探测；缺私钥/UUID/ShortId 会静默伪装回源。"
      : "加密代理节点（VLESS + REALITY），供支持的客户端连接。"
  }
  if (inbound.protocol === "socks" && isPrivateAddress(inbound.listen)) {
    return "仅监听内网或回环地址的 SOCKS5 入口，不暴露到公网。"
  }
  return `${inbound.protocol.toUpperCase()} 入站监听`
}

export const SecurityCheckRow = ({
  label,
  value,
  good,
  hint,
}: {
  label: string
  value: string
  good: boolean | null
  hint: string
}) => (
  <div className="flex flex-col gap-1 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="space-y-0.5">
      <div className="flex items-center gap-2 text-sm font-medium">
        {good === true ? (
          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
        ) : good === false ? (
          <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
        ) : (
          <Shield className="size-4 text-muted-foreground" />
        )}
        <span>{label}</span>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
    <Badge
      variant={good === false ? "destructive" : "outline"}
      className="w-fit shrink-0"
    >
      {value}
    </Badge>
  </div>
)
