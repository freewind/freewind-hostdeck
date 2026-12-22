import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
import { Input } from "@freewind-ui/primitives/input"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import { describeError, formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { buildAiAssistantContext } from "@web/features/ai-assistant/context"
import {
  type TrafficViewMode,
  useTraffic,
} from "@web/features/traffic/useTraffic"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Gauge,
  type LucideIcon,
  Network,
  Pause,
  Play,
} from "lucide-react"
import { toast } from "sonner"
import { AppsView, formatRate, TargetsView } from "./TrafficTables"

export const TrafficPage = () => {
  const model = useTraffic()
  const isDesktop = useIsDesktop()
  const data = model.data
  const totals = data?.totals

  const totalRate = (totals?.downloadRate ?? 0) + (totals?.uploadRate ?? 0)
  const totalBytes = (totals?.downloadBytes ?? 0) + (totals?.uploadBytes ?? 0)

  const assistantContext = buildAiAssistantContext({
    feature: "流量监控",
    subject:
      data === null
        ? "正在读取实时流量"
        : data.domainSourceAvailable
          ? "实时流量（已识别域名）"
          : "实时流量（仅连接地址）",
    collectedAt: data?.sampledAt ?? null,
    status: model.error ? "error" : model.isLoading ? "loading" : "ready",
    errorMessage: model.error ? describeError(model.error) : null,
    summary: data
      ? [
          data.rateReady
            ? `当前速度：下载 ${formatRate(data.totals.downloadRate)} / 上传 ${formatRate(data.totals.uploadRate)}`
            : "当前速度：正在建立采样基线",
          `活跃累计：下载 ${formatBytes(data.totals.downloadBytes)} / 上传 ${formatBytes(data.totals.uploadBytes)}`,
          `${data.totals.appCount} 个应用 · ${data.totals.targetCount} 个目标 · ${data.totals.connectionCount} 条连接`,
        ]
      : [],
    lists: data
      ? [
          {
            label: "应用实时流量",
            items: model.apps
              .slice(0, 10)
              .map(
                (app) =>
                  `${app.name}：↓${formatRate(app.downloadRate)} ↑${formatRate(app.uploadRate)}（累计 ↓${formatBytes(app.downloadBytes)} ↑${formatBytes(app.uploadBytes)}）`
              ),
            total: model.apps.length,
          },
          {
            label: "网址/目标实时流量",
            items: model.targets
              .slice(0, 10)
              .map(
                (item) =>
                  `${item.target} [${item.apps.join(", ")}]：↓${formatRate(item.downloadRate)} ↑${formatRate(item.uploadRate)}`
              ),
            total: model.targets.length,
          },
        ]
      : [],
  })

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success("已复制到剪贴板")
    } catch {
      toast.error("复制失败：浏览器拒绝了剪贴板访问")
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Gauge className="size-4" aria-hidden="true" />
          <PageHeader title="流量监控" loading={model.isLoading} />
          {data ? (
            <Badge
              variant={
                !data.supported
                  ? "outline"
                  : data.domainSourceAvailable
                    ? "secondary"
                    : "outline"
              }
            >
              {!data.supported
                ? "暂不支持"
                : model.paused
                  ? "已暂停"
                  : data.domainSourceAvailable
                    ? "实时 · 已识别域名"
                    : "实时 · 仅连接地址"}
            </Badge>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AiAssistantButton context={assistantContext} />
            <Button
              size="sm"
              variant="outline"
              onClick={model.togglePaused}
              disabled={data !== null && !data.supported}
            >
              {model.paused ? (
                <Play aria-hidden="true" />
              ) : (
                <Pause aria-hidden="true" />
              )}
              {model.paused ? "继续" : "暂停"}
            </Button>
            <RefreshButton
              onRefresh={model.refresh}
              refreshing={model.isFetching && !model.isLoading}
              autoRefreshIntervalMs={
                data === null
                  ? null
                  : !data.supported
                    ? null
                    : !data.rateReady
                      ? 1_200
                      : data.refreshIntervalMs
              }
              lastUpdatedAt={model.dataUpdatedAt}
              paused={model.paused}
            />
          </div>
        </div>

        {data?.supported ? (
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <TrafficMetricCard
              icon={ArrowDown}
              iconClassName="text-emerald-600 dark:text-emerald-400"
              title="下载速度"
              value={
                data.rateReady
                  ? formatRate(data.totals.downloadRate)
                  : "计算中…"
              }
              description="当前入站实时速率"
            />
            <TrafficMetricCard
              icon={ArrowUp}
              iconClassName="text-sky-600 dark:text-sky-400"
              title="上传速度"
              value={
                data.rateReady ? formatRate(data.totals.uploadRate) : "计算中…"
              }
              description="当前出站实时速率"
            />
            <TrafficMetricCard
              icon={Activity}
              title="活跃累计"
              value={formatBytes(
                data.totals.downloadBytes + data.totals.uploadBytes
              )}
              description={`↓ ${formatBytes(data.totals.downloadBytes)} · ↑ ${formatBytes(data.totals.uploadBytes)}`}
            />
            <TrafficMetricCard
              icon={Network}
              title="活跃连接"
              value={`${data.totals.connectionCount} 条`}
              description={`${data.totals.appCount} 个应用 · ${data.totals.targetCount} 个目标`}
            />
          </div>
        ) : null}

        {data?.supported ? (
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={model.viewMode}
              onValueChange={(value) =>
                model.setViewMode(value as TrafficViewMode)
              }
            >
              <TabsList>
                <TabsTrigger value="apps">按应用</TabsTrigger>
                <TabsTrigger value="targets">按网址</TabsTrigger>
              </TabsList>
            </Tabs>

            <Input
              value={model.keyword}
              onChange={(event) => model.setKeyword(event.target.value)}
              placeholder="搜索应用或网址…"
              aria-label="搜索应用或网址"
              className="w-full sm:w-56"
            />

            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={model.activeOnly}
                onChange={(event) => model.setActiveOnly(event.target.checked)}
              />
              只看有速度
            </label>
          </div>
        ) : null}

        {data?.notice ? (
          <Alert>
            <AlertDescription>{data.notice}</AlertDescription>
          </Alert>
        ) : null}
      </header>

      <ScrollArea className="min-h-0 flex-1">
        {model.error ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>读取实时流量失败</EmptyTitle>
              <EmptyDescription>{describeError(model.error)}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : model.isLoading ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>正在采集实时流量…</EmptyTitle>
              <EmptyDescription>首次采集约需 1 秒。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : !data?.supported ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>当前平台暂不支持</EmptyTitle>
              <EmptyDescription>
                {data?.notice ?? "仅 macOS 支持进程与连接级实时流量采集。"}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : model.viewMode === "apps" ? (
          <AppsView
            apps={model.apps}
            rateReady={data.rateReady}
            totalRate={totalRate}
            totalBytes={totalBytes}
            sortKey={model.sortKey}
            descending={model.descending}
            onSort={model.toggleSort}
            isExpanded={model.isExpanded}
            onToggleExpand={model.toggleExpanded}
            isDesktop={isDesktop}
            killBusy={model.killBusy}
            onCopy={copyText}
            onKill={(label, pids) => {
              void model.terminate(label, pids)
            }}
          />
        ) : (
          <TargetsView
            targets={model.targets}
            rateReady={data.rateReady}
            totalRate={totalRate}
            totalBytes={totalBytes}
            sortKey={model.sortKey}
            descending={model.descending}
            onSort={model.toggleSort}
            isDesktop={isDesktop}
            onCopy={copyText}
          />
        )}
      </ScrollArea>
    </div>
  )
}

type TrafficMetricCardProps = {
  icon: LucideIcon
  iconClassName?: string
  title: string
  value: string
  description: string
}

const TrafficMetricCard = (props: TrafficMetricCardProps) => {
  const Icon = props.icon
  return (
    <Card className="gap-1 py-3">
      <CardHeader className="gap-1 px-3.5">
        <CardDescription className="flex items-center gap-1.5 text-xs">
          <Icon
            className={
              props.iconClassName
                ? `size-3.5 ${props.iconClassName}`
                : "size-3.5"
            }
            aria-hidden="true"
          />
          {props.title}
        </CardDescription>
        <CardTitle className="text-lg tabular-nums">{props.value}</CardTitle>
        <div className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
          {props.description}
        </div>
      </CardHeader>
    </Card>
  )
}
