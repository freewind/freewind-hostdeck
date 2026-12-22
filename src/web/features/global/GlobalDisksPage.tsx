import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { GlobalHostDisk, GlobalHostSnapshot } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { formatBytes } from "@shared/format"
import { HostIcon } from "@web/components/custom/HostIcon"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { ArrowUpRight, HardDrive, TriangleAlert } from "lucide-react"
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
import { useGlobalOverview } from "./queries"

type ScaleMode = "proportional" | "uniform"

const ALERT_PERCENT = 90

const COLOR_USED_NORMAL_CLASS = "bg-blue-500"
const COLOR_USED_ALERT_CLASS = "bg-destructive"
const COLOR_TRACK_CLASS = "bg-slate-200/80 dark:bg-slate-800"

/**
 * 双维度容量条：
 * - 真实比例模式：外轨道宽度按相对最大值归一化（直观对比盘容量大小），内部填充反映使用率。
 * - 等宽模式：所有外轨道占满 100%，方便看清小容量盘的使用率细节。
 */
const CapacityBar = ({
  totalBytes,
  usedBytes,
  freeBytes,
  usedPercent,
  maxBytes,
  scaleMode,
  subtitle,
  ariaLabel,
}: {
  totalBytes: number
  usedBytes: number
  freeBytes: number
  usedPercent: number
  maxBytes: number
  scaleMode: ScaleMode
  subtitle?: string | null
  ariaLabel: string
}) => {
  const isAlert = usedPercent >= ALERT_PERCENT
  const clampedUsed = Math.max(0, Math.min(100, usedPercent))
  const trackRatio =
    scaleMode === "uniform" || maxBytes <= 0
      ? 100
      : Math.max(0, Math.min(100, (totalBytes / maxBytes) * 100))

  return (
    <div className="min-w-44 space-y-1">
      <div className="w-full" title={ariaLabel}>
        <span className="sr-only">{ariaLabel}</span>
        <div
          aria-hidden="true"
          className={`h-3 overflow-hidden rounded-[3px] ${COLOR_TRACK_CLASS}`}
          style={{
            width: `${trackRatio}%`,
            minWidth: scaleMode === "proportional" ? "8px" : undefined,
          }}
        >
          <div
            className={`h-full transition-all ${
              isAlert ? COLOR_USED_ALERT_CLASS : COLOR_USED_NORMAL_CLASS
            }`}
            style={{ width: `${clampedUsed}%` }}
          />
        </div>
      </div>

      <div className="flex items-baseline justify-between gap-2 font-mono text-[11px] leading-tight whitespace-nowrap tabular-nums">
        <span
          className={
            isAlert
              ? "font-semibold text-destructive"
              : "font-medium text-foreground"
          }
        >
          {clampedUsed.toFixed(1)}%
        </span>
        <span className="text-muted-foreground">
          {formatBytes(usedBytes)} / {formatBytes(totalBytes)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] leading-tight text-muted-foreground">
        <span className="font-mono whitespace-nowrap tabular-nums">
          剩 {formatBytes(freeBytes)}
        </span>
        {subtitle ? (
          <span className="truncate" title={subtitle}>
            {subtitle}
          </span>
        ) : null}
      </div>
    </div>
  )
}

const getHostTotals = (host: GlobalHostSnapshot) => {
  const totalBytes = host.disks.reduce((sum, d) => sum + d.totalBytes, 0)
  const usedBytes = host.disks.reduce((sum, d) => sum + d.usedBytes, 0)
  const freeBytes = host.disks.reduce((sum, d) => sum + d.freeBytes, 0)
  const usedPercent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0
  const alertCount = host.disks.filter(
    (d) => d.usedPercent >= ALERT_PERCENT
  ).length
  return { totalBytes, usedBytes, freeBytes, usedPercent, alertCount }
}

const sortDisks = (disks: readonly GlobalHostDisk[]): GlobalHostDisk[] =>
  [...disks].sort((a, b) => {
    if (a.mount === "/") return -1
    if (b.mount === "/") return 1
    return a.mount.localeCompare(b.mount)
  })

