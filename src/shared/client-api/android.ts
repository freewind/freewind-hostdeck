import type {
  ActionResponse,
  AndroidAdbBatchUninstallBody,
  AndroidAdbBatchUninstallResponse,
  AndroidAdbConnectionBody,
  AndroidAdbControlBody,
  AndroidAdbDeviceInfo,
  AndroidAdbDevicesResponse,
  AndroidAdbFingerprintResponse,
  AndroidAdbInstallBody,
  AndroidAdbLogcatQuery,
  AndroidAdbLogcatResponse,
  AndroidAdbPackageActionBody,
  AndroidAdbPackagesQuery,
  AndroidAdbPackagesResponse,
  AndroidAdbScreenshotResponse,
  AndroidAdbShellBody,
  AndroidAdbShellResponse,
  AndroidAdbTransferBody,
  AndroidAvdActionBody,
  AndroidAvdCreateBody,
  AndroidAvdsResponse,
  AndroidImeActionResponse,
  AndroidImeInputBody,
  AndroidImeStatus,
  AndroidImeStatusQuery,
  AndroidImeSwitchBody,
  AndroidLogsResponse,
  AndroidOverview,
  AndroidQuickActionResponse,
  AndroidQuickActionRunResponse,
  AndroidQuickActionRunsResponse,
  AndroidQuickActionsResponse,
  AndroidQuickActionUpsertBody,
  AndroidRedroidActionBody,
  AndroidRedroidResponse,
  AndroidRedroidRestartPolicyBody,
  AndroidRedroidStartBody,
  AndroidRedroidViewBody,
  AndroidRedroidVmActionBody,
  AndroidRedroidVmAutoStartBody,
  AndroidScrcpyStartBody,
  AndroidScrcpyStartResponse,
  AndroidScrcpyStatus,
  AndroidScrcpyStopBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const androidApi = createDomainClient<"android">()

const getAndroidApi = (hostId?: string) =>
  hostId ? createDomainClient<"android">(hostId) : androidApi

export const fetchAndroidOverview = async (): Promise<AndroidOverview> =>
  unwrapResponse<AndroidOverview>(await androidApi.api.android.overview.$get())

export const fetchAndroidAdbDevices =
  async (): Promise<AndroidAdbDevicesResponse> =>
    unwrapResponse<AndroidAdbDevicesResponse>(
      await androidApi.api.android.adb.devices.$get()
    )

export const fetchAndroidAdbDeviceInfo = async (
  serial: string
): Promise<AndroidAdbDeviceInfo> =>
  unwrapResponse<AndroidAdbDeviceInfo>(
    await androidApi.api.android.adb["device-info"].$get({
      query: { serial },
    })
  )

export const fetchAndroidAdbFingerprint = async (
  serial: string
): Promise<AndroidAdbFingerprintResponse> =>
  unwrapResponse<AndroidAdbFingerprintResponse>(
    await androidApi.api.android.adb.fingerprint.$get({
      query: { serial },
    })
  )

export const actOnAndroidAdbConnection = async (
  body: AndroidAdbConnectionBody,
  hostId?: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await getAndroidApi(hostId).api.android.adb.connection.$post({ json: body })
  )

export const runAndroidAdbShell = async (
  body: AndroidAdbShellBody
): Promise<AndroidAdbShellResponse> =>
  unwrapResponse<AndroidAdbShellResponse>(
    await androidApi.api.android.adb.shell.$post({ json: body })
  )

export const controlAndroidAdbDevice = async (
  body: AndroidAdbControlBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.adb.control.$post({ json: body })
  )

export const captureAndroidAdbScreenshot = async (
  serial: string
): Promise<AndroidAdbScreenshotResponse> =>
  unwrapResponse<AndroidAdbScreenshotResponse>(
    await androidApi.api.android.adb.screenshot.$get({
      query: { serial },
    })
  )

export const fetchAndroidAdbPackages = async (
  query: AndroidAdbPackagesQuery
): Promise<AndroidAdbPackagesResponse> =>
  unwrapResponse<AndroidAdbPackagesResponse>(
    await androidApi.api.android.adb.packages.$get({
      query: {
        serial: query.serial,
        scope: query.scope,
        ...(query.query ? { query: query.query } : {}),
      },
    })
  )

export const actOnAndroidAdbPackage = async (
  body: AndroidAdbPackageActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.adb.packages.action.$post({ json: body })
  )

export const uninstallAndroidAdbPackagesBatch = async (
  body: AndroidAdbBatchUninstallBody
): Promise<AndroidAdbBatchUninstallResponse> =>
  unwrapResponse<AndroidAdbBatchUninstallResponse>(
    await androidApi.api.android.adb.packages["uninstall-batch"].$post({
      json: body,
    })
  )

export const installAndroidAdbApk = async (
  body: AndroidAdbInstallBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.adb.install.$post({ json: body })
  )

export const fetchAndroidAdbLogcat = async (
  query: AndroidAdbLogcatQuery
): Promise<AndroidAdbLogcatResponse> =>
  unwrapResponse<AndroidAdbLogcatResponse>(
    await androidApi.api.android.adb.logcat.$get({
      query: {
        serial: query.serial,
        lines: String(query.lines),
        level: query.level,
        ...(query.filter ? { filter: query.filter } : {}),
      },
    })
  )

export const transferAndroidAdbFile = async (
  body: AndroidAdbTransferBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.adb.transfer.$post({ json: body })
  )

export const fetchAndroidScrcpyStatus = async (
  hostId?: string
): Promise<AndroidScrcpyStatus> =>
  unwrapResponse<AndroidScrcpyStatus>(
    await getAndroidApi(hostId).api.android.scrcpy.$get()
  )

export const startAndroidScrcpy = async (
  body: AndroidScrcpyStartBody,
  hostId?: string
): Promise<AndroidScrcpyStartResponse> =>
  unwrapResponse<AndroidScrcpyStartResponse>(
    await getAndroidApi(hostId).api.android.scrcpy.start.$post({ json: body })
  )

export const stopAndroidScrcpy = async (
  body: AndroidScrcpyStopBody,
  hostId?: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await getAndroidApi(hostId).api.android.scrcpy.stop.$post({ json: body })
  )

export const fetchAndroidScrcpyLogs = async (
  target: string,
  lines = 160,
  hostId?: string
): Promise<AndroidLogsResponse> =>
  unwrapResponse<AndroidLogsResponse>(
    await getAndroidApi(hostId).api.android.scrcpy.logs.$get({
      query: { target, lines: String(lines) },
    })
  )

export const fetchAndroidAvds = async (): Promise<AndroidAvdsResponse> =>
  unwrapResponse<AndroidAvdsResponse>(await androidApi.api.android.avds.$get())

export const createAndroidAvd = async (
  body: AndroidAvdCreateBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.avds.$post({ json: body })
  )

export const actOnAndroidAvd = async (
  body: AndroidAvdActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.avds.action.$post({ json: body })
  )

export const fetchAndroidAvdLogs = async (
  name: string,
  lines = 120
): Promise<AndroidLogsResponse> =>
  unwrapResponse<AndroidLogsResponse>(
    await androidApi.api.android.avds.logs.$get({
      query: { name, lines: String(lines) },
    })
  )

export const fetchAndroidRedroid = async (): Promise<AndroidRedroidResponse> =>
  unwrapResponse<AndroidRedroidResponse>(
    await androidApi.api.android.redroid.$get()
  )

export const actOnAndroidRedroidVm = async (
  body: AndroidRedroidVmActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.vm.$post({ json: body })
  )

export const updateAndroidRedroidVmAutoStart = async (
  body: AndroidRedroidVmAutoStartBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.vm["auto-start"].$patch({ json: body })
  )

export const startAndroidRedroidContainer = async (
  body: AndroidRedroidStartBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.start.$post({ json: body })
  )

export const updateAndroidRedroidRestartPolicy = async (
  body: AndroidRedroidRestartPolicyBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers["restart-policy"].$patch({
      json: body,
    })
  )

export const actOnAndroidRedroidContainer = async (
  body: AndroidRedroidActionBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.action.$post({ json: body })
  )

export const viewAndroidRedroidContainer = async (
  body: AndroidRedroidViewBody
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.redroid.containers.view.$post({ json: body })
  )

export const fetchAndroidRedroidLogs = async (
  id: number,
  lines = 120
): Promise<AndroidLogsResponse> =>
  unwrapResponse<AndroidLogsResponse>(
    await androidApi.api.android.redroid.containers.logs.$get({
      query: { id: String(id), lines: String(lines) },
    })
  )

export const fetchAndroidQuickActions =
  async (): Promise<AndroidQuickActionsResponse> =>
    unwrapResponse<AndroidQuickActionsResponse>(
      await androidApi.api.android.actions.$get()
    )

export const createAndroidQuickAction = async (
  body: AndroidQuickActionUpsertBody
): Promise<AndroidQuickActionResponse> =>
  unwrapResponse<AndroidQuickActionResponse>(
    await androidApi.api.android.actions.$post({ json: body })
  )

export const updateAndroidQuickAction = async (
  id: string,
  body: AndroidQuickActionUpsertBody
): Promise<AndroidQuickActionResponse> =>
  unwrapResponse<AndroidQuickActionResponse>(
    await androidApi.api.android.actions[":id"].$put({
      param: { id },
      json: body,
    })
  )

export const deleteAndroidQuickAction = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await androidApi.api.android.actions[":id"].$delete({
      param: { id },
    })
  )

