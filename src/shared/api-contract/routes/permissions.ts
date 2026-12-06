import { ApiPath, toContractPath } from "@shared/api-path"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"
import {
  ClearOutdatedPermissionsBodySchema,
  ClearOutdatedPermissionsResponseSchema,
  OpenPermissionPanelBodySchema,
  OpenPermissionPanelResponseSchema,
  PermissionMatrixResponseSchema,
  ResetAllPermissionsBodySchema,
  ResetPermissionBodySchema,
  RevealPermissionTargetBodySchema,
} from "../schemas/permissions"

const errorResponses = {
  400: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  500: ApiErrorSchema,
} as const

export const permissionsRoutes = {
  getPermissionMatrix: {
    method: "GET",
    path: toContractPath(ApiPath.permissionsMatrix),
    responses: {
      200: PermissionMatrixResponseSchema,
      ...errorResponses,
    },
  },
  openPermissionPanel: {
    method: "POST",
    path: toContractPath(ApiPath.permissionsOpenPanel),
    body: OpenPermissionPanelBodySchema,
    responses: {
      200: OpenPermissionPanelResponseSchema,
      ...errorResponses,
    },
  },
  revealPermissionTarget: {
    method: "POST",
    path: toContractPath(ApiPath.permissionsReveal),
    body: RevealPermissionTargetBodySchema,
    responses: {
      200: ActionResponseSchema,
      ...errorResponses,
    },
  },
  resetPermission: {
    method: "POST",
    path: toContractPath(ApiPath.permissionsReset),
    body: ResetPermissionBodySchema,
    responses: {
      200: ActionResponseSchema,
      ...errorResponses,
    },
  },
  resetAllPermissions: {
    method: "POST",
    path: toContractPath(ApiPath.permissionsResetAll),
    body: ResetAllPermissionsBodySchema,
    responses: {
      200: ActionResponseSchema,
      ...errorResponses,
    },
  },
  clearOutdatedPermissions: {
    method: "POST",
    path: toContractPath(ApiPath.permissionsClearOutdated),
    body: ClearOutdatedPermissionsBodySchema,
    responses: {
      200: ClearOutdatedPermissionsResponseSchema,
      ...errorResponses,
    },
  },
} as const
