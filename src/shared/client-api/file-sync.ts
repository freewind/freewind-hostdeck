import type {
  ActionResponse,
  FileSyncActionBody,
  FileSyncPreviewResponse,
  FileSyncRunRecord,
  FileSyncRunsResponse,
  FileSyncSpace,
  FileSyncSpacesResponse,
  UpsertFileSyncSpaceBody,
} from "@shared/api-contract"
import { createDomainClient, unwrap } from "./client"

const fileSyncClient = createDomainClient<"fileSync">()

export const fetchFileSyncSpaces = async (): Promise<FileSyncSpacesResponse> =>
  unwrap<FileSyncSpacesResponse>(
    await fileSyncClient.api["file-sync"].spaces.$get()
  )

export const createFileSyncSpace = async (
  body: UpsertFileSyncSpaceBody
): Promise<FileSyncSpace> =>
  unwrap<FileSyncSpace>(
    await fileSyncClient.api["file-sync"].spaces.$post({ json: body })
  )

export const updateFileSyncSpace = async (
  spaceId: string,
  body: UpsertFileSyncSpaceBody
): Promise<FileSyncSpace> =>
  unwrap<FileSyncSpace>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].$put({
      param: { spaceId },
      json: body,
    })
  )

export const deleteFileSyncSpace = async (
  spaceId: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].$delete({
      param: { spaceId },
    })
  )

export const previewFileSyncSpace = async (
  spaceId: string,
  body: FileSyncActionBody = {}
): Promise<FileSyncPreviewResponse> =>
  unwrap<FileSyncPreviewResponse>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].preview.$post({
      param: { spaceId },
      json: body,
    })
  )

export const runFileSyncSpace = async (
  spaceId: string,
  body: FileSyncActionBody = {}
): Promise<FileSyncRunRecord> =>
  unwrap<FileSyncRunRecord>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].run.$post({
      param: { spaceId },
      json: body,
    })
  )

export const cancelFileSyncSpaceRun = async (
  spaceId: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].cancel.$post({
      param: { spaceId },
    })
  )

export const fetchFileSyncRuns = async (
  spaceId: string
): Promise<FileSyncRunsResponse> =>
  unwrap<FileSyncRunsResponse>(
    await fileSyncClient.api["file-sync"].spaces[":spaceId"].runs.$get({
      param: { spaceId },
    })
  )
