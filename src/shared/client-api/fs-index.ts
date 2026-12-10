import type {
  FsIndexRebuildBody,
  FsIndexRebuildResult,
  FsIndexStatus,
} from "@shared/api-contract"
import {
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"

const fsIndexApi = createDomainClient<"fsIndex">()

export const fetchFsIndexStatus = async (): Promise<FsIndexStatus> =>
  unwrapResponse<FsIndexStatus>(
    await fsIndexApi.api["fs-index"].status.$get()
  )

/**
 * 手动触发全盘或指定目录的紧凑索引重建（后台任务，支持断网恢复与防重放）。
 */
export const rebuildFsIndex = async (
  requestId: string,
  body: FsIndexRebuildBody
): Promise<Execution<FsIndexRebuildResult>> =>
  runExecution<FsIndexRebuildResult>(() =>
    fsIndexApi.api["fs-index"].rebuild.$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )
