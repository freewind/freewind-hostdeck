import type {
  ActionResponse,
  DiskGrowthSettings,
  DiskSnapshotDeleteResult,
  EntriesResponse,
  ScansResponse,
  ScanTaskResult,
  TreeResponse,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const diskGrowthApi = createDomainClient<"diskGrowth">()

export const fetchScans = async (): Promise<ScansResponse> =>
  unwrapResponse<ScansResponse>(
    await diskGrowthApi.api["disk-growth"].scans.$get()
  )

export const fetchEntries = async (options: {
  scanId: number
  baselineScanId?: number
  path: string
  keyword?: string
}): Promise<EntriesResponse> =>
  unwrapResponse<EntriesResponse>(
    await diskGrowthApi.api["disk-growth"].entries.$get({ query: options })
  )

/**
 * 发起扫描：请求标识由服务端用来复用任务，因此重发不会变成第二次扫描。
 * 结果要么是完成的快照信息，要么是受理回执（继续按任务查询）。
 */
export const triggerScan = async (
  requestId: string
): Promise<Execution<ScanTaskResult>> =>
  runExecution<ScanTaskResult>(() =>
    diskGrowthApi.api["disk-growth"].scan.$post({
      header: taskRequestHeaders(requestId),
    })
  )

/** 访达定位与移到废纸篓都走任务：请求标识由服务端用来复用任务。 */
export const revealEntry = async (
  requestId: string,
  path: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    diskGrowthApi.api["disk-growth"].reveal.$post({
      json: { path },
      header: taskRequestHeaders(requestId),
    })
  )

export const trashEntry = async (
  requestId: string,
  path: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    diskGrowthApi.api["disk-growth"].entry.$delete({
      query: { path },
      header: taskRequestHeaders(requestId),
    })
  )

/** 删除快照同样是任务：请求标识由服务端用来复用，结果要么完成要么受理。 */
export const deleteScans = async (
  requestId: string,
  scanIds: number[]
): Promise<Execution<DiskSnapshotDeleteResult>> =>
  runExecution<DiskSnapshotDeleteResult>(() =>
    diskGrowthApi.api["disk-growth"].scans.$delete({
      query: { scanIds: scanIds.join(",") },
      header: taskRequestHeaders(requestId),
    })
  )

export const fetchTree = async (options: {
  scanId: number
  baselineScanId?: number
  path: string
  depth: number
}): Promise<TreeResponse> =>
  unwrapResponse<TreeResponse>(
    await diskGrowthApi.api["disk-growth"].tree.$get({ query: options })
  )

export const fetchDiskGrowthSettings = async (): Promise<DiskGrowthSettings> =>
  unwrapResponse<DiskGrowthSettings>(
    await diskGrowthApi.api["disk-growth"].settings.$get()
  )

export const updateDiskGrowthSettings = async (
  body: DiskGrowthSettings
): Promise<DiskGrowthSettings> =>
  unwrapResponse<DiskGrowthSettings>(
    await diskGrowthApi.api["disk-growth"].settings.$put({ json: body })
  )
