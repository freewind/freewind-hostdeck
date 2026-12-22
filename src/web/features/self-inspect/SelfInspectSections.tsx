import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Progress } from "@freewind-ui/primitives/progress"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  SelfInspectDatabase,
  SelfInspectLogduck,
  SelfInspectLogduckEntry,
  SelfInspectLogduckInstance,
  SelfInspectLogduckStat,
  SelfInspectOverview,
} from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import type { SelfInspectHours, SelfInspectLevel } from "./queries"

export const formatDurationSeconds = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—"
  const total = Math.floor(seconds)
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3_600)
  const minutes = Math.floor((total % 3_600) / 60)
  const secs = total % 60
  if (days > 0) return `${days}天 ${hours}时`
  if (hours > 0) return `${hours}时 ${minutes}分`
  if (minutes > 0) return `${minutes}分 ${secs}秒`
  return `${secs}秒`
}

export const formatSilentMs = (silentMs: number | null): string => {
  if (silentMs === null || !Number.isFinite(silentMs) || silentMs < 0) {
    return "—"
  }
  if (silentMs < 1_000) return `${Math.round(silentMs)} ms`
  return formatDurationSeconds(silentMs / 1_000)
}

export const formatDurationMs = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms)) return "—"
  if (ms >= 1_000) return `${(ms / 1_000).toFixed(2)} s`
  return `${Math.round(ms)} ms`
}

export const formatLogTimeMs = (timestampMs: number): string => {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "—"
  const date = new Date(timestampMs)
  const pad = (value: number): string => String(value).padStart(2, "0")
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export const toPercent = (value: number, total: number): number => {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((value / total) * 100)))
}

const instanceStateBadgeVariant = (
  state: string
): "default" | "secondary" | "destructive" | "outline" => {
  const normalized = state.toLowerCase()
  if (normalized === "online" || normalized === "ok") return "secondary"
  if (normalized === "stale" || normalized === "degraded") return "outline"
  if (normalized === "offline" || normalized === "error") return "destructive"
  return "outline"
}

const levelBadgeVariant = (
  level: string
): "default" | "secondary" | "destructive" | "outline" => {
  const normalized = level.toLowerCase()
  if (normalized === "error" || normalized === "fatal") return "destructive"
  if (normalized === "warn" || normalized === "warning") return "secondary"
  return "outline"
}

const DetailRow = (props: { label: string; value: string; mono?: boolean }) => (
  <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
    <span className="shrink-0 text-muted-foreground">{props.label}</span>
    <span
      className={
        props.mono
          ? "truncate text-right font-mono text-xs tabular-nums"
          : "truncate text-right tabular-nums"
      }
      title={props.value}
    >
      {props.value}
    </span>
  </div>
)

type OverviewSectionProps = {
  overview: SelfInspectOverview
  logduck: SelfInspectLogduck | undefined
  logduckLoading: boolean
  isDesktop: boolean
}

