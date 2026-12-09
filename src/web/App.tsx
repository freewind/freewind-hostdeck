import { clearAccessPasswordCookie, setActiveHostId } from "@shared/client-api"
import {
  HOST_URL_PARAM,
  LOCAL_HOST_ID,
  resolveActiveHostId,
} from "@shared/hosts"
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query"
import { createRootRoute, useNavigate, useRouter } from "@tanstack/react-router"
import {
  AppSidebar,
  type FeatureKey,
  readStoredSidebarWidth,
} from "@web/components/app-sidebar"
import { Button } from "@web/components/ui/button"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@web/components/ui/sidebar"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { AiAssistantDialog } from "@web/features/ai-assistant/AiAssistantDialog"
import { AiCallPage } from "@web/features/ai-call/AiCallPage"
import { AiTopicsPage } from "@web/features/ai-topics/AiTopicsPage"
import { LoginPage } from "@web/features/auth/LoginPage"
import { CaddyPage } from "@web/features/caddy/CaddyPage"
import { DashboardPage } from "@web/features/dashboard/DashboardPage"
import { DatabasePage } from "@web/features/database/DatabasePage"
import { DiskGrowthPage } from "@web/features/disk-growth/DiskGrowthPage"
import { DockerPage } from "@web/features/docker/DockerPage"
import { FilesPage } from "@web/features/files/FilesPage"
import { FlClashPage } from "@web/features/flclash/FlClashPage"
import { FrpPage } from "@web/features/frp/FrpPage"
import { HardwarePage } from "@web/features/hardware/HardwarePage"
import { HostFeatureErrorBoundary } from "@web/features/hosts/HostFeatureErrorBoundary"
import { HostSettingsPage } from "@web/features/hosts/HostSettingsPage"
import { HostTabsBar } from "@web/features/hosts/HostTabsBar"
import {
  clearAllHostQueryClients,
  getHostQueryClient,
} from "@web/features/hosts/host-query-client"
import { useHostsQuery } from "@web/features/hosts/queries"
import { McpServersPage } from "@web/features/mcp-servers/McpServersPage"
import { MusicPage } from "@web/features/music/MusicPage"
import { PermissionsPage } from "@web/features/permissions/PermissionsPage"
import { PhotosPage } from "@web/features/photos/PhotosPage"
import { PiPage } from "@web/features/pi/PiPage"
import { PortsPage } from "@web/features/ports/PortsPage"
import { ProcessesPage } from "@web/features/processes/ProcessesPage"
import { SystemServicesPage } from "@web/features/system-services/SystemServicesPage"
import { TaskCenter } from "@web/features/tasks/TaskCenter"
import { TrafficPage } from "@web/features/traffic/TrafficPage"
import { VideosPage } from "@web/features/videos/VideosPage"
import {
  markAuthenticated,
  markUnauthenticated,
  refreshAuthStatus,
  useAuthStatus,
} from "@web/hooks/use-auth-status"
import { ArrowLeft } from "lucide-react"
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react"

const FEATURE_KEYS: readonly FeatureKey[] = [
  "overview",
  "files",
  "disk-growth",
  "processes",
  "traffic",
  "ports",
  "frp",
  "caddy",
  "system-services",
  "pi",
  "flclash",
  "docker",
  "database",
  "hardware",
  "mcp-servers",
  "ai-topics",
  "ai-call",
  "permissions",
  "photos",
  "videos",
  "music",
  "hosts",
]

const FEATURE_LABELS: Record<FeatureKey, string> = {
  overview: "概览",
  files: "文件管理",
  "disk-growth": "磁盘增长",
  processes: "进程管理",
  traffic: "流量监控",
  ports: "端口管理",
  frp: "FRP 内网穿透",
  caddy: "Caddy 网关",
  "system-services": "系统服务",
  pi: "Pi Agent",
  flclash: "FlClash",
  docker: "Docker",
  database: "数据库",
  hardware: "硬件",
  "mcp-servers": "MCP Servers",
  "ai-topics": "AI 话题",
  "ai-call": "AI 通话",
  permissions: "权限矩阵",
  photos: "图片相册",
  videos: "视频库",
  music: "音乐播放器",
  hosts: "主机设置",
}

/** URL 查询参数的规范化结果：值只能是字符串或删除（undefined）。 */
export type AppSearch = {
  feature?: FeatureKey
  host?: string
} & Record<string, string | undefined>

/**
 * 规范化 ?feature= 与 ?host=：合法值原样保留；缺失或非法时删除该参数（渲染时回落默认），
 * 不把默认值写回 URL，保持「概览页且本机时 URL 简洁」的既有形态。
 */
