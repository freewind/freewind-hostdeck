import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type {
  MihomoErrorBreakdownItem,
  MihomoErrorOverview,
  MihomoErrorRecentResponse,
} from "@shared/api-contract"
import {
  describeError,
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

type ErrorsTabProps = {
  overview: MihomoErrorOverview | undefined
  recent: MihomoErrorRecentResponse | undefined
  isPending: boolean
  isError: boolean
  error: Error | null
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onFilterChain: (chain: string) => void
  onFilterTarget: (target: string) => void
  onFilterKind: (kind: string) => void
}

const KIND_LABELS: Record<string, string> = {
  timeout: "超时",
  refused: "拒绝连接",
  reset: "连接重置",
  dns: "DNS 失败",
  other: "其他",
}

const formatAxisTime = (ts: number, bucketSeconds: number): string => {
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  if (bucketSeconds >= 86400) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`
}

const ErrorRankingCard = ({
  title,
  description,
  items,
  totalErrors,
  formatName,
  onSelect,
}: {
  title: string
  description: string
  items: MihomoErrorBreakdownItem[]
  totalErrors: number
  formatName?: (name: string) => string
  onSelect: (name: string) => void
}) => (
  <Card size="sm" className="min-w-0">
    <CardHeader>
      <CardTitle className="text-sm">{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
    </CardHeader>
    <CardContent>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">当前条件暂无异常</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const pct =
              totalErrors > 0
                ? Math.min(
                    100,
                    Math.round((item.errorCount / totalErrors) * 100)
                  )
                : 0
            const label = formatName ? formatName(item.name) : item.name
            return (
              <button
                key={item.name}
                type="button"
                className="w-full space-y-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/60"
                onClick={() => onSelect(item.name)}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium">{label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.errorCount} 次
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-destructive/75"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </CardContent>
  </Card>
)

export const ErrorsTab = ({
  overview,
  recent,
  isPending,
  isError,
  error,
  page,
  pageSize,
  onPageChange,
  onFilterChain,
  onFilterTarget,
  onFilterKind,
}: ErrorsTabProps) => {
  const total = recent?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  if (isPending) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>
          读取连接异常失败：{describeError(error)}
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm">
            连接异常趋势（总计 {overview?.totalErrors ?? 0} 次）
          </CardTitle>
          <CardDescription>
            采集自 Mihomo /logs?level=warning 中的超时、拒绝连接、重置与 DNS
            失败
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!overview || overview.series.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              当前时间窗口内暂无连接异常记录
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overview.series}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis
                    dataKey="ts"
                    tickFormatter={(v) =>
                      formatAxisTime(Number(v), overview.bucketSeconds)
                    }
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip
                    labelFormatter={(v) =>
                      formatAxisTime(Number(v), overview.bucketSeconds)
                    }
                    formatter={(value) => [Number(value ?? 0), "异常次数"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="errorCount"
                    stroke="#ef4444"
                    fill="#ef4444"
                    fillOpacity={0.2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <ErrorRankingCard
          title="Top 报错节点"
          description="点击节点筛选最近报错明细"
          items={overview?.topChains ?? []}
          totalErrors={overview?.totalErrors ?? 0}
          onSelect={onFilterChain}
        />
        <ErrorRankingCard
          title="Top 报错目标"
          description="点击目标地址筛选"
          items={overview?.topTargets ?? []}
          totalErrors={overview?.totalErrors ?? 0}
          onSelect={onFilterTarget}
        />
        <ErrorRankingCard
          title="错误类型分布"
          description="点击类型筛选"
          items={overview?.byKind ?? []}
          totalErrors={overview?.totalErrors ?? 0}
          formatName={(k) => KIND_LABELS[k] ?? k}
          onSelect={onFilterKind}
        />
      </div>

      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm">最近原始报错明细（{total}）</CardTitle>
          <CardDescription>保留最近 1,000 条 Mihomo 错误日志</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!recent || recent.records.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              当前筛选条件下暂无原始报错日志
            </p>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {recent.records.map((rec) => (
                  <div
                    key={rec.id}
                    className="space-y-1.5 rounded-lg border p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="destructive" className="text-[11px]">
                        {KIND_LABELS[rec.errorKind] ?? rec.errorKind}
                      </Badge>
                      <span
                        className="text-muted-foreground tabular-nums"
                        title={formatTimestamp(rec.ts)}
                      >
                        {formatRelativeAge(rec.ts)}
                      </span>
                    </div>
                    <div className="font-medium break-all">{rec.target}</div>
                    <div className="text-muted-foreground break-all">
                      节点：{rec.chain}
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground break-all">
                      {rec.message}
                    </p>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>时间</TableHead>
                      <TableHead>类型</TableHead>
                      <TableHead>节点</TableHead>
                      <TableHead>目标</TableHead>
                      <TableHead>原始信息</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recent.records.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell
                          className="whitespace-nowrap text-xs text-muted-foreground tabular-nums"
                          title={formatTimestamp(rec.ts)}
                        >
                          {formatRelativeAge(rec.ts)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="destructive" className="text-[11px]">
                            {KIND_LABELS[rec.errorKind] ?? rec.errorKind}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{rec.chain}</TableCell>
                        <TableCell className="max-w-xs truncate font-mono text-xs">
                          {rec.target}
                        </TableCell>
                        <TableCell className="max-w-md truncate font-mono text-[11px] text-muted-foreground">
                          {rec.message}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
                  <span>
                    第 {page + 1} / {totalPages} 页
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page === 0}
                      onClick={() => onPageChange(Math.max(0, page - 1))}
                    >
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page + 1 >= totalPages}
                      onClick={() => onPageChange(page + 1)}
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
