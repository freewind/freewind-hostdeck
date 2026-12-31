import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  DockerContainersResponse,
  DockerOverview,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { buildAiAssistantContext } from "@web/features/ai-assistant/context"
import { ContainerList } from "@web/features/docker/ContainerList"
import { ImageList } from "@web/features/docker/ImageList"
import { NetworkList } from "@web/features/docker/NetworkList"
import { dockerKeys, useDockerVmsQuery } from "@web/features/docker/queries"
import { useDocker } from "@web/features/docker/useDocker"
import {
  DOCKER_TABS,
  type DockerTab,
  useDockerProfile,
  useDockerTab,
} from "@web/features/docker/useDockerTab"
import { VmSection } from "@web/features/docker/VmSection"
import { VolumeList } from "@web/features/docker/VolumeList"
import { AlertTriangle, Container } from "lucide-react"

/** 虚拟机页：首屏统一查看与管理 Colima / Lima / QEMU 虚拟机，并联动查看所选 profile 的 Docker 资源。 */
export const DockerPage = ({
  highlightContainer,
  onOpenContainer,
}: {
  highlightContainer?: string
  onOpenContainer?: (containerName: string) => void
}) => {
  const queryClient = useQueryClient()
  const { tab, selectTab } = useDockerTab()
  const { profile: urlProfile, selectProfile } = useDockerProfile()
  const vmsQuery = useDockerVmsQuery()

  const colimaDockerProfiles = (vmsQuery.data?.vms ?? []).filter(
    (vm) => vm.kind === "colima" && vm.runtime === "docker" && vm.profile
  )
  // URL 未显式指定 profile 且默认 profile 未运行时，自动切换到运行中的 Colima profile
  const defaultVm = colimaDockerProfiles.find((vm) => vm.profile === "default")
  const firstRunning = colimaDockerProfiles.find(
    (vm) => vm.status === "running"
  )
  const effectiveProfile =
    urlProfile ??
    (defaultVm?.status !== "running" &&
    firstRunning?.profile &&
    firstRunning.profile !== "default"
      ? firstRunning.profile
      : undefined)

  const model = useDocker(effectiveProfile)
  const overview = model.overview

  const cachedContainers = useQuery<DockerContainersResponse>({
    queryKey: dockerKeys.containers(effectiveProfile),
    enabled: false,
  })
  const containers = cachedContainers.data?.containers ?? []
  const containersLoaded = cachedContainers.isSuccess

  const runningVmCount = (vmsQuery.data?.vms ?? []).filter(
    (vm) => vm.status === "running"
  ).length

  const assistantContext = buildAiAssistantContext({
    feature: "虚拟机",
    subject: [
      effectiveProfile ? `profile ${effectiveProfile}` : "默认环境",
      overview ? `docker ${overview.version ?? "版本未知"}` : null,
      runningVmCount > 0 ? `${runningVmCount} 台虚拟机运行中` : null,
      `当前分区 ${tab}`,
    ]
      .filter(Boolean)
      .join(" · "),
    collectedAt: overview?.checkedAt ?? null,
    status: overview ? "ready" : model.error ? "error" : "loading",
    errorMessage: model.error,
    summary: overview
      ? [
          `虚拟机总数：${vmsQuery.data?.vms.length ?? 0} · 运行中：${runningVmCount}`,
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

  const availability = model.isLoading
    ? "正在读取虚拟机与 Docker 概览"
    : overview === null
      ? "没有读到 Docker 概览数据"
      : [
          vmsQuery.data
            ? `${vmsQuery.data.vms.length} 台虚拟机（${runningVmCount} 运行中）`
            : null,
          overview.available
            ? `Docker 可用（${effectiveProfile ?? "default"}）`
            : overview.unavailableReason === "not_installed"
              ? "未安装 Docker"
              : overview.unavailableReason === "permission_denied"
                ? "无 Docker 权限"
                : `Docker 未运行（${effectiveProfile ?? "default"}）`,
          model.sampledAt ? `数据时间 ${model.sampledAt}` : null,
        ]
          .filter(Boolean)
          .join(" · ")

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["docker"] })
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Container className="size-4 shrink-0" />
          <div className="min-w-0">
            <PageHeader title="虚拟机" loading={model.isLoading} />
            <p className="truncate text-xs text-muted-foreground">
              {availability}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AiAssistantButton context={assistantContext} />
            <RefreshButton
              className="shrink-0 px-3"
              onRefresh={refreshAll}
              loading={model.isRefreshing || vmsQuery.isFetching}
              disabled={model.isRefreshing}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <DockerTabNav tab={tab} selectTab={selectTab} />
          {colimaDockerProfiles.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Docker 环境：</span>
              {colimaDockerProfiles.map((vm) => {
                const name = vm.profile ?? "default"
                const selected = (effectiveProfile ?? "default") === name
                return (
                  <Button
                    key={vm.id}
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    onClick={() =>
                      selectProfile(name === "default" ? undefined : name)
                    }
                  >
                    {`${name}${vm.status === "running" ? " · 运行中" : ""}`}
                  </Button>
                )
              })}
            </div>
          ) : null}
        </div>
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

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 md:p-4">
        {tab === "overview" ? (
          <div className="flex min-w-0 flex-col gap-5">
            <VmSection
              activeProfile={effectiveProfile}
              activeRunningContainers={overview?.containers.running ?? 0}
              onSelectProfile={selectProfile}
            />
            {model.isLoading ? (
              <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">
                  正在读取 Docker 概览…
                </p>
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : overview ? (
              <DockerOverviewCards
                overview={overview}
                profileLabel={effectiveProfile ?? "default"}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                没有读到 Docker 概览数据，请点「刷新」重试。
              </p>
            )}
          </div>
        ) : null}
        {tab === "containers" ? (
          <ContainerList
            profile={effectiveProfile}
            highlightTarget={highlightContainer}
          />
        ) : null}
        {tab === "images" ? (
          <ImageList
            profile={effectiveProfile}
            onSelectContainer={onOpenContainer}
          />
        ) : null}
        {tab === "volumes" ? <VolumeList profile={effectiveProfile} /> : null}
        {tab === "networks" ? <NetworkList profile={effectiveProfile} /> : null}
      </div>
    </div>
  )
}

const DockerOverviewCards = ({
  overview,
  profileLabel,
}: {
  overview: DockerOverview
  profileLabel: string
}) => (
  <section className="flex min-w-0 flex-col gap-3">
    <h2 className="text-sm font-medium">Docker 资源概览（{profileLabel}）</h2>
    {overview.available ? null : (
      <Alert role="status">
        <AlertTriangle aria-hidden="true" />
        <AlertTitle>
          {overview.unavailableReason === "not_installed"
            ? "未安装 Docker"
            : overview.unavailableReason === "permission_denied"
              ? "没有访问 Docker 的权限"
              : "当前 Docker 环境不可用"}
        </AlertTitle>
        <AlertDescription>
          {overview.unavailableMessage ?? "请确认对应的虚拟机已启动。"}
        </AlertDescription>
      </Alert>
    )}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
  </section>
)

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
