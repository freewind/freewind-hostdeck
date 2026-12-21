import type { GlobalAlert, GlobalAlertAction } from "@shared/api-contract"
import { Progress } from "@web/components/ui/progress"

export const formatUptime = (seconds: number | null): string => {
  if (seconds === null) return "—"
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`
  return `${mins} 分钟`
}

export const formatSampleTime = (ms: number): string =>
  new Date(ms).toLocaleTimeString("zh-CN", { hour12: false })

export const severityBadge = (severity: GlobalAlert["severity"]) => {
  if (severity === "critical") {
    return { label: "严重", variant: "destructive" as const }
  }
  if (severity === "warning") {
    return { label: "警告", variant: "secondary" as const }
  }
  return { label: "提示", variant: "outline" as const }
}

export const actionLabel = (
  action: GlobalAlertAction
): { button: string; title: string; desc: string } => {
  switch (action.kind) {
    case "unban_fail2ban":
      return {
        button: `解封 ${action.ip}`,
        title: `确认解封 ${action.ip}？`,
        desc: `这会在对应主机的 fail2ban jail「${action.jail}」中移除该 IP 的封禁。`,
      }
    case "restart_xray":
      return {
        button: "重启 Xray",
        title: "确认重启 Xray 服务？",
        desc: "这会仅重启该主机的 xray.service，期间经该节点的代理连接会短暂断开。",
      }
    case "restart_wireguard":
      return {
        button: `重启 ${action.name}`,
        title: `确认重启 WireGuard 接口 ${action.name}？`,
        desc: `这会仅重启该主机的 wg-quick@${action.name}，隧道会短暂重连。`,
      }
  }
}

export const DiskBar = ({
  percent,
  level,
}: {
  percent: number
  level: "ok" | "warn" | "critical"
}) => (
  <div className="flex min-w-28 items-center gap-2">
    <Progress
      value={percent}
      className={
        level === "critical"
          ? "h-2 flex-1 [&>[data-slot=progress-indicator]]:bg-destructive"
          : level === "warn"
            ? "h-2 flex-1 [&>[data-slot=progress-indicator]]:bg-amber-500"
            : "h-2 flex-1"
      }
    />
    <span
      className={
        level === "critical"
          ? "w-11 text-right font-mono text-xs font-medium text-destructive"
          : level === "warn"
            ? "w-11 text-right font-mono text-xs font-medium text-amber-600 dark:text-amber-400"
            : "w-11 text-right font-mono text-xs text-muted-foreground"
      }
    >
      {percent.toFixed(0)}%
    </span>
  </div>
)