export const parseFeatureSearch = (
  search: Record<string, unknown>
): AppSearch => {
  const { feature, host, ...rest } = search
  // URL 查询参数的值只会是字符串；非字符串值（不应出现）按未知参数丢弃。
  const stringRest = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => typeof value === "string")
  ) as Record<string, string | undefined>
  const normalizedHost =
    typeof host === "string" && host.trim() && host.trim() !== LOCAL_HOST_ID
      ? host.trim()
      : undefined
  const base: AppSearch = normalizedHost
    ? { ...stringRest, [HOST_URL_PARAM]: normalizedHost }
    : stringRest
  if (typeof feature !== "string") return base
  return FEATURE_KEYS.includes(feature as FeatureKey)
    ? { ...base, feature: feature as FeatureKey }
    : base
}

const useFeatureNavigation = () => {
  const search = rootRoute.useSearch()
  const navigate = useNavigate()
  const router = useRouter()
  const feature: FeatureKey = search.feature ?? "overview"

  // 返回按钮只在「当前历史条目由应用内导航产生」时出现：router 导航与未迁移的
  // 分区 hook 都会留下非空 history state，直接打开链接或回到首条时是 null。
  const subscribeHistory = useCallback(
    (onStoreChange: () => void) => router.history.subscribe(onStoreChange),
    [router]
  )
  const canGoBack = useSyncExternalStore(
    subscribeHistory,
    () => window.history.state !== null,
    () => false
  )

  const selectFeature = (next: FeatureKey): void => {
    if (next === feature) return
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: next === "overview" ? undefined : next,
        // 切换功能时清掉 Pi 子页定位，避免留下无意义的深链。
        piTab: undefined,
      }),
    })
  }

  return { feature, hostParam: search.host, canGoBack, selectFeature }
}

