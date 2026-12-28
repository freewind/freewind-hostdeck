import type {
  GlobalDataSyncExecuteBody,
  GlobalDataSyncExecuteResult,
  GlobalDataSyncResponse,
  GlobalFeaturesResponse,
  GlobalFsIndexResponse,
  GlobalHardwareResponse,
  GlobalMenuLayoutResponse,
  GlobalNetworkResponse,
  GlobalOverview,
  GlobalPortsResponse,
  GlobalSelfDeployResponse,
  GlobalSelfDeploySyncBody,
  GlobalServicesResponse,
  GlobalSpeedtestBody,
  GlobalSpeedtestResult,
  GlobalStoreResponse,
  GlobalToolsResponse,
  SelfDeployBuildTarget,
  SelfDeployJob,
  SelfDeployJobNullable,
  SelfDeployNodeInfo,
  UpdateGlobalMenuLayoutBody,
  UpdateGlobalMenuLayoutResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const globalApi = createDomainClient<"global">()

export const fetchGlobalOverview = async (): Promise<GlobalOverview> =>
  unwrapResponse<GlobalOverview>(await globalApi.api.global.overview.$get())

export const fetchGlobalHardware = async (): Promise<GlobalHardwareResponse> =>
  unwrapResponse<GlobalHardwareResponse>(
    await globalApi.api.global.hardware.$get()
  )

export const fetchGlobalPorts = async (): Promise<GlobalPortsResponse> =>
  unwrapResponse<GlobalPortsResponse>(await globalApi.api.global.ports.$get())

export const fetchGlobalServices = async (): Promise<GlobalServicesResponse> =>
  unwrapResponse<GlobalServicesResponse>(
    await globalApi.api.global.services.$get()
  )

export const fetchGlobalNetwork = async (): Promise<GlobalNetworkResponse> =>
  unwrapResponse<GlobalNetworkResponse>(
    await globalApi.api.global.network.$get()
  )

export const fetchGlobalFeatures = async (): Promise<GlobalFeaturesResponse> =>
  unwrapResponse<GlobalFeaturesResponse>(
    await globalApi.api.global.features.$get()
  )

export const fetchGlobalFsIndex = async (): Promise<GlobalFsIndexResponse> =>
  unwrapResponse<GlobalFsIndexResponse>(
    await globalApi.api.global["fs-index"].$get()
  )

export const fetchGlobalTools = async (): Promise<GlobalToolsResponse> =>
  unwrapResponse<GlobalToolsResponse>(await globalApi.api.global.tools.$get())

export const fetchGlobalStore = async (): Promise<GlobalStoreResponse> =>
  unwrapResponse<GlobalStoreResponse>(await globalApi.api.global.store.$get())

export const runGlobalSpeedtest = async (
  body: GlobalSpeedtestBody,
  signal?: AbortSignal
): Promise<GlobalSpeedtestResult> =>
  unwrapResponse<GlobalSpeedtestResult>(
    await globalApi.api.global.speedtest.$post(
      { json: body },
      signal ? { init: { signal } } : undefined
    )
  )

export const fetchGlobalSelfDeploy =
  async (): Promise<GlobalSelfDeployResponse> =>
    unwrapResponse<GlobalSelfDeployResponse>(
      await globalApi.api.global["self-deploy"].$get()
    )

export const startGlobalSelfDeploySync = async (
  body: GlobalSelfDeploySyncBody
): Promise<SelfDeployJob> =>
  unwrapResponse<SelfDeployJob>(
    await globalApi.api.global["self-deploy"].sync.$post({ json: body })
  )

export const fetchLatestSelfDeployJob =
  async (): Promise<SelfDeployJobNullable> =>
    unwrapResponse<SelfDeployJobNullable>(
      await globalApi.api.global["self-deploy"].jobs.latest.$get()
    )

export const fetchSelfDeployJob = async (
  jobId: string
): Promise<SelfDeployJob> =>
  unwrapResponse<SelfDeployJob>(
    await globalApi.api.global["self-deploy"].jobs[":jobId"].$get({
      param: { jobId },
    })
  )

export const buildSelfDeployBundleOnHost = async (
  hostId: string,
  target: SelfDeployBuildTarget = "single"
): Promise<SelfDeployNodeInfo> => {
  const targetApi = createDomainClient<"global">(hostId)
  return unwrapResponse<SelfDeployNodeInfo>(
    await targetApi.api["self-deploy"].build.$post({ json: { target } })
  )
}

export const fetchGlobalDataSync = async (): Promise<GlobalDataSyncResponse> =>
  unwrapResponse<GlobalDataSyncResponse>(
    await globalApi.api.global["data-sync"].$get()
  )

export const executeGlobalDataSync = async (
  body: GlobalDataSyncExecuteBody
): Promise<GlobalDataSyncExecuteResult> =>
  unwrapResponse<GlobalDataSyncExecuteResult>(
    await globalApi.api.global["data-sync"].execute.$post({ json: body })
  )

export const fetchGlobalMenuLayout =
  async (): Promise<GlobalMenuLayoutResponse> =>
    unwrapResponse<GlobalMenuLayoutResponse>(
      await globalApi.api.global["menu-layout"].$get()
    )

export const updateGlobalMenuLayout = async (
  body: UpdateGlobalMenuLayoutBody
): Promise<UpdateGlobalMenuLayoutResponse> =>
  unwrapResponse<UpdateGlobalMenuLayoutResponse>(
    await globalApi.api.global["menu-layout"].$put({ json: body })
  )
