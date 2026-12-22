import { ComponentDocsView } from "@freewind-ui/components/component-docs-view"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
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
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import { describeError, formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { buildAiAssistantContext } from "@web/features/ai-assistant/context"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useUrlTab } from "@web/hooks/use-url-tab"
import {
  Activity,
  Cpu,
  Database,
  ExternalLink,
  type LucideIcon,
  ScanSearch,
  Server,
} from "lucide-react"
import { useState } from "react"
import {
  type SelfInspectHours,
  type SelfInspectLevel,
  useSelfInspectLogduck,
  useSelfInspectOverview,
} from "./queries"
import {
  ArchitectureSection,
  formatDurationSeconds,
  LogduckSection,
  OverviewSection,
  StorageSection,
  toPercent,
} from "./SelfInspectSections"

const SELF_INSPECT_TABS = [
  "overview",
  "storage",
  "logduck",
  "architecture",
  "components",
] as const

type SelfInspectTab = (typeof SELF_INSPECT_TABS)[number]

export const SelfInspectPage = () => {
  const isDesktop = useIsDesktop()
  const { tab, selectTab } = useUrlTab<SelfInspectTab>(
    "selfInspectTab",
    SELF_INSPECT_TABS,
    "overview"
  )
  const [hours, setHours] = useState<SelfInspectHours>(24)
  const [level, setLevel] = useState<SelfInspectLevel>("warn")

  const overviewQuery = useSelfInspectOverview()
  const logduckQuery = useSelfInspectLogduck(hours, level)

  const overview = overviewQuery.data
  const logduck = logduckQuery.data
  const refreshing = overviewQuery.isFetching || logduckQuery.isFetching

  const handleRefresh = (): void => {
    void overviewQuery.refetch()
    void logduckQuery.refetch()
  }

  const totalDbBytes = overview
    ? overview.databases.reduce(
        (sum, db) => sum + db.sizeBytes + db.walBytes + db.shmBytes,
        0
      )
    : 0
  const totalDirBytes = overview
    ? overview.directories.reduce((sum, dir) => sum + dir.totalBytes, 0)
    : 0
  const totalTables = overview
    ? overview.databases.reduce((sum, db) => sum + db.tableCount, 0)
    : 0
  const heapPercent = overview
    ? toPercent(overview.runtime.heapUsedBytes, overview.runtime.heapTotalBytes)
    : 0

  const logduckCardValue =
    logduckQuery.isLoading && !logduck
      ? "读取中…"
      : !logduck?.configured
        ? "未配置"
        : !logduck.reachable
          ? "不可达"
          : logduck.overview
            ? `${logduck.overview.errors24h} 错 / ${logduck.overview.warns24h} 警`
            : "暂无统计"

  const logduckCardDescription =
    logduck?.reachable && logduck.overview
      ? `在线 ${logduck.overview.instancesOnline} 实例 · 近 1h ${logduck.overview.errors1h} 错`
      : logduck && !logduck.configured
        ? "未设置 LOGDUCK_URL"
        : logduck && !logduck.reachable
          ? (logduck.error ?? "连接失败")
          : "24h LogDuck 健康摘要"

  const assistantContext = buildAiAssistantContext({
    feature: "项目分析",
    subject: overview
      ? `HostDeck ${overview.runtime.appVersion}`
      : "正在读取项目运行态",
    collectedAt: overview?.collectedAt ?? null,
    status: overviewQuery.error
      ? "error"
      : overviewQuery.isLoading
        ? "loading"
        : "ready",
    errorMessage: overviewQuery.error
      ? describeError(overviewQuery.error)
      : null,
    summary: overview
      ? [
          `运行：PID ${overview.runtime.pid} · ${overview.runtime.nodeVersion} · 运行 ${formatDurationSeconds(overview.runtime.processUptimeSeconds)}`,
          `内存：RSS ${formatBytes(overview.runtime.rssBytes)} · Heap ${formatBytes(overview.runtime.heapUsedBytes)} / ${formatBytes(overview.runtime.heapTotalBytes)}`,
          `存储：数据库 ${formatBytes(totalDbBytes)}（${totalTables} 表）· 运行目录 ${formatBytes(totalDirBytes)}`,
          `契约：${overview.routes.total} 条路由 · ${overview.features.total} 个功能域`,
          `LogDuck：${logduckCardValue}（${logduckCardDescription}）`,
        ]
      : [],
    lists: overview
      ? [
          {
            label: "最慢操作",
            items: (logduck?.slowOps ?? [])
              .slice(0, 8)
              .map(
                (item) =>
                  `${item.durationMs ?? "—"}ms [${item.tag}] ${item.message}`
              ),
            total: logduck?.slowOps.length ?? 0,
          },
          {
            label: "数据库表",
            items: overview.databases.flatMap((db) =>
              db.tables
                .slice(0, 5)
                .map(
                  (table) =>
                    `${db.fileName}/${table.name}: ${table.rowCount} 行`
                )
            ),
            total: totalTables,
          },
        ]
      : [],
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2.5 border-b px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <ScanSearch className="size-4" aria-hidden="true" />
          <PageHeader title="项目分析" loading={overviewQuery.isLoading} />
          {overview ? (
            <Badge variant="secondary" className="font-mono text-xs">
              {overview.runtime.appVersion}
            </Badge>
          ) : null}
          <Badge variant="outline">只读观测</Badge>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant={tab === "components" ? "default" : "outline"}
              size="sm"
              onClick={() => selectTab("components")}
            >
              组件文档
            </Button>
            <Button
              variant="outline"
              size="sm"
              render={<a href="/api-docs" target="_blank" rel="noreferrer" />}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              API 调试器
            </Button>
            <AiAssistantButton context={assistantContext} />
            <RefreshButton
              onRefresh={handleRefresh}
              refreshing={refreshing && !overviewQuery.isLoading}
            />
          </div>
        </div>

        {overview ? (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <MetricCard
              icon={Server}
              title="版本与运行"
              value={formatDurationSeconds(
                overview.runtime.processUptimeSeconds
              )}
              description={`PID ${overview.runtime.pid} · ${overview.runtime.nodeVersion} · ${overview.runtime.isRouterBundle ? "router-bundle" : overview.runtime.nodeEnv}`}
            />
            <MetricCard
              icon={Cpu}
              title="内存占用"
              value={formatBytes(overview.runtime.rssBytes)}
              description={`Heap ${formatBytes(overview.runtime.heapUsedBytes)} / ${formatBytes(overview.runtime.heapTotalBytes)} (${heapPercent}%)`}
              progress={heapPercent}
            />
            <MetricCard
              icon={Database}
              title="数据库与缓存"
              value={formatBytes(totalDbBytes + totalDirBytes)}
              description={`DB ${formatBytes(totalDbBytes)}（${totalTables} 表）· 目录 ${formatBytes(totalDirBytes)}`}
            />
            <MetricCard
              icon={Activity}
              title="LogDuck 24h"
              value={logduckCardValue}
              description={logduckCardDescription}
            />
          </div>
        ) : null}

        <Tabs
          value={tab}
          onValueChange={(value) => selectTab(value as SelfInspectTab)}
        >
          <TabsList className="w-full overflow-x-auto sm:w-fit">
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="storage">存储与数据表</TabsTrigger>
            <TabsTrigger value="logduck">LogDuck 观测</TabsTrigger>
            <TabsTrigger value="architecture">接口与功能</TabsTrigger>
            <TabsTrigger value="components">组件</TabsTrigger>
          </TabsList>
        </Tabs>
      </header>

      {tab === "components" ? (
        <ComponentDocsView
          jsonUrl="/api-docs/components.json"
          openApiHref="/api-docs"
          defaultMode="table"
          embedded
          hideHeader
          className="flex-1"
        />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-4">
            {overviewQuery.error ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>读取项目分析数据失败</EmptyTitle>
                  <EmptyDescription>
                    {describeError(overviewQuery.error)}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : !overview ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>正在采集项目运行态…</EmptyTitle>
                  <EmptyDescription>
                    正在只读检查数据库、缓存目录与路由契约。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : tab === "overview" ? (
              <OverviewSection
                overview={overview}
                logduck={logduck}
                logduckLoading={logduckQuery.isLoading}
                isDesktop={isDesktop}
              />
            ) : tab === "storage" ? (
              <StorageSection overview={overview} />
            ) : tab === "logduck" ? (
              <LogduckSection
                data={logduck}
                isLoading={logduckQuery.isLoading}
                isFetching={logduckQuery.isFetching}
                error={logduckQuery.error}
                hours={hours}
                level={level}
                onHoursChange={setHours}
                onLevelChange={setLevel}
                isDesktop={isDesktop}
              />
            ) : (
              <ArchitectureSection overview={overview} />
            )}
          </div>
        </ScrollArea>
      )}
    </div>
  )
}

type MetricCardProps = {
  icon: LucideIcon
  title: string
  value: string
  description: string
  progress?: number
}

const MetricCard = (props: MetricCardProps) => {
  const Icon = props.icon
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5 text-xs">
          <Icon className="size-3.5" aria-hidden="true" />
          {props.title}
        </CardDescription>
        <CardTitle className="truncate text-lg tabular-nums">
          {props.value}
        </CardTitle>
        {props.progress !== undefined ? (
          <Progress
            value={props.progress}
            aria-label={`${props.title} 使用率`}
            className="pt-0.5"
          />
        ) : null}
        <div
          className="truncate text-[0.6875rem] text-muted-foreground tabular-nums"
          title={props.description}
        >
          {props.description}
        </div>
      </CardHeader>
    </Card>
  )
}