export const OverviewSection = ({
  overview,
  logduck,
  logduckLoading,
  isDesktop,
}: OverviewSectionProps) => {
  const { runtime } = overview
  const heapPercent = toPercent(runtime.heapUsedBytes, runtime.heapTotalBytes)
  const totalDirBytes = overview.directories.reduce(
    (sum, item) => sum + item.totalBytes,
    0
  )
  const totalDirFiles = overview.directories.reduce(
    (sum, item) => sum + item.fileCount,
    0
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">进程与运行环境</CardTitle>
            <CardDescription>
              当前实例基础信息（采样于 {formatLogTimeMs(overview.collectedAt)}）
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            <DetailRow label="应用版本" value={runtime.appVersion} mono />
            <DetailRow
              label="运行模式"
              value={
                runtime.isRouterBundle
                  ? `router-bundle · ${runtime.nodeEnv}`
                  : runtime.nodeEnv
              }
              mono
            />
            <DetailRow label="进程 PID" value={String(runtime.pid)} mono />
            <DetailRow label="Node 版本" value={runtime.nodeVersion} mono />
            <DetailRow
              label="主机 / 平台"
              value={`${runtime.hostname} (${runtime.platform}/${runtime.arch})`}
            />
            <DetailRow
              label="进程运行时长"
              value={formatDurationSeconds(runtime.processUptimeSeconds)}
            />
            <DetailRow
              label="系统运行时长"
              value={formatDurationSeconds(runtime.osUptimeSeconds)}
            />
            <DetailRow
              label="活跃资源 / TCP"
              value={`${runtime.activeHandles} / ${runtime.activeSockets}`}
              mono
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">内存与日志队列</CardTitle>
            <CardDescription>
              V8 堆使用率 {heapPercent}% · 离线缓存目录{" "}
              {formatBytes(totalDirBytes)}（{totalDirFiles} 个文件）
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>Heap Used / Total</span>
                <span>
                  {formatBytes(runtime.heapUsedBytes)} /{" "}
                  {formatBytes(runtime.heapTotalBytes)}
                </span>
              </div>
              <Progress value={heapPercent} aria-label="V8 堆内存使用率" />
            </div>
            <div className="divide-y">
              <DetailRow
                label="RSS（常驻内存）"
                value={formatBytes(runtime.rssBytes)}
                mono
              />
              <DetailRow
                label="External"
                value={formatBytes(runtime.externalBytes)}
                mono
              />
              <DetailRow
                label="ArrayBuffers"
                value={formatBytes(runtime.arrayBuffersBytes)}
                mono
              />
              <DetailRow
                label="LogDuck 上报"
                value={runtime.logduckConfigured ? "已配置" : "未配置"}
              />
              <DetailRow
                label="LogDuck 待发日志"
                value={`${runtime.logduckPendingCount} 条`}
                mono
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">局域网多实例对比</CardTitle>
          <CardDescription>
            来源：LogDuck 心跳（freewind-hostdeck）
          </CardDescription>
        </CardHeader>
        <CardContent>
          {logduckLoading && !logduck ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Spinner />
              <span>正在读取实例心跳…</span>
            </div>
          ) : !logduck?.configured ? (
            <Alert>
              <AlertTitle>未配置 LogDuck</AlertTitle>
              <AlertDescription>
                当前实例未设置 LOGDUCK_URL 环境变量，无法对比局域网多实例状态。
              </AlertDescription>
            </Alert>
          ) : !logduck.reachable ? (
            <Alert variant="destructive">
              <AlertTitle>LogDuck 不可达</AlertTitle>
              <AlertDescription>
                {logduck.error ?? "连接 LogDuck 服务失败"}
              </AlertDescription>
            </Alert>
          ) : logduck.instances.length === 0 ? (
            <Empty className="py-6">
              <EmptyHeader>
                <EmptyTitle>暂无实例心跳记录</EmptyTitle>
                <EmptyDescription>
                  LogDuck 暂未收到 freewind-hostdeck 的实例心跳。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : isDesktop ? (
            <InstancesTable instances={logduck.instances} />
          ) : (
            <InstancesCards instances={logduck.instances} />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

const InstancesTable = ({
  instances,
}: {
  instances: SelfInspectLogduckInstance[]
}) => (
  <div className="overflow-x-auto">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>实例</TableHead>
          <TableHead>状态</TableHead>
          <TableHead>版本</TableHead>
          <TableHead>
            <div className="flex justify-end">运行时长</div>
          </TableHead>
          <TableHead>
            <div className="flex justify-end">距上次心跳</div>
          </TableHead>
          <TableHead>
            <div className="flex justify-end">内存</div>
          </TableHead>
          <TableHead>
            <div className="flex justify-end">句柄</div>
          </TableHead>
          <TableHead>
            <div className="flex justify-end">待发日志</div>
          </TableHead>
          <TableHead>
            <div className="flex justify-end">连接</div>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {instances.map((item) => (
          <TableRow key={item.instanceId}>
            <TableCell className="font-mono text-xs">
              {item.instanceId}
            </TableCell>
            <TableCell>
              <Badge variant={instanceStateBadgeVariant(item.state)}>
                {item.state || item.status || "未知"}
              </Badge>
            </TableCell>
            <TableCell className="font-mono text-xs">
              {item.version || "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {formatDurationSeconds(item.uptimeSec)}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {formatSilentMs(item.silentMs)}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {item.memMb === null ? "—" : `${Math.round(item.memMb)} MB`}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {item.activeHandles ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {item.pendingLogs ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {item.activeConns ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </div>
)

const InstancesCards = ({
  instances,
}: {
  instances: SelfInspectLogduckInstance[]
}) => (
  <div className="space-y-2.5">
    {instances.map((item) => (
      <div
        key={item.instanceId}
        className="space-y-1.5 rounded-lg border p-3 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono font-medium">
            {item.instanceId}
          </span>
          <Badge variant={instanceStateBadgeVariant(item.state)}>
            {item.state || item.status || "未知"}
          </Badge>
        </div>
        <div className="truncate font-mono text-muted-foreground">
          {item.version || "—"}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground tabular-nums">
          <span>运行：{formatDurationSeconds(item.uptimeSec)}</span>
          <span>静默：{formatSilentMs(item.silentMs)}</span>
          <span>
            内存：{item.memMb === null ? "—" : `${Math.round(item.memMb)} MB`}
          </span>
          <span>句柄：{item.activeHandles ?? "—"}</span>
          <span>待发：{item.pendingLogs ?? "—"}</span>
          <span>连接：{item.activeConns ?? "—"}</span>
        </div>
      </div>
    ))}
  </div>
)

const DatabaseCard = ({ database }: { database: SelfInspectDatabase }) => {
  const totalBytes = database.sizeBytes + database.walBytes + database.shmBytes
  const totalRows = database.tables.reduce(
    (sum, item) => sum + item.rowCount,
    0
  )

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">{database.label}</CardTitle>
            <CardDescription className="font-mono text-xs">
              {database.fileName}
            </CardDescription>
          </div>
          <Badge variant={database.exists ? "secondary" : "outline"}>
            {database.exists ? formatBytes(totalBytes) : "文件不存在"}
          </Badge>
        </div>
        {database.exists ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground tabular-nums">
            <span>主库 {formatBytes(database.sizeBytes)}</span>
            <span>WAL {formatBytes(database.walBytes)}</span>
            <span>SHM {formatBytes(database.shmBytes)}</span>
            <span>
              {database.tableCount} 张表 · {totalRows.toLocaleString()} 行
            </span>
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        {!database.exists ? (
          <div className="py-3 text-xs text-muted-foreground">
            尚未生成该 SQLite 数据库文件。
          </div>
        ) : database.tables.length === 0 ? (
          <div className="py-3 text-xs text-muted-foreground">
            当前数据库暂无业务表。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>表名</TableHead>
                  <TableHead>
                    <div className="flex justify-end">行数</div>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {database.tables.map((table) => (
                  <TableRow key={table.name}>
                    <TableCell className="font-mono text-xs">
                      {table.name}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {table.rowCount.toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export const StorageSection = ({
  overview,
}: {
  overview: SelfInspectOverview
}) => {
  const maxDirBytes = Math.max(
    1,
    ...overview.directories.map((item) => item.totalBytes)
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {overview.databases.map((db) => (
          <DatabaseCard key={db.key} database={db} />
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">运行目录占用</CardTitle>
          <CardDescription>最多递归统计 6 层文件</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {overview.directories.map((dir) => (
            <div key={dir.key} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {dir.label}
                  </div>
                  <div className="truncate font-mono text-xs text-muted-foreground">
                    {dir.key}
                  </div>
                </div>
                <Badge variant={dir.exists ? "secondary" : "outline"}>
                  {dir.exists ? formatBytes(dir.totalBytes) : "不存在"}
                </Badge>
              </div>
              <Progress
                value={dir.exists ? toPercent(dir.totalBytes, maxDirBytes) : 0}
                aria-label={`${dir.label} 占比`}
              />
              <div className="text-xs text-muted-foreground tabular-nums">
                {dir.exists
                  ? `${dir.fileCount.toLocaleString()} 个文件`
                  : "目录尚未创建"}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

const HOURS_OPTIONS: readonly SelfInspectHours[] = [1, 6, 24, 72, 168]
const HOURS_LABELS: Record<SelfInspectHours, string> = {
  1: "1 小时",
  6: "6 小时",
  24: "24 小时",
  72: "3 天",
  168: "7 天",
}

const LEVEL_OPTIONS: readonly SelfInspectLevel[] = ["all", "warn", "error"]
const LEVEL_LABELS: Record<SelfInspectLevel, string> = {
  all: "全部级别",
  warn: "警告+",
  error: "仅错误",
}

type LogduckSectionProps = {
  data: SelfInspectLogduck | undefined
  isLoading: boolean
  isFetching: boolean
  error: unknown
  hours: SelfInspectHours
  level: SelfInspectLevel
  onHoursChange: (hours: SelfInspectHours) => void
  onLevelChange: (level: SelfInspectLevel) => void
  isDesktop: boolean
}

export const LogduckSection = ({
  data,
  isLoading,
  isFetching,
  error,
  hours,
  level,
  onHoursChange,
  onLevelChange,
  isDesktop,
}: LogduckSectionProps) => (
  <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <Tabs
        value={String(hours)}
        onValueChange={(value) => {
          const parsed = Number(value) as SelfInspectHours
          if (HOURS_OPTIONS.includes(parsed)) onHoursChange(parsed)
        }}
      >
        <TabsList className="max-w-full overflow-x-auto">
          {HOURS_OPTIONS.map((item) => (
            <TabsTrigger key={item} value={String(item)}>
              {HOURS_LABELS[item]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Tabs
        value={level}
        onValueChange={(value) => {
          if (LEVEL_OPTIONS.includes(value as SelfInspectLevel)) {
            onLevelChange(value as SelfInspectLevel)
          }
        }}
      >
        <TabsList className="max-w-full overflow-x-auto">
          {LEVEL_OPTIONS.map((item) => (
            <TabsTrigger key={item} value={item}>
              {LEVEL_LABELS[item]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isFetching && !isLoading ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          更新中…
        </span>
      ) : null}
    </div>

    {error ? (
      <Alert variant="destructive">
        <AlertTitle>读取 LogDuck 数据失败</AlertTitle>
        <AlertDescription>{describeError(error)}</AlertDescription>
      </Alert>
    ) : isLoading && !data ? (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Spinner />
        <span>正在从 LogDuck 拉取观测数据…</span>
      </div>
    ) : !data?.configured ? (
      <Alert>
        <AlertTitle>未配置 LogDuck</AlertTitle>
        <AlertDescription>
          请先设置服务端环境变量 LOGDUCK_URL
          后再查看慢操作、高频操作与异常日志。
        </AlertDescription>
      </Alert>
    ) : !data.reachable ? (
      <Alert variant="destructive">
        <AlertTitle>LogDuck 不可达</AlertTitle>
        <AlertDescription>
          {data.error ?? "无法连接到 LogDuck 服务"}
        </AlertDescription>
      </Alert>
    ) : (
      <>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SlowOpsCard items={data.slowOps} isDesktop={isDesktop} />
          <HotOpsCard items={data.hotOps} isDesktop={isDesktop} />
        </div>
        <RecentIssuesCard
          items={data.recentIssues}
          hours={hours}
          level={level}
          isDesktop={isDesktop}
        />
      </>
    )}
  </div>
)

const SlowOpsCard = ({
  items,
  isDesktop,
}: {
  items: SelfInspectLogduckEntry[]
  isDesktop: boolean
}) => (
  <Card>
    <CardHeader className="pb-2">
      <CardTitle className="text-base">最慢操作 Top 15</CardTitle>
      <CardDescription>耗时 ≥ 200 ms，按耗时降序</CardDescription>
    </CardHeader>
    <CardContent>
      {items.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyTitle>当前窗口无慢操作</EmptyTitle>
            <EmptyDescription>没有耗时 ≥ 200 ms 的日志记录。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>时间</TableHead>
                <TableHead>标签 / 内容</TableHead>
                <TableHead>
                  <div className="flex justify-end">耗时</div>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {formatLogTimeMs(entry.timestamp)}
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <div className="flex items-center gap-1.5">
                      <Badge variant={levelBadgeVariant(entry.level)}>
                        {entry.tag || entry.level}
                      </Badge>
                      <span className="truncate text-xs" title={entry.message}>
                        {entry.message || "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {formatDurationMs(entry.durationMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <LogEntryCards items={items} />
      )}
    </CardContent>
  </Card>
)

const HotOpsCard = ({
  items,
  isDesktop,
}: {
  items: SelfInspectLogduckStat[]
  isDesktop: boolean
}) => (
  <Card>
    <CardHeader className="pb-2">
      <CardTitle className="text-base">高频操作 Top 15</CardTitle>
      <CardDescription>按出现次数降序统计</CardDescription>
    </CardHeader>
    <CardContent>
      {items.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyTitle>当前窗口无统计数据</EmptyTitle>
            <EmptyDescription>
              LogDuck 暂无该时间段的聚合记录。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>标签 / 内容</TableHead>
                <TableHead>
                  <div className="flex justify-end">次数</div>
                </TableHead>
                <TableHead>
                  <div className="flex justify-end">均耗</div>
                </TableHead>
                <TableHead>
                  <div className="flex justify-end">峰值</div>
                </TableHead>
                <TableHead>
                  <div className="flex justify-end">错/警</div>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((stat) => (
                <TableRow key={`${stat.tag}::${stat.message}::${stat.version}`}>
                  <TableCell className="max-w-xs">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline">{stat.tag || "—"}</Badge>
                      <span className="truncate text-xs" title={stat.message}>
                        {stat.message || "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {stat.count.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {formatDurationMs(stat.avgMs)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {formatDurationMs(stat.maxMs)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs tabular-nums">
                    {stat.errorCount}/{stat.warnCount}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((stat) => (
            <div
              key={`${stat.tag}::${stat.message}::${stat.version}`}
              className="space-y-1 rounded-lg border p-2.5 text-xs"
            >
              <div className="flex items-center gap-1.5">
                <Badge variant="outline">{stat.tag || "—"}</Badge>
                <span className="truncate font-medium">
                  {stat.message || "—"}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground tabular-nums">
                <span>次数 {stat.count.toLocaleString()}</span>
                <span>均 {formatDurationMs(stat.avgMs)}</span>
                <span>峰 {formatDurationMs(stat.maxMs)}</span>
                <span>
                  错/警 {stat.errorCount}/{stat.warnCount}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </CardContent>
  </Card>
)

const RecentIssuesCard = ({
  items,
  hours,
  level,
  isDesktop,
}: {
  items: SelfInspectLogduckEntry[]
  hours: SelfInspectHours
  level: SelfInspectLevel
  isDesktop: boolean
}) => (
  <Card>
    <CardHeader className="pb-2">
      <CardTitle className="text-base">最近日志记录</CardTitle>
      <CardDescription>
        最近 {HOURS_LABELS[hours]} · 筛选：{LEVEL_LABELS[level]}（最多 25 条）
      </CardDescription>
    </CardHeader>
    <CardContent>
      {items.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyTitle>无匹配日志</EmptyTitle>
            <EmptyDescription>
              当前时间范围与级别筛选下没有记录。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>时间</TableHead>
                <TableHead>级别</TableHead>
                <TableHead>标签</TableHead>
                <TableHead>内容</TableHead>
                <TableHead>
                  <div className="flex justify-end">耗时</div>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {formatLogTimeMs(entry.timestamp)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={levelBadgeVariant(entry.level)}>
                      {entry.level || "info"}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs">
                    {entry.tag || "—"}
                  </TableCell>
                  <TableCell className="max-w-md">
                    <span className="line-clamp-2 text-xs">
                      {entry.message || "—"}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {formatDurationMs(entry.durationMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <LogEntryCards items={items} />
      )}
    </CardContent>
  </Card>
)

const LogEntryCards = ({ items }: { items: SelfInspectLogduckEntry[] }) => (
  <div className="space-y-2">
    {items.map((entry) => (
      <div key={entry.id} className="space-y-1 rounded-lg border p-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Badge variant={levelBadgeVariant(entry.level)}>
              {entry.level || "info"}
            </Badge>
            <span className="font-mono text-muted-foreground">
              {entry.tag || "—"}
            </span>
          </div>
          <span className="font-mono text-muted-foreground tabular-nums">
            {formatDurationMs(entry.durationMs)}
          </span>
        </div>
        <div className="break-words">{entry.message || "—"}</div>
        <div className="font-mono text-[0.6875rem] text-muted-foreground">
          {formatLogTimeMs(entry.timestamp)}
          {entry.platform ? ` · ${entry.platform}` : ""}
        </div>
      </div>
    ))}
  </div>
)

export const ArchitectureSection = ({
  overview,
}: {
  overview: SelfInspectOverview
}) => {
  const maxMethodCount = Math.max(
    1,
    ...overview.routes.byMethod.map((item) => item.count)
  )
  const maxDomainCount = Math.max(
    1,
    ...overview.routes.byDomain.map((item) => item.count)
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">HTTP 方法分布</CardTitle>
            <CardDescription>
              OpenAPI 契约共 {overview.routes.total} 条路由
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {overview.routes.byMethod.map((item) => (
              <div key={item.method} className="space-y-1">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-mono font-medium">{item.method}</span>
                  <span className="text-muted-foreground">
                    {item.count} 条（
                    {toPercent(item.count, overview.routes.total)}%）
                  </span>
                </div>
                <Progress
                  value={toPercent(item.count, maxMethodCount)}
                  aria-label={`${item.method} 路由数量占比`}
                />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">已注册功能域</CardTitle>
            <CardDescription>
              来自 @shared/features，共 {overview.features.total} 个功能模块
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {overview.features.items.map((item) => (
              <Badge
                key={item.key}
                variant="secondary"
                className="gap-1 font-normal"
              >
                <span>{item.label}</span>
                <span className="font-mono text-[0.6875rem] text-muted-foreground">
                  {item.key}
                </span>
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">路由按域分布</CardTitle>
          <CardDescription>
            共 {overview.routes.byDomain.length} 个 API 域
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {overview.routes.byDomain.map((item) => (
            <div key={item.domain} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="truncate font-mono">{item.domain}</span>
                <span className="shrink-0 text-muted-foreground">
                  {item.count}
                </span>
              </div>
              <Progress
                value={toPercent(item.count, maxDomainCount)}
                aria-label={`${item.domain} 域路由数量占比`}
              />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
