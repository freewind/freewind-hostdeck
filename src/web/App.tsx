import {
  ComponentOverlay,
  type ComponentOverlayClassification,
  type ComponentOverlayMeta,
} from "@freewind-ui/components/component-overlay"
import { RestartButton } from "@freewind-ui/components/restart-button"
import { SideSpacer } from "@freewind-ui/components/side-spacer"
import { Button } from "@freewind-ui/primitives/button"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@freewind-ui/primitives/sidebar"
import { Toolbar, ToolbarGroup } from "@freewind-ui/primitives/toolbar"
import {
  resolveTargetApiPath,
  restartSelfSystemService,
} from "@shared/client-api"
import {
  FEATURE_KEYS,
  FEATURE_LABELS,
  type FeatureKey,
  resolveFeaturePlatform,
} from "@shared/features"
import { describeError } from "@shared/format"
import {
  GLOBAL_HOST_ID,
  HOST_URL_PARAM,
  type HostIconColorKey,
  type HostIconKey,
  LOCAL_HOST_ID,
  resolveActiveHostId,
} from "@shared/hosts"
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query"
import { createRootRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { AppSidebar } from "@web/components/custom/app-sidebar"
import { ExpiryDatePicker } from "@web/components/custom/ExpiryDatePicker"
import { HostIconPicker } from "@web/components/custom/HostIconPicker"
import {
  type ComponentOverlayKind,
  SidebarSettingsToolbar,
} from "@web/components/custom/SidebarSettingsToolbar"
import { AccountsPage } from "@web/features/accounts/AccountsPage"
import { AiAssistantButton } from "@web/features/ai-assistant/AiAssistantButton"
import { AiAssistantDialog } from "@web/features/ai-assistant/AiAssistantDialog"
import { AiCallPage } from "@web/features/ai-call/AiCallPage"
import { AiGroupPage } from "@web/features/ai-group/AiGroupPage"
import { AiPersonasPage } from "@web/features/ai-personas/AiPersonasPage"
import { AiTopicsPage } from "@web/features/ai-topics/AiTopicsPage"
import { AndroidPage } from "@web/features/android/AndroidPage"
import { AndroidQqPage } from "@web/features/android-qq/AndroidQqPage"
import { AppsPage } from "@web/features/apps/AppsPage"
import { CaddyPage } from "@web/features/caddy/CaddyPage"
import { CertificatesPage } from "@web/features/certificates/CertificatesPage"
import { ChatExportPage } from "@web/features/chat-export/ChatExportPage"
import { CleanupPage } from "@web/features/cleanup/CleanupPage"
import { DashboardPage } from "@web/features/dashboard/DashboardPage"
import { DatabasePage } from "@web/features/database/DatabasePage"
import { DockerPage } from "@web/features/docker/DockerPage"
import { DownloadsPage } from "@web/features/downloads/DownloadsPage"
import { EgoLitePage } from "@web/features/ego-lite/EgoLitePage"
import { GlobalFileSyncPage } from "@web/features/file-sync/GlobalFileSyncPage"
import { FilesPage, GlobalFilesPage } from "@web/features/files"
import { FirewallPage } from "@web/features/firewall/FirewallPage"
import { FlClashPage } from "@web/features/flclash/FlClashPage"
import { FrpPage } from "@web/features/frp/FrpPage"
import { FsIndexPage } from "@web/features/fs-index/FsIndexPage"
import { FsIndexStatusButton } from "@web/features/fs-index/FsIndexStatusButton"
import { GeminiPage } from "@web/features/gemini/GeminiPage"
import { GlobalAlertsPage } from "@web/features/global/GlobalAlertsPage"
import { GlobalDataSyncPage } from "@web/features/global/GlobalDataSyncPage"
import { GlobalDisksPage } from "@web/features/global/GlobalDisksPage"
import { GlobalFeaturesPage } from "@web/features/global/GlobalFeaturesPage"
import { GlobalFsIndexPage } from "@web/features/global/GlobalFsIndexPage"
import { GlobalGroupStagePage } from "@web/features/global/GlobalGroupStagePage"
import { GlobalHardwarePage } from "@web/features/global/GlobalHardwarePage"
import { GlobalNetworkPage } from "@web/features/global/GlobalNetworkPage"
import { GlobalOverviewPage } from "@web/features/global/GlobalOverviewPage"
import { GlobalPortsPage } from "@web/features/global/GlobalPortsPage"
import { GlobalSecurityPage } from "@web/features/global/GlobalSecurityPage"
import { GlobalServicesPage } from "@web/features/global/GlobalServicesPage"
import { GlobalSidebar } from "@web/features/global/GlobalSidebar"
import { GlobalSpeedtestPage } from "@web/features/global/GlobalSpeedtestPage"
import { GlobalStorePage } from "@web/features/global/GlobalStorePage"
import { GlobalToolsPage } from "@web/features/global/GlobalToolsPage"
import { GlobalTopologyPage } from "@web/features/global/GlobalTopologyPage"
import {
  GLOBAL_PAGE_LABELS,
  type GlobalPageKey,
  resolveGlobalPageKey,
} from "@web/features/global/pages"
import { useGlobalMenuLayout } from "@web/features/global/queries"
import { GooglePage } from "@web/features/google/GooglePage"
import { HackintoshPage } from "@web/features/hackintosh/HackintoshPage"
import { HardwarePage } from "@web/features/hardware/HardwarePage"
import { GlobalHostsPage } from "@web/features/hosts/GlobalHostsPage"
import { HostDisplayProvider } from "@web/features/hosts/HostDisplay"
import { HostFeatureErrorBoundary } from "@web/features/hosts/HostFeatureErrorBoundary"
import { HostSettingsPage } from "@web/features/hosts/HostSettingsPage"
import { HostTabsBar } from "@web/features/hosts/HostTabsBar"
import { getHostQueryClient } from "@web/features/hosts/host-query-client"
import {
  useHostsQuery,
  useHostsStatusQuery,
  useUpdateLocalHostSettings,
  useUpdateRemoteHost,
} from "@web/features/hosts/queries"
import { ServerConfigCard } from "@web/features/hosts/ServerConfigCard"
import { useServerConfigQuery } from "@web/features/hosts/server-config-queries"
import { useSyncedHost } from "@web/features/hosts/use-synced-host"
import { IosPage } from "@web/features/ios/IosPage"
import { LinuxQqPage } from "@web/features/linux-qq/LinuxQqPage"
import { McpBridgePage } from "@web/features/mcp-bridge/McpBridgePage"
import { McpServersPage } from "@web/features/mcp-servers/McpServersPage"
import { MediaPage } from "@web/features/media/MediaPage"
import { DouyinExportPage } from "@web/features/media-export/DouyinExportPage"
import { SodaExportPage } from "@web/features/media-export/SodaExportPage"
import { ModemPage } from "@web/features/modem/ModemPage"
import { NapcatPage } from "@web/features/napcat/NapcatPage"
import { NetworkPage, type NetworkTab } from "@web/features/network/NetworkPage"
import { NotificationCenter } from "@web/features/notifications/NotificationCenter"
import { PasswordVaultPage } from "@web/features/password-vault/PasswordVaultPage"
import { PermissionsPage } from "@web/features/permissions/PermissionsPage"
import { PiPage } from "@web/features/pi/PiPage"
import { PiDaemonPage } from "@web/features/pi-daemon"
import { ProcessesPage } from "@web/features/processes/ProcessesPage"
import { RouteTracePage } from "@web/features/route-trace/RouteTracePage"
import { SchedulesPage } from "@web/features/schedules/SchedulesPage"
import { SelfInspectPage } from "@web/features/self-inspect/SelfInspectPage"
import { SoftwareRepoPage } from "@web/features/software-repo/SoftwareRepoPage"
import { StorePage } from "@web/features/store/StorePage"
import { SystemServicesPage } from "@web/features/system-services/SystemServicesPage"
import { TaskCenter } from "@web/features/tasks/TaskCenter"
import { ToolsPage } from "@web/features/tools/ToolsPage"
import { TrafficPage } from "@web/features/traffic/TrafficPage"
import { UrlcapPage } from "@web/features/urlcap/UrlcapPage"
import { Hysteria2Page } from "@web/features/wireguard/Hysteria2Page"
import { SshSecurityPage } from "@web/features/wireguard/SshSecurityPage"
import { WireguardPage } from "@web/features/wireguard/WireguardPage"
import { XrayPage } from "@web/features/wireguard/XrayPage"
import { ArrowLeft, ArrowRight } from "lucide-react"
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "sonner"

/** URL 查询参数的规范化结果：值只能是字符串或删除（undefined）。 */
export type AppSearch = {
  feature?: FeatureKey
  host?: string
  networkTab?: NetworkTab
  globalPage?: GlobalPageKey
} & Record<string, string | undefined>

const COMPONENT_OVERLAY_STORAGE_KEY = "hostdeck:component-overlay-kinds"

const VALID_OVERLAY_KINDS = new Set<ComponentOverlayKind>([
  "self",
  "ui",
  "vendor",
])

const readComponentOverlayKinds = (): ComponentOverlayKind[] => {
  try {
    const raw = window.localStorage.getItem(COMPONENT_OVERLAY_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ComponentOverlayKind =>
        typeof item === "string" &&
        VALID_OVERLAY_KINDS.has(item as ComponentOverlayKind)
    )
  } catch {
    return []
  }
}

const getComponentOverlayKind = (
  meta: ComponentOverlayMeta
): ComponentOverlayKind => {
  if (meta.source.startsWith("freewind-ui-library/src/ui/")) return "ui"
  if (meta.source.startsWith("src/web/components/vendor/")) return "vendor"
  return "self"
}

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
  if (feature === "finder") {
    return { ...base, feature: "files" }
  }
  if (feature === "ports") {
    return { ...base, feature: "network", networkTab: "ports" }
  }
  if (feature === "photos" || feature === "videos" || feature === "music") {
    return {
      ...base,
      feature: "media",
      ...(feature === "photos" ? {} : { mediaTab: feature }),
    }
  }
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
  const historyNavRef = useRef<{ index: number; length: number }>({
    index: 0,
    length: 1,
  })
  const lastLocationHrefRef = useRef(
    typeof window === "undefined" ? "" : window.location.href
  )
  const popDirectionRef = useRef<"back" | "forward" | null>(null)
  const subscribeForwardHistory = useCallback(
    (onStoreChange: () => void) => {
      const handlePopState = (event: PopStateEvent) => {
        popDirectionRef.current = event.state === null ? "back" : "forward"
      }
      window.addEventListener("popstate", handlePopState)
      const syncPosition = () => {
        const nextHref = window.location.href
        const prevHref = lastLocationHrefRef.current
        lastLocationHrefRef.current = nextHref
        const popDir = popDirectionRef.current
        popDirectionRef.current = null
        if (nextHref === prevHref) return
        const prev = historyNavRef.current
        if (popDir === "back") {
          historyNavRef.current = {
            ...prev,
            index: Math.max(0, prev.index - 1),
          }
        } else if (popDir === "forward") {
          historyNavRef.current = {
            ...prev,
            index: Math.min(prev.length - 1, prev.index + 1),
          }
        } else {
          const nextIndex = prev.index + 1
          historyNavRef.current = {
            index: nextIndex,
            length: nextIndex + 1,
          }
        }
        onStoreChange()
      }
      const unsubscribe = router.history.subscribe(syncPosition)
      return () => {
        window.removeEventListener("popstate", handlePopState)
        unsubscribe()
      }
    },
    [router]
  )
  const canGoForward = useSyncExternalStore(
    subscribeForwardHistory,
    () =>
      historyNavRef.current.index < historyNavRef.current.length - 1 &&
      window.history.state !== null,
    () => false
  )

  const selectFeature = (next: FeatureKey): void => {
    if (next === feature) return
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: next === "overview" ? undefined : next,
        // 切换功能时清掉子页定位，避免留下无意义的深链。
        piTab: undefined,
        mediaTab: undefined,
        networkTab: undefined,
        scheduleTab: undefined,
        selfInspectTab: undefined,
        androidTab: undefined,
        androidSerial: undefined,
        androidTool: undefined,
        iosTab: undefined,
        iosDevice: undefined,
        napcatInstance: undefined,
        dockerContainer: undefined,
      }),
    })
  }

  const networkTab: NetworkTab =
    search.networkTab === "ports" ||
    search.networkTab === "interfaces" ||
    search.networkTab === "dns-routes"
      ? search.networkTab
      : "services"

  const selectNetworkTab = (next: NetworkTab): void => {
    void navigate({
      to: ".",
      replace: true,
      search: (prev: AppSearch) => ({
        ...prev,
        feature: "network",
        networkTab: next === "services" ? undefined : next,
      }),
    })
  }

  const globalPage = resolveGlobalPageKey(search.globalPage)

  const selectGlobalPage = (next: GlobalPageKey): void => {
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        host: GLOBAL_HOST_ID,
        feature: undefined,
        globalPage: next === "overview" ? undefined : next,
      }),
    })
  }

  const napcatInstance =
    typeof search.napcatInstance === "string" && search.napcatInstance.trim()
      ? search.napcatInstance.trim()
      : undefined

  const dockerContainer =
    typeof search.dockerContainer === "string" && search.dockerContainer.trim()
      ? search.dockerContainer.trim()
      : undefined

  return {
    feature,
    hostParam: search.host,
    networkTab,
    globalPage,
    napcatInstance,
    dockerContainer,
    canGoBack,
    canGoForward,
    selectFeature,
    selectNetworkTab,
    selectGlobalPage,
  }
}

