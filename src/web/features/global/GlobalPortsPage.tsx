import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { GlobalPortEntry } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { ArrowUpRight, Laptop, Plug, Server, TriangleAlert } from "lucide-react"
import { useMemo, useState } from "react"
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
import { useGlobalPorts } from "./queries"

type PortRow = {
  key: string
  protocol: "TCP" | "UDP"
  port: number
  byHost: Map<string, GlobalPortEntry>
  hasExposed: boolean
}

export const GlobalPortsPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { portsQuery, refresh } = useGlobalPorts()
  const [onlyExposed, setOnlyExposed] = useState(false)
  const data = portsQuery.data
  const hosts = data?.hosts ?? []

  const rows = useMemo<PortRow[]>(() => {
    const map = new Map<string, PortRow>()
    for (const host of hosts) {
      for (const entry of host.ports) {
        const key = `${entry.protocol}:${entry.port}`
        let row = map.get(key)
        if (!row) {
          row = {
            key,
            protocol: entry.protocol,
            port: entry.port,
            byHost: new Map(),
            hasExposed: false,
          }
          map.set(key, row)
        }
        row.byHost.set(host.id, entry)
        if (entry.exposed) row.hasExposed = true
      }
    }
    const list = [...map.values()]
      .filter((r) => !onlyExposed || r.hasExposed)
      .sort((a, b) => {
        if (a.port !== b.port) return a.port - b.port
        return a.protocol.localeCompare(b.protocol)
      })
    return list
  }, [hosts, onlyExposed])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Plug className="size-4" />
          <PageHeader title="端口矩阵" loading={portsQuery.isLoading} />
          {data ? <Badge variant="secondary">{rows.length} 项</Badge> : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant={onlyExposed ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyExposed((prev) => !prev)}
            >
              {onlyExposed ? "显示全部端口" : "仅全网卡暴露"}
            </Button>
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={portsQuery.isFetching}
              disabled={portsQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {portsQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载端口矩阵失败</AlertTitle>
            <AlertDescription>
              {portsQuery.error instanceof Error
                ? portsQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {portsQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <table className={MATRIX_TABLE_CLASS}>
                <thead className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-28`}>
                      端口
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-40`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenHostFeature(host.id, "network")}
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <span
                              role="img"
                              className={
                                host.reachable
                                  ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                  : "inline-block size-2 shrink-0 rounded-full bg-destructive"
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
                            {host.reachable
                              ? `${host.ports.length} 个监听`
                              : (host.error ?? "不可达")}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className={MATRIX_TR_CLASS}>
                      <td className={`${MATRIX_ROW_TD_CLASS} font-mono`}>
                        <span>{row.port}</span>
                        <span className="ml-1.5 text-[10px] text-muted-foreground">
                          {row.protocol}
                        </span>
                      </td>
                      {hosts.map((host) => {
                        if (!host.reachable) {
                          return (
                            <td
                              key={host.id}
                              className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                            >
                              离线
                            </td>
                          )
                        }
                        const entry = row.byHost.get(host.id)
                        if (!entry) {
                          return (
                            <td
                              key={host.id}
                              className={`${MATRIX_CELL_CLASS} text-muted-foreground/50`}
                            >
                              —
                            </td>
                          )
                        }
                        return (
                          <td key={host.id} className={MATRIX_CELL_CLASS}>
                            <div className="flex flex-col gap-0.5 text-xs">
                              <span className="truncate font-medium">
                                {entry.processName}
                              </span>
                              <div className="flex flex-wrap items-center gap-1">
                                <Badge
                                  variant={
                                    entry.exposed ? "secondary" : "outline"
                                  }
                                  className="font-mono text-[10px]"
                                >
                                  {entry.exposed ? "全网卡" : entry.address}
                                </Badge>
                              </div>
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
