export const API_BASE = "/api" as const

export const ApiPath = {
  health: `${API_BASE}/health`,
  /** 多主机管理：本机局域网地址、/24 局域网扫描、远程主机配置与同源代理入口。 */
  hosts: `${API_BASE}/hosts`,
  hostsStatus: `${API_BASE}/hosts/status`,
  hostsLocal: `${API_BASE}/hosts/local`,
  hostsOrder: `${API_BASE}/hosts/order`,
  hostsSync: `${API_BASE}/hosts/sync`,
  hostsDiscover: `${API_BASE}/hosts/discover`,
  hostsBeacon: `${API_BASE}/hosts/beacon`,
  hostsTest: `${API_BASE}/hosts/test`,
  hostsSelf: `${API_BASE}/hosts/self`,
  host: `${API_BASE}/hosts/:hostId`,
  /** 远程主机代理传输例外（JSON/SSE/上传/下载透传，不进 OpenAPI 契约）。 */
  hostsProxyPrefix: `${API_BASE}/hosts/:hostId/proxy`,
  /** 自动 1 跳中转透传例外（防环路，不进 OpenAPI 契约）。 */
  hostsRelay: `${API_BASE}/hosts/relay`,
  /** 当前选中主机的系统能力、启用的页面清单与每台 Server 独立配置（走远程主机代理）。 */
  serverConfig: `${API_BASE}/server-config`,
  flclashStatus: `${API_BASE}/flclash/status`,
  /** 重启独立 Mihomo 系统服务（Linux systemd + 免密 sudo）。 */
  flclashRestart: `${API_BASE}/flclash/restart`,
  /** 热切换运行模式（rule / global / direct）。 */
  flclashMode: `${API_BASE}/flclash/mode`,
  flclashProxies: `${API_BASE}/flclash/proxies`,
  /** 热切换手动选择组节点或固定自动组节点。 */
  flclashProxySelect: `${API_BASE}/flclash/proxies/select`,
  /** 取消自动组（url-test / fallback 等）的固定节点，恢复自动选择。 */
  flclashProxyUnpin: `${API_BASE}/flclash/proxies/unpin`,
  /** 按需测速（单节点或整组）。 */
  flclashProxyDelay: `${API_BASE}/flclash/proxies/delay`,
  flclashConnections: `${API_BASE}/flclash/connections`,
  flclashConnection: `${API_BASE}/flclash/connections/:id`,
  /** FlClash 订阅源（proxy-providers + 只读 database.sqlite）。 */
  flclashProviders: `${API_BASE}/flclash/providers`,
  /** 触发运行中 Mihomo 内核拉取并更新指定或全部 HTTP 订阅源。 */
  flclashProvidersUpdate: `${API_BASE}/flclash/providers/update`,
  /** 单个订阅源的配置文件原文（只读）。 */
  flclashProviderFile: `${API_BASE}/flclash/providers/file`,
  /** 运行时 config.yaml 中实际生效的代理组、rule-providers 与分流规则。 */
  flclashRouting: `${API_BASE}/flclash/routing`,
  /** 脱敏后的运行时 config.yaml 原文（secret 已脱敏）。 */
  flclashRuntimeConfig: `${API_BASE}/flclash/runtime-config`,
  /** 可复用规则集列表。 */
  flclashRuleSets: `${API_BASE}/flclash/rule-sets`,
  /** 单个规则集的保存与删除。 */
  flclashRuleSet: `${API_BASE}/flclash/rule-sets/:slug`,
  /** 从运行时 config.yaml 或历史 clash_merge_config 一键导入规则集。 */
  flclashRuleSetImport: `${API_BASE}/flclash/rule-sets/import`,
  /**
   * 规则集 YAML 下载（传输例外，返回 text/yaml）：
   * 走统一鉴权中间件（Authorization: Bearer），供跨设备 Mihomo rule-providers 拉取。
   */
  flclashRuleSetYaml: `${API_BASE}/flclash/rule-sets/:slug/yaml`,
  /** 局域网统一出口订阅状态与开关/重置接口（受登录鉴权保护）。 */
  flclashLanSubscription: `${API_BASE}/flclash/lan-subscription`,
  /**
   * 局域网统一线路 Clash 订阅 YAML（传输例外，返回 text/yaml）：
   * 需先开启订阅开关且校对随机路径令牌与 allow-lan 状态，供 FlClash 直接「从 URL 导入」。
   */
  flclashLanSubYaml: `${API_BASE}/flclash/sub/:file`,
  /** GeoSite.dat：全部分类与域名预览。 */
  flclashGeosite: `${API_BASE}/flclash/geosite`,
  /** GeoIP.dat：全部国家网段统计与预览。 */
  flclashGeoip: `${API_BASE}/flclash/geoip`,
  /** GEOIP.metadb / Country.mmdb：按标签或国家聚合的网段。 */
  flclashGeoipDb: `${API_BASE}/flclash/geoip-db`,
  /** ASN.mmdb：按 ASN 聚合的网段。 */
  flclashAsn: `${API_BASE}/flclash/asn`,
  /** Mihomo 可插拔配置组装总览（订阅/代理组/规则集/方案）。 */
  flclashBuilder: `${API_BASE}/flclash/builder`,
  /** 从当前运行 config.yaml 导入积木与初始方案。 */
  flclashBuilderImportRuntime: `${API_BASE}/flclash/builder/import-runtime`,
  /** 托管订阅源增删改。 */
  flclashSubscriptions: `${API_BASE}/flclash/subscriptions`,
  /** 自定义代理组增删改。 */
  flclashProxyGroups: `${API_BASE}/flclash/proxy-groups`,
  /** 组装方案增删改与切换应用。 */
  flclashProfile: `${API_BASE}/flclash/profiles/:id`,
  flclashProfilePreview: `${API_BASE}/flclash/profiles/:id/preview`,
  flclashProfileApply: `${API_BASE}/flclash/profiles/:id/apply`,
  /** 代理线路管理（固定入口端口 ↔ 策略组映射、实测真实 IP 与同 IP 冲突检测）。 */
  proxyLines: `${API_BASE}/proxy-lines`,
  proxyLine: `${API_BASE}/proxy-lines/:id`,
  proxyLinesProbe: `${API_BASE}/proxy-lines/probe`,
  proxyLinesCheck: `${API_BASE}/proxy-lines/check`,
  proxyLinesApply: `${API_BASE}/proxy-lines/apply`,
  /** Mihomo 流量分析服务（对接独立部署的 freewind-mihomo-traffic）。 */
  mihomoTrafficStatus: `${API_BASE}/mihomo-traffic/status`,
  mihomoTrafficServiceUrl: `${API_BASE}/mihomo-traffic/service-url`,
  mihomoTrafficOverview: `${API_BASE}/mihomo-traffic/overview`,
  mihomoTrafficTargets: `${API_BASE}/mihomo-traffic/targets`,
  mihomoTrafficTargetDetail: `${API_BASE}/mihomo-traffic/target-detail`,
  mihomoTrafficRecords: `${API_BASE}/mihomo-traffic/records`,
  mihomoTrafficFilters: `${API_BASE}/mihomo-traffic/filters`,
  mihomoTrafficErrorsOverview: `${API_BASE}/mihomo-traffic/errors/overview`,
  mihomoTrafficErrorsRecent: `${API_BASE}/mihomo-traffic/errors/recent`,
  mihomoTrafficSettings: `${API_BASE}/mihomo-traffic/settings`,
  mihomoTrafficFlush: `${API_BASE}/mihomo-traffic/flush`,
  mihomoTrafficPurge: `${API_BASE}/mihomo-traffic/purge`,
  /** URL 捕获（对接本机 urlcap-mitm 透明 mitmdump 与其 SQLite/配置目录）。 */
  urlcapStatus: `${API_BASE}/urlcap/status`,
  urlcapConfig: `${API_BASE}/urlcap/config`,
  urlcapStats: `${API_BASE}/urlcap/stats`,
  urlcapUrls: `${API_BASE}/urlcap/urls`,
  urlcapUrlDetail: `${API_BASE}/urlcap/urls/:id`,
  urlcapUrlsClear: `${API_BASE}/urlcap/urls/clear`,
  urlcapUrlsDownload: `${API_BASE}/urlcap/urls/download`,
  urlcapDownloads: `${API_BASE}/urlcap/downloads`,
  /** 传输例外：导出过滤后的 URL（TXT/CSV/JSON）、下载已保存文件、下载 CA 证书。 */
  urlcapUrlsExport: `${API_BASE}/urlcap/urls/export`,
  urlcapDownloadFile: `${API_BASE}/urlcap/downloads/file`,
  urlcapCert: `${API_BASE}/urlcap/cert`,
  /** Ego Lite 浏览器、Profile 与 TaskSpace 统一管理。 */
  egoLiteStatus: `${API_BASE}/ego-lite/status`,
  egoLiteProfiles: `${API_BASE}/ego-lite/profiles`,
  egoLiteImportSources: `${API_BASE}/ego-lite/import-sources`,
  egoLiteImportProfile: `${API_BASE}/ego-lite/import-profile`,
  egoLiteSpacesOpen: `${API_BASE}/ego-lite/spaces/open`,
  egoLiteSpacesClose: `${API_BASE}/ego-lite/spaces/close`,
  /** 汽水音乐与抖音收藏自动化导出（驱动已连接 Android 设备与本地 ffmpeg）。 */
  mediaExportStatus: `${API_BASE}/media-export/status`,
  mediaExportConnect: `${API_BASE}/media-export/devices/connect`,
  mediaExportSettings: `${API_BASE}/media-export/settings`,
  mediaExportSyncLocal: `${API_BASE}/media-export/sync-local`,
  mediaExportSodaPlaylists: `${API_BASE}/media-export/soda/playlists`,
  mediaExportSodaPlaylistsDelete: `${API_BASE}/media-export/soda/playlists/delete`,
  mediaExportSodaTracks: `${API_BASE}/media-export/soda/tracks`,
  mediaExportSodaScan: `${API_BASE}/media-export/soda/scan`,
  mediaExportSodaExport: `${API_BASE}/media-export/soda/export`,
  mediaExportDouyinItems: `${API_BASE}/media-export/douyin/items`,
  mediaExportDouyinBrowser: `${API_BASE}/media-export/douyin/browser`,
  mediaExportDouyinBrowserProfiles: `${API_BASE}/media-export/douyin/browser/profiles`,
  mediaExportDouyinBrowserOpen: `${API_BASE}/media-export/douyin/browser/open`,
  mediaExportDouyinBrowserCheck: `${API_BASE}/media-export/douyin/browser/check`,
  mediaExportDouyinScan: `${API_BASE}/media-export/douyin/scan`,
  mediaExportDouyinAddLinks: `${API_BASE}/media-export/douyin/add-links`,
  mediaExportDouyinExport: `${API_BASE}/media-export/douyin/export`,
  mediaExportDouyinItem: `${API_BASE}/media-export/douyin/items/:awemeId`,
  mediaExportJobs: `${API_BASE}/media-export/jobs`,
  mediaExportJobCancel: `${API_BASE}/media-export/jobs/:id/cancel`,
  mediaExportJobScreenshot: `${API_BASE}/media-export/jobs/:id/screenshot`,
  /** 传输例外：流式下载已导出的本地音视频文件。 */
  mediaExportFile: `${API_BASE}/media-export/file`,
  /** 聊天记录导出（首个 Tab 为 QQ：从已 root Android 设备拉取解密、滚动抓取历史并导出）。 */
  chatExportQqStatus: `${API_BASE}/chat-export/qq/status`,
  chatExportQqSync: `${API_BASE}/chat-export/qq/sync`,
  chatExportQqGroups: `${API_BASE}/chat-export/qq/groups`,
  chatExportQqMessages: `${API_BASE}/chat-export/qq/groups/:groupCode/messages`,
  chatExportQqScroll: `${API_BASE}/chat-export/qq/groups/:groupCode/scroll`,
  chatExportQqCursor: `${API_BASE}/chat-export/qq/groups/:groupCode/cursor`,
  chatExportQqJobs: `${API_BASE}/chat-export/qq/jobs`,
  chatExportQqJobCancel: `${API_BASE}/chat-export/qq/jobs/:id/cancel`,
  /** 传输例外：导出指定 QQ 群聊记录为 JSON / Markdown / TXT / CSV 下载流。 */
  chatExportQqDownload: `${API_BASE}/chat-export/qq/groups/:groupCode/export`,
  /** 文件系统索引（由外部 freewind-fs-index CLI 驱动）。 */
  fsIndexStatus: `${API_BASE}/fs-index/status`,
  fsIndexRebuild: `${API_BASE}/fs-index/rebuild`,
  fsIndexBrowse: `${API_BASE}/fs-index/browse`,
  fsIndexSettings: `${API_BASE}/fs-index/settings`,
  fsIndexClean: `${API_BASE}/fs-index/clean`,
  fsIndexSearch: `${API_BASE}/fs-index/search`,
  fsIndexMounts: `${API_BASE}/fs-index/mounts`,
  fsIndexMountDecision: `${API_BASE}/fs-index/mounts/decision`,
  fsIndexMountPreview: `${API_BASE}/fs-index/mounts/preview`,
  fsIndexPrune: `${API_BASE}/fs-index/prune`,
  fsIndexCancel: `${API_BASE}/fs-index/cancel`,
  filesDirectory: `${API_BASE}/files/directory`,
  filesEntries: `${API_BASE}/files/entries`,
  filesEntryName: `${API_BASE}/files/entries/name`,
  filesEntriesCopy: `${API_BASE}/files/entries/copy`,
  filesEntriesMove: `${API_BASE}/files/entries/move`,
  filesEntriesRestore: `${API_BASE}/files/entries/restore`,
  filesDirectories: `${API_BASE}/files/directories`,
  filesContent: `${API_BASE}/files/content`,
  filesSearch: `${API_BASE}/files/search`,
  filesDownload: `${API_BASE}/files/download`,
  filesPreview: `${API_BASE}/files/preview`,
  filesUploads: `${API_BASE}/files/uploads`,
  filesCrossHostTransfer: `${API_BASE}/files/cross-host-transfer`,
  filesTransferManifest: `${API_BASE}/files/transfer-manifest`,
  filesTransferReceive: `${API_BASE}/files/transfer-receive`,
  filesTransferMkdir: `${API_BASE}/files/transfer-mkdir`,
  filesTransferCleanup: `${API_BASE}/files/transfer-cleanup`,
  trafficLive: `${API_BASE}/traffic/live`,
  trafficProcessesKill: `${API_BASE}/traffic/processes/kill`,
  dashboardOverview: `${API_BASE}/dashboard/overview`,
  hardwareOverview: `${API_BASE}/hardware/overview`,
  dashboardProcesses: `${API_BASE}/dashboard/processes`,
  dashboardPorts: `${API_BASE}/dashboard/ports`,
  portsBindings: `${API_BASE}/ports/bindings`,
  portsProcessesKill: `${API_BASE}/ports/processes/kill`,
  processes: `${API_BASE}/processes`,
  processesKill: `${API_BASE}/processes/kill`,
  systemServices: `${API_BASE}/system-services/services`,
  systemService: `${API_BASE}/system-services/service`,
  systemServicesRun: `${API_BASE}/system-services/run`,
  systemServicesRestart: `${API_BASE}/system-services/restart`,
  systemServicesRestartSelf: `${API_BASE}/system-services/restart-self`,
  systemServicesLoaded: `${API_BASE}/system-services/loaded`,
  systemServicesReveal: `${API_BASE}/system-services/reveal`,
  systemServicesTrash: `${API_BASE}/system-services/trash`,
  systemServicesLogs: `${API_BASE}/system-services/logs`,
  /** 定时任务：内置调度器任务 CRUD、立即执行、历史与系统 crontab / launchd 定时项。 */
  schedules: `${API_BASE}/schedules`,
  schedulePreview: `${API_BASE}/schedules/preview`,
  scheduleRecentRuns: `${API_BASE}/schedules/runs`,
  scheduleRunDetail: `${API_BASE}/schedules/runs/:runId`,
  schedulesSystem: `${API_BASE}/schedules/system`,
  schedulesSystemCrontab: `${API_BASE}/schedules/system/crontab`,
  schedulesSystemCrontabRun: `${API_BASE}/schedules/system/crontab/run`,
  schedule: `${API_BASE}/schedules/:id`,
  scheduleRun: `${API_BASE}/schedules/:id/run`,
  scheduleRuns: `${API_BASE}/schedules/:id/runs`,
  permissionsMatrix: `${API_BASE}/permissions/matrix`,
  permissionsOpenPanel: `${API_BASE}/permissions/open-panel`,
  permissionsReveal: `${API_BASE}/permissions/reveal`,
  permissionsReset: `${API_BASE}/permissions/reset`,
  permissionsResetAll: `${API_BASE}/permissions/reset-all`,
  permissionsClearOutdated: `${API_BASE}/permissions/clear-outdated`,
  /** 应用图标读取例外（返回 image/png，供 <img> 直接展示）。 */
  permissionsIcon: `${API_BASE}/permissions/icon`,
  /** 本机钥匙串证书管理（读取、验证、导入、自签生成、信任设置、删除与下载）。 */
  certificates: `${API_BASE}/certificates`,
  certificatesVerify: `${API_BASE}/certificates/verify`,
  certificatesImport: `${API_BASE}/certificates/import`,
  certificatesGenerate: `${API_BASE}/certificates/generate`,
  certificatesTrust: `${API_BASE}/certificates/trust`,
  certificatesDelete: `${API_BASE}/certificates/delete`,
  /** 证书 PEM/.crt 下载例外（返回 application/x-x509-ca-cert 供直接安装或保存）。 */
  certificatesDownload: `${API_BASE}/certificates/download`,
  /** 媒体库（统一目录配置、能力探测、目录树、分页查询、扫描、缩略图、Range 流与批量下载）。 */
  mediaLibrary: `${API_BASE}/media`,
  mediaTrash: `${API_BASE}/media/trash`,
  mediaCapabilities: `${API_BASE}/media/capabilities`,
  mediaSettings: `${API_BASE}/media/settings`,
  mediaThumbs: `${API_BASE}/media/thumbs`,
  mediaThumbsPrewarm: `${API_BASE}/media/thumbs/prewarm`,
  mediaThumbsPrewarmStop: `${API_BASE}/media/thumbs/prewarm/stop`,
  mediaThumbFile: `${API_BASE}/media/thumbs/:fileName`,
  mediaThumbRawFile: `${API_BASE}/media/thumbs/file/:fileName`,
  mediaFolders: `${API_BASE}/media/folders`,
  mediaFolder: `${API_BASE}/media/folders/:folderId`,
  mediaDirectories: `${API_BASE}/media/directories`,
  mediaItemsBasic: `${API_BASE}/media/items/basic`,
  mediaItemsBasicStream: `${API_BASE}/media/items/basic/stream`,
  mediaItemsBatch: `${API_BASE}/media/items/batch`,
  mediaItem: `${API_BASE}/media/items/:itemId`,
  mediaScan: `${API_BASE}/media/scan`,
  mediaScanStream: `${API_BASE}/media/scan/stream`,
  mediaDiscover: `${API_BASE}/media/discover`,
  mediaDiscoverStream: `${API_BASE}/media/discover/stream`,
  mediaFavoriteItems: `${API_BASE}/media/items/favorite`,
  mediaTrashItems: `${API_BASE}/media/items/trash`,
  mediaDeleteItems: `${API_BASE}/media/items/delete`,
  mediaDeleteDirectory: `${API_BASE}/media/directories/delete`,
  mediaVideoSamples: `${API_BASE}/media/directories/video-samples`,
  mediaSamples: `${API_BASE}/media/samples`,
  mediaSamplesMap: `${API_BASE}/media/samples/map`,
  mediaSamplesRelink: `${API_BASE}/media/samples/relink`,
  mediaSamplesCleanupOrphans: `${API_BASE}/media/samples/cleanup-orphans`,
  mediaSample: `${API_BASE}/media/samples/:fingerprint`,
  mediaSampleThumbFile: `${API_BASE}/media/samples/thumb/:fingerprint/:fileName`,
  mediaSampleRawFile: `${API_BASE}/media/samples/file/:fingerprint/:fileName`,
  mediaSampleLiveFrame: `${API_BASE}/media/samples/live/:itemId/:index`,
  mediaDedupRoots: `${API_BASE}/media/dedup/roots`,
  mediaDedupStatus: `${API_BASE}/media/dedup/status`,
  mediaDedupScan: `${API_BASE}/media/dedup/scan`,
  mediaDedupStop: `${API_BASE}/media/dedup/stop`,
  mediaThumb: `${API_BASE}/media/thumb/:itemId`,
  mediaStream: `${API_BASE}/media/stream/:itemId`,
  mediaDownload: `${API_BASE}/media/download`,
  mediaUpload: `${API_BASE}/media/upload`,
  frpConfig: `${API_BASE}/frp/config`,
  frpProbe: `${API_BASE}/frp/probe`,
  frpService: `${API_BASE}/frp/service`,
  caddyStatus: `${API_BASE}/caddy/status`,
  caddyRules: `${API_BASE}/caddy/rules`,
  caddyValidate: `${API_BASE}/caddy/validate`,
  caddyApply: `${API_BASE}/caddy/apply`,
  caddyService: `${API_BASE}/caddy/service`,
  piModels: `${API_BASE}/pi/models`,
  piSettings: `${API_BASE}/pi/settings`,
  piBenchmarks: `${API_BASE}/pi/benchmarks`,
  piBenchmark: `${API_BASE}/pi/benchmarks/:id`,
  piLabRuns: `${API_BASE}/pi/lab/runs`,
  piLabRun: `${API_BASE}/pi/lab/runs/:id`,
  piLabCancel: `${API_BASE}/pi/lab/runs/:id/cancel`,
  piLabSession: `${API_BASE}/pi/lab/session`,
  piProvider: `${API_BASE}/pi/providers/:providerId`,
  piProviderApiKey: `${API_BASE}/pi/providers/:providerId/api-key`,
  /** Pi 的 gemini-decisions 扩展配置、密钥读取与在线判定测试。 */
  piDecisions: `${API_BASE}/pi/decisions`,
  piDecisionsApiKey: `${API_BASE}/pi/decisions/api-key`,
  piDecisionsTest: `${API_BASE}/pi/decisions/test`,
  /** freewind-pi-harness 的 pi-daemon 本地服务与它托管的 Pi 进程。 */
  piDaemonStatus: `${API_BASE}/pi-daemon/status`,
  piDaemonProcesses: `${API_BASE}/pi-daemon/processes`,
  piDaemonProcess: `${API_BASE}/pi-daemon/processes/:id`,
  piDaemonProcessRpc: `${API_BASE}/pi-daemon/processes/:id/rpc`,
  piDaemonProcessAbort: `${API_BASE}/pi-daemon/processes/:id/abort`,
  piDaemonService: `${API_BASE}/pi-daemon/service`,
  /** pi-daemon 实时事件流（SSE 传输例外，不进 OpenAPI 契约）。 */
  piDaemonEvents: `${API_BASE}/pi-daemon/events`,
  geminiOverview: `${API_BASE}/gemini/overview`,
  geminiFile: `${API_BASE}/gemini/file`,
  geminiSessions: `${API_BASE}/gemini/sessions`,
  geminiSessionExport: `${API_BASE}/gemini/sessions/:source/:id/export`,
  /** 本机 Google 登录凭据（钥匙串 / Gemini CLI / Antigravity Tools / Chrome）、按需读取明文与在线核验。 */
  googleCredentials: `${API_BASE}/google/credentials`,
  googleCredentialSecret: `${API_BASE}/google/credentials/secret`,
  googleCredentialInspect: `${API_BASE}/google/credentials/inspect`,
  googleChromeSecret: `${API_BASE}/google/chrome/secret`,
  googleChromeInspect: `${API_BASE}/google/chrome/inspect`,
  googleLiveItem: `${API_BASE}/google/live/item`,
  aiAssistantSettings: `${API_BASE}/ai-assistant/settings`,
  aiAssistantSessions: `${API_BASE}/ai-assistant/sessions`,
  aiAssistantSession: `${API_BASE}/ai-assistant/sessions/:sessionId`,
  aiAssistantMessage: `${API_BASE}/ai-assistant/sessions/:sessionId/message`,
  aiAssistantExecution: `${API_BASE}/ai-assistant/executions/:executionId`,
  aiAssistantExecutionStop: `${API_BASE}/ai-assistant/executions/:executionId/stop`,
  /**
   * 执行事件订阅（SSE）。传输例外：事件不是真相来源，只是进度通知，
   * 重连后按同一个 executionId 重新订阅即可，不会重发原指令。
   */
  aiAssistantExecutionEvents: `${API_BASE}/ai-assistant/executions/:executionId/events`,
  /** AI 话题：一个话题一个 Agent 对话，话题下按线程组织消息。 */
  aiTopics: `${API_BASE}/ai-topics`,
  /** 话题自己的 AI 配置（模型与提示词），与 AI 助手设置互不影响。 */
  aiTopicSettings: `${API_BASE}/ai-topic-settings`,
  aiTopic: `${API_BASE}/ai-topics/:topicId`,
  aiTopicThreads: `${API_BASE}/ai-topics/:topicId/threads`,
  aiTopicThread: `${API_BASE}/ai-topics/:topicId/threads/:threadId`,
  aiTopicThreadMessages: `${API_BASE}/ai-topics/:topicId/threads/:threadId/messages`,
  /**
   * 向话题提交一次对话（SSE，传输例外）。请求体带 threadId，
   * 回复写回该线程或由 Agent 指定的线程。
   */
  aiTopicMessage: `${API_BASE}/ai-topics/:topicId/messages`,
  /** 当前执行（用于停止）；没有执行时 409。 */
  aiTopicExecutionStop: `${API_BASE}/ai-topics/:topicId/execution/stop`,
  /**
   * AI 通话：一次通话是一个会话，消息线性排列，不分话题与线程。
   * 文字由手机系统语音输入法打进输入框，不再上传音频。
   */
  aiCallSessions: `${API_BASE}/ai-call/sessions`,
  /** 语音识别：把一段 16k 单声道 PCM 交给服务端识别，返回文本。 */
  aiCallTranscribe: `${API_BASE}/ai-call/transcribe`,
  /** 通话角色：一套提示词加自己的模型，可建多个。 */
  aiCallPersonas: `${API_BASE}/ai-call/personas`,
  aiCallPersona: `${API_BASE}/ai-call/personas/:personaId`,
  aiCallSession: `${API_BASE}/ai-call/sessions/:sessionId`,
  /** 向通话提交一次发言（SSE，传输例外）。 */
  aiCallMessage: `${API_BASE}/ai-call/sessions/:sessionId/messages`,
  /** 当前执行：中断后按它核实是否真的还在跑。 */
  aiCallExecution: `${API_BASE}/ai-call/sessions/:sessionId/execution`,
  /** 打断后停掉当前执行；没有正在执行时 409。 */
  aiCallExecutionStop: `${API_BASE}/ai-call/sessions/:sessionId/execution/stop`,
  /** 挂断：只标一个结束时间，历史保留。 */
  aiCallFinish: `${API_BASE}/ai-call/sessions/:sessionId/finish`,
  /** AI 角色定义：跨 AI 群聊、AI Chat、QQ 机器人复用的角色单一真源。 */
  aiPersonas: `${API_BASE}/ai-personas`,
  aiPersona: `${API_BASE}/ai-personas/:personaId`,
  /** AI 群聊：引用 AI 角色定义模拟真实群聊、知识状态与梗图库。 */
  aiGroupOverview: `${API_BASE}/ai-group`,
  aiGroupMessages: `${API_BASE}/ai-group/messages`,
  aiGroupMessage: `${API_BASE}/ai-group/messages/:messageId`,
  aiGroupMessageReaction: `${API_BASE}/ai-group/messages/:messageId/reaction`,
  aiGroupConsensus: `${API_BASE}/ai-group/consensus`,
  aiGroupConsensusItem: `${API_BASE}/ai-group/consensus/:consensusId`,
  aiGroupConsensusSummarize: `${API_BASE}/ai-group/consensus/summarize`,
  aiGroupTrigger: `${API_BASE}/ai-group/trigger`,
  aiGroupSettings: `${API_BASE}/ai-group/settings`,
  aiGroupPersona: `${API_BASE}/ai-group/personas/:personaId`,
  aiGroupPersonaBrain: `${API_BASE}/ai-group/personas/:personaId/brain`,
  aiGroupPersonaBrainRefresh: `${API_BASE}/ai-group/personas/:personaId/brain/refresh`,
  aiGroupMemes: `${API_BASE}/ai-group/memes`,
  aiGroupMemeAnalyze: `${API_BASE}/ai-group/memes/analyze`,
  aiGroupMeme: `${API_BASE}/ai-group/memes/:memeId`,
  aiGroupMemeFile: `${API_BASE}/ai-group/memes/:memeId/file`,
  dockerOverview: `${API_BASE}/docker/overview`,
  dockerContainers: `${API_BASE}/docker/containers`,
  dockerContainersAction: `${API_BASE}/docker/containers/action`,
  dockerContainersCommit: `${API_BASE}/docker/containers/commit`,
  dockerContainersRestartPolicy: `${API_BASE}/docker/containers/restart-policy`,
  dockerContainersDisplayName: `${API_BASE}/docker/containers/display-name`,
  dockerContainersLogs: `${API_BASE}/docker/containers/logs`,
  dockerContainer: `${API_BASE}/docker/container`,
  dockerImages: `${API_BASE}/docker/images`,
  dockerImagesPull: `${API_BASE}/docker/images/pull`,
  dockerImagesTag: `${API_BASE}/docker/images/tag`,
  dockerImage: `${API_BASE}/docker/image`,
  dockerVolumes: `${API_BASE}/docker/volumes`,
  dockerVolume: `${API_BASE}/docker/volume`,
  dockerNetworks: `${API_BASE}/docker/networks`,
  dockerNetwork: `${API_BASE}/docker/network`,
  dockerColima: `${API_BASE}/docker/colima`,
  dockerColimaAction: `${API_BASE}/docker/colima/action`,
  dockerColimaAutoStart: `${API_BASE}/docker/colima/auto-start`,
  tasks: `${API_BASE}/tasks`,
  task: `${API_BASE}/tasks/:id`,
  taskCancel: `${API_BASE}/tasks/:id/cancel`,
  databaseTables: `${API_BASE}/database/tables`,
  databaseTable: `${API_BASE}/database/tables/:table`,
  databaseRecords: `${API_BASE}/database/tables/:table/records`,
  databaseRecord: `${API_BASE}/database/tables/:table/record`,
  databaseRecordDelete: `${API_BASE}/database/tables/:table/records/delete`,
  databaseBackups: `${API_BASE}/database/backups`,
  databaseBackup: `${API_BASE}/database/backups/:backupId`,
  dockerVms: `${API_BASE}/docker/vms`,
  dockerVmLogs: `${API_BASE}/docker/vms/logs`,
  databaseBackupsDelete: `${API_BASE}/database/backups/delete`,
  databaseBackupRestore: `${API_BASE}/database/backups/restore`,
  /**
   * 文件传输例外（不进 JSON 契约）：
   * - 上传导入：multipart/form-data，单个文件不超过
   *   `DATABASE_BACKUP_UPLOAD_MAX_BYTES`（8GiB，按本机 1.8GB 库的几倍留余量），
   *   超出回 413；只接受 `.sqlite3` 且头部是 SQLite 格式的文件，否则 400；
   *   实现必须流式接收并在接收前检查目标磁盘可用空间，不得整文件读入内存；
   *   仍需访问密码（浏览器原生表单无法自设 Authorization，走 cookie）；
   *   上传时的原始文件名只用于展示，不能作为路径来源。
   */
  databaseBackupUpload: `${API_BASE}/database/backups/upload`,
  /**
   * 下载：返回 application/octet-stream 与 Content-Disposition，
   * 文件名取自服务端记录（不是客户端输入）；未登录 401，
   * 备份不存在 404，完整性不通过 409。
   * 备份文件是 GB 量级（当前库 1.8GB），同样必须流式发送，不能整文件读入内存。
   */
  databaseBackupDownload: `${API_BASE}/database/backups/:backupId/download`,
  collaborationTopics: `${API_BASE}/collaboration/topics`,
  collaborationTopic: `${API_BASE}/collaboration/topics/:topicId`,
  collaborationThreads: `${API_BASE}/collaboration/topics/:topicId/threads`,
  collaborationThread: `${API_BASE}/collaboration/topics/:topicId/threads/:threadId`,
  collaborationComments: `${API_BASE}/collaboration/topics/:topicId/threads/:threadId/comments`,
  collaborationComment: `${API_BASE}/collaboration/topics/:topicId/threads/:threadId/comments/:commentId`,
  collaborationSearch: `${API_BASE}/collaboration/search`,
  collaborationEvents: `${API_BASE}/collaboration/events`,
  /** MCP Servers：服务器配置、连接、能力与调用记录。 */
  mcpServers: `${API_BASE}/mcp-servers`,
  /** 全部调用记录，也支持 ?serverId= 过滤；与 /mcp-servers/:id 不同方法，不会互相截断。 */
  mcpServerCalls: `${API_BASE}/mcp-servers/calls`,
  mcpServer: `${API_BASE}/mcp-servers/:id`,
  mcpServerConnect: `${API_BASE}/mcp-servers/:id/connect`,
  mcpServerDisconnect: `${API_BASE}/mcp-servers/:id/disconnect`,
  mcpServerCapabilities: `${API_BASE}/mcp-servers/:id/capabilities`,
  mcpServerLogs: `${API_BASE}/mcp-servers/:id/logs`,
  /**
   * 工具名放在 body 而不是路径：MCP 不限制工具名字符集，放路径需要额外转义，
   * 容易在客户端与服务端之间出现不一致。
   */
  mcpServerToolCall: `${API_BASE}/mcp-servers/:id/tool-call`,
  mcpServerResourceRead: `${API_BASE}/mcp-servers/:id/resource-read`,
  mcpServerPromptGet: `${API_BASE}/mcp-servers/:id/prompt-get`,
  /** MCP Bridge：本地 MCP 桥接服务配置、状态、工具清单与日志。 */
  mcpBridgeState: `${API_BASE}/mcp-bridge`,
  mcpBridgeConfig: `${API_BASE}/mcp-bridge/config`,
  mcpBridgeTokenRotate: `${API_BASE}/mcp-bridge/token/rotate`,
  mcpBridgePerfLog: `${API_BASE}/mcp-bridge/perf-log`,
  /** 磁盘管理：卷、块设备及挂载/卸载/推出操作。 */
  disksOverview: `${API_BASE}/disks/overview`,
  disksAction: `${API_BASE}/disks/action`,
  /** 空间清理：通过 fs-index 定位项目产物并结合已知缓存目录提供分类扫描、异步测大小与后台删除。 */
  cleanupScan: `${API_BASE}/cleanup/scan`,
  cleanupSizes: `${API_BASE}/cleanup/sizes`,
  cleanupExecute: `${API_BASE}/cleanup/execute`,
  cleanupReveal: `${API_BASE}/cleanup/reveal`,
  /** 网络管理：网卡、地址、路由、DNS 与网络服务配置。 */
  networkOverview: `${API_BASE}/network/overview`,
  networkDns: `${API_BASE}/network/dns`,
  networkIpv4: `${API_BASE}/network/ipv4`,
  /** 线路诊断：每台主机自测内网/国内/全球路径（nexttrace/mtr/traceroute 薄壳）与历史快照。 */
  routeTraceOverview: `${API_BASE}/route-trace/overview`,
  routeTraceRun: `${API_BASE}/route-trace/run`,
  routeTraceExit: `${API_BASE}/route-trace/exit`,
  routeTraceHistory: `${API_BASE}/route-trace/history`,
  /** 应用管理：macOS .app 与 Linux 软件包列表、卸载与定位。 */
  appsOverview: `${API_BASE}/apps/overview`,
  appsUninstall: `${API_BASE}/apps/uninstall`,
  appsReveal: `${API_BASE}/apps/reveal`,
  /** 防火墙管理：状态、开关、规则增删与重载。 */
  firewallOverview: `${API_BASE}/firewall/overview`,
  firewallToggle: `${API_BASE}/firewall/toggle`,
  firewallRule: `${API_BASE}/firewall/rule`,
  firewallRulesDelete: `${API_BASE}/firewall/rules/delete`,
  firewallReload: `${API_BASE}/firewall/reload`,
  /** 光猫管理：华为 HN8156XR-10 状态总览、连接配置、防火墙/指示灯、DHCP 静态绑定与重启。 */
  modemOverview: `${API_BASE}/modem/overview`,
  modemConfig: `${API_BASE}/modem/config`,
  modemTest: `${API_BASE}/modem/test`,
  modemSecurity: `${API_BASE}/modem/security`,
  modemLed: `${API_BASE}/modem/led`,
  modemReboot: `${API_BASE}/modem/reboot`,
  modemDhcpStatic: `${API_BASE}/modem/dhcp-static`,
  modemDhcpStaticDelete: `${API_BASE}/modem/dhcp-static/delete`,
  /** 全局跨主机视图：由主控端并发聚合全部已启用主机的资源、磁盘、服务与安全摘要。 */
  globalOverview: `${API_BASE}/global/overview`,
  globalDataSync: `${API_BASE}/global/data-sync`,
  globalDataSyncExecute: `${API_BASE}/global/data-sync/execute`,
  globalHardware: `${API_BASE}/global/hardware`,
  globalPorts: `${API_BASE}/global/ports`,
  globalServices: `${API_BASE}/global/services`,
  globalNetwork: `${API_BASE}/global/network`,
  globalFeatures: `${API_BASE}/global/features`,
  globalMenuLayout: `${API_BASE}/global/menu-layout`,
  globalFsIndex: `${API_BASE}/global/fs-index`,
  globalTools: `${API_BASE}/global/tools`,
  globalStore: `${API_BASE}/global/store`,
  globalSpeedtest: `${API_BASE}/global/speedtest`,
  /** 程序自部署：跨主机查看版本、构建单文件包、同步 hostdeck.mjs 并触发重启。 */
  globalSelfDeploy: `${API_BASE}/global/self-deploy`,
  globalSelfDeploySync: `${API_BASE}/global/self-deploy/sync`,
  globalSelfDeployLatestJob: `${API_BASE}/global/self-deploy/jobs/latest`,
  globalSelfDeployJob: `${API_BASE}/global/self-deploy/jobs/:jobId`,
  /** 单机自部署原语（bundle 上传/下载为流式传输例外，不进 OpenAPI 契约）。 */
  selfDeployInfo: `${API_BASE}/self-deploy/info`,
  selfDeployBuild: `${API_BASE}/self-deploy/build`,
  selfDeployBundle: `${API_BASE}/self-deploy/bundle`,
  selfDeployAndroidBundle: `${API_BASE}/self-deploy/android-bundle`,
  androidAgentInstallApk: `${API_BASE}/android/agent/install-apk`,
  androidAgentImeStatus: `${API_BASE}/android/agent/ime/status`,
  androidAgentImeSwitch: `${API_BASE}/android/agent/ime/switch`,
  androidAgentImeInput: `${API_BASE}/android/agent/ime/input`,
  /** 常用命令行工具：检测安装状态、版本与一键安装。 */
  toolsOverview: `${API_BASE}/tools/overview`,
  toolsInstall: `${API_BASE}/tools/install`,
  /** 节点间测速原语：下载流、上传吸收与代跑测速。 */
  speedtestDownload: `${API_BASE}/speedtest/download`,
  speedtestUpload: `${API_BASE}/speedtest/upload`,
  speedtestRun: `${API_BASE}/speedtest/run`,
  /** 组网与安全：WireGuard 隧道与 Peer、Xray 脱敏状态、fail2ban 封禁、SSH/防火墙安全体检与快捷运维。 */
  wireguardOverview: `${API_BASE}/wireguard/overview`,
  wireguardTopology: `${API_BASE}/wireguard/topology`,
  wireguardPing: `${API_BASE}/wireguard/ping`,
  wireguardInterfaceRestart: `${API_BASE}/wireguard/interface/restart`,
  wireguardXrayRestart: `${API_BASE}/wireguard/xray/restart`,
  wireguardHysteria2Restart: `${API_BASE}/wireguard/hysteria2/restart`,
  wireguardFail2banUnban: `${API_BASE}/wireguard/fail2ban/unban`,
  /**
   * 浏览器日志上报的同源代理入口（传输例外，支持 sendBeacon）：
   * 服务端按 LOGDUCK_URL 转发，页面与业务代码不接触真实地址。
   */
  logduckLogs: `${API_BASE}/logduck/logs`,
  selfInspectOverview: `${API_BASE}/self-inspect/overview`,
  selfInspectLogduck: `${API_BASE}/self-inspect/logduck`,
  /** Android 设备管理：ADB、scrcpy 投屏、AVD 模拟器与 Lima + Redroid 容器。 */
  androidOverview: `${API_BASE}/android/overview`,
  androidAdbDevices: `${API_BASE}/android/adb/devices`,
  androidAdbDeviceInfo: `${API_BASE}/android/adb/device-info`,
  androidAdbFingerprint: `${API_BASE}/android/adb/fingerprint`,
  androidAdbConnection: `${API_BASE}/android/adb/connection`,
  androidAdbShell: `${API_BASE}/android/adb/shell`,
  androidAdbControl: `${API_BASE}/android/adb/control`,
  androidAdbScreenshot: `${API_BASE}/android/adb/screenshot`,
  androidAdbPackages: `${API_BASE}/android/adb/packages`,
  androidAdbPackageAction: `${API_BASE}/android/adb/packages/action`,
  androidAdbPackagesUninstallBatch: `${API_BASE}/android/adb/packages/uninstall-batch`,
  androidAdbInstall: `${API_BASE}/android/adb/install`,
  androidAdbLogcat: `${API_BASE}/android/adb/logcat`,
  androidAdbTransfer: `${API_BASE}/android/adb/transfer`,
  androidScrcpy: `${API_BASE}/android/scrcpy`,
  androidScrcpyStart: `${API_BASE}/android/scrcpy/start`,
  androidScrcpyStop: `${API_BASE}/android/scrcpy/stop`,
  androidScrcpyLogs: `${API_BASE}/android/scrcpy/logs`,
  androidAvds: `${API_BASE}/android/avds`,
  androidAvdAction: `${API_BASE}/android/avds/action`,
  androidAvdLogs: `${API_BASE}/android/avds/logs`,
  androidRedroid: `${API_BASE}/android/redroid`,
  androidRedroidVm: `${API_BASE}/android/redroid/vm`,
  androidRedroidVmAutoStart: `${API_BASE}/android/redroid/vm/auto-start`,
  androidRedroidStart: `${API_BASE}/android/redroid/containers/start`,
  androidRedroidAction: `${API_BASE}/android/redroid/containers/action`,
  androidRedroidRestartPolicy: `${API_BASE}/android/redroid/containers/restart-policy`,
  androidRedroidView: `${API_BASE}/android/redroid/containers/view`,
  androidRedroidLogs: `${API_BASE}/android/redroid/containers/logs`,
  androidActions: `${API_BASE}/android/actions`,
  androidAction: `${API_BASE}/android/actions/:id`,
  androidActionRun: `${API_BASE}/android/actions/:id/run`,
  androidActionRuns: `${API_BASE}/android/actions/runs`,
  /** NapCat OneBot11 机器人控制台：状态、配置、好友/群聊、消息历史与发送。 */
  napcatInstances: `${API_BASE}/napcat/instances`,
  napcatStatus: `${API_BASE}/napcat/status`,
  napcatAutoLogin: `${API_BASE}/napcat/auto-login`,
  napcatSettings: `${API_BASE}/napcat/settings`,
  napcatContacts: `${API_BASE}/napcat/contacts`,
  napcatMessages: `${API_BASE}/napcat/messages`,
  napcatMessagesRecall: `${API_BASE}/napcat/messages/recall`,
  napcatAiReply: `${API_BASE}/napcat/ai-reply`,
  napcatProfile: `${API_BASE}/napcat/profile`,
  napcatProfileAvatar: `${API_BASE}/napcat/profile/avatar`,
  napcatOnlineStatus: `${API_BASE}/napcat/profile/online-status`,
  napcatFriendRemark: `${API_BASE}/napcat/friends/remark`,
  napcatGroupInfo: `${API_BASE}/napcat/groups/:groupId`,
  napcatGroupName: `${API_BASE}/napcat/groups/:groupId/name`,
  napcatGroupWholeBan: `${API_BASE}/napcat/groups/:groupId/whole-ban`,
  napcatGroupNotices: `${API_BASE}/napcat/groups/:groupId/notices`,
  napcatGroupLeave: `${API_BASE}/napcat/groups/:groupId/leave`,
  napcatGroupMembers: `${API_BASE}/napcat/groups/:groupId/members`,
  napcatGroupMemberCard: `${API_BASE}/napcat/groups/:groupId/members/:userId/card`,
  napcatGroupMemberBan: `${API_BASE}/napcat/groups/:groupId/members/:userId/ban`,
  napcatGroupMemberAdmin: `${API_BASE}/napcat/groups/:groupId/members/:userId/admin`,
  napcatGroupMemberKick: `${API_BASE}/napcat/groups/:groupId/members/:userId/kick`,
  /** 纯官方 Linux QQ 容器（零注入，无机器人）：容器生命周期、Xtigervnc noVNC、截图/OCR、剪贴板粘贴与 AI 候选。 */
  linuxQqInstances: `${API_BASE}/linux-qq/instances`,
  linuxQqAction: `${API_BASE}/linux-qq/instances/:name/action`,
  linuxQqMeta: `${API_BASE}/linux-qq/instances/:name/meta`,
  linuxQqLogs: `${API_BASE}/linux-qq/instances/:name/logs`,
  linuxQqScreen: `${API_BASE}/linux-qq/instances/:name/screen`,
  linuxQqOcr: `${API_BASE}/linux-qq/instances/:name/ocr`,
  linuxQqClipboard: `${API_BASE}/linux-qq/instances/:name/clipboard`,
  linuxQqInput: `${API_BASE}/linux-qq/instances/:name/input`,
  linuxQqAiSuggest: `${API_BASE}/linux-qq/instances/:name/ai-suggest`,
  linuxQqVncWs: `${API_BASE}/linux-qq/instances/:name/vnc-ws`,
  linuxQqSessions: `${API_BASE}/linux-qq/instances/:name/sessions`,
  linuxQqContacts: `${API_BASE}/linux-qq/instances/:name/contacts`,
  linuxQqSearch: `${API_BASE}/linux-qq/instances/:name/search`,
  linuxQqOpenChat: `${API_BASE}/linux-qq/instances/:name/open`,
  linuxQqSend: `${API_BASE}/linux-qq/instances/:name/send`,
  linuxQqHistorySync: `${API_BASE}/linux-qq/instances/:name/history/sync`,
  linuxQqHistory: `${API_BASE}/linux-qq/instances/:name/history`,
  /** 手机 QQ（ADB + 无障碍 UI + hostdeck-agent 剪贴板）：最近会话、群列表、消息、发送/引用/@、实时画面。 */
  androidQqStatus: `${API_BASE}/android-qq/status`,
  androidQqChats: `${API_BASE}/android-qq/chats`,
  androidQqGroups: `${API_BASE}/android-qq/groups`,
  androidQqOpen: `${API_BASE}/android-qq/open`,
  androidQqMessages: `${API_BASE}/android-qq/messages`,
  androidQqSend: `${API_BASE}/android-qq/send`,
  androidQqAction: `${API_BASE}/android-qq/action`,
  androidQqScreen: `${API_BASE}/android-qq/screen`,
  androidQqOcr: `${API_BASE}/android-qq/ocr`,
  /** iOS 越狱设备管理：SSH 免密连接、系统监控、原生交互控制、应用/APT 包、进程/服务/崩溃日志、远程文件与终端。 */
  iosDevices: `${API_BASE}/ios/devices`,
  iosDevice: `${API_BASE}/ios/devices/:id`,
  iosProbeAll: `${API_BASE}/ios/devices/probe`,
  iosDeviceProbe: `${API_BASE}/ios/devices/:id/probe`,
  iosDeviceInfo: `${API_BASE}/ios/devices/:id/info`,
  iosDeviceControl: `${API_BASE}/ios/devices/:id/control`,
  iosDeviceCommand: `${API_BASE}/ios/devices/:id/command`,
  iosDeviceCommandHistory: `${API_BASE}/ios/devices/:id/command-history`,
  iosDeviceApps: `${API_BASE}/ios/devices/:id/apps`,
  iosDevicePackages: `${API_BASE}/ios/devices/:id/packages`,
  iosDevicePackagesSearch: `${API_BASE}/ios/devices/:id/packages/search`,
  iosDevicePackagesAction: `${API_BASE}/ios/devices/:id/packages/action`,
  iosDeviceAptSources: `${API_BASE}/ios/devices/:id/apt-sources`,
  iosDeviceProcesses: `${API_BASE}/ios/devices/:id/processes`,
  iosDeviceProcessesKill: `${API_BASE}/ios/devices/:id/processes/kill`,
  iosDeviceServices: `${API_BASE}/ios/devices/:id/services`,
  iosDeviceServicesAction: `${API_BASE}/ios/devices/:id/services/action`,
  iosDeviceCrashLogs: `${API_BASE}/ios/devices/:id/crash-logs`,
  iosDeviceFiles: `${API_BASE}/ios/devices/:id/files`,
  iosDeviceFileContent: `${API_BASE}/ios/devices/:id/files/content`,
  iosDeviceFileAction: `${API_BASE}/ios/devices/:id/files/action`,
  iosDeviceFilePlist: `${API_BASE}/ios/devices/:id/files/plist`,
  iosDeviceFileSqliteTables: `${API_BASE}/ios/devices/:id/files/sqlite/tables`,
  iosDeviceFileSqliteQuery: `${API_BASE}/ios/devices/:id/files/sqlite/query`,
  iosDeviceFileArchive: `${API_BASE}/ios/devices/:id/files/archive`,
  iosDeviceFileExtract: `${API_BASE}/ios/devices/:id/files/extract`,
  iosDeviceNetwork: `${API_BASE}/ios/devices/:id/network`,
  iosDeviceVncStatus: `${API_BASE}/ios/devices/:id/vnc/status`,
  iosDeviceVncAction: `${API_BASE}/ios/devices/:id/vnc/action`,
  /** 传输例外：SSH 流式下载与上传（不进 OpenAPI 契约）。 */
  iosDeviceFileDownload: `${API_BASE}/ios/devices/:id/files/download`,
  iosDeviceFileUpload: `${API_BASE}/ios/devices/:id/files/upload`,
  /** 传输例外：RFC 6455 WebSocket ↔ RFB TCP 透明代理（不进 OpenAPI 契约）。 */
  iosDeviceVncWs: `${API_BASE}/ios/devices/:id/vnc-ws`,
  /** 黑苹果引导、内核扩展、硬件子系统与稳定性体检（纯只读）。 */
  hackintoshOverview: `${API_BASE}/hackintosh/overview`,
  /** 密码库密文同步（data/freewind-password-vault.enc）：只存端到端加密文件，不碰明文密钥。 */
  passwordVaultMeta: `${API_BASE}/password-vault/meta`,
  /** 密文文件读取/覆盖传输例外（支持 ETag / If-Match 乐观锁）。 */
  passwordVault: `${API_BASE}/password-vault`,
  /** 账号资产管理（Google / QQ / 微信 / 抖音 / 小红书 / GitHub / Telegram / WhatsApp）与跨机同步。 */
  accountsSummary: `${API_BASE}/accounts/summary`,
  accountsLineStats: `${API_BASE}/accounts/line-stats`,
  accountsSettings: `${API_BASE}/accounts/settings`,
  accountsSettingsTestChrome: `${API_BASE}/accounts/settings/test-chrome`,
  accountsSync: `${API_BASE}/accounts/sync`,
  accountsGoogle: `${API_BASE}/accounts/google`,
  accountsGoogleItem: `${API_BASE}/accounts/google/:id`,
  accountsGoogleImport: `${API_BASE}/accounts/google/import`,
  accountsGoogleKeepalive: `${API_BASE}/accounts/google/:id/keepalive`,
  accountsGoogleBatchKeepalive: `${API_BASE}/accounts/google/batch-keepalive`,
  accountsGoogleOpenChrome: `${API_BASE}/accounts/google/:id/open-chrome`,
  accountsGoogleLogs: `${API_BASE}/accounts/google/logs`,
  accountsGoogleChromeScan: `${API_BASE}/accounts/google/chrome/scan`,
  accountsGoogleChromeSync: `${API_BASE}/accounts/google/chrome/sync`,
  accountsQq: `${API_BASE}/accounts/qq`,
  accountsQqItem: `${API_BASE}/accounts/qq/:id`,
  accountsQqImport: `${API_BASE}/accounts/qq/import`,
  accountsQqKeepalive: `${API_BASE}/accounts/qq/:id/keepalive`,
  accountsQqBatchKeepalive: `${API_BASE}/accounts/qq/batch-keepalive`,
  accountsQqLogs: `${API_BASE}/accounts/qq/logs`,
  accountsPlatform: `${API_BASE}/accounts/platforms/:platform`,
  accountsPlatformItem: `${API_BASE}/accounts/platforms/:platform/:id`,
  accountsPlatformImport: `${API_BASE}/accounts/platforms/:platform/import`,
  accountsPlatformKeepalive: `${API_BASE}/accounts/platforms/:platform/:id/keepalive`,
  accountsPlatformBatchKeepalive: `${API_BASE}/accounts/platforms/:platform/batch-keepalive`,
  accountsPlatformLogs: `${API_BASE}/accounts/platforms/:platform/logs`,
  /** 资源索引与按需下载（抖音、B 站、YouTube、BT/磁力零占用索引、直链）。 */
  downloadsOverview: `${API_BASE}/downloads/overview`,
  downloadsEngines: `${API_BASE}/downloads/engines`,
  downloadsSettings: `${API_BASE}/downloads/settings`,
  downloadsGroups: `${API_BASE}/downloads/groups`,
  downloadsGroup: `${API_BASE}/downloads/groups/:id`,
  downloadsGroupSync: `${API_BASE}/downloads/groups/:id/sync`,
  downloadsResources: `${API_BASE}/downloads/resources`,
  downloadsResource: `${API_BASE}/downloads/resources/:id`,
  downloadsResourceDownload: `${API_BASE}/downloads/resources/:id/download`,
  /** 传输例外：multipart 上传 .torrent 文件，以及下载导出原文件。 */
  downloadsResourceTorrentUpload: `${API_BASE}/downloads/resources/torrent`,
  downloadsResourceTorrentFile: `${API_BASE}/downloads/resources/:id/torrent`,
  downloadsDouyinImportManifest: `${API_BASE}/downloads/douyin/import-manifest`,
  downloadsTasks: `${API_BASE}/downloads/tasks`,
  downloadsTaskCancel: `${API_BASE}/downloads/tasks/:id/cancel`,
  downloadsTasksFinished: `${API_BASE}/downloads/tasks/finished`,
  /** 跨机数据同步（仅同步分组与资源索引元数据及 .torrent 原文件，不含已下载文件）。 */
  downloadsSync: `${API_BASE}/downloads/sync`,
  /** 自建应用商店：配置、目录、元数据 CRUD、本机版本对比、本机安装与流式制品上传/下载。 */
  storeConfig: `${API_BASE}/store/config`,
  storeCatalog: `${API_BASE}/store/catalog`,
  storeApp: `${API_BASE}/store/apps/:appId`,
  storeAppRelease: `${API_BASE}/store/apps/:appId/releases/:releaseId`,
  storeLocalStatus: `${API_BASE}/store/local-status`,
  storeLocalInstall: `${API_BASE}/store/local-install`,
  /** 传输例外：流式上传制品文件（raw body + query 参数）与流式下载制品文件。 */
  storeUploadArtifact: `${API_BASE}/store/apps/:appId/artifacts`,
  storeDownloadArtifact: `${API_BASE}/store/artifacts/:releaseId`,
  /** 软件仓库：只读扫描本地软件安装包目录（默认 /mnt/1T-soft/software），按平台分组并提供流式下载。 */
  softwareRepo: `${API_BASE}/software-repo`,
  /** 传输例外：流式下载软件仓库中的安装包文件（query: path）。 */
  softwareRepoDownload: `${API_BASE}/software-repo/download`,
  /** 重要资料同步空间：多源目录到多目标电脑/多硬盘的单向增量备份与自动调度。 */
  fileSyncSpaces: `${API_BASE}/file-sync/spaces`,
  fileSyncSpace: `${API_BASE}/file-sync/spaces/:spaceId`,
  fileSyncSpacePreview: `${API_BASE}/file-sync/spaces/:spaceId/preview`,
  fileSyncSpaceRun: `${API_BASE}/file-sync/spaces/:spaceId/run`,
  fileSyncSpaceCancel: `${API_BASE}/file-sync/spaces/:spaceId/cancel`,
  fileSyncSpaceRuns: `${API_BASE}/file-sync/spaces/:spaceId/runs`,
  fileSyncArchiveExtras: `${API_BASE}/file-sync/archive-extras`,
  /** 群聊编排（全局多端剧场）：跨主机机器人与真机剧本管理、AI 编译与后台自动演练。 */
  groupStageScenes: `${API_BASE}/group-stage/scenes`,
  groupStageScene: `${API_BASE}/group-stage/scenes/:sceneId`,
  groupStageCompile: `${API_BASE}/group-stage/scenes/:sceneId/compile`,
  groupStageLines: `${API_BASE}/group-stage/scenes/:sceneId/lines`,
  groupStageLine: `${API_BASE}/group-stage/scenes/:sceneId/lines/:lineId`,
  groupStageLineRun: `${API_BASE}/group-stage/scenes/:sceneId/lines/:lineId/run`,
  groupStageRunStart: `${API_BASE}/group-stage/scenes/:sceneId/run/start`,
  groupStageRunPause: `${API_BASE}/group-stage/scenes/:sceneId/run/pause`,
  groupStageRunResume: `${API_BASE}/group-stage/scenes/:sceneId/run/resume`,
  groupStageRunStop: `${API_BASE}/group-stage/scenes/:sceneId/run/stop`,
  groupStageRunReset: `${API_BASE}/group-stage/scenes/:sceneId/run/reset`,

  /** 统一本地识图（OCR）：macOS 用 Apple Vision，Linux 用 RapidOCR ONNX。 */
  ocrStatus: `${API_BASE}/ocr/status`,
  ocrRecognize: `${API_BASE}/ocr/recognize`,

  /** 应用内右上角通知中心（含错误停下提醒与系统通知联动）。 */
  notifications: `${API_BASE}/notifications`,
  notificationsReadAll: `${API_BASE}/notifications/read-all`,
  notificationRead: `${API_BASE}/notifications/:id/read`,
  notificationDelete: `${API_BASE}/notifications/:id`,
  notificationsTest: `${API_BASE}/notifications/test`,
} as const

export type ApiPathKey = keyof typeof ApiPath
export type ApiPathValue = (typeof ApiPath)[ApiPathKey]

type ColonParamToOpenApi<T extends string> =
  T extends `${infer Head}:${infer Param}/${infer Rest}`
    ? `${Head}{${Param}}/${ColonParamToOpenApi<Rest>}`
    : T extends `${infer Head}:${infer Param}`
      ? `${Head}{${Param}}`
      : T

/** OpenAPI 路由用：保留 /api 前缀，把 :param 转成 {param}。 */
export function toOpenApiPath<const T extends ApiPathValue>(
  value: T
): ColonParamToOpenApi<T> {
  return value.replaceAll(/:([A-Za-z0-9_]+)/g, "{$1}") as ColonParamToOpenApi<T>
}
