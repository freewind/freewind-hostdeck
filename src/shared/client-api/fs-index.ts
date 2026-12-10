import type {
  FsIndexBrowseQuery,
  FsIndexBrowseResponse,
  FsIndexDeleteBody,
  FsIndexDeleteResult,
  FsIndexDetails,
  FsIndexIncrementalCheckResponse,
  FsIndexMergeResult,
  FsIndexRebuildBody,
  FsIndexRebuildResult,
  FsIndexRefreshBody,
  FsIndexRefreshResult,
  FsIndexSearchBody,
  FsIndexSearchResult,
  FsIndexSettings,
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
  unwrapResponse<FsIndexStatus>(await fsIndexApi.api["fs-index"].status.$get())

export const fetchFsIndexDetails = async (): Promise<FsIndexDetails> =>
  unwrapResponse<FsIndexDetails>(
    await fsIndexApi.api["fs-index"].details.$get()
  )

export const browseFsIndex = async (
  query: FsIndexBrowseQuery
): Promise<FsIndexBrowseResponse> =>
  unwrapResponse<FsIndexBrowseResponse>(
    await fsIndexApi.api["fs-index"].browse.$get({
      query: {
        ...(query.path ? { path: query.path } : {}),
        ...(query.query ? { query: query.query } : {}),
        ...(query.mode ? { mode: query.mode } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.snapshotId !== undefined
          ? { snapshotId: String(query.snapshotId) }
          : {}),
        ...(query.patchId ? { patchId: query.patchId } : {}),
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
      },
    })
  )

export const fetchFsIndexSettings = async (): Promise<FsIndexSettings> =>
  unwrapResponse<FsIndexSettings>(
    await fsIndexApi.api["fs-index"].settings.$get()
  )

export const updateFsIndexSettings = async (
  body: FsIndexSettings
): Promise<FsIndexSettings> =>
  unwrapResponse<FsIndexSettings>(
    await fsIndexApi.api["fs-index"].settings.$put({ json: body })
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

export const refreshFsIndex = async (
  body: FsIndexRefreshBody
): Promise<FsIndexRefreshResult> =>
  unwrapResponse<FsIndexRefreshResult>(
    await fsIndexApi.api["fs-index"].refresh.$post({ json: body })
  )

export const deleteFsIndex = async (
  body: FsIndexDeleteBody
): Promise<FsIndexDeleteResult> =>
  unwrapResponse<FsIndexDeleteResult>(
    await fsIndexApi.api["fs-index"].delete.$post({ json: body })
  )

export const mergeFsIndex = async (): Promise<FsIndexMergeResult> =>
  unwrapResponse<FsIndexMergeResult>(
    await fsIndexApi.api["fs-index"].merge.$post()
  )

export const checkFsIndexIncremental =
  async (): Promise<FsIndexIncrementalCheckResponse> =>
    unwrapResponse<FsIndexIncrementalCheckResponse>(
      await fsIndexApi.api["fs-index"]["incremental-check"].$get()
    )

export const searchFsIndex = async (
  body: FsIndexSearchBody
): Promise<FsIndexSearchResult> =>
  unwrapResponse<FsIndexSearchResult>(
    await fsIndexApi.api["fs-index"].search.$post({ json: body })
  )
