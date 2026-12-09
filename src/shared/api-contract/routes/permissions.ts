import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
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

export const permissionsRoutes = {
  getPermissionMatrix: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.permissionsMatrix),
    responses: {
      200: jsonContent(PermissionMatrixResponseSchema, "权限矩阵"),
      ...commonErrorResponses,
    },
  }),
  openPermissionPanel: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.permissionsOpenPanel),
    request: { body: jsonBody(OpenPermissionPanelBodySchema) },
    responses: {
      200: jsonContent(OpenPermissionPanelResponseSchema, "已打开设置面板"),
      ...commonErrorResponses,
    },
  }),
  revealPermissionTarget: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.permissionsReveal),
    request: { body: jsonBody(RevealPermissionTargetBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已在 Finder 中显示"),
      ...commonErrorResponses,
    },
  }),
  resetPermission: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.permissionsReset),
    request: { body: jsonBody(ResetPermissionBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已重置单项权限"),
      ...commonErrorResponses,
    },
  }),
  resetAllPermissions: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.permissionsResetAll),
    request: { body: jsonBody(ResetAllPermissionsBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已重置全部权限"),
      ...commonErrorResponses,
    },
  }),
  clearOutdatedPermissions: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.permissionsClearOutdated),
    request: { body: jsonBody(ClearOutdatedPermissionsBodySchema) },
    responses: {
      200: jsonContent(
        ClearOutdatedPermissionsResponseSchema,
        "清理过期权限结果"
      ),
      ...commonErrorResponses,
    },
  }),
} as const