export const GlobalDisksPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { overviewQuery, refresh } = useGlobalOverview()
  const [scaleMode, setScaleMode] = useState<ScaleMode>("proportional")
  const data = overviewQuery.data

  const computed = useMemo(() => {
    if (!data) return null
    const hostTotals = new Map<string, ReturnType<typeof getHostTotals>>()
    const disksByHost = new Map<string, GlobalHostDisk[]>()
    let maxHostTotalBytes = 0
    let maxSingleDiskBytes = 0
    let alertDiskCount = 0
    let hasAnyDisk = false

    for (const host of data.hosts) {
      const totals = getHostTotals(host)
      hostTotals.set(host.id, totals)
      if (totals.totalBytes > maxHostTotalBytes) {
        maxHostTotalBytes = totals.totalBytes
      }
      const sorted = sortDisks(host.disks)
      disksByHost.set(host.id, sorted)
      if (sorted.length > 0) hasAnyDisk = true
      for (const disk of sorted) {
        if (disk.totalBytes > maxSingleDiskBytes) {
          maxSingleDiskBytes = disk.totalBytes
        }
        if (disk.usedPercent >= ALERT_PERCENT) {
          alertDiskCount += 1
        }
      }
    }

    return {
      hasAnyDisk,
      hostTotals,
      disksByHost,
      maxHostTotalBytes,
      maxSingleDiskBytes,
      alertDiskCount,
    }
  }, [data])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <PageHeader title="硬盘空间" loading={overviewQuery.isLoading} />
          {data && computed ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <span>
                {data.summary.onlineHosts}/{data.summary.totalHosts} 台在线 ·{" "}
                {data.disks.length} 个盘
              </span>
              <span>·</span>
              <span className="font-mono">
                {formatBytes(data.summary.usedDiskBytes)} /{" "}
                {formatBytes(data.summary.totalDiskBytes)}
              </span>
              <span>·</span>
              <span className="font-mono">
                剩 {formatBytes(data.summary.freeDiskBytes)}
              </span>
              {computed.alertDiskCount > 0 ? (
                <Badge variant="destructive" className="text-[10px]">
                  {computed.alertDiskCount} 盘 ≥90%
                </Badge>
              ) : null}
            </div>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block size-2.5 rounded-[2px] ${COLOR_USED_NORMAL_CLASS}`}
              />
              已用 &lt;90%
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block size-2.5 rounded-[2px] ${COLOR_USED_ALERT_CLASS}`}
              />
              已用 ≥90%
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className={`inline-block size-2.5 rounded-[2px] ${COLOR_TRACK_CLASS}`}
              />
              未用
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={scaleMode === "proportional" ? "default" : "outline"}
              onClick={() => setScaleMode("proportional")}
            >
              真实比例
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scaleMode === "uniform" ? "default" : "outline"}
              onClick={() => setScaleMode("uniform")}
            >
              等宽
            </Button>
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载硬盘空间失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        {data ? <SkippedHostsAlert hosts={data.hosts} /> : null}

        {overviewQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data && computed ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <table className={MATRIX_TABLE_CLASS}>
                <thead className={MATRIX_THEAD_CLASS}>
                  <tr className="border-b">
                    <th className={MATRIX_CORNER_TH_CLASS}>挂载点 / 汇总</th>
                    {data.hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-52`}
                      >
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            role="img"
                            className={
                              host.reachable
                                ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                : "inline-block size-2 shrink-0 rounded-full bg-destructive"
                            }
                            aria-label={host.reachable ? "在线" : "不可达"}
                          />
                          <HostIcon
                            icon={host.icon}
                            iconColor={host.iconColor}
                            isLocal={host.isLocal}
                            className="size-3.5 shrink-0"
                          />
                          <span className="font-semibold text-foreground">
                            {host.name}
                          </span>
                          {host.isLocal ? (
                            <Badge
                              variant="secondary"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              本机
                            </Badge>
                          ) : null}
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`打开 ${host.name} 磁盘清理`}
                            title="去清理"
                            onClick={() =>
                              onOpenHostFeature(host.id, "cleanup")
                            }
                          >
                            <ArrowUpRight className="size-3.5" />
                          </Button>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                          {host.hostAddress ?? "本地控制端"}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  <tr className="border-b bg-muted/40">
                    <td
                      colSpan={data.hosts.length + 1}
                      className="sticky left-0 z-10 px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground"
                    >
                      整机汇总
                    </td>
                  </tr>

                  <tr className={MATRIX_TR_CLASS}>
                    <td className={MATRIX_ROW_TD_CLASS}>盘数 / 状态</td>
                    {data.hosts.map((host) => {
                      const totals = computed.hostTotals.get(host.id)
                      if (!host.reachable) {
                        return (
                          <td
                            key={host.id}
                            className={`${MATRIX_CELL_CLASS} text-destructive`}
                          >
                            {host.error ?? "不可达"}
                          </td>
                        )
                      }
                      return (
                        <td key={host.id} className={MATRIX_CELL_CLASS}>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono tabular-nums">
                              {host.disks.length} 个盘
                            </span>
                            {totals && totals.alertCount > 0 ? (
                              <Badge
                                variant="destructive"
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {totals.alertCount} 告警
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                      )
                    })}
                  </tr>

                  <tr className={MATRIX_TR_CLASS}>
                    <td className={MATRIX_ROW_TD_CLASS}>总容量 / 使用率</td>
                    {data.hosts.map((host) => {
                      const totals = computed.hostTotals.get(host.id)
                      if (
                        !host.reachable ||
                        !totals ||
                        totals.totalBytes <= 0
                      ) {
                        return (
                          <td
                            key={host.id}
                            className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                          >
                            —
                          </td>
                        )
                      }
                      return (
                        <td key={host.id} className={MATRIX_CELL_CLASS}>
                          <CapacityBar
                            totalBytes={totals.totalBytes}
                            usedBytes={totals.usedBytes}
                            freeBytes={totals.freeBytes}
                            usedPercent={totals.usedPercent}
                            maxBytes={computed.maxHostTotalBytes}
                            scaleMode={scaleMode}
                            ariaLabel={`${host.name} 整机总容量 ${formatBytes(totals.totalBytes)}，使用率 ${totals.usedPercent.toFixed(1)}%`}
                          />
                        </td>
                      )
                    })}
                  </tr>

                  {computed.hasAnyDisk ? (
                    <>
                      <tr className="border-b bg-muted/40">
                        <td
                          colSpan={data.hosts.length + 1}
                          className="sticky left-0 z-10 px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground"
                        >
                          各挂载点
                        </td>
                      </tr>
                      <tr className={MATRIX_TR_CLASS}>
                        <td className={MATRIX_ROW_TD_CLASS}>挂载点</td>
                        {data.hosts.map((host) => {
                          const disks = computed.disksByHost.get(host.id) ?? []
                          if (!host.reachable || disks.length === 0) {
                            return (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                              >
                                —
                              </td>
                            )
                          }
                          return (
                            <td
                              key={host.id}
                              className={`${MATRIX_CELL_CLASS} max-w-72`}
                            >
                              <div className="flex flex-col gap-3">
                                {disks.map((disk) => (
                                  <div
                                    key={disk.mount}
                                    className={
                                      disk.usedPercent >= ALERT_PERCENT
                                        ? "space-y-1 rounded bg-destructive/5 p-1.5"
                                        : "space-y-1"
                                    }
                                  >
                                    <div
                                      className="overflow-x-auto whitespace-nowrap font-mono text-xs font-medium [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                                      title={disk.mount}
                                    >
                                      {disk.mount}
                                    </div>
                                    <CapacityBar
                                      totalBytes={disk.totalBytes}
                                      usedBytes={disk.usedBytes}
                                      freeBytes={disk.freeBytes}
                                      usedPercent={disk.usedPercent}
                                      maxBytes={computed.maxSingleDiskBytes}
                                      scaleMode={scaleMode}
                                      subtitle={
                                        disk.name && disk.name !== disk.mount
                                          ? disk.name
                                          : null
                                      }
                                      ariaLabel={`${host.name} ${disk.mount} 容量 ${formatBytes(disk.totalBytes)}，使用率 ${disk.usedPercent.toFixed(1)}%`}
                                    />
                                  </div>
                                ))}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    </>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
