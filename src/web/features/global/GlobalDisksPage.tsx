import type { GlobalHostDisk, GlobalHostSnapshot } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { formatBytes } from "@shared/format"
import { HostIcon } from "@web/components/custom/HostIcon"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { Skeleton } from "@web/components/ui/skeleton"
import { ArrowUpRight, HardDrive, TriangleAlert } from "lucide-react"
import { useCallback, useState } from "react"
import { formatSampleTime } from "./components"
import { useGlobalOverview } from "./queries"

const BYTES_PER_GB = 1024 ** 3
const CELL_SIZE = 5
const CELL_GAP = 2
const CELL_STEP = CELL_SIZE + CELL_GAP

const COLOR_USED_NORMAL = "#3b82f6"
const COLOR_USED_ALERT = "#ef4444"
const COLOR_FREE = "rgba(148, 163, 184, 0.25)"

type GbPerSquare = 1 | 10 | 100

/**
 * 用单个 Canvas 绘制磁盘容量方块矩阵：
 * 默认 1 格 = 1 GB（与 formatBytes 的 1024 进制一致），所有主机与硬盘保持相同方格尺寸，
 * 一眼即可直观对比不同电脑的磁盘大小、已用比例与 >90% 红色告警。
 */
const DiskBlockGrid = ({
  totalBytes,
  usedBytes,
  isAlert,
  gbPerSquare,
  label,
}: {
  totalBytes: number
  usedBytes: number
  isAlert: boolean
  gbPerSquare: GbPerSquare
  label: string
}) => {
  const unitBytes = BYTES_PER_GB * gbPerSquare
  const totalSquares = Math.max(1, Math.ceil(totalBytes / unitBytes))
  const usedSquares = Math.min(
    totalSquares,
    Math.max(0, Math.round(usedBytes / unitBytes))
  )

  const canvasRef = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return
      const container = canvas.parentElement
      if (!container) return

      const draw = () => {
        const width = Math.max(120, Math.floor(container.clientWidth))
        const cols = Math.max(10, Math.floor((width + CELL_GAP) / CELL_STEP))
        const rows = Math.ceil(totalSquares / cols)
        const drawCols = Math.min(totalSquares, cols)
        const canvasWidth = drawCols * CELL_STEP - CELL_GAP
        const canvasHeight = rows * CELL_STEP - CELL_GAP
        const dpr = window.devicePixelRatio || 1

        canvas.width = Math.ceil(canvasWidth * dpr)
        canvas.height = Math.ceil(canvasHeight * dpr)
        canvas.style.width = `${canvasWidth}px`
        canvas.style.height = `${canvasHeight}px`

        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, canvasWidth, canvasHeight)

        const usedColor = isAlert ? COLOR_USED_ALERT : COLOR_USED_NORMAL
        for (let i = 0; i < totalSquares; i += 1) {
          const col = i % cols
          const row = Math.floor(i / cols)
          ctx.fillStyle = i < usedSquares ? usedColor : COLOR_FREE
          ctx.fillRect(col * CELL_STEP, row * CELL_STEP, CELL_SIZE, CELL_SIZE)
        }
      }

      draw()
      const observer = new ResizeObserver(draw)
      observer.observe(container)
      return () => observer.disconnect()
    },
    [isAlert, totalSquares, usedSquares]
  )

  return (
    <div className="w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${label} 容量方块图：共 ${totalSquares} 格，已用 ${usedSquares} 格，每格约 ${gbPerSquare} GB`}
        className="block"
      />
    </div>
  )
}

