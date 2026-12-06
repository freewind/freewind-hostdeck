import { ApiPath, toContractPath } from "@shared/api-path"
import { c } from "../init"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"
import {
  AddMediaFolderBodySchema,
  DeleteMediaItemsBodySchema,
  DeleteMediaItemsResponseSchema,
  MediaFolderPathParamsSchema,
  MediaFolderSchema,
  MediaKindPathParamsSchema,
  MediaLibraryResponseSchema,
  MediaScanResponseSchema,
} from "../schemas/media"

const errorResponses = {
  400: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  409: ApiErrorSchema,
  500: ApiErrorSchema,
} as const

export const mediaRoutes = {
  getMediaLibrary: {
    method: "GET",
    path: toContractPath(ApiPath.mediaLibrary),
    pathParams: MediaKindPathParamsSchema,
    responses: {
      200: MediaLibraryResponseSchema,
      ...errorResponses,
    },
  },
  addMediaFolder: {
    method: "POST",
    path: toContractPath(ApiPath.mediaFolders),
    pathParams: MediaKindPathParamsSchema,
    body: AddMediaFolderBodySchema,
    responses: {
      201: MediaFolderSchema,
      ...errorResponses,
    },
  },
  deleteMediaFolder: {
    method: "DELETE",
    path: toContractPath(ApiPath.mediaFolder),
    pathParams: MediaFolderPathParamsSchema,
    responses: {
      200: ActionResponseSchema,
      ...errorResponses,
    },
  },
  scanMediaLibrary: {
    method: "POST",
    path: toContractPath(ApiPath.mediaScan),
    pathParams: MediaKindPathParamsSchema,
    body: c.noBody(),
    responses: {
      200: MediaScanResponseSchema,
      ...errorResponses,
    },
  },
  deleteMediaItems: {
    method: "POST",
    path: toContractPath(ApiPath.mediaDeleteItems),
    pathParams: MediaKindPathParamsSchema,
    body: DeleteMediaItemsBodySchema,
    responses: {
      200: DeleteMediaItemsResponseSchema,
      ...errorResponses,
    },
  },
} as const
