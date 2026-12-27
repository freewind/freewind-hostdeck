import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import type { GlobalHostSnapshot } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { computeExpiryCountdown } from "@shared/hosts"
import { HostIcon } from "@web/components/custom/HostIcon"
import { ArrowUpRight, ShieldCheck, TriangleAlert } from "lucide-react"
import { useState } from "react"
import {
  formatSampleTime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  SkippedHostsAlert,
} from "./components"
import { useGlobalOverview } from "./queries"

type SecurityRowSpec = {
  id: string
  label: string
  targetFeature: FeatureKey
  read: (host: GlobalHostSnapshot) => {
    text: string
    tone?: "ok" | "warn" | "muted"
  }
}

const SECURITY_ROWS: readonly SecurityRowSpec[] = [
  {
    id: "expiry",
    label: "到期日期",
    targetFeature: "hosts",
    read: (h) => {
      const info = computeExpiryCountdown(h.expiresAt)
      if (!info) return { text: "无到期", tone: "muted" }
      return {
        text: `${info.dateText}（${info.label}）`,
        tone: info.tone === "expired" || info.tone === "urgent" ? "warn" : "ok",
      }
    },
  },
  {
    id: "version",
    label: "HostDeck 版本",
    targetFeature: "hosts",
    read: (h) => {
      if (!h.reachable) return { text: "离线", tone: "muted" }
      if (!h.version) return { text: "未上报版本", tone: "warn" }
      if (h.versionStatus === "match") return { text: h.version, tone: "ok" }
      return {
        text: `${h.version}${h.versionStatus === "outdated" ? "（较旧）" : h.versionStatus === "newer" ? "（较新）" : "（不同）"}`,
        tone: "warn",
      }
    },
  },
  {
    id: "platform",
    label: "系统平台",
    targetFeature: "overview",
    read: (h) => ({ text: h.platform ?? "—", tone: "muted" }),
  },
  {
    id: "ip-forward",
    label: "IP 转发 (ip_forward)",
    targetFeature: "wireguard",
    read: (h) => {
      const val = h.security?.ipForwardEnabled
      if (val === null || val === undefined) return { text: "—", tone: "muted" }
      return { text: val ? "已开启" : "未开启", tone: "muted" }
    },
  },
  {
    id: "wireguard",
    label: "WireGuard",
    targetFeature: "wireguard",
    read: (h) => {
      const s = h.security
      if (!s)
        return {
          text: h.wireguardSupported === false ? "未支持" : "—",
          tone: "muted",
        }
      if (s.wireguardInterfaces === 0) return { text: "无接口", tone: "muted" }
      const ok = s.wireguardActive === s.wireguardInterfaces
      return {
        text: `${s.wireguardActive}/${s.wireguardInterfaces} 接口 · ${s.wireguardPeersOnline}/${s.wireguardPeersTotal} 在线`,
        tone: ok ? "ok" : "warn",
      }
    },
  },
  {
    id: "xray",
    label: "Xray 服务",
    targetFeature: "xray",
    read: (h) => {
      const state = h.security?.xrayServiceState
      if (!state) return { text: "未安装", tone: "muted" }
      return {
        text: state === "active" ? "运行中" : state,
        tone: state === "active" ? "ok" : "warn",
      }
    },
  },
  {
    id: "hysteria2",
    label: "Hysteria2 服务",
    targetFeature: "hysteria2",
    read: (h) => {
      const state = h.security?.hysteria2ServiceState
      if (state === undefined) return { text: "—", tone: "muted" }
      if (!state) return { text: "未安装", tone: "muted" }
      return {
        text: state === "active" ? "运行中" : state,
        tone: state === "active" ? "ok" : "warn",
      }
    },
  },
  {
    id: "congestion-control",
    label: "拥塞控制 / qdisc",
    targetFeature: "hysteria2",
    read: (h) => {
      const cc = h.security?.congestionControl
      const qdisc = h.security?.defaultQdisc
      if (!cc) return { text: "—", tone: "muted" }
      const ok = cc === "bbr" && qdisc === "fq"
      return {
        text: `${cc} / ${qdisc ?? "—"}`,
        tone: ok ? "ok" : "warn",
      }
    },
  },
  {
    id: "net-buffers",
    label: "rmem_max / wmem_max",
    targetFeature: "hysteria2",
    read: (h) => {
      const r = h.security?.rmemMaxBytes
      const w = h.security?.wmemMaxBytes
      if (!r || !w) return { text: "—", tone: "muted" }
      const fmt = (n: number) =>
        n >= 1024 ** 2
          ? `${Math.round((n / 1024 ** 2) * 10) / 10}M`
          : `${Math.round(n / 1024)}K`
      return {
        text: `${fmt(r)} / ${fmt(w)}`,
        tone: r >= 8 * 1024 ** 2 ? "ok" : "warn",
      }
    },
  },
  {
    id: "tcp-retrans",
    label: "TCP 累计重传率",
    targetFeature: "xray",
    read: (h) => {
      const pct = h.security?.tcpRetransPercent
      if (pct === null || pct === undefined) return { text: "—", tone: "muted" }
      return {
        text: `${pct.toFixed(2)}%`,
        tone: pct >= 3 ? "warn" : "ok",
      }
    },
  },
  {
    id: "journald",
    label: "journald 占用 / 上限",
    targetFeature: "wireguard",
    read: (h) => {
      const usage = h.security?.journaldUsageText
      const max = h.security?.journaldMaxUse
      if (!usage && !max) return { text: "—", tone: "muted" }
      return {
        text: `${usage ?? "—"} / ${max ?? "默认"}`,
        tone: max ? "ok" : "warn",
      }
    },
  },
  {
    id: "fail2ban",
    label: "fail2ban 防爆破",
    targetFeature: "ssh-security",
    read: (h) => {
      const s = h.security
      if (!s?.fail2banServiceState) return { text: "未安装", tone: "muted" }
      if (s.fail2banServiceState !== "active") {
        return { text: s.fail2banServiceState, tone: "warn" }
      }
      return {
        text:
          s.fail2banBannedCount > 0
            ? `运行中（封禁 ${s.fail2banBannedCount}）`
            : "运行中（0 封禁）",
        tone: s.fail2banBannedCount > 0 ? "warn" : "ok",
      }
    },
  },
  {
    id: "ssh-password",
    label: "SSH 密码登录",
    targetFeature: "ssh-security",
    read: (h) => {
      const val = h.security?.sshPasswordAuth
      if (!val) return { text: "—", tone: "muted" }
      if (val === "no") return { text: "已禁用", tone: "ok" }
      return { text: val === "yes" ? "允许" : val, tone: "warn" }
    },
  },
  {
    id: "ssh-root",
    label: "SSH Root 登录",
    targetFeature: "ssh-security",
    read: (h) => {
      const val = h.security?.sshPermitRootLogin
      if (!val) return { text: "—", tone: "muted" }
      if (val === "no") return { text: "已禁用", tone: "ok" }
      return { text: val, tone: val === "yes" ? "warn" : "muted" }
    },
  },
  {
    id: "nftables",
    label: "nftables 防火墙",
    targetFeature: "firewall",
    read: (h) => {
      const state = h.security?.nftablesServiceState
      if (!state) return { text: "未安装", tone: "muted" }
      return {
        text: state === "active" ? "运行中" : state,
        tone: state === "active" ? "ok" : "warn",
      }
    },
  },
]