const DiskItem = ({
  disk,
  gbPerSquare,
}: {
  disk: GlobalHostDisk
  gbPerSquare: GbPerSquare
}) => {
  const isAlert = disk.usedPercent >= 90
  const unitBytes = BYTES_PER_GB * gbPerSquare
  const totalSquares = Math.max(1, Math.ceil(disk.totalBytes / unitBytes))
  const usedSquares = Math.min(
    totalSquares,
    Math.max(0, Math.round(disk.usedBytes / unitBytes))
  )

  return (
    <div
      className={
        isAlert
          ? "space-y-2 rounded-lg border border-destructive/60 bg-destructive/5 p-3"
          : "space-y-2 rounded-lg border bg-muted/20 p-3"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate font-mono font-medium">{disk.mount}</span>
          {disk.name && disk.name !== disk.mount ? (
            <span className="truncate text-muted-foreground">{disk.name}</span>
          ) : null}
          {isAlert ? (
            <Badge variant="destructive" className="text-[10px]">
              ≥90% 警告
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono whitespace-nowrap">
          <span className={isAlert ? "font-semibold text-destructive" : ""}>
            {disk.usedPercent.toFixed(1)}%
          </span>
          <span className="text-muted-foreground">
            {formatBytes(disk.usedBytes)} / {formatBytes(disk.totalBytes)}
          </span>
          <span className="text-muted-foreground">
            剩 {formatBytes(disk.freeBytes)}
          </span>
        </div>
      </div>

      <DiskBlockGrid
        totalBytes={disk.totalBytes}
        usedBytes={disk.usedBytes}
        isAlert={isAlert}
        gbPerSquare={gbPerSquare}
        label={`${disk.hostName} ${disk.mount}`}
      />

      <div className="text-[11px] text-muted-foreground">
        已用 {usedSquares} 格 / 共 {totalSquares} 格（每格 ≈ {gbPerSquare} GB）
      </div>
    </div>
  )
}

const HostDiskCard = ({
  host,
  gbPerSquare,
  onOpenHostFeature,
}: {
  host: GlobalHostSnapshot
  gbPerSquare: GbPerSquare
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const hasAlert = host.disks.some((disk) => disk.usedPercent >= 90)
  const hostTotal = host.disks.reduce((sum, d) => sum + d.totalBytes, 0)
  const hostUsed = host.disks.reduce((sum, d) => sum + d.usedBytes, 0)

  return (
    <Card className={hasAlert ? "border-destructive/60" : ""}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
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
                className="size-4 shrink-0"
              />
              <CardTitle className="truncate text-base">{host.name}</CardTitle>
              {host.isLocal ? <Badge variant="secondary">本机</Badge> : null}
              {hasAlert ? <Badge variant="destructive">磁盘告警</Badge> : null}
            </div>
            <CardDescription className="flex flex-wrap gap-x-2 font-mono text-xs">
              {host.hostAddress ? <span>{host.hostAddress}</span> : null}
              {host.reachable ? (
                <span>
                  {host.disks.length} 个盘 · {formatBytes(hostUsed)} /{" "}
                  {formatBytes(hostTotal)}
                </span>
              ) : (
                <span className="text-destructive">
                  {host.error ?? "主机不可达"}
                </span>
              )}
            </CardDescription>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenHostFeature(host.id, "cleanup")}
          >
            去清理
            <ArrowUpRight className="size-3.5" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {!host.reachable ? (
          <p className="text-xs text-muted-foreground">
            主机当前不可达，暂无法读取磁盘空间。
          </p>
        ) : host.disks.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            未采集到磁盘挂载信息。
          </p>
        ) : (
          host.disks.map((disk) => (
            <DiskItem
              key={`${host.id}:${disk.mount}`}
              disk={disk}
              gbPerSquare={gbPerSquare}
            />
          ))
        )}
      </CardContent>
    </Card>
  )
}

export const GlobalDisksPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { overviewQuery, refresh } = useGlobalOverview()
  const [gbPerSquare, setGbPerSquare] = useState<GbPerSquare>(1)
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <PageHeader title="硬盘空间" loading={overviewQuery.isLoading} />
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
                className="inline-block size-2.5 rounded-[1px]"
                style={{ backgroundColor: COLOR_USED_NORMAL }}
              />
              已用（&lt;90%）
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-[1px]"
                style={{ backgroundColor: COLOR_USED_ALERT }}
              />
              已用（≥90% 警告）
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-[1px]"
                style={{ backgroundColor: COLOR_FREE }}
              />
              未用
            </span>
          </div>

          <div className="flex items-center gap-1">
            <span>每格</span>
            {([1, 10, 100] as const).map((unit) => (
              <Button
                key={unit}
                size="sm"
                variant={gbPerSquare === unit ? "default" : "outline"}
                onClick={() => setGbPerSquare(unit)}
              >
                {unit}G
              </Button>
            ))}
          </div>
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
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

        {overviewQuery.isLoading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : null}

        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>主机与硬盘总数</CardDescription>
                  <CardTitle className="text-xl font-semibold tabular-nums">
                    {data.summary.onlineHosts} 台 · {data.disks.length} 个盘
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {data.disks.filter((d) => d.usedPercent >= 90).length > 0
                    ? `${data.disks.filter((d) => d.usedPercent >= 90).length} 个盘 ≥ 90%`
                    : "全部硬盘使用率低于 90%"}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>已用 / 总容量（汇总）</CardDescription>
                  <CardTitle className="text-xl font-semibold tabular-nums">
                    {formatBytes(data.summary.usedDiskBytes)} /{" "}
                    {formatBytes(data.summary.totalDiskBytes)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  相同网络共享盘在多台挂载时会分别统计
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>剩余空间（汇总）</CardDescription>
                  <CardTitle className="text-xl font-semibold tabular-nums">
                    {formatBytes(data.summary.freeDiskBytes)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  每格尺寸统一，方格越多代表容量越大
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {data.hosts.map((host) => (
                <HostDiskCard
                  key={host.id}
                  host={host}
                  gbPerSquare={gbPerSquare}
                  onOpenHostFeature={onOpenHostFeature}
                />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
