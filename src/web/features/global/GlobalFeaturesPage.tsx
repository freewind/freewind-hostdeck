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
import type { GlobalFeatureEntry } from "@shared/api-contract"
import { FEATURE_KEYS, type FeatureKey } from "@shared/features"
import {
  ArrowUpRight,
  Blocks,
  Laptop,
  Server,
  TriangleAlert,
} from "lucide-react"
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
import { useGlobalFeatures } from "./queries"

const KNOWN_FEATURE_SET = new Set<string>(FEATURE_KEYS)

type FeatureRow = {
  key: string
  label: string
  byHost: Map<string, GlobalFeatureEntry>
}

const cellStatus = (entry: GlobalFeatureEntry | undefined): string => {
  if (!entry) return "—"
  if (entry.enabled) return "已启用"
  if (entry.available) return "已关闭"
  return "不可用"
}

export const GlobalFeaturesPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { featuresQuery, refresh } = useGlobalFeatures()
  const [onlyDiff, setOnlyDiff] = useState(false)
  const data = featuresQuery.data
  const hosts = data?.hosts ?? []

  const rows = useMemo<FeatureRow[]>(() => {
    const map = new Map<string, FeatureRow>()
    for (const host of hosts) {
      for (const feat of host.features) {
        let row = map.get(feat.key)
        if (!row) {
          row = {
            key: feat.key,
            label: feat.label,
            byHost: new Map(),
          }
          map.set(feat.key, row)
        }
        row.byHost.set(host.id, feat)
      }
    }
    return [...map.values()].filter((row) => {
      if (!onlyDiff) return true
      const values = new Set(
        hosts
          .filter((h) => h.reachable && !h.error)
          .map((h) => cellStatus(row.byHost.get(h.id)))
      )
      return values.size > 1
    })
  }, [hosts, onlyDiff])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Blocks className="size-4" />
          <PageHeader title="功能矩阵" loading={featuresQuery.isLoading} />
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
              loading={featuresQuery.isFetching}
              disabled={featuresQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {featuresQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载功能矩阵失败</AlertTitle>
            <AlertDescription>
              {featuresQuery.error instanceof Error
                ? featuresQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {featuresQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <Table className={MATRIX_TABLE_CLASS}>
                <TableHeader className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-40`}>
                      功能模块
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-36`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenHostFeature(host.id, "hosts")}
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
                              : (host.osLabel ?? host.platform ?? "—")}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <tr key={row.key} className={MATRIX_TR_CLASS}>
                      <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                      {hosts.map((host) => {
                        const entry = row.byHost.get(host.id)
                        if (!entry) {
                          return (
                            <td
                              key={host.id}
                              className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                            >
                              —
                            </td>
                          )
                        }
                        if (entry.enabled) {
                          return (
                            <td key={host.id} className={MATRIX_CELL_CLASS}>
                              {KNOWN_FEATURE_SET.has(row.key) ? (
                                <Badge
                                  variant="outline"
                                  className="cursor-pointer"
                                  onClick={() =>
                                    onOpenHostFeature(
                                      host.id,
                                      row.key as FeatureKey
                                    )
                                  }
                                >
                                  已启用
                                </Badge>
                              ) : (
                                <Badge variant="outline">已启用</Badge>
                              )}
                            </td>
                          )
                        }
                        if (entry.available) {
                          return (
                            <td key={host.id} className={MATRIX_CELL_CLASS}>
                              <Badge variant="secondary">已关闭</Badge>
                            </td>
                          )
                        }
                        return (
                          <td
                            key={host.id}
                            title={entry.reason ?? undefined}
                            className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                          >
                            —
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
