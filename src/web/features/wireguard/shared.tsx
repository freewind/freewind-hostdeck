import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type {
  JournaldSummary,
  NetworkTuning,
  XrayInboundSummary,
} from "@shared/api-contract"
import {
  CheckCircle2,
  Gauge,
  ScrollText,
  Shield,
  ShieldAlert,
} from "lucide-react"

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

export const formatBufferBytes = (bytes: number | null | undefined): string => {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return "—"
  }
  if (bytes >= 1024 ** 2) {
    const mb = bytes / 1024 ** 2
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`
  }
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

const MetricItem = ({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: string
  hint?: string
  tone?: "ok" | "warn" | "default"
}) => (
  <div className="space-y-1 rounded-lg border p-3">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-sm font-medium">{value}</span>
      {tone === "ok" ? (
        <Badge
          variant="outline"
          className="text-emerald-600 dark:text-emerald-400"
        >
          已优化
        </Badge>
      ) : tone === "warn" ? (
        <Badge variant="destructive">偏保守/偏高</Badge>
      ) : null}
    </div>
    {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
  </div>
)

/** 内核网络调优（BBR/qdisc/缓冲/重传率）与 journald 日志上限摘要。 */
export const HostTuningSection = ({
  tuning,
  journald,
}: {
  tuning?: NetworkTuning
  journald?: JournaldSummary
}) => {
  if (!tuning && !journald) return null

  const ccOk = tuning?.congestionControl === "bbr"
  const qdiscOk = tuning?.defaultQdisc === "fq"
  const rmemOk = (tuning?.rmemMax ?? 0) >= 8 * 1024 * 1024
  const tcpWmemOk = (tuning?.tcpWmemMax ?? 0) >= 8 * 1024 * 1024
  const retransHigh = (tuning?.tcpRetransPercent ?? 0) >= 3

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {tuning ? (
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Gauge className="size-4" />
              内核网络调优与 TCP 传输健康
            </CardTitle>
            <CardDescription>
              直接读取当前主机 /proc/sys 与 /proc/net
              实时状态，辅助判断是否受到缓冲或重传瓶颈限制。
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricItem
              label="拥塞控制 / 队列调度"
              value={`${tuning.congestionControl ?? "—"} / ${tuning.defaultQdisc ?? "—"}`}
              tone={
                tuning.congestionControl === null
                  ? "default"
                  : ccOk && qdiscOk
                    ? "ok"
                    : "warn"
              }
              hint="跨境高 RTT 建议 bbr / fq"
            />
            <MetricItem
              label="rmem_max / wmem_max"
              value={`${formatBufferBytes(tuning.rmemMax)} / ${formatBufferBytes(tuning.wmemMax)}`}
              tone={
                tuning.rmemMax === null ? "default" : rmemOk ? "ok" : "warn"
              }
              hint="影响 UDP / QUIC / WireGuard 吞吐上限"
            />
            <MetricItem
              label="tcp_rmem / tcp_wmem 上限"
              value={`${formatBufferBytes(tuning.tcpRmemMax)} / ${formatBufferBytes(tuning.tcpWmemMax)}`}
              tone={
                tuning.tcpWmemMax === null
                  ? "default"
                  : tcpWmemOk
                    ? "ok"
                    : "warn"
              }
              hint="高 BDP 线路建议 ≥ 8～16 MB"
            />
            <MetricItem
              label="TCP 累计重传率"
              value={
                tuning.tcpRetransPercent === null
                  ? "—"
                  : `${tuning.tcpRetransPercent.toFixed(2)}%`
              }
              tone={
                tuning.tcpRetransPercent === null
                  ? "default"
                  : retransHigh
                    ? "warn"
                    : "ok"
              }
              hint={
                tuning.tcpRetransSegs !== null && tuning.tcpOutSegs !== null
                  ? `重传 ${tuning.tcpRetransSegs.toLocaleString()} / 出站 ${tuning.tcpOutSegs.toLocaleString()}${tuning.tcpTimeouts !== null ? ` · 超时 ${tuning.tcpTimeouts.toLocaleString()}` : ""}`
                  : "开机以来累计"
              }
            />
            <MetricItem
              label="tcp_slow_start_after_idle"
              value={
                tuning.tcpSlowStartAfterIdle === null
                  ? "—"
                  : tuning.tcpSlowStartAfterIdle
                    ? "1（开启）"
                    : "0（已关闭）"
              }
              tone={
                tuning.tcpSlowStartAfterIdle === null
                  ? "default"
                  : tuning.tcpSlowStartAfterIdle
                    ? "warn"
                    : "ok"
              }
              hint="关闭后空闲连接恢复无需重新慢启动"
            />
            <MetricItem
              label="tcp_mtu_probing"
              value={
                tuning.tcpMtuProbing === null
                  ? "—"
                  : String(tuning.tcpMtuProbing)
              }
              hint="1 可避免跨国 PMTUD 黑洞"
            />
            <MetricItem
              label="tcp_fastopen"
              value={
                tuning.tcpFastopen === null ? "—" : String(tuning.tcpFastopen)
              }
              hint="3 同时启用客户端与服务端 TFO"
            />
            <MetricItem
              label="netdev_max_backlog"
              value={
                tuning.netdevMaxBacklog === null
                  ? "—"
                  : tuning.netdevMaxBacklog.toLocaleString()
              }
              hint="网卡软中断接收队列深度"
            />
          </CardContent>
        </Card>
      ) : null}

      {journald ? (
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScrollText className="size-4" />
              journald 系统日志容量与上限
            </CardTitle>
            <CardDescription>
              汇总 /etc/systemd/journald.conf 与 drop-in
              配置，防止代理/系统日志撑爆根分区。
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricItem
              label="当前磁盘占用"
              value={journald.diskUsageText ?? "—"}
            />
            <MetricItem
              label="SystemMaxUse（磁盘上限）"
              value={journald.systemMaxUse ?? "未配置（默认）"}
              tone={journald.systemMaxUse ? "ok" : "warn"}
            />
            <MetricItem
              label="RuntimeMaxUse（内存上限）"
              value={journald.runtimeMaxUse ?? "未配置（默认）"}
            />
            <MetricItem
              label="MaxRetentionSec（保留时长）"
              value={journald.maxRetentionSec ?? "未配置（默认）"}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
