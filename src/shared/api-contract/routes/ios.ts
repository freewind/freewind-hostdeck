import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  IosAppsResponseSchema,
  IosAptSourceSaveBodySchema,
  IosAptSourcesResponseSchema,
  IosCommandBodySchema,
  IosCommandExecutionSchema,
  IosCommandHistoryResponseSchema,
  IosControlActionBodySchema,
  IosControlActionResponseSchema,
  IosCrashLogsResponseSchema,
  IosDeviceIdParamSchema,
  IosDeviceInfoSchema,
  IosDeviceInputSchema,
  IosDeviceProbeResultSchema,
  IosDeviceSchema,
  IosDevicesResponseSchema,
  IosDeviceUpdateSchema,
  IosFileActionBodySchema,
  IosFileArchiveBodySchema,
  IosFileContentResponseSchema,
  IosFileExtractBodySchema,
  IosFileListQuerySchema,
  IosFileListResponseSchema,
  IosFilePathQuerySchema,
  IosFileWriteBodySchema,
  IosNetworkOverviewSchema,
  IosPackageActionBodySchema,
  IosPackageSearchResponseSchema,
  IosPackagesQuerySchema,
  IosPackagesResponseSchema,
  IosPlistPreviewQuerySchema,
  IosPlistPreviewResponseSchema,
  IosProbeAllResponseSchema,
  IosProcessesResponseSchema,
  IosProcessKillBodySchema,
  IosServiceActionBodySchema,
  IosServicesResponseSchema,
  IosSqliteQueryResponseSchema,
  IosSqliteQuerySchema,
  IosSqliteTablesResponseSchema,
  IosVncActionBodySchema,
  IosVncStatusSchema,
} from "../schemas/ios"