export const GlobalSecurityPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { overviewQuery, refresh } = useGlobalOverview()
  const [onlyDiff, setOnlyDiff] = useState(false)
  const data = overviewQuery.data
  const hosts = data?.hosts ?? []

  const rows = SECURITY_ROWS.filter((row) => {
    if (!onlyDiff) return true
    const values = new Set(
      hosts.filter((h) => h.reachable && !h.error).map((h) => row.read(h).text)
    )
    return values.size > 1
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="size-4" />
          <PageHeader title="安全基线" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant={onlyDiff ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyDiff((prev) => !prev)}
            >
              {onlyDiff ? "显示全部项" : "仅看差异项"}
            </Button>
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载安全基线失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {overviewQuery.isLoading ? <Skeleton className="h-72 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <Table className={MATRIX_TABLE_CLASS}>
                <TableHeader className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-36`}>
                      基线项
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-40`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenHostFeature(host.id, "ssh-security")
                          }
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <StatusDot
                              role="img"
                              tone={host.reachable ? "success" : "destructive"}
                              aria-label={host.reachable ? "在线" : "不可达"}
                            />
                            <HostIcon
                              icon={host.icon}
                              iconColor={host.iconColor}
                              isLocal={host.isLocal}
                            />
                            <span className="truncate">{host.name}</span>
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            {host.reachable
                              ? (host.hostAddress ?? "本地控制端")
                              : (host.error ?? "不可达")}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <tr key={row.id} className={MATRIX_TR_CLASS}>
                      <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                      {hosts.map((host) => {
                        const cell = row.read(host)
                        return (
                          <td key={host.id} className={MATRIX_CELL_CLASS}>
                            {cell.tone === "warn" ? (
                              <Badge variant="destructive">{cell.text}</Badge>
                            ) : cell.tone === "ok" ? (
                              <Badge variant="outline">{cell.text}</Badge>
                            ) : (
                              <span className="text-muted-foreground">
                                {cell.text}
                              </span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