export const App = () => {
  const rootQueryClient = useQueryClient()
  const navigate = useNavigate()
  const {
    feature,
    hostParam,
    networkTab,
    globalPage,
    napcatInstance,
    dockerContainer,
    canGoBack,
    canGoForward,
    selectFeature,
    selectNetworkTab,
    selectGlobalPage,
  } = useFeatureNavigation()
  const hostsQuery = useHostsQuery(true)
  const hostsStatusQuery = useHostsStatusQuery(true)
  const updateLocalHost = useUpdateLocalHostSettings()
  const updateRemoteHost = useUpdateRemoteHost()

  const enabledRemoteIds = (hostsQuery.data?.hosts ?? [])
    .filter((item) => item.enabled)
    .map((item) => item.id)

  const resetInvalidHostParam = useCallback(() => {
    void navigate({
      to: ".",
      replace: true,
      search: (prev: AppSearch) => ({ ...prev, host: undefined }),
    })
  }, [navigate])

  const {
    resolvedHostId,
    syncedHostId,
    isGlobalMode,
    isHostSyncing,
    effectiveScopedHostId,
  } = useSyncedHost({
    hostParam,
    enabledRemoteIds,
    hostsLoaded: Boolean(hostsQuery.data),
    rootQueryClient,
    onResetInvalidHostParam: resetInvalidHostParam,
  })

  const selectHost = (nextHostId: string): void => {
    const validTarget = resolveActiveHostId(nextHostId, enabledRemoteIds)
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        host: validTarget === LOCAL_HOST_ID ? undefined : validTarget,
        // 切到「全局」时清掉单机页面参数；从「全局」或「主机设置」切回具体主机时回到该主机概览。
        feature:
          validTarget === GLOBAL_HOST_ID ||
          prev.host === GLOBAL_HOST_ID ||
          prev.feature === "hosts"
            ? undefined
            : prev.feature,
        globalPage:
          validTarget === GLOBAL_HOST_ID ? prev.globalPage : undefined,
        piTab: undefined,
        napcatInstance: undefined,
        dockerContainer: undefined,
      }),
    })
  }

  const openHostFeature = (
    nextHostId: string,
    nextFeature: FeatureKey
  ): void => {
    const validTarget = resolveActiveHostId(nextHostId, enabledRemoteIds)
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        host: validTarget === LOCAL_HOST_ID ? undefined : validTarget,
        feature: nextFeature === "overview" ? undefined : nextFeature,
        globalPage: undefined,
        piTab: undefined,
        mediaTab: undefined,
        networkTab: undefined,
        scheduleTab: undefined,
        selfInspectTab: undefined,
        androidTab: undefined,
        androidSerial: undefined,
        androidTool: undefined,
        iosTab: undefined,
        iosDevice: undefined,
        napcatInstance: undefined,
        dockerContainer: undefined,
      }),
    })
  }

  const goBack = (): void => {
    window.history.back()
  }

  const goForward = (): void => {
    if (!canGoForward) return
    window.history.forward()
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

  const showGlobalView = isGlobalMode && feature !== "hosts"

  // 认证是无状态的：清掉密码 cookie 后整页刷新即可回到登录页。
  const scopedQueryClient = getHostQueryClient(
    effectiveScopedHostId,
    rootQueryClient
  )
  const serverConfigQuery = useServerConfigQuery(
    !showGlobalView && !isHostSyncing,
    scopedQueryClient
  )
  const { menuLayoutQuery, recordRecent, removeRecent } = useGlobalMenuLayout()
  const enabledFeatures = useMemo(() => {
    const list = serverConfigQuery.data?.features
    if (!list) return undefined
    return new Set(list.filter((item) => item.enabled).map((item) => item.key))
  }, [serverConfigQuery.data])

  const rawHostPlatform =
    serverConfigQuery.data?.platform ??
    (effectiveScopedHostId === LOCAL_HOST_ID
      ? hostsStatusQuery.data?.localPlatform
      : hostsStatusQuery.data?.hosts.find(
          (item) => item.id === effectiveScopedHostId
        )?.platform)
  const activeHostPlatform = resolveFeaturePlatform(rawHostPlatform)

  const handleSelectFeature = (next: FeatureKey): void => {
    recordRecent(next)
    selectFeature(next)
  }

  const handleOpenHostFeature = (
    nextHostId: string,
    nextFeature: FeatureKey
  ): void => {
    recordRecent(nextFeature)
    openHostFeature(nextHostId, nextFeature)
  }

  const activeHostLabel =
    effectiveScopedHostId === LOCAL_HOST_ID
      ? hostsQuery.data?.local.displayName || "本机"
      : (hostsQuery.data?.hosts.find(
          (item) => item.id === effectiveScopedHostId
        )?.name ?? effectiveScopedHostId)

  const hostTabsSlot = (
    <HostTabsBar
      overview={hostsQuery.data}
      status={hostsStatusQuery.data}
      activeHostId={resolvedHostId}
      inHostSettings={feature === "hosts"}
      onSelectHost={selectHost}
      onOpenHostSettings={() => selectFeature("hosts")}
    />
  )

  const activeHostExpiresAt =
    syncedHostId === LOCAL_HOST_ID
      ? (hostsQuery.data?.local.expiresAt ?? null)
      : (hostsQuery.data?.hosts.find((item) => item.id === syncedHostId)
          ?.expiresAt ?? null)
  const activeHostIcon =
    syncedHostId === LOCAL_HOST_ID
      ? (hostsQuery.data?.local.icon ?? null)
      : (hostsQuery.data?.hosts.find((item) => item.id === syncedHostId)
          ?.icon ?? null)
  const activeHostIconColor =
    syncedHostId === LOCAL_HOST_ID
      ? (hostsQuery.data?.local.iconColor ?? null)
      : (hostsQuery.data?.hosts.find((item) => item.id === syncedHostId)
          ?.iconColor ?? null)

  const handleActiveHostIconChange = async (next: {
    icon: HostIconKey | null
    iconColor: HostIconColorKey | null
  }): Promise<void> => {
    try {
      if (syncedHostId === LOCAL_HOST_ID) {
        await updateLocalHost.mutateAsync({
          displayName: activeHostLabel,
          icon: next.icon,
          iconColor: next.iconColor,
        })
      } else {
        await updateRemoteHost.mutateAsync({
          hostId: syncedHostId,
          body: { icon: next.icon, iconColor: next.iconColor },
        })
      }
      toast.success(`已更新「${activeHostLabel}」的图标`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleActiveHostExpiryChange = async (
    next: number | null
  ): Promise<void> => {
    try {
      if (syncedHostId === LOCAL_HOST_ID) {
        await updateLocalHost.mutateAsync({
          displayName: activeHostLabel,
          expiresAt: next,
        })
      } else {
        await updateRemoteHost.mutateAsync({
          hostId: syncedHostId,
          body: { expiresAt: next },
        })
      }
      toast.success(
        next === null
          ? `已清除「${activeHostLabel}」的到期日期`
          : `已更新「${activeHostLabel}」的到期日期`
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const [componentOverlayKinds, setComponentOverlayKinds] = useState<
    ComponentOverlayKind[]
  >(readComponentOverlayKinds)

  const handleComponentOverlayKindsChange = (next: ComponentOverlayKind[]) => {
    setComponentOverlayKinds(next)
    try {
      window.localStorage.setItem(
        COMPONENT_OVERLAY_STORAGE_KEY,
        JSON.stringify(next)
      )
    } catch {
      // 忽略本地存储写入失败
    }
  }

  const classifyComponentOverlay = useCallback(
    (meta: ComponentOverlayMeta): ComponentOverlayClassification | null => {
      const kind = getComponentOverlayKind(meta)
      if (!componentOverlayKinds.includes(kind)) return null
      if (kind === "ui") {
        return { tone: "success", label: `UI库 · ${meta.name}`, priority: 1 }
      }
      if (kind === "vendor") {
        return { tone: "info", label: `第三方 · ${meta.name}`, priority: 1 }
      }
      return { tone: "destructive", priority: 2 }
    },
    [componentOverlayKinds]
  )

  const isLocalActiveHost = effectiveScopedHostId === LOCAL_HOST_ID

  const hostToolbarSlot = (
    <Toolbar
      variant="subtle"
      border="bottom"
      size="sm"
      wrap={false}
      aria-label={`${activeHostLabel}主机工具栏`}
      className="px-2.5"
    >
      <ToolbarGroup>
        <RestartButton
          key={effectiveScopedHostId}
          variant="ghost"
          size="icon-sm"
          popoverSide="bottom"
          label="重启服务"
          confirmTitle={
            isLocalActiveHost
              ? "确认重启本机服务？"
              : `确认重启「${activeHostLabel}」服务？`
          }
          confirmActionLabel="重启"
          probeUrl={resolveTargetApiPath("/api/health", effectiveScopedHostId)}
          initialDelayMs={5000}
          afterRecover={isLocalActiveHost ? "reload" : "reset"}
          onRecovered={() => {
            if (!isLocalActiveHost) {
              void rootQueryClient.invalidateQueries()
              void scopedQueryClient.invalidateQueries()
              toast.success(`「${activeHostLabel}」服务已恢复`)
            }
          }}
          aria-label={`重启「${activeHostLabel}」服务`}
          title={`重启「${activeHostLabel}」服务`}
          onRestart={async () => {
            await restartSelfSystemService(effectiveScopedHostId)
          }}
        />
      </ToolbarGroup>
    </Toolbar>
  )

  const sidebarFooterSlot = (
    <SidebarSettingsToolbar
      overlayKinds={componentOverlayKinds}
      onOverlayKindsChange={handleComponentOverlayKindsChange}
      onRestartService={async () => {
        await restartSelfSystemService(LOCAL_HOST_ID)
      }}
    />
  )

  const openAndroid = (tab: "overview" | "redroid" | "docker"): void => {
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: "android",
        piTab: undefined,
        mediaTab: undefined,
        networkTab: undefined,
        scheduleTab: undefined,
        selfInspectTab: undefined,
        androidTab: tab === "overview" ? undefined : tab,
        androidSerial: undefined,
        androidTool: undefined,
        iosTab: undefined,
        iosDevice: undefined,
        napcatInstance: undefined,
        dockerContainer: undefined,
      }),
    })
  }

  const openNapcat = (instance?: string): void => {
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: "napcat",
        piTab: undefined,
        mediaTab: undefined,
        networkTab: undefined,
        scheduleTab: undefined,
        selfInspectTab: undefined,
        androidTab: undefined,
        androidSerial: undefined,
        androidTool: undefined,
        iosTab: undefined,
        iosDevice: undefined,
        napcatInstance: instance?.trim() || undefined,
        dockerContainer: undefined,
      }),
    })
  }

  const openDocker = (container?: string): void => {
    void navigate({
      to: ".",
      search: (prev: AppSearch) => ({
        ...prev,
        feature: "docker",
        tab: undefined,
        piTab: undefined,
        mediaTab: undefined,
        networkTab: undefined,
        scheduleTab: undefined,
        selfInspectTab: undefined,
        androidTab: undefined,
        androidSerial: undefined,
        androidTool: undefined,
        iosTab: undefined,
        iosDevice: undefined,
        napcatInstance: undefined,
        dockerContainer: container?.trim() || undefined,
      }),
    })
  }

  return (
    <HostDisplayProvider
      overview={hostsQuery.data}
      status={hostsStatusQuery.data}
    >
      <div className="flex h-svh w-full overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-hidden [contain:layout]">
          <SidebarProvider
            defaultWidth={(() => {
              try {
                const raw = window.localStorage.getItem(
                  "hostdeck.sidebar-width"
                )
                const parsed = raw ? Number(raw) : Number.NaN
                return Number.isFinite(parsed) ? parsed : 256
              } catch {
                return 256
              }
            })()}
            onWidthCommit={(nextWidth) => {
              try {
                window.localStorage.setItem(
                  "hostdeck.sidebar-width",
                  String(nextWidth)
                )
              } catch {
                // 禁用存储时忽略持久化
              }
            }}
            className="h-svh overflow-hidden"
          >
            {showGlobalView ? (
              <GlobalSidebar
                active={globalPage}
                onSelect={selectGlobalPage}
                hostSlot={hostTabsSlot}
                footerSlot={sidebarFooterSlot}
              />
            ) : (
              <AppSidebar
                active={feature}
                onSelect={handleSelectFeature}
                platform={activeHostPlatform}
                enabledFeatures={enabledFeatures}
                menuLayout={menuLayoutQuery.data?.layout}
                onRemoveRecent={removeRecent}
                hostSlot={hostTabsSlot}
                toolbarSlot={hostToolbarSlot}
                footerSlot={sidebarFooterSlot}
              />
            )}
            <SidebarInset className="h-full min-h-0 min-w-0 overflow-hidden">
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-2">
                <SidebarTrigger />
                {canGoBack ? (
                  <Button
                    variant="ghost"
                    size="icon-md"
                    aria-label="返回"
                    title="返回"
                    onClick={goBack}
                  >
                    <ArrowLeft />
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon-md"
                  aria-label="向前"
                  title="向前"
                  disabled={!canGoForward}
                  onClick={goForward}
                >
                  <ArrowRight />
                </Button>
                <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                  {showGlobalView || isHostSyncing ? null : (
                    <>
                      <AiAssistantButton />
                      <QueryClientProvider client={scopedQueryClient}>
                        <TaskCenter key={effectiveScopedHostId} />
                      </QueryClientProvider>
                      {enabledFeatures === undefined ||
                      enabledFeatures.has("fs-index") ? (
                        <QueryClientProvider client={scopedQueryClient}>
                          <FsIndexStatusButton
                            key={effectiveScopedHostId}
                            onOpen={() => selectFeature("fs-index")}
                          />
                        </QueryClientProvider>
                      ) : null}
                    </>
                  )}
                  <NotificationCenter />
                </div>
              </div>
              {/* 内容区只给确定高度与兜底滚动：各页自己用 min-h-0 flex-1 的局部滚动区。 */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
                {showGlobalView ? (
                  <HostFeatureErrorBoundary
                    key={`global:${globalPage}`}
                    hostLabel="全局"
                    featureLabel={GLOBAL_PAGE_LABELS[globalPage]}
                    onOpenHostSettings={() => selectFeature("hosts")}
                  >
                    {globalPage === "overview" ? (
                      <GlobalOverviewPage
                        onOpenHostFeature={handleOpenHostFeature}
                        onSelectGlobalPage={selectGlobalPage}
                      />
                    ) : null}
                    {globalPage === "hosts" ? <GlobalHostsPage /> : null}
                    {globalPage === "hardware" ? (
                      <GlobalHardwarePage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "disks" ? (
                      <GlobalDisksPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "files" ? <GlobalFilesPage /> : null}
                    {globalPage === "file-sync" ? <GlobalFileSyncPage /> : null}
                    {globalPage === "fs-index" ? (
                      <GlobalFsIndexPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "network" ? (
                      <GlobalNetworkPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "services" ? (
                      <GlobalServicesPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "ports" ? (
                      <GlobalPortsPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "security" ? (
                      <GlobalSecurityPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "features" ? (
                      <GlobalFeaturesPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "store" ? (
                      <GlobalStorePage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "tools" ? (
                      <GlobalToolsPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "alerts" ? (
                      <GlobalAlertsPage
                        onOpenHostFeature={handleOpenHostFeature}
                      />
                    ) : null}
                    {globalPage === "speedtest" ? (
                      <GlobalSpeedtestPage />
                    ) : null}
                    {globalPage === "topology" ? <GlobalTopologyPage /> : null}
                    {globalPage === "data-sync" ? <GlobalDataSyncPage /> : null}
                    {globalPage === "group-stage" ? (
                      <GlobalGroupStagePage />
                    ) : null}
                  </HostFeatureErrorBoundary>
                ) : isHostSyncing ? null : feature === "hosts" ? (
                  <HostFeatureErrorBoundary
                    key={`${resolvedHostId}:hosts`}
                    hostLabel={activeHostLabel}
                    featureLabel={FEATURE_LABELS.hosts}
                    onOpenHostSettings={() => selectFeature("hosts")}
                  >
                    <HostSettingsPage
                      activeHostId={resolvedHostId}
                      onSelectHost={selectHost}
                      serverConfigSlot={
                        <QueryClientProvider client={scopedQueryClient}>
                          <ServerConfigCard
                            key={effectiveScopedHostId}
                            hostLabel={activeHostLabel}
                          />
                        </QueryClientProvider>
                      }
                    />
                  </HostFeatureErrorBoundary>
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
                        {feature === "overview" ? (
                          <DashboardPage
                            expirySlot={
                              <div className="flex flex-wrap items-center gap-2">
                                <HostIconPicker
                                  id="dashboard-host-icon"
                                  icon={activeHostIcon}
                                  iconColor={activeHostIconColor}
                                  isLocal={syncedHostId === LOCAL_HOST_ID}
                                  compact
                                  disabled={
                                    updateLocalHost.isPending ||
                                    updateRemoteHost.isPending
                                  }
                                  onChange={(next) =>
                                    void handleActiveHostIconChange(next)
                                  }
                                />
                                <span className="text-muted-foreground">
                                  到期
                                </span>
                                <ExpiryDatePicker
                                  id="dashboard-host-expires"
                                  value={activeHostExpiresAt}
                                  compact
                                  disabled={
                                    updateLocalHost.isPending ||
                                    updateRemoteHost.isPending
                                  }
                                  onChange={(next) =>
                                    void handleActiveHostExpiryChange(next)
                                  }
                                />
                              </div>
                            }
                          />
                        ) : null}
                        {feature === "files" ? (
                          <FilesPage
                            onOpenCleanup={() => selectFeature("cleanup")}
                          />
                        ) : null}
                        {feature === "fs-index" ? <FsIndexPage /> : null}
                        {feature === "processes" ? <ProcessesPage /> : null}
                        {feature === "traffic" ? <TrafficPage /> : null}
                        {feature === "frp" ? <FrpPage /> : null}
                        {feature === "caddy" ? <CaddyPage /> : null}
                        {feature === "system-services" ? (
                          <SystemServicesPage />
                        ) : null}
                        {feature === "schedules" ? <SchedulesPage /> : null}
                        {feature === "pi" ? <PiPage /> : null}
                        {feature === "pi-daemon" ? <PiDaemonPage /> : null}
                        {feature === "gemini" ? <GeminiPage /> : null}
                        {feature === "google" ? <GooglePage /> : null}
                        {feature === "flclash" ? <FlClashPage /> : null}
                        {feature === "urlcap" ? <UrlcapPage /> : null}
                        {feature === "soda-export" ? <SodaExportPage /> : null}
                        {feature === "douyin-export" ? (
                          <DouyinExportPage />
                        ) : null}
                        {feature === "ego-lite" ? <EgoLitePage /> : null}
                        {feature === "chat-export" ? <ChatExportPage /> : null}
                        {feature === "napcat" ? (
                          <NapcatPage
                            key={effectiveScopedHostId}
                            instance={napcatInstance}
                            onOpenDocker={openDocker}
                          />
                        ) : null}
                        {feature === "linux-qq" ? (
                          <LinuxQqPage
                            key={effectiveScopedHostId}
                            onOpenDocker={openDocker}
                          />
                        ) : null}
                        {feature === "android-qq" ? (
                          <AndroidQqPage
                            key={effectiveScopedHostId}
                            activeHostIp={
                              activeHostPlatform === "android"
                                ? hostsQuery.data?.hosts.find(
                                    (item) => item.id === effectiveScopedHostId
                                  )?.host
                                : undefined
                            }
                            activeHostName={
                              activeHostPlatform === "android"
                                ? activeHostLabel
                                : undefined
                            }
                            onOpenAndroid={openAndroid}
                            onOpenDocker={() => openDocker()}
                          />
                        ) : null}
                        {feature === "docker" ? (
                          <DockerPage
                            highlightContainer={dockerContainer}
                            onOpenContainer={openDocker}
                          />
                        ) : null}
                        {feature === "downloads" ? <DownloadsPage /> : null}
                        {feature === "android" ? (
                          <AndroidPage onOpenNapcat={openNapcat} />
                        ) : null}
                        {feature === "ios" ? <IosPage /> : null}
                        {feature === "database" ? <DatabasePage /> : null}
                        {feature === "hardware" ? <HardwarePage /> : null}
                        {feature === "hackintosh" ? <HackintoshPage /> : null}
                        {feature === "cleanup" ? <CleanupPage /> : null}
                        {feature === "network" ? (
                          <NetworkPage
                            initialTab={networkTab}
                            onTabChange={selectNetworkTab}
                          />
                        ) : null}
                        {feature === "modem" ? <ModemPage /> : null}
                        {feature === "route-trace" ? <RouteTracePage /> : null}
                        {feature === "apps" ? <AppsPage /> : null}
                        {feature === "software-repo" ? (
                          <SoftwareRepoPage />
                        ) : null}
                        {feature === "store" ? <StorePage /> : null}
                        {feature === "firewall" ? <FirewallPage /> : null}
                        {feature === "wireguard" ? <WireguardPage /> : null}
                        {feature === "xray" ? <XrayPage /> : null}
                        {feature === "hysteria2" ? <Hysteria2Page /> : null}
                        {feature === "ssh-security" ? (
                          <SshSecurityPage />
                        ) : null}
                        {feature === "mcp-servers" ? <McpServersPage /> : null}
                        {feature === "mcp-bridge" ? <McpBridgePage /> : null}
                        {feature === "ai-topics" ? <AiTopicsPage /> : null}
                        {feature === "ai-call" ? <AiCallPage /> : null}
                        {feature === "ai-group" ? (
                          <AiGroupPage
                            onOpenPersonas={() => selectFeature("ai-personas")}
                          />
                        ) : null}
                        {feature === "ai-personas" ? <AiPersonasPage /> : null}
                        {feature === "permissions" ? <PermissionsPage /> : null}
                        {feature === "certificates" ? (
                          <CertificatesPage />
                        ) : null}
                        {feature === "accounts" ? <AccountsPage /> : null}
                        {feature === "password-vault" ? (
                          <PasswordVaultPage />
                        ) : null}
                        {feature === "tools" ? <ToolsPage /> : null}
                        {feature === "media" ? <MediaPage /> : null}
                        {feature === "self-inspect" ? (
                          <SelfInspectPage />
                        ) : null}
                      </div>
                    </HostFeatureErrorBoundary>
                  </QueryClientProvider>
                )}
              </div>
            </SidebarInset>
            {showGlobalView || isHostSyncing ? null : (
              <QueryClientProvider client={scopedQueryClient}>
                <AiAssistantDialog
                  key={effectiveScopedHostId}
                  onOpenModelSettings={openAiAssistantSettings}
                />
              </QueryClientProvider>
            )}
          </SidebarProvider>
        </div>
        <SideSpacer
          side="right"
          defaultValue={(() => {
            try {
              const raw = window.localStorage.getItem(
                "hostdeck.desktop-spacer-width"
              )
              const parsed = raw ? Number(raw) : Number.NaN
              return Number.isFinite(parsed) && parsed >= 0 ? parsed : 100
            } catch {
              return 100
            }
          })()}
          min={0}
          onValueCommit={(nextWidth) => {
            try {
              window.localStorage.setItem(
                "hostdeck.desktop-spacer-width",
                String(nextWidth)
              )
            } catch {
              // 禁用存储时忽略持久化
            }
          }}
          label="调整主界面宽度"
        />
        <ComponentOverlay
          open={componentOverlayKinds.length > 0}
          classify={classifyComponentOverlay}
        />
      </div>
    </HostDisplayProvider>
  )
}

/** 根路由只负责把 ?feature= 与 ?host= 规范化为类型安全的搜索状态，页面分发仍由 App 承担。 */
export const rootRoute = createRootRoute({
  validateSearch: parseFeatureSearch,
  component: App,
})