const AuthenticatedApp = () => {
  const rootQueryClient = useQueryClient()
  const navigate = useNavigate()
  const [sidebarWidth, setSidebarWidth] = useState(readStoredSidebarWidth)
  const { feature, hostParam, canGoBack, selectFeature } =
    useFeatureNavigation()
  const hostsQuery = useHostsQuery(true)

  const enabledRemoteIds = (hostsQuery.data?.hosts ?? [])
    .filter((item) => item.enabled)
    .map((item) => item.id)

  // 主机清单还在加载时先保留 URL 里的 host 参数；加载完成后若不在已启用列表则安全回退 local。
  const resolvedHostId = hostsQuery.data
    ? resolveActiveHostId(hostParam, enabledRemoteIds)
    : (hostParam ?? LOCAL_HOST_ID)

  const [syncedHostId, setSyncedHostId] = useState<string>(() => {
    setActiveHostId(resolvedHostId)
    return resolvedHostId
  })

  useLayoutEffect(() => {
    if (resolvedHostId !== syncedHostId) {
      setActiveHostId(resolvedHostId)
      setSyncedHostId(resolvedHostId)
    }
    if (hostsQuery.data && hostParam && resolvedHostId === LOCAL_HOST_ID) {
      void navigate({
        to: ".",
        replace: true,
        search: (prev: AppSearch) => ({ ...prev, host: undefined }),
      })
    }
  }, [resolvedHostId, syncedHostId, hostsQuery.data, hostParam, navigate])

  const selectHost = (nextHostId: string): void => {
    const validTarget = resolveActiveHostId(nextHostId, enabledRemoteIds)
    setActiveHostId(validTarget)
    setSyncedHostId(validTarget)
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        host: validTarget === LOCAL_HOST_ID ? undefined : validTarget,
        // 若当前在「主机设置」里点选某台电脑标签，直接进入该电脑的概览页。
        feature: prev.feature === "hosts" ? undefined : prev.feature,
        piTab: undefined,
      }),
    })
  }

  const goBack = (): void => {
    window.history.back()
  }

  /** 定位到 Pi 页的「AI助手」子标签；即使已在 Pi 页，也要改写 piTab 参数。 */
  const openAiAssistantSettings = (): void => {
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: "pi",
        piTab: "assistant",
      }),
    })
  }

  // 认证是无状态的：清掉密码 cookie 后整页刷新即可回到登录页。
  const signOut = (): void => {
    clearAllHostQueryClients()
    clearAccessPasswordCookie()
    window.location.reload()
  }

  const scopedQueryClient = getHostQueryClient(syncedHostId, rootQueryClient)
  const activeHostLabel =
    syncedHostId === LOCAL_HOST_ID
      ? hostsQuery.data?.local.displayName || "本机"
      : (hostsQuery.data?.hosts.find((item) => item.id === syncedHostId)
          ?.name ?? syncedHostId)

  return (
    <SidebarProvider
      className="h-svh overflow-hidden"
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <AppSidebar
        active={feature}
        onSelect={selectFeature}
        widthPx={sidebarWidth}
        onWidthChange={setSidebarWidth}
        hostSlot={
          <HostTabsBar
            overview={hostsQuery.data}
            activeHostId={syncedHostId}
            inHostSettings={feature === "hosts"}
            onSelectHost={selectHost}
            onOpenHostSettings={() => selectFeature("hosts")}
          />
        }
      />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        <div className="flex shrink-0 items-center gap-2 border-b px-2 py-2">
          <SidebarTrigger />
          {canGoBack ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="返回"
              title="返回"
              onClick={goBack}
            >
              <ArrowLeft />
            </Button>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <AiAssistantButton />
            <QueryClientProvider client={scopedQueryClient}>
              <TaskCenter key={syncedHostId} authenticated />
            </QueryClientProvider>
            <Button size="sm" variant="outline" onClick={() => void signOut()}>
              退出登录
            </Button>
          </div>
        </div>
        {/* 内容区只给确定高度与兜底滚动：各页自己用 min-h-0 flex-1 的局部滚动区。 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          {feature === "hosts" ? (
            <HostSettingsPage onSelectHost={selectHost} />
          ) : (
            <QueryClientProvider client={scopedQueryClient}>
              <HostFeatureErrorBoundary
                key={`${syncedHostId}:${feature}`}
                hostLabel={activeHostLabel}
                featureLabel={FEATURE_LABELS[feature]}
                onOpenHostSettings={() => selectFeature("hosts")}
              >
                <div
                  key={syncedHostId}
                  className="flex min-h-0 min-w-0 flex-1 flex-col"
                >
                  {feature === "overview" ? <DashboardPage /> : null}
                  {feature === "files" ? <FilesPage /> : null}
                  {feature === "disk-growth" ? <DiskGrowthPage /> : null}
                  {feature === "processes" ? <ProcessesPage /> : null}
                  {feature === "traffic" ? <TrafficPage /> : null}
                  {feature === "ports" ? <PortsPage /> : null}
                  {feature === "frp" ? <FrpPage /> : null}
                  {feature === "caddy" ? <CaddyPage /> : null}
                  {feature === "system-services" ? (
                    <SystemServicesPage />
                  ) : null}
                  {feature === "pi" ? <PiPage /> : null}
                  {feature === "flclash" ? <FlClashPage /> : null}
                  {feature === "docker" ? <DockerPage /> : null}
                  {feature === "database" ? <DatabasePage /> : null}
                  {feature === "hardware" ? <HardwarePage /> : null}
                  {feature === "mcp-servers" ? <McpServersPage /> : null}
                  {feature === "ai-topics" ? <AiTopicsPage /> : null}
                  {feature === "ai-call" ? <AiCallPage /> : null}
                  {feature === "permissions" ? <PermissionsPage /> : null}
                  {feature === "photos" ? <PhotosPage /> : null}
                  {feature === "videos" ? <VideosPage /> : null}
                  {feature === "music" ? <MusicPage /> : null}
                </div>
              </HostFeatureErrorBoundary>
            </QueryClientProvider>
          )}
        </div>
      </SidebarInset>
      <QueryClientProvider client={scopedQueryClient}>
        <AiAssistantDialog
          key={syncedHostId}
          onOpenModelSettings={openAiAssistantSettings}
        />
      </QueryClientProvider>
    </SidebarProvider>
  )
}

export const App = () => {
  const queryClient = useQueryClient()
  const { status: authStatus, error: authError } = useAuthStatus()

  useEffect(() => {
    void refreshAuthStatus(true)

    const onUnauthorized = (): void => {
      clearAllHostQueryClients()
      queryClient.clear()
      markUnauthenticated()
    }
    window.addEventListener("computer-manager:unauthorized", onUnauthorized)
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void refreshAuthStatus(false)
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    window.addEventListener("online", onVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
      window.removeEventListener("online", onVisibilityChange)
      window.removeEventListener(
        "computer-manager:unauthorized",
        onUnauthorized
      )
    }
  }, [queryClient])

  if (authError)
    return <div className="p-6 text-sm text-destructive">{authError}</div>
  if (!authStatus)
    return (
      <div className="grid min-h-dvh place-items-center text-sm text-muted-foreground">
        正在检查登录状态…
      </div>
    )
  if (!authStatus.authenticated) {
    return (
      <LoginPage
        configured={authStatus.configured}
        onAuthenticated={() => markAuthenticated()}
      />
    )
  }

  return <AuthenticatedApp />
}

/** 根路由只负责把 ?feature= 与 ?host= 规范化为类型安全的搜索状态，页面分发仍由 App 承担。 */
export const rootRoute = createRootRoute({
  validateSearch: parseFeatureSearch,
  component: App,
})
