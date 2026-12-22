import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type {
  MihomoTrafficBreakdownItem,
  MihomoTrafficOverview,
} from "@shared/api-contract"
import {
  describeError,
  formatBytes,
  formatRelativeAge,
  formatTimestamp,
} from "@shared/format"
import { Badge } from "@web/components/ui/badge"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"

type OverviewTabProps = {
  overview: MihomoTrafficOverview | undefined
  isPending: boolean
  isError: boolean
  error: Error | null
  onSelectTarget: (target: string) => void
  onFilterSource: (sourceIp: string) => void
  onFilterProvider: (provider: string) => void
  onFilterChain: (chain: string) => void
  onFilterRule: (rule: string) => void
}

const formatAxisTime = (ts: number, bucketSeconds: number): string => {
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  if (bucketSeconds >= 86400) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`
}

const RankingCard = ({
  title,
  description,
  items,
  totalBytes,
  showMetaBadges = false,
  onSelect,
}: {
  title: string
  description: string
  items: MihomoTrafficBreakdownItem[]
  totalBytes: number
  showMetaBadges?: boolean
  onSelect: (name: string) => void
}) => (
  <Card size="sm" className="min-w-0">
    <CardHeader>
      <CardTitle className="text-sm">{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
    </CardHeader>
    <CardContent>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">当前条件暂无数据</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const pct =
              totalBytes > 0
                ? Math.min(
                    100,
                    Math.round((item.totalBytes / totalBytes) * 100)
                  )
                : 0
            const providers = item.providers ?? []
            const chains = item.chains ?? []
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => onSelect(item.name)}
                className="block w-full rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-muted/50"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate font-mono font-medium">
                    {item.name}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {formatBytes(item.totalBytes)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max(pct, 2)}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    ↓{formatBytes(item.downloadBytes)} ↑
                    {formatBytes(item.uploadBytes)} · {pct}%
                  </span>
                </div>
                {(showMetaBadges &&
                  (providers.length > 0 || chains.length > 0)) ||
                item.lastSeenAt > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {showMetaBadges
                        ? providers.map((provider) => (
                            <Badge
                              key={`p:${provider}`}
                              variant="outline"
                              className="text-[10px]"
                            >
                              订阅：{provider}
                            </Badge>
                          ))
                        : null}
                      {showMetaBadges
                        ? chains.map((chain) => (
                            <Badge
                              key={`c:${chain}`}
                              variant="secondary"
                              className="text-[10px]"
                            >
                              节点：{chain}
                            </Badge>
                          ))
                        : null}
                    </div>
                    {item.lastSeenAt > 0 ? (
                      <span
                        title={formatTimestamp(item.lastSeenAt)}
                        className="ml-auto text-[11px] text-muted-foreground tabular-nums"
                      >
                        最近 {formatRelativeAge(item.lastSeenAt)}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </button>
            )
          })}
        </div>
      )}
    </CardContent>
  </Card>
)

export const OverviewTab = ({
  overview,
  isPending,
  isError,
  error,
  onSelectTarget,
  onFilterSource,
  onFilterProvider,
  onFilterChain,
  onFilterRule,
}: OverviewTabProps) => {
  if (isPending) {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          读取流量总览失败：{describeError(error)}
        </AlertDescription>
      </Alert>
    )
  }

  if (!overview) return null

  const globalTotal = overview.globalUploadBytes + overview.globalDownloadBytes
  const capturedTotal =
    overview.capturedUploadBytes + overview.capturedDownloadBytes
  const coveragePct =
    globalTotal > 0 ? Math.min(100, (capturedTotal / globalTotal) * 100) : null

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card size="sm">
          <CardHeader>
            <CardDescription>区间总流量（筛选后）</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {formatBytes(overview.totalBytes)}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline">
              下载 {formatBytes(overview.downloadBytes)}
            </Badge>
            <Badge variant="outline">
              上传 {formatBytes(overview.uploadBytes)}
            </Badge>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>目标地址与终端</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {overview.uniqueTargets} 个地址
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.uniqueSources} 台来源设备 · 捕获 {overview.connCount}{" "}
            次新建连接
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>Mihomo 全局流量</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {formatBytes(globalTotal)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            ↓{formatBytes(overview.globalDownloadBytes)} ↑
            {formatBytes(overview.globalUploadBytes)}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>快照捕获覆盖率</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              {coveragePct === null ? "—" : `${coveragePct.toFixed(1)}%`}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {coveragePct === null
              ? "尚无流量基线"
              : "已记录明细 / Mihomo 全局总量"}
          </CardContent>
        </Card>
      </div>

      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm">流量趋势</CardTitle>
          <CardDescription>
            按{overview.bucketSeconds >= 86400 ? "天" : "小时"}
            汇总上传与下载字节数
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.series.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              当前时间范围内暂无记录，请确认采集服务正在运行且路由器有代理流量
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={overview.series}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis
                    dataKey="ts"
                    tickFormatter={(v) =>
                      formatAxisTime(Number(v), overview.bucketSeconds)
                    }
                    tick={{ fontSize: 11 }}
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={(v) => formatBytes(Number(v))}
                    tick={{ fontSize: 11 }}
                    width={68}
                  />
                  <Tooltip
                    labelFormatter={(v) =>
                      formatAxisTime(Number(v), overview.bucketSeconds)
                    }
                    formatter={(value, name) => [
                      formatBytes(Number(value ?? 0)),
                      name === "downloadBytes" ? "下载" : "上传",
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="downloadBytes"
                    stackId="1"
                    stroke="#2563eb"
                    fill="#3b82f6"
                    fillOpacity={0.25}
                  />
                  <Area
                    type="monotone"
                    dataKey="uploadBytes"
                    stackId="1"
                    stroke="#16a34a"
                    fill="#22c55e"
                    fillOpacity={0.25}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <RankingCard
          title="Top 10 目标地址"
          description="展示所属订阅与出站节点，点击查看分时趋势与来源分布"
          items={overview.topTargets}
          totalBytes={overview.totalBytes}
          showMetaBadges
          onSelect={onSelectTarget}
        />
        <RankingCard
          title="Top 10 订阅消耗"
          description="点击订阅可加入多选筛选"
          items={overview.topProviders}
          totalBytes={overview.totalBytes}
          onSelect={onFilterProvider}
        />
        <RankingCard
          title="Top 10 出站节点"
          description="点击节点可加入多选筛选"
          items={overview.topChains}
          totalBytes={overview.totalBytes}
          onSelect={onFilterChain}
        />
        <RankingCard
          title="Top 10 来源设备"
          description="点击设备 IP 可应用过滤条件"
          items={overview.topSources}
          totalBytes={overview.totalBytes}
          onSelect={onFilterSource}
        />
        <RankingCard
          title="Top 10 命中规则"
          description="点击规则可按命中规则过滤"
          items={overview.topRules}
          totalBytes={overview.totalBytes}
          onSelect={onFilterRule}
        />
      </div>
    </div>
  )
}
