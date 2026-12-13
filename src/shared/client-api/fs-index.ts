import type {
  FsIndexAttrSetBody,
  FsIndexAttrSetResult,
  FsIndexBrowseQuery,
  FsIndexBrowseResponse,
  FsIndexCleanResult,
  FsIndexRebuildBody,
  FsIndexRebuildResult,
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

export const browseFsIndex = async (
  query: Partial<FsIndexBrowseQuery>
): Promise<FsIndexBrowseResponse> =>
  unwrapResponse<FsIndexBrowseResponse>(
    await fsIndexApi.api["fs-index"].browse.$get({
      query: {
        ...(query.path !== undefined ? { path: query.path } : {}),
        ...(query.query !== undefined ? { query: query.query } : {}),
        ...(query.mode !== undefined ? { mode: query.mode } : {}),
        ...(query.kind !== undefined ? { kind: query.kind } : {}),
        ...(query.sort !== undefined ? { sort: query.sort } : {}),
        ...(query.order !== undefined ? { order: query.order } : {}),
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
        ...(query.withAttrs ? { withAttrs: "true" as const } : {}),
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
 * 手动触发全盘增量、强制全量或指定目录更新（后台任务，支持断网恢复与防重放）。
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

export const cleanFsIndex = async (): Promise<FsIndexCleanResult> =>
  unwrapResponse<FsIndexCleanResult>(
    await fsIndexApi.api["fs-index"].clean.$post()
  )

export const searchFsIndex = async (
  body: FsIndexSearchBody
): Promise<FsIndexSearchResult> =>
  unwrapResponse<FsIndexSearchResult>(
    await fsIndexApi.api["fs-index"].search.$post({ json: body })
  )

export const setFsIndexAttrs = async (
  body: FsIndexAttrSetBody
): Promise<FsIndexAttrSetResult> =>
  unwrapResponse<FsIndexAttrSetResult>(
    await fsIndexApi.api["fs-index"].attrs.set.$post({ json: body })
  )
