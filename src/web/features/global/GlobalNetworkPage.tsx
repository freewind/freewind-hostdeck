import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import type { GlobalNetworkHost } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import {
  ArrowUpRight,
  Globe,
  Laptop,
  Server,
  TriangleAlert,
} from "lucide-react"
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
  MatrixLines,
  SkippedHostsAlert,
} from "./components"
import { useGlobalNetwork } from "./queries"

type NetworkRowSpec = {
  id: string
  label: string
  mono?: boolean
  read: (host: GlobalNetworkHost) => string
}

const joinOrDash = (items: string[]): string =>
  items.length > 0 ? items.join("\n") : "—"

const NETWORK_ROWS: readonly NetworkRowSpec[] = [
  {
    id: "platform",
    label: "系统 / 管理后端",
    mono: true,
    read: (h) =>
      h.platform ? `${h.platform}${h.backend ? ` (${h.backend})` : ""}` : "—",
  },
  {
    id: "hostname",
    label: "主机名",
    mono: true,
    read: (h) => h.hostname ?? "—",
  },
  {
    id: "gateways",
    label: "默认网关",
    mono: true,
    read: (h) => joinOrDash(h.defaultGateways),
  },
  {
    id: "dns",
    label: "DNS 服务器",
    mono: true,
    read: (h) => joinOrDash(h.dnsServers),
  },
  {
    id: "dns-search",
    label: "DNS 搜索域",
    mono: true,
    read: (h) => joinOrDash(h.dnsSearch),
  },
  {
    id: "tunnels",
    label: "隧道网卡（WG / TUN）",
    mono: true,
    read: (h) => joinOrDash(h.tunnelInterfaces),
  },
  {
    id: "ipv4",
    label: "全部 IPv4 地址",
    mono: true,
    read: (h) =>
      joinOrDash(
        h.interfaces.flatMap((i) => i.ipv4.map((ip) => `${i.name}: ${ip}`))
      ),
  },
  {
    id: "ipv6",
    label: "公网 / 全局 IPv6",
    mono: true,
    read: (h) =>
      joinOrDash(
        h.interfaces.flatMap((i) => i.ipv6.map((ip) => `${i.name}: ${ip}`))
      ),
  },
  {
    id: "mtu",
    label: "网卡 MTU / MAC",
    mono: true,
    read: (h) =>
      joinOrDash(
        h.interfaces.map(
          (i) =>
            `${i.name}${i.mtu ? ` · MTU ${i.mtu}` : ""}${i.mac ? ` · ${i.mac}` : ""}`
        )
      ),
  },
]

export const GlobalNetworkPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { networkQuery, refresh } = useGlobalNetwork()
  const [onlyDiff, setOnlyDiff] = useState(false)
  const data = networkQuery.data
  const hosts = data?.hosts ?? []

  const rows = NETWORK_ROWS.filter((row) => {
    if (!onlyDiff) return true
    const values = new Set(
      hosts.filter((h) => h.reachable && !h.error).map((h) => row.read(h))
    )
    return values.size > 1
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Globe className="size-4" />
          <PageHeader title="网络配置" loading={networkQuery.isLoading} />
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
              loading={networkQuery.isFetching}
              disabled={networkQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {networkQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载网络配置失败</AlertTitle>
            <AlertDescription>
              {networkQuery.error instanceof Error
                ? networkQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {networkQuery.isLoading ? <Skeleton className="h-80 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <Table className={MATRIX_TABLE_CLASS}>
                <TableHeader className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-40`}>
                      配置项
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-52`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenHostFeature(host.id, "network")}
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <StatusDot
                              role="img"
                              tone={
                                host.reachable && !host.error
                                  ? "success"
                                  : "destructive"
                              }
                              aria-label={host.reachable ? "在线" : "不可达"}
                            />
                            {host.isLocal ? (
                              <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Server className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate">{host.name}</span>
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            {host.error
                              ? host.error
                              : (host.hostAddress ?? "本地控制端")}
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
                      {hosts.map((host) => (
                        <td
                          key={host.id}
                          className={`${MATRIX_CELL_CLASS} max-w-64`}
                        >
                          <MatrixLines text={row.read(host)} mono={row.mono} />
                        </td>
                      ))}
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
