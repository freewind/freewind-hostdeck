import type {
  IosAppsResponse,
  IosAptSourceSaveBody,
  IosAptSourcesResponse,
  IosCommandBody,
  IosCommandExecution,
  IosCommandHistoryResponse,
  IosControlActionBody,
  IosControlActionResponse,
  IosCrashLogsResponse,
  IosDevice,
  IosDeviceInfo,
  IosDeviceInput,
  IosDeviceProbeResult,
  IosDevicesResponse,
  IosDeviceUpdate,
  IosFileActionBody,
  IosFileArchiveBody,
  IosFileContentResponse,
  IosFileExtractBody,
  IosFileListResponse,
  IosFileWriteBody,
  IosNetworkOverview,
  IosPackageActionBody,
  IosPackageSearchResponse,
  IosPackagesResponse,
  IosPlistPreviewResponse,
  IosProbeAllResponse,
  IosProcessesResponse,
  IosProcessKillBody,
  IosServiceActionBody,
  IosServicesResponse,
  IosSqliteQueryResponse,
  IosSqliteTablesResponse,
  IosVncActionBody,
  IosVncStatus,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, loggedFetch, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const iosApi = createDomainClient<"ios">()

export const fetchIosDevices = async (): Promise<IosDevicesResponse> =>
  unwrapResponse(await iosApi.api.ios.devices.$get())

export const createIosDevice = async (
  body: IosDeviceInput
): Promise<IosDevice> =>
  unwrapResponse(await iosApi.api.ios.devices.$post({ json: body }))

export const updateIosDevice = async (
  id: string,
  body: IosDeviceUpdate
): Promise<IosDevice> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].$patch({ param: { id }, json: body })
  )

export const deleteIosDevice = async (
  id: string
): Promise<{ message: string }> =>
  unwrapResponse(await iosApi.api.ios.devices[":id"].$delete({ param: { id } }))

export const probeAllIosDevices = async (): Promise<IosProbeAllResponse> =>
  unwrapResponse(await iosApi.api.ios.devices.probe.$post())

export const probeIosDevice = async (
  id: string
): Promise<IosDeviceProbeResult> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].probe.$post({ param: { id } })
  )

export const fetchIosDeviceInfo = async (id: string): Promise<IosDeviceInfo> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].info.$get({ param: { id } })
  )

export const actOnIosDeviceControl = async (
  id: string,
  body: IosControlActionBody
): Promise<IosControlActionResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].control.$post({
      param: { id },
      json: body,
    })
  )

export const runIosDeviceCommand = async (
  id: string,
  body: IosCommandBody
): Promise<IosCommandExecution> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].command.$post({
      param: { id },
      json: body,
    })
  )

export const fetchIosCommandHistory = async (
  id: string
): Promise<IosCommandHistoryResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"]["command-history"].$get({
      param: { id },
    })
  )

export const fetchIosApps = async (id: string): Promise<IosAppsResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].apps.$get({ param: { id } })
  )

export const fetchIosPackages = async (
  id: string,
  query?: string
): Promise<IosPackagesResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].packages.$get({
      param: { id },
      query: query ? { query } : {},
    })
  )

export const searchIosPackages = async (
  id: string,
  query: string
): Promise<IosPackageSearchResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].packages.search.$get({
      param: { id },
      query: { query },
    })
  )

export const actOnIosPackage = async (
  id: string,
  body: IosPackageActionBody
): Promise<IosCommandExecution> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].packages.action.$post({
      param: { id },
      json: body,
    })
  )

export const fetchIosAptSources = async (
  id: string
): Promise<IosAptSourcesResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"]["apt-sources"].$get({ param: { id } })
  )

export const saveIosAptSource = async (
  id: string,
  body: IosAptSourceSaveBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"]["apt-sources"].$put({
      param: { id },
      json: body,
    })
  )

export const fetchIosProcesses = async (
  id: string
): Promise<IosProcessesResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].processes.$get({ param: { id } })
  )

