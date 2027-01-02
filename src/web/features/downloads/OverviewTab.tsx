import {
  StatCard,
  StatCardItem,
  StatCardList,
} from "@freewind-ui/components/stat-card"
import { Button } from "@freewind-ui/primitives/button"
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
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Progress } from "@freewind-ui/primitives/progress"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import type { DownloadOverviewResponse } from "@shared/api-contract/schemas/downloads"
import { DOWNLOAD_PLATFORM_LABELS } from "@shared/downloads"
import { formatBytes } from "@shared/format"
import {
  Activity,
  Bookmark,
  CheckCircle2,
  Database,
  Download,
  Magnet,
} from "lucide-react"
import { PlatformBadge, ResourceStatusBadge, TaskStatusBadge } from "./badges"

type OverviewTabProps = {
  overview: DownloadOverviewResponse | undefined
  onSwitchTab: (
    tab: "overview" | "sources" | "library" | "tasks" | "settings"
  ) => void
  onDownloadResource: (id: string) => void
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })

export const OverviewTab = ({
  overview,
  onSwitchTab,
  onDownloadResource,
}: OverviewTabProps) => (
  <div className="flex flex-col gap-4">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        title="已索引资源"
        value={overview?.totalResources ?? 0}
        icon={<Database />}
        description={`索引总规模约 ${formatBytes(overview?.totalIndexedBytes ?? 0)}`}
      />
      <StatCard
        title="仅索引（零占用待下）"
        value={overview?.indexedOnlyResources ?? 0}
        icon={<Bookmark />}
        description={`其中 BT / 磁力 ${overview?.btMagnetResources ?? 0} 条`}
      />
      <StatCard
        title="已下载到本地"
        value={overview?.downloadedResources ?? 0}
        icon={<CheckCircle2 />}
        description={`已记录体积 ${formatBytes(overview?.downloadedBytesOnRecord ?? 0)}`}
      />
      <StatCard
        title="来源分组 / 活跃任务"
        value={`${overview?.totalGroups ?? 0} / ${overview?.activeTasks ?? 0}`}
        icon={<Activity />}
        description={
          overview && overview.failedTasks > 0
            ? `存在 ${overview.failedTasks} 个失败任务`
            : "当前无失败任务"
        }
      />
    </div>

    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">本机下载与采集引擎</CardTitle>
          <CardDescription>
            所有动作严格调用真实本机工具；索引元数据与种子原文件支持在全局「数据同步」中多机同步。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {(overview?.engines ?? []).map((engine) => (
            <div
              key={engine.id}
              className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-border p-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <StatusDot
                    tone={engine.available ? "success" : "warning"}
                    label={engine.name}
                    className="font-medium"
                  />
                  {engine.version ? (
                    <span className="truncate font-mono text-[length:var(--fw-font-sm)] text-muted-foreground">
                      {engine.version}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[length:var(--fw-font-sm)] text-muted-foreground">
                  {engine.note}
                </p>
              </div>
              {!engine.available && engine.installHint ? (
                <code className="shrink-0 rounded-[var(--radius-sm)] bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {engine.installHint}
                </code>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">按平台分布</CardTitle>
          <CardDescription>已收录索引与本机已下载进度</CardDescription>
        </CardHeader>
        <CardContent>
          {overview && overview.byPlatform.length > 0 ? (
            <StatCardList>
              {overview.byPlatform.map((item) => (
                <StatCardItem
                  key={item.platform}
                  label={DOWNLOAD_PLATFORM_LABELS[item.platform]}
                  value={`${item.count} 条`}
                  meta={`已下 ${item.downloaded}`}
                />
              ))}
            </StatCardList>
          ) : (
            <Empty className="py-6">
              <Magnet
                className="size-6 text-muted-foreground"
                aria-hidden="true"
              />
              <EmptyTitle>索引库还是空的</EmptyTitle>
              <EmptyDescription>
                添加抖音/B站/YouTube 分组、磁力链接或上传 .torrent
                文件即可开始管理。
              </EmptyDescription>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>

    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">最近入库</CardTitle>
            <CardDescription>随时点击下载或进入资料库全文检索</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSwitchTab("library")}
          >
            查看全部
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {overview && overview.recentResources.length > 0 ? (
            overview.recentResources.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <PlatformBadge platform={item.platform} />
                    <ResourceStatusBadge status={item.status} />
                    <span className="truncate text-[length:var(--fw-font-sm)] font-medium text-foreground">
                      {item.title}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[length:var(--fw-font-sm)] text-muted-foreground tabular-nums">
                    <span>{formatBytes(item.sizeBytes ?? 0)}</span>
                    {item.groupName ? <span>· {item.groupName}</span> : null}
                    <span>· {formatTime(item.updatedAt)}</span>
                  </div>
                </div>
                {item.status !== "downloaded" &&
                item.status !== "downloading" ? (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`下载 ${item.title}`}
                    onClick={() => onDownloadResource(item.id)}
                  >
                    <Download aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))
          ) : (
            <p className="py-4 text-center text-[length:var(--fw-font-sm)] text-muted-foreground">
              暂无记录
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">最近任务</CardTitle>
            <CardDescription>索引同步与下载执行情况</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSwitchTab("tasks")}
          >
            查看队列
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {overview && overview.recentTasks.length > 0 ? (
            overview.recentTasks.map((task) => (
              <div
                key={task.id}
                className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-border p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <TaskStatusBadge status={task.status} />
                    <span className="truncate text-[length:var(--fw-font-sm)] font-medium text-foreground">
                      {task.title}
                    </span>
                  </div>
                  <span className="shrink-0 text-[length:var(--fw-font-sm)] text-muted-foreground">
                    {task.engine}
                  </span>
                </div>
                {task.progress !== null && task.status === "running" ? (
                  <Progress value={task.progress} trackClassName="h-1.5" />
                ) : null}
                {task.error ? (
                  <p className="truncate text-[length:var(--fw-font-sm)] text-destructive">
                    {task.error}
                  </p>
                ) : null}
              </div>
            ))
          ) : (
            <p className="py-4 text-center text-[length:var(--fw-font-sm)] text-muted-foreground">
              暂无任务
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  </div>
)