export const iosRoutes = {
  listIosDevices: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDevices),
    summary: "获取已配置的 iOS 设备列表与 SSH 环境信息",
    responses: {
      200: jsonContent(IosDevicesResponseSchema, "iOS 设备列表"),
      ...commonErrorResponses,
    },
  }),
  createIosDevice: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDevices),
    summary: "添加 iOS 设备",
    request: { body: jsonBody(IosDeviceInputSchema) },
    responses: {
      201: jsonContent(IosDeviceSchema, "已创建的 iOS 设备"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  updateIosDevice: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.iosDevice),
    summary: "更新 iOS 设备配置",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosDeviceUpdateSchema),
    },
    responses: {
      200: jsonContent(IosDeviceSchema, "更新后的 iOS 设备"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  deleteIosDevice: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.iosDevice),
    summary: "删除 iOS 设备",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...commonErrorResponses,
    },
  }),
  probeAllIosDevices: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosProbeAll),
    summary: "并发探测所有已配置 iOS 设备的在线状态",
    responses: {
      200: jsonContent(IosProbeAllResponseSchema, "探测结果"),
      ...commonErrorResponses,
    },
  }),
  probeIosDevice: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceProbe),
    summary: "探测单个 iOS 设备在线状态",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosDeviceProbeResultSchema, "探测结果"),
      ...commonErrorResponses,
    },
  }),
  getIosDeviceInfo: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceInfo),
    summary: "采集 iOS 设备硬件、系统、电池、内存与磁盘详情",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosDeviceInfoSchema, "设备详情"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnIosDeviceControl: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceControl),
    summary:
      "执行 iOS 设备系统控制操作（弹窗、打开 URL/应用、注销、重建缓存、软重启、重启等）",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosControlActionBodySchema),
    },
    responses: {
      200: jsonContent(IosControlActionResponseSchema, "控制执行结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  runIosDeviceCommand: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceCommand),
    summary: "在 iOS 设备上通过 SSH 执行命令",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosCommandBodySchema),
    },
    responses: {
      200: jsonContent(IosCommandExecutionSchema, "命令执行结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getIosCommandHistory: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceCommandHistory),
    summary: "获取 iOS 设备近期命令历史",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosCommandHistoryResponseSchema, "命令历史"),
      ...commonErrorResponses,
    },
  }),
  listIosApps: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceApps),
    summary: "列出 iOS 设备已安装的用户/越狱/系统应用",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosAppsResponseSchema, "应用列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosPackages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDevicePackages),
    summary: "列出 iOS 设备已安装的 dpkg 软件包",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosPackagesQuerySchema,
    },
    responses: {
      200: jsonContent(IosPackagesResponseSchema, "软件包列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  searchIosPackages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDevicePackagesSearch),
    summary: "通过 apt-cache 搜索软件源中的软件包",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosPackagesQuerySchema,
    },
    responses: {
      200: jsonContent(IosPackageSearchResponseSchema, "搜索结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnIosPackage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDevicePackagesAction),
    summary:
      "执行 APT/dpkg 操作（更新源、安装、卸载、升级、查看详情、安装 .deb）",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosPackageActionBodySchema),
    },
    responses: {
      200: jsonContent(IosCommandExecutionSchema, "APT/dpkg 执行结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getIosAptSources: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceAptSources),
    summary: "查看 iOS 设备的 APT/Sileo 软件源配置与 policy",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosAptSourcesResponseSchema, "APT 软件源"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  saveIosAptSource: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.iosDeviceAptSources),
    summary: "保存 iOS 设备的 APT 软件源文件",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosAptSourceSaveBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "保存成功"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosProcesses: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceProcesses),
    summary: "查看 iOS 设备运行中的进程",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosProcessesResponseSchema, "进程列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  killIosProcess: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceProcessesKill),
    summary: "终止 iOS 设备上的进程",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosProcessKillBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosServices: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceServices),
    summary: "查看 iOS 设备 launchctl 服务列表",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosServicesResponseSchema, "服务列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnIosService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceServicesAction),
    summary: "启动或停止 launchctl 服务",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosServiceActionBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosCrashLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceCrashLogs),
    summary: "列出 iOS 设备 CrashReporter 崩溃日志",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosCrashLogsResponseSchema, "崩溃日志列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosFiles: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceFiles),
    summary: "列举 iOS 设备远程目录内容",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosFileListQuerySchema,
    },
    responses: {
      200: jsonContent(IosFileListResponseSchema, "目录内容"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  readIosFileContent: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceFileContent),
    summary: "读取 iOS 设备远程文本文件内容",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosFilePathQuerySchema,
    },
    responses: {
      200: jsonContent(IosFileContentResponseSchema, "文件内容"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  writeIosFileContent: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.iosDeviceFileContent),
    summary: "写入 iOS 设备远程文本文件",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosFileWriteBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "写入成功"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnIosFile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceFileAction),
    summary: "对 iOS 设备远程文件执行新建目录、重命名或删除",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosFileActionBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getIosVncStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceVncStatus),
    summary: "探测 iOS 设备 VNC 端口、RFB banner 与服务状态",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosVncStatusSchema, "VNC 状态"),
      ...commonErrorResponses,
    },
  }),
  actOnIosVnc: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceVncAction),
    summary: "启动、停止或重启 iOS 设备 VNC 服务（TrollVNC / screendumpd）",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosVncActionBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getIosNetworkOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceNetwork),
    summary: "读取 iOS 设备网卡、监听端口、路由表与 ARP 邻居",
    request: { params: IosDeviceIdParamSchema },
    responses: {
      200: jsonContent(IosNetworkOverviewSchema, "网络总览"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  previewIosPlist: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceFilePlist),
    summary: "使用 plutil 将 .plist 转为 JSON/XML/文本预览",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosPlistPreviewQuerySchema,
    },
    responses: {
      200: jsonContent(IosPlistPreviewResponseSchema, "plist 预览"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listIosSqliteTables: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceFileSqliteTables),
    summary: "列出远程 SQLite 数据库的表名",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosFilePathQuerySchema,
    },
    responses: {
      200: jsonContent(IosSqliteTablesResponseSchema, "表清单"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  queryIosSqliteTable: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.iosDeviceFileSqliteQuery),
    summary: "预览远程 SQLite 表数据（只读，限制最多 200 行）",
    request: {
      params: IosDeviceIdParamSchema,
      query: IosSqliteQuerySchema,
    },
    responses: {
      200: jsonContent(IosSqliteQueryResponseSchema, "表数据预览"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  archiveIosFile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceFileArchive),
    summary: "将远程文件或目录打包为 zip / tar.gz",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosFileArchiveBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "打包结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  extractIosFile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.iosDeviceFileExtract),
    summary: "解压远程 zip / tar / tar.gz / tgz 压缩包",
    request: {
      params: IosDeviceIdParamSchema,
      body: jsonBody(IosFileExtractBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "解压结果"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
} as const
