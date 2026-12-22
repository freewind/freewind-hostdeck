import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Progress } from "@freewind-ui/primitives/progress"
import type { GlobalAlert, GlobalAlertAction } from "@shared/api-contract"
import { TriangleAlert } from "lucide-react"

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

/** 在全局矩阵/汇总页统一注明采集失败被跳过的主机与部分缺失告警。 */
export const SkippedHostsAlert = ({
  hosts,
}: {
  hosts: readonly {
    id: string
    name: string
    reachable: boolean
    error: string | null
    warnings?: readonly string[]
  }[]
}) => {
  const notes: string[] = []
  let skippedCount = 0
  for (const host of hosts) {
    if (!host.reachable || host.error !== null) {
      skippedCount += 1
      notes.push(`${host.name}：${host.error ?? "不可达"}（已跳过）`)
    } else if (host.warnings && host.warnings.length > 0) {
      notes.push(`${host.name}：${host.warnings.join("；")}`)
    }
  }
  if (notes.length === 0) return null
  return (
    <Alert>
      <TriangleAlert className="size-4" />
      <AlertTitle>
        {skippedCount > 0
          ? `已跳过 ${skippedCount} 台异常主机${notes.length > skippedCount ? "，另有部分主机信息未完全获取" : ""}`
          : "部分主机信息未完全获取"}
      </AlertTitle>
      <AlertDescription className="text-xs">
        {notes.join(" | ")}
      </AlertDescription>
    </Alert>
  )
}

/**
 * 全局对比大表（双向 sticky：顶部表头 + 左侧首列）统一容器与样式。
 * 直接使用原生 table，绕开 shadcn Table 内置 overflow-x-auto 包装层对 sticky top-0 的裁切。
 */
export const MATRIX_BODY_CLASS =
  "flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden p-4"
export const MATRIX_CARD_CLASS =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card"
export const MATRIX_SCROLL_CLASS = "min-h-0 min-w-0 flex-1 overflow-auto"
export const MATRIX_TABLE_CLASS = "w-max min-w-full border-collapse text-xs"
export const MATRIX_THEAD_CLASS =
  "sticky top-0 z-20 bg-background shadow-[0_1px_0_0_var(--color-border)]"
export const MATRIX_CORNER_TH_CLASS =
  "sticky left-0 top-0 z-30 bg-background px-3 py-2 text-left font-medium text-muted-foreground shadow-[1px_0_0_0_var(--color-border)] whitespace-nowrap"
export const MATRIX_COL_TH_CLASS =
  "bg-background px-3 py-2 text-left align-top font-medium"
export const MATRIX_ROW_TD_CLASS =
  "sticky left-0 z-10 bg-background px-3 py-2 font-medium shadow-[1px_0_0_0_var(--color-border)] whitespace-nowrap"
export const MATRIX_CELL_CLASS = "px-3 py-2 align-top text-xs"
export const MATRIX_TR_CLASS =
  "border-b transition-colors last:border-b-0 hover:bg-muted/40"

/** 多条目单元格：每行一项，隐藏滚动条但可向右拖选/横划看全文（hover 亦可看完整值）。 */
export const MatrixLines = ({
  text,
  mono,
}: {
  text: string
  mono?: boolean
}) => {
  if (text === "—") {
    return <span className="text-muted-foreground">—</span>
  }
  const lines = text.split("\n").filter((line) => line.length > 0)
  const seen = new Map<string, number>()
  const keyed = lines.map((line) => {
    const count = (seen.get(line) ?? 0) + 1
    seen.set(line, count)
    return { key: count === 1 ? line : `${line}#${count}`, line }
  })
  return (
    <div
      className={
        mono ? "flex flex-col gap-0.5 font-mono" : "flex flex-col gap-0.5"
      }
    >
      {keyed.map(({ key, line }) => (
        <div
          key={key}
          className="overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          title={line}
        >
          {line}
        </div>
      ))}
    </div>
  )
}