export const killIosProcess = async (
  id: string,
  body: IosProcessKillBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].processes.kill.$post({
      param: { id },
      json: body,
    })
  )

export const fetchIosServices = async (
  id: string
): Promise<IosServicesResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].services.$get({ param: { id } })
  )

export const actOnIosService = async (
  id: string,
  body: IosServiceActionBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].services.action.$post({
      param: { id },
      json: body,
    })
  )

export const fetchIosCrashLogs = async (
  id: string
): Promise<IosCrashLogsResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"]["crash-logs"].$get({ param: { id } })
  )

export const fetchIosFiles = async (
  id: string,
  dirPath: string
): Promise<IosFileListResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.$get({
      param: { id },
      query: { path: dirPath },
    })
  )

export const fetchIosFileContent = async (
  id: string,
  filePath: string
): Promise<IosFileContentResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.content.$get({
      param: { id },
      query: { path: filePath },
    })
  )

export const saveIosFileContent = async (
  id: string,
  body: IosFileWriteBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.content.$put({
      param: { id },
      json: body,
    })
  )

export const actOnIosFile = async (
  id: string,
  body: IosFileActionBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.action.$post({
      param: { id },
      json: body,
    })
  )

export const buildIosFileDownloadUrl = (
  id: string,
  filePath: string
): string => {
  const path = ApiPath.iosDeviceFileDownload.replace(
    ":id",
    encodeURIComponent(id)
  )
  const search = new URLSearchParams({ path: filePath })
  return resolveTargetApiPath(`${path}?${search.toString()}`)
}

export const uploadIosFile = async (
  id: string,
  targetPath: string,
  file: File
): Promise<{ message: string }> => {
  const path = ApiPath.iosDeviceFileUpload.replace(
    ":id",
    encodeURIComponent(id)
  )
  const search = new URLSearchParams({ path: targetPath })
  const url = resolveTargetApiPath(`${path}?${search.toString()}`)
  const response = await loggedFetch(url, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": "application/octet-stream",
    },
  })
  return unwrapResponse(response) as Promise<{ message: string }>
}

export const fetchIosVncStatus = async (id: string): Promise<IosVncStatus> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].vnc.status.$get({ param: { id } })
  )

export const actOnIosVnc = async (
  id: string,
  body: IosVncActionBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].vnc.action.$post({
      param: { id },
      json: body,
    })
  )

export const buildIosVncWsUrl = (id: string): string => {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
  const path = ApiPath.iosDeviceVncWs.replace(":id", encodeURIComponent(id))
  return `${protocol}//${window.location.host}${path}`
}

export const fetchIosNetworkOverview = async (
  id: string
): Promise<IosNetworkOverview> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].network.$get({ param: { id } })
  )

export const fetchIosPlistPreview = async (
  id: string,
  filePath: string,
  format: "json" | "xml" | "text" = "json"
): Promise<IosPlistPreviewResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.plist.$get({
      param: { id },
      query: { path: filePath, format },
    })
  )

export const fetchIosSqliteTables = async (
  id: string,
  filePath: string
): Promise<IosSqliteTablesResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.sqlite.tables.$get({
      param: { id },
      query: { path: filePath },
    })
  )

export const fetchIosSqliteQuery = async (
  id: string,
  filePath: string,
  table: string,
  limit = 50
): Promise<IosSqliteQueryResponse> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.sqlite.query.$get({
      param: { id },
      query: { path: filePath, table, limit: String(limit) },
    })
  )

export const archiveIosFile = async (
  id: string,
  body: IosFileArchiveBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.archive.$post({
      param: { id },
      json: body,
    })
  )

export const extractIosFile = async (
  id: string,
  body: IosFileExtractBody
): Promise<{ message: string }> =>
  unwrapResponse(
    await iosApi.api.ios.devices[":id"].files.extract.$post({
      param: { id },
      json: body,
    })
  )