export const fetchAndroidQuickActionRuns = async (
  limit = 20
): Promise<AndroidQuickActionRunsResponse> =>
  unwrapResponse<AndroidQuickActionRunsResponse>(
    await androidApi.api.android.actions.runs.$get({
      query: { limit: String(limit) },
    })
  )

export const runAndroidQuickAction = async (
  id: string
): Promise<AndroidQuickActionRunResponse> =>
  unwrapResponse<AndroidQuickActionRunResponse>(
    await androidApi.api.android.actions[":id"].run.$post({
      param: { id },
    })
  )

export const fetchAndroidImeStatus = async (
  query: AndroidImeStatusQuery = {},
  hostId?: string
): Promise<AndroidImeStatus> =>
  unwrapResponse<AndroidImeStatus>(
    await getAndroidApi(hostId).api.android.agent.ime.status.$get({
      query: {
        ...(query.serial ? { serial: query.serial } : {}),
        ...(query.agentUrl ? { agentUrl: query.agentUrl } : {}),
      },
    })
  )

export const switchAndroidIme = async (
  body: AndroidImeSwitchBody,
  hostId?: string
): Promise<AndroidImeActionResponse> =>
  unwrapResponse<AndroidImeActionResponse>(
    await getAndroidApi(hostId).api.android.agent.ime.switch.$post({
      json: body,
    })
  )

export const sendAndroidImeInput = async (
  body: AndroidImeInputBody,
  hostId?: string
): Promise<AndroidImeActionResponse> =>
  unwrapResponse<AndroidImeActionResponse>(
    await getAndroidApi(hostId).api.android.agent.ime.input.$post({
      json: body,
    })
  )
