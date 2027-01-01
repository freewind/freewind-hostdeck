import { API_BASE } from "@shared/api-path"
import { createAccountsApp } from "./accounts/handlers"
import type { AccountsStore } from "./accounts/store"
import {
  createAiAssistantApp,
  registerAiAssistantStreamEndpoint,
} from "./ai-assistant/handlers"
import {
  createAiTopicApp,
  registerAiTopicStreamEndpoint,
} from "./ai-assistant/topic-handlers"
import {
  createAiCallApp,
  registerAiCallStreamEndpoint,
} from "./ai-call/handlers"
import {
  createAiGroupApp,
  registerAiGroupMemeFileEndpoint,
} from "./ai-group/handlers"
import { createAiPersonasApp } from "./ai-personas/handlers"
import type { AiPersonaStore } from "./ai-personas/store"
import { createAndroidApp } from "./android/handlers"
import {
  createAndroidQqApp,
  registerAndroidQqScreenEndpoint,
} from "./android-qq/handlers"
import { createAppsApp } from "./apps/handlers"
import { createCaddyApp } from "./caddy/handlers"
import {
  createCertificatesApp,
  registerCertificateDownloadEndpoint,
} from "./certificates/handlers"
import type { CertificatesService } from "./certificates/service"
import {
  createChatExportApp,
  registerChatExportDownloadEndpoints,
} from "./chat-export/handlers"
import {
  type ChatExportQqService,
  getChatExportQqService,
} from "./chat-export/qq-service"
import { createCleanupApp } from "./cleanup/handlers"
import { registerCollaborationEventEndpoint } from "./collaboration/events"
import { createCollaborationApp } from "./collaboration/handlers"
import { CollaborationStore } from "./collaboration/store"
import type { AppHono } from "./common/hono"
import { createDomainApp } from "./common/hono"
import {
  currentTraceId,
  newTraceId,
  runWithTraceId,
} from "./common/logduck/trace"
import { createDashboardApp } from "./dashboard/handlers"
import {
  createDatabaseBackupsApp,
  registerDatabaseBackupTransferEndpoints,
} from "./database/backups/handlers"
import { reconcileDatabaseBackupsAtStartup } from "./database/backups/service"
import {
  createDatabaseApp,
  createDatabaseService,
  type DatabaseService,
} from "./database/handlers"
import { createDisksApp } from "./disks/handlers"
import { createDockerApp } from "./docker/handlers"
import { createDockerService, type DockerServiceCli } from "./docker/service"
import {
  createDownloadsApp,
  registerDownloadsTransferEndpoints,
} from "./downloads/handlers"
import { type DownloadsService, getDownloadsService } from "./downloads/service"
import { createEgoLiteApp } from "./ego-lite/handlers"
import { createFileSyncApp } from "./file-sync/handlers"
import {
  createFileSyncRuntime,
  type FileSyncRuntime,
} from "./file-sync/scheduler"
import { createFilesApp, registerUploadEndpoint } from "./files/handlers"
import { createFirewallApp } from "./firewall/handlers"
import {
  createFlClashApp,
  registerFlClashRuleSetYamlEndpoint,
} from "./flclash/handlers"
import { createFrpApp } from "./frp/handlers"
import type { FreewindFsIndexClient } from "./fs-index/client"
import { createFsIndexApp } from "./fs-index/handlers"
import { createGeminiApp } from "./gemini/handlers"
import { createGlobalApp } from "./global/handlers"
import { registerSelfDeployEndpoints } from "./global/self-deploy"
import { createSpeedtestApp } from "./global/speedtest"
import { createGoogleApp } from "./google/handlers"
import { createGroupStageApp } from "./group-stage/handlers"
import { createHackintoshApp } from "./hackintosh/handlers"
import { createHardwareApp } from "./hardware/handlers"
import { createHealthApp } from "./health/handlers"
import { createHostsApp } from "./hosts/handlers"
import type { LanScanController } from "./hosts/lan-scan"
import type { HostProbeFn } from "./hosts/probe"
import { registerHostProxyEndpoint } from "./hosts/proxy"
import { getHostStore, type HostStore } from "./hosts/store"
import { createIosApp, registerIosFileTransferEndpoints } from "./ios/handlers"
import { getIosStore, type IosStore } from "./ios/store"
import {
  createLinuxQqApp,
  registerLinuxQqScreenEndpoint,
} from "./linux-qq/handlers"
import type { LinuxQqStore } from "./linux-qq/store"
import { createLogduckApp } from "./logduck/handlers"
import { createMcpBridgeApp } from "./mcp-bridge/handlers"
import {
  getMcpBridgeService,
  type McpBridgeService,
} from "./mcp-bridge/service"
import { createMcpServersApp } from "./mcp-servers/handlers"
import { getMcpRuntime } from "./mcp-servers/runtime"
import {
  createMcpServersService,
  type McpServersService,
} from "./mcp-servers/service"
import { getMcpServerStore } from "./mcp-servers/store"
import { listLocalFileSyncPaths } from "./media/dedup"
import {
  createMediaApp,
  registerMediaBasicItemsStreamEndpoint,
  registerMediaDiscoverStreamEndpoint,
  registerMediaScanStreamEndpoint,
} from "./media/handlers"
import { getMediaStore, type MediaStore } from "./media/store"
import { startThumbPrewarm } from "./media/thumb-prewarm"
import { registerMediaTransferEndpoints } from "./media/transfer"
import {
  createMediaExportApp,
  registerMediaExportTransferEndpoints,
} from "./media-export/handlers"
import {
  getMediaExportService,
  type MediaExportService,
} from "./media-export/service"
import { createMihomoTrafficApp } from "./mihomo-traffic/handlers"
import { createModemApp } from "./modem/handlers"
import type { ModemStore } from "./modem/store"
import { createNapcatApp } from "./napcat/handlers"
import type { NapcatStore } from "./napcat/store"
import { createNetworkApp } from "./network/handlers"
import { createNotificationsApp } from "./notifications/handlers"
import { createOcrApp } from "./ocr/handlers"
import {
  createPasswordVaultApp,
  registerPasswordVaultEndpoints,
} from "./password-vault/handlers"
import {
  createPermissionsApp,
  type PermissionsService,
  registerPermissionIconEndpoint,
} from "./permissions/handlers"
import { createPiApp } from "./pi/handlers"
import { registerPiDaemonEventEndpoint } from "./pi-daemon/events"
import { createPiDaemonApp } from "./pi-daemon/handlers"
import { createPortsApp } from "./ports/handlers"
import { createProcessesApp } from "./processes/handlers"
import { createProxyLinesApp } from "./proxy-lines/handlers"
import type { ProxyLinesStore } from "./proxy-lines/store"
import { createRouteTraceApp } from "./route-trace/handlers"
import type { RouteTraceStore } from "./route-trace/store"
import {
  createSchedulesApp,
  createSchedulesRuntime,
  type SchedulesRuntime,
} from "./schedules/handlers"
import { createSelfInspectApp } from "./self-inspect/handlers"
import { registerOpenApiDocsEndpoint } from "./self-inspect/openapi-docs"
import { createServerConfigApp } from "./server-config/handlers"
import {
  getServerConfigStore,
  type ServerConfigStore,
} from "./server-config/store"
import {
  createSoftwareRepoApp,
  registerSoftwareRepoTransferEndpoints,
} from "./software-repo/handlers"
import {
  createStoreApp,
  registerStoreTransferEndpoints,
} from "./store/handlers"
import { getStoreRepository, type StoreRepository } from "./store/store"
import { createSystemServicesApp } from "./system-services/handlers"
import { createTasksApp } from "./tasks/handlers"
import { createTaskRuntime, type TaskRuntime } from "./tasks/runtime"
import { createToolsApp } from "./tools/handlers"
import { createTrafficApp } from "./traffic/handlers"
import {
  createUrlcapApp,
  registerUrlcapTransferEndpoints,
} from "./urlcap/handlers"
import { createUrlcapService, type UrlcapService } from "./urlcap/service"
import { createWireguardApp } from "./wireguard/handlers"

