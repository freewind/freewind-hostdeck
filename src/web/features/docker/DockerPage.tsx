import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  DockerContainersResponse,
  DockerOverview,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { buildAiAssistantContext } from "@web/features/ai-assistant/context"
import { ColimaCard } from "@web/features/docker/ColimaCard"
import { ContainerList } from "@web/features/docker/ContainerList"
import { ImageList } from "@web/features/docker/ImageList"
import { NetworkList } from "@web/features/docker/NetworkList"
import { dockerKeys } from "@web/features/docker/queries"
import { useDocker } from "@web/features/docker/useDocker"
import {
  DOCKER_TABS,
  type DockerTab,
  useDockerTab,
} from "@web/features/docker/useDockerTab"
import { VolumeList } from "@web/features/docker/VolumeList"
import { AlertTriangle, Container } from "lucide-react"

/** 概览一屏：Colima 状态与容器/镜像/卷/网络的真实计数。 */
export const DockerPage = ({
  highlightContainer,
  onOpenContainer,
}: {
  highlightContainer?: string
  onOpenContainer?: (containerName: string) => void
}) => {
  const model = useDocker()
  const { tab, selectTab } = useDockerTab()
  const overview = model.overview

  // 读容器列表的缓存而不发请求：没打开过容器标签时就不要为了上下文多发一次
  // 接口；拿不到就如实写「未加载」，不拿来饰数据凑数。
  const cachedContainers = useQuery<DockerContainersResponse>({
    queryKey: dockerKeys.containers,
    enabled: false,
  })
  const containers = cachedContainers.data?.containers ?? []
  // 区分「没读过」与「读过但没有容器」：两者不能用同一句话。
  const containersLoaded = cachedContainers.isSuccess

  // 只整理页面上已经显示出来的计数与缓存里的容器条目。
  const assistantContext = buildAiAssistantContext({
    feature: "Docker",
    subject: [
      overview ? `docker ${overview.version ?? "版本未知"}` : null,
      overview?.colima.running ? "Colima 运行中" : null,
      `当前分区 ${tab}`,
    ]
      .filter(Boolean)
      .join(" · "),
    collectedAt: overview?.checkedAt ?? null,
    status: overview ? "ready" : model.error ? "error" : "loading",
    errorMessage: model.error,
    summary: overview
      ? [
          `Docker 可用：${overview.available ? "是" : "否"}`,
          overview.unavailableMessage
            ? `不可用原因：${overview.unavailableMessage}`
            : null,
          `容器：共 ${overview.containers.total} · 运行 ${overview.containers.running} · 暂停 ${overview.containers.paused} · 停止 ${overview.containers.stopped}`,
          `镜像：${overview.images.total} 个，占用 ${formatBytes(overview.images.sizeBytes)}`,
          `卷：${overview.volumes.total} 个 · 网络：${overview.networks.total} 个`,
          containersLoaded
            ? containers.length > 0
              ? `容器明细：已从缓存读到 ${containers.length} 条`
              : "容器明细：已读取，当前没有容器"
            : "容器明细：尚未读取（未打开容器分区时不会额外请求）",
        ].filter((line): line is string => Boolean(line))
      : [],
    lists: [
      {
        label: "容器（缓存快照）",
        items: containers
          .slice(0, 10)
          .map(
            (item) =>
              `#${item.id.slice(0, 12)} ${item.name} · ${item.state} · ${item.status} · 镜像 ${item.image}`
          ),
        total: containers.length,
      },
    ],
  })

  /** 顶部只放一句话的可用状态；详细计数在「概览」标签里。 */
  const availability = model.isLoading
    ? "正在读取 Docker 概览"
    : overview === null
      ? "没有读到 Docker 概览数据"
      : [
          overview.available
            ? "Docker 可用"
            : overview.unavailableReason === "not_installed"
              ? "未安装 Docker"
              : overview.unavailableReason === "permission_denied"
                ? "无 Docker 权限"
                : "Docker 未运行",
          overview.colima.installed
            ? `Colima ${overview.colima.running ? "运行中" : "未运行"}`
            : null,
          model.sampledAt ? `数据时间 ${model.sampledAt}` : null,
        ]
          .filter(Boolean)
          .join(" · ")

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Container className="size-4 shrink-0" />
          <div className="min-w-0">
            <PageHeader title="Docker" loading={model.isLoading} />
            <p className="truncate text-xs text-muted-foreground">
              {availability}
            </p>
          </div>
          {/* 手机上也够大的触控目标，图标与文字都在按钮里 */}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AiAssistantButton context={assistantContext} />
            <RefreshButton
              className="shrink-0 px-3"
              onRefresh={model.refresh}
              loading={model.isRefreshing}
              disabled={model.isRefreshing}
            />
          </div>
        </div>
        <DockerTabNav tab={tab} selectTab={selectTab} />
      </header>

      {model.error ? (
        <Alert variant="destructive" role="alert" className="mx-4 mt-3">
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>读取 Docker 概览失败</AlertTitle>
          <AlertDescription>
            {model.error}。页面保留的是上一次读取到的数据，请重试。
          </AlertDescription>
        </Alert>
      ) : null}

      {/* 每个标签只有一个主体滚动区，滚动不再把整页内容往下推 */}
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 md:p-4">
        {tab === "overview" ? (
          model.isLoading ? (
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">
                正在读取 Docker 概览…
              </p>
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : overview ? (
            <DockerOverviewCards overview={overview} />
          ) : (
            <p className="text-sm text-muted-foreground">
              没有读到 Docker 概览数据，请点「刷新」重试。
            </p>
          )
        ) : null}
        {tab === "containers" ? (
          <ContainerList highlightTarget={highlightContainer} />
        ) : null}
        {tab === "images" ? (
          <ImageList onSelectContainer={onOpenContainer} />
        ) : null}
        {tab === "volumes" ? <VolumeList /> : null}
        {tab === "networks" ? <NetworkList /> : null}
      </div>
    </div>
  )
}

