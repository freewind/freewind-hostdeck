import type {
  KillProcessesResponse,
  SnapshotMutationResult,
  SnapshotSaveResult,
  TrafficGroupsResponse,
  TrafficSnapshotsResponse,
  TrafficStatus,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const trafficApi = createDomainClient<"traffic">()

export const fetchTrafficStatus = async (): Promise<TrafficStatus> =>
  unwrapResponse<TrafficStatus>(await trafficApi.api.traffic.status.$get())

export const fetchTrafficSnapshots =
  async (): Promise<TrafficSnapshotsResponse> =>
    unwrapResponse<TrafficSnapshotsResponse>(
      await trafficApi.api.traffic.snapshots.$get()
    )

export const fetchTrafficGroups = async (options: {
  ids?: string[]
  realtime?: boolean
}): Promise<TrafficGroupsResponse> =>
  unwrapResponse<TrafficGroupsResponse>(
    await trafficApi.api.traffic.groups.$get({
      query: {
        ids: options.ids,
        realtime: options.realtime ? "1" : undefined,
      },
    })
  )

/**
 * 保存、合并、删除都会重算增量链：请求标识由服务端用来复用任务，
 * 结果要么是完成的摘要，要么是受理回执（继续按任务查询）。
 */
export const saveTrafficSnapshot = async (
  requestId: string
): Promise<Execution<SnapshotSaveResult>> =>
  runExecution<SnapshotSaveResult>(() =>
    trafficApi.api.traffic.snapshots.$post({
      header: taskRequestHeaders(requestId),
    })
  )

export const mergeTrafficSnapshots = async (
  requestId: string,
  ids: string[]
): Promise<Execution<SnapshotMutationResult>> =>
  runExecution<SnapshotMutationResult>(() =>
    trafficApi.api.traffic.snapshots.merge.$put({
      json: { ids },
      header: taskRequestHeaders(requestId),
    })
  )

export const deleteTrafficSnapshots = async (
  requestId: string,
  ids: string[]
): Promise<Execution<SnapshotMutationResult>> =>
  runExecution<SnapshotMutationResult>(() =>
    trafficApi.api.traffic.snapshots.$delete({
      query: { ids },
      header: taskRequestHeaders(requestId),
    })
  )

export const killTrafficProcesses = async (options: {
  pids: number[]
  force?: boolean
}): Promise<KillProcessesResponse> =>
  unwrapResponse<KillProcessesResponse>(
    await trafficApi.api.traffic.processes.kill.$post({
      json: { pids: options.pids, force: options.force },
    })
  )