/** dev 与生产共用的 Hono 应用（fetch 形态，不监听端口）。 */
export const createApp = (injected?: {
  /** 注入任务运行时；缺省时使用真实数据库与子进程执行器。测试可传受控替身。 */
  tasks?: TaskRuntime
  /** HTTP 测试关闭业务迁移与采样；生产默认执行初始化。 */
  initializeBusiness?: boolean
  /** 仅测试使用：替换 Docker 域的只读/预检查执行层。 */
  dockerCli?: DockerServiceCli
  /** 仅测试使用：替换 database 域的服务。 */
  database?: DatabaseService
  /** 仅测试使用：替换 MCP Servers 域服务。 */
  mcpServers?: McpServersService
  /** 仅测试使用：替换 MCP Bridge 域服务。 */
  mcpBridge?: McpBridgeService
  /** 仅测试使用：替换协作数据存储。 */
  collaboration?: CollaborationStore
  /** 仅测试使用：替换多主机存储、局域网扫描器与探针。 */
  hosts?: HostStore
  lanScanner?: LanScanController
  hostProbe?: HostProbeFn
  /** 仅测试使用：替换权限矩阵服务。 */
  permissions?: PermissionsService
  /** 仅测试使用：替换本机证书服务。 */
  certificates?: CertificatesService
  /** 仅测试使用：替换媒体库存储。 */
  media?: MediaStore
  /** 仅测试使用：替换汽水抖音导出服务。 */
  mediaExport?: MediaExportService
  /** 仅测试使用：替换 Chat 导出 QQ 服务。 */
  chatExportQq?: ChatExportQqService
  /** 仅测试使用：替换资源下载服务。 */
  downloads?: DownloadsService
  /** 仅测试使用：替换当前主机功能配置存储。 */
  serverConfig?: ServerConfigStore
  /** 仅测试使用：替换软件仓库根目录。 */
  softwareRepoDir?: string
  /** 仅测试使用：替换应用商店仓库存储。 */
  store?: StoreRepository
  /** 仅测试使用：替换统一文件系统索引存储。 */
  fsIndex?: FreewindFsIndexClient
  /** 注入定时任务运行时；常驻进程启动调度器，测试可传临时库替身。 */
  schedules?: SchedulesRuntime
  /** 注入重要资料同步运行时；常驻进程启动调度器，测试可传临时库替身。 */
  fileSync?: FileSyncRuntime
  /** 仅测试使用：替换密码库密文文件路径。 */
  passwordVaultFile?: string
  /** 仅测试使用：替换账号资产存储。 */
  accounts?: AccountsStore
  /** 仅测试使用：替换代理线路存储。 */
  proxyLines?: ProxyLinesStore
  /** 仅测试使用：替换线路诊断缓存与历史存储。 */
  routeTrace?: RouteTraceStore
  /** 仅测试使用：替换 iOS 设备配置与命令历史存储。 */
  ios?: IosStore
  /** 仅测试使用：替换光猫连接配置存储。 */
  modem?: ModemStore
  /** 仅测试使用：替换 NapCat 配置存储。 */
  napcat?: NapcatStore
  /** 仅测试使用：替换纯官方 Linux QQ 元数据存储。 */
  linuxQq?: LinuxQqStore
  /** 仅测试使用：替换 AI 角色定义存储。 */
  aiPersonas?: AiPersonaStore
  /** 仅测试使用：替换 URL 捕获服务。 */
  urlcap?: UrlcapService
}) => {
  const taskRuntime = injected?.tasks ?? createTaskRuntime()
  const schedulesRuntime = injected?.schedules ?? createSchedulesRuntime()
  const hostStore = injected?.hosts ?? getHostStore()
  const fileSyncRuntime = injected?.fileSync ?? createFileSyncRuntime(hostStore)
  const iosStore = injected?.ios ?? getIosStore()
  const mediaStore = injected?.media ?? getMediaStore()
  const mediaExportService = injected?.mediaExport ?? getMediaExportService()
  const chatExportQqService = injected?.chatExportQq ?? getChatExportQqService()
  const storeRepo = injected?.store ?? getStoreRepository()
  const downloadsService = injected?.downloads ?? getDownloadsService()

  const apiApp: AppHono = createDomainApp()

  // 每个请求一个有界的 trace_id：优先沿用客户端传来的，没有就新生成，并回写响应头。
  apiApp.use("*", async (c, next) => {
    const incoming = c.req.header("x-trace-id")?.trim()
    const traceId = incoming && incoming.length <= 120 ? incoming : newTraceId()
    c.header("x-trace-id", traceId)
    await runWithTraceId(traceId, () => next())
  })

  const urlcapService =
    injected?.urlcap ??
    createUrlcapService({
      hostStore,
    })

  const domainApps: AppHono[] = [
    createHostsApp({
      store: hostStore,
      lanScanner: injected?.lanScanner,
      probe: injected?.hostProbe,
    }),
    createServerConfigApp(injected?.serverConfig ?? getServerConfigStore()),
    createHealthApp(),
    createMcpBridgeApp(injected?.mcpBridge ?? getMcpBridgeService()),
    createMcpServersApp(
      injected?.mcpServers ??
        createMcpServersService({
          store: getMcpServerStore(),
          runtime: getMcpRuntime(),
        })
    ),
    createHardwareApp(),
    createHackintoshApp(),
    createDisksApp(),
    createCleanupApp(taskRuntime, injected?.fsIndex),
    createNetworkApp(),
    createAppsApp(),
    createSoftwareRepoApp(injected?.softwareRepoDir),
    createStoreApp(storeRepo),
    createFirewallApp(),
    createWireguardApp(hostStore),
    createGlobalApp(hostStore, {
      passwordVaultFileOverride: injected?.passwordVaultFile,
      accountsStore: injected?.accounts,
      lanScanner: injected?.lanScanner,
      downloadsService,
      storeRepo,
    }),
    createSpeedtestApp(hostStore),
    createFlClashApp(),
    createUrlcapApp(urlcapService),
    createMihomoTrafficApp(),
    createModemApp(injected?.modem),
    createDashboardApp(),
    createFsIndexApp(taskRuntime, injected?.fsIndex),
    createFilesApp(taskRuntime),
    createFileSyncApp(fileSyncRuntime, hostStore),
    createDatabaseBackupsApp(taskRuntime),
    createDockerApp(createDockerService(injected?.dockerCli), taskRuntime),
    createDownloadsApp(downloadsService),
    createAndroidApp(),
    createIosApp(iosStore),
    createFrpApp(taskRuntime),
    createCaddyApp(taskRuntime),
    createPortsApp(),
    createPiApp(taskRuntime),
    createPiDaemonApp(taskRuntime),
    createGeminiApp(),
    createEgoLiteApp(),
    createGoogleApp(),
    createAiAssistantApp(),
    createAiTopicApp(),
    createAiCallApp(),
    createAiPersonasApp(injected?.aiPersonas),
    createAiGroupApp(),
    createProcessesApp(),
    createSystemServicesApp(taskRuntime),
    createSchedulesApp(schedulesRuntime),
    createPermissionsApp(injected?.permissions),
    createCertificatesApp(injected?.certificates),
    createMediaApp(
      mediaStore,
      taskRuntime,
      injected?.fsIndex,
      fileSyncRuntime.store
    ),
    createMediaExportApp(mediaExportService),
    createChatExportApp(chatExportQqService),
    createNapcatApp(injected?.napcat),
    createLinuxQqApp(injected?.linuxQq),
    createAndroidQqApp(),
    createOcrApp(),
    createNotificationsApp(),
    createTrafficApp(),
    createTasksApp(taskRuntime),
    createToolsApp(),
    createDatabaseApp(injected?.database ?? createDatabaseService()),
    createCollaborationApp(injected?.collaboration ?? new CollaborationStore()),
    createLogduckApp(),
    createSelfInspectApp(),
    createPasswordVaultApp(injected?.passwordVaultFile),
    createAccountsApp(injected?.accounts),
    createGroupStageApp(hostStore),
    createProxyLinesApp(injected?.proxyLines),
    createRouteTraceApp({ hosts: hostStore, store: injected?.routeTrace }),
  ]
  // 先于 domainApps 注册，防止 PATCH/DELETE /api/hosts/relay 被 /api/hosts/:hostId 抢占。
  registerHostProxyEndpoint(apiApp, hostStore)

  for (const subApp of domainApps) {
    apiApp.route("/", subApp)
  }

  // 传输例外端点（SSE、流式上传/下载、YAML、图标）
  registerAndroidQqScreenEndpoint(apiApp)
  registerLinuxQqScreenEndpoint(apiApp)
  registerIosFileTransferEndpoints(apiApp, iosStore)
  registerSelfDeployEndpoints(apiApp)
  registerFlClashRuleSetYamlEndpoint(apiApp)
  registerUrlcapTransferEndpoints(apiApp, urlcapService)
  registerUploadEndpoint(apiApp)
  registerDatabaseBackupTransferEndpoints(apiApp)
  registerAiAssistantStreamEndpoint(apiApp)
  registerAiTopicStreamEndpoint(apiApp)
  registerAiCallStreamEndpoint(apiApp)
  registerAiGroupMemeFileEndpoint(apiApp)
  registerPermissionIconEndpoint(apiApp, injected?.permissions)
  registerCertificateDownloadEndpoint(apiApp, injected?.certificates)
  registerSoftwareRepoTransferEndpoints(apiApp, injected?.softwareRepoDir)
  registerStoreTransferEndpoints(apiApp, storeRepo)
  registerMediaTransferEndpoints(apiApp, mediaStore, () =>
    listLocalFileSyncPaths(fileSyncRuntime.store)
  )
  registerMediaExportTransferEndpoints(apiApp, mediaExportService)
  registerChatExportDownloadEndpoints(apiApp, chatExportQqService)
  registerDownloadsTransferEndpoints(apiApp, downloadsService)
  registerMediaDiscoverStreamEndpoint(apiApp, mediaStore, injected?.fsIndex)
  registerMediaScanStreamEndpoint(apiApp, mediaStore, injected?.fsIndex)
  registerMediaBasicItemsStreamEndpoint(apiApp, mediaStore, injected?.fsIndex)
  registerCollaborationEventEndpoint(apiApp)
  registerPiDaemonEventEndpoint(apiApp)
  registerOpenApiDocsEndpoint(apiApp)
  registerPasswordVaultEndpoints(apiApp, injected?.passwordVaultFile)

  if (injected?.initializeBusiness !== false) {
    reconcileDatabaseBackupsAtStartup()
  }

  // /api 未命中任何端点时必须回 JSON 404，避免被 Vite / 静态页兜底返回 HTML。
  apiApp.all(`${API_BASE}/*`, (c) =>
    c.json({ message: `接口不存在：${c.req.method} ${c.req.path}` }, 404)
  )

  if (injected?.initializeBusiness !== false) {
    // 服务启动后延迟 5 秒自动在后台低优先级预热缺失的缩略图，不拖慢启动。
    const prewarmTimer = setTimeout(() => {
      if (mediaStore.getThumbCacheEnabled()) {
        startThumbPrewarm(mediaStore, injected?.fsIndex)
      }
    }, 5_000)
    prewarmTimer.unref()
  }
  return apiApp
}

