import type {
  FsIndexBrowseQuery,
  FsIndexBrowseResponse,
  FsIndexCancelResult,
  FsIndexCleanResult,
  FsIndexMountDecisionBody,
  FsIndexMountDecisionResult,
  FsIndexMountPreviewQuery,
  FsIndexMountPreviewResponse,
  FsIndexMountsResponse,
  FsIndexPruneResult,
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
const fsIndexApiFor = (hostId?: string) =>
  hostId ? createDomainClient<"fsIndex">(hostId) : fsIndexApi

export const fetchFsIndexStatus = async (
  hostId?: string
): Promise<FsIndexStatus> =>
  unwrapResponse<FsIndexStatus>(
    await fsIndexApiFor(hostId).api["fs-index"].status.$get()
  )

export const browseFsIndex = async (
  query: Partial<FsIndexBrowseQuery>,
  hostId?: string
): Promise<FsIndexBrowseResponse> =>
  unwrapResponse<FsIndexBrowseResponse>(
    await fsIndexApiFor(hostId).api["fs-index"].browse.$get({
      query: {
        ...(query.path !== undefined ? { path: query.path } : {}),
        ...(query.query !== undefined ? { query: query.query } : {}),
        ...(query.mode !== undefined ? { mode: query.mode } : {}),
        ...(query.kind !== undefined ? { kind: query.kind } : {}),
        ...(query.sort !== undefined ? { sort: query.sort } : {}),
        ...(query.order !== undefined ? { order: query.order } : {}),
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
        ...(query.offset !== undefined ? { offset: String(query.offset) } : {}),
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
  body: FsIndexSearchBody,
  hostId?: string
): Promise<FsIndexSearchResult> =>
  unwrapResponse<FsIndexSearchResult>(
    await fsIndexApiFor(hostId).api["fs-index"].search.$post({ json: body })
  )

export const fetchFsIndexMounts = async (
  hostId?: string
): Promise<FsIndexMountsResponse> =>
  unwrapResponse<FsIndexMountsResponse>(
    await fsIndexApiFor(hostId).api["fs-index"].mounts.$get()
  )

export const setFsIndexMountDecision = async (
  body: FsIndexMountDecisionBody,
  hostId?: string
): Promise<FsIndexMountDecisionResult> =>
  unwrapResponse<FsIndexMountDecisionResult>(
    await fsIndexApiFor(hostId).api["fs-index"].mounts.decision.$post({
      json: body,
    })
  )

export const previewFsIndexMount = async (
  query: FsIndexMountPreviewQuery,
  hostId?: string
): Promise<FsIndexMountPreviewResponse> =>
  unwrapResponse<FsIndexMountPreviewResponse>(
    await fsIndexApiFor(hostId).api["fs-index"].mounts.preview.$get({
      query: {
        path: query.path,
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
      },
    })
  )

export const pruneFsIndex = async (
  hostId?: string
): Promise<FsIndexPruneResult> =>
  unwrapResponse<FsIndexPruneResult>(
    await fsIndexApiFor(hostId).api["fs-index"].prune.$post()
  )

export const cancelFsIndex = async (
  hostId?: string
): Promise<FsIndexCancelResult> =>
  unwrapResponse<FsIndexCancelResult>(
    await fsIndexApiFor(hostId).api["fs-index"].cancel.$post()
  )