const DockerOverviewCards = ({ overview }: { overview: DockerOverview }) => (
  <div className="flex min-w-0 flex-col gap-3">
    {overview.available ? null : (
      <Alert role="status">
        <AlertTriangle aria-hidden="true" />
        <AlertTitle>
          {overview.unavailableReason === "not_installed"
            ? "未安装 Docker"
            : overview.unavailableReason === "permission_denied"
              ? "没有访问 Docker 的权限"
              : "Docker 当前不可用"}
        </AlertTitle>
        <AlertDescription>
          {overview.unavailableMessage ?? "请确认 Docker 服务已安装并启动。"}
        </AlertDescription>
      </Alert>
    )}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <ColimaCard
        colima={overview.colima}
        runningContainers={overview.containers.running}
      />
      <StatCard
        title="容器"
        value={overview.containers.total}
        description={
          overview.containers.total === 0
            ? "暂无容器 · 来自 docker ps -a"
            : `共 ${overview.containers.total} 个容器 · 来自 docker ps -a`
        }
      >
        <p className="text-xs text-muted-foreground">
          {`运行 ${overview.containers.running} · 暂停 ${overview.containers.paused} · 停止 ${overview.containers.stopped}`}
        </p>
      </StatCard>
      <StatCard
        title="镜像"
        value={overview.images.total}
        description={
          overview.images.total === 0
            ? "暂无镜像 · 来自 docker images 与 system df"
            : `共 ${overview.images.total} 个镜像 · 来自 docker images 与 system df`
        }
      >
        <p className="text-xs text-muted-foreground">
          {`占用 ${formatBytes(overview.images.sizeBytes)}`}
        </p>
      </StatCard>
      <StatCard
        title="卷"
        value={overview.volumes.total}
        description={
          overview.volumes.total === 0
            ? "暂无卷 · 来自 docker volume ls"
            : `共 ${overview.volumes.total} 个卷 · 来自 docker volume ls`
        }
      >
        {overview.volumes.total === 0 ? null : (
          <p className="text-xs text-muted-foreground">本地卷</p>
        )}
      </StatCard>
      <StatCard
        title="网络"
        value={overview.networks.total}
        description={
          overview.networks.total === 0
            ? "暂无网络 · 来自 docker network ls"
            : `共 ${overview.networks.total} 个网络 · 来自 docker network ls`
        }
      >
        {overview.networks.total === 0 ? null : (
          <p className="text-xs text-muted-foreground">含内置网络</p>
        )}
      </StatCard>
    </div>
  </div>
)

/**
 * 分区导航。
 * 分区状态放 URL（?tab=images），刷新、分享与浏览器返回都能恢复；
 * 手机与桌面共用同一套分区，只由各列表自己决定卡片还是表格。
 */
const DockerTabNav = (props: {
  tab: DockerTab
  selectTab: (tab: DockerTab) => void
}) => (
  <Tabs
    value={props.tab}
    onValueChange={(next) => {
      if (typeof next === "string") props.selectTab(next as DockerTab)
    }}
  >
    <TabsList className="flex-wrap">
      {DOCKER_TABS.map((item) => (
        <TabsTrigger key={item.key} value={item.key}>
          {item.label}
        </TabsTrigger>
      ))}
    </TabsList>
  </Tabs>
)