export type ServerDomainApps = {
  hosts: ReturnType<typeof createHostsApp>
  serverConfig: ReturnType<typeof createServerConfigApp>
  health: ReturnType<typeof createHealthApp>
  mcpBridge: ReturnType<typeof createMcpBridgeApp>
  mcpServers: ReturnType<typeof createMcpServersApp>
  hardware: ReturnType<typeof createHardwareApp>
  hackintosh: ReturnType<typeof createHackintoshApp>
  disks: ReturnType<typeof createDisksApp>
  cleanup: ReturnType<typeof createCleanupApp>
  network: ReturnType<typeof createNetworkApp>
  apps: ReturnType<typeof createAppsApp>
  softwareRepo: ReturnType<typeof createSoftwareRepoApp>
  store: ReturnType<typeof createStoreApp>
  firewall: ReturnType<typeof createFirewallApp>
  wireguard: ReturnType<typeof createWireguardApp>
  flclash: ReturnType<typeof createFlClashApp>
  urlcap: ReturnType<typeof createUrlcapApp>
  modem: ReturnType<typeof createModemApp>
  proxyLines: ReturnType<typeof createProxyLinesApp>
  routeTrace: ReturnType<typeof createRouteTraceApp>
  dashboard: ReturnType<typeof createDashboardApp>
  fsIndex: ReturnType<typeof createFsIndexApp>
  files: ReturnType<typeof createFilesApp>
  fileSync: ReturnType<typeof createFileSyncApp>
  databaseBackups: ReturnType<typeof createDatabaseBackupsApp>
  docker: ReturnType<typeof createDockerApp>
  downloads: ReturnType<typeof createDownloadsApp>
  android: ReturnType<typeof createAndroidApp>
  ios: ReturnType<typeof createIosApp>
  frp: ReturnType<typeof createFrpApp>
  caddy: ReturnType<typeof createCaddyApp>
  ports: ReturnType<typeof createPortsApp>
  pi: ReturnType<typeof createPiApp>
  piDaemon: ReturnType<typeof createPiDaemonApp>
  gemini: ReturnType<typeof createGeminiApp>
  egoLite: ReturnType<typeof createEgoLiteApp>
  google: ReturnType<typeof createGoogleApp>
  aiAssistant: ReturnType<typeof createAiAssistantApp>
  aiTopic: ReturnType<typeof createAiTopicApp>
  aiCall: ReturnType<typeof createAiCallApp>
  aiPersonas: ReturnType<typeof createAiPersonasApp>
  aiGroup: ReturnType<typeof createAiGroupApp>
  groupStage: ReturnType<typeof createGroupStageApp>
  processes: ReturnType<typeof createProcessesApp>
  systemServices: ReturnType<typeof createSystemServicesApp>
  schedules: ReturnType<typeof createSchedulesApp>
  permissions: ReturnType<typeof createPermissionsApp>
  certificates: ReturnType<typeof createCertificatesApp>
  media: ReturnType<typeof createMediaApp>
  mediaExport: ReturnType<typeof createMediaExportApp>
  chatExport: ReturnType<typeof createChatExportApp>
  napcat: ReturnType<typeof createNapcatApp>
  linuxQq: ReturnType<typeof createLinuxQqApp>
  androidQq: ReturnType<typeof createAndroidQqApp>
  ocr: ReturnType<typeof createOcrApp>
  notifications: ReturnType<typeof createNotificationsApp>
  traffic: ReturnType<typeof createTrafficApp>
  tasks: ReturnType<typeof createTasksApp>
  tools: ReturnType<typeof createToolsApp>
  database: ReturnType<typeof createDatabaseApp>
  collaboration: ReturnType<typeof createCollaborationApp>
  selfInspect: ReturnType<typeof createSelfInspectApp>
}
