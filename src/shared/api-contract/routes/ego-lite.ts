import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  EgoLiteCloseSpaceBodySchema,
  EgoLiteCreateProfileBodySchema,
  EgoLiteCreateProfileResponseSchema,
  EgoLiteImportProfileBodySchema,
  EgoLiteImportProfileResponseSchema,
  EgoLiteImportSourcesResponseSchema,
  EgoLiteOpenSpaceBodySchema,
  EgoLiteOpenSpaceResponseSchema,
  EgoLiteProfileIdParamsSchema,
  EgoLiteStatusSchema,
} from "../schemas/ego-lite"

const errors = errorResponses(400, 403, 404, 409, 500)

export const egoLiteRoutes = {
  getStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.egoLiteStatus),
    summary: "获取 Ego Lite 环境状态、版本、Profile 与 TaskSpace 列表",
    responses: {
      200: jsonContent(EgoLiteStatusSchema, "Ego Lite 状态"),
      ...errors,
    },
  }),
  createProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.egoLiteProfiles),
    summary: "调用原生 ego.createProfile() 新建隔离的 Ego Lite Profile",
    request: { body: jsonBody(EgoLiteCreateProfileBodySchema) },
    responses: {
      201: jsonContent(EgoLiteCreateProfileResponseSchema, "已新建 Profile"),
      ...errors,
    },
  }),
  deleteProfile: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.egoLiteProfile),
    summary:
      "调用原生 ego.deleteProfile() 删除由 ego.createProfile() 创建的 Profile",
    request: { params: EgoLiteProfileIdParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...errors,
    },
  }),
  listImportSources: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.egoLiteImportSources),
    summary: "检测本机可增量导入到 Ego Lite 的浏览器与 Profile",
    responses: {
      200: jsonContent(EgoLiteImportSourcesResponseSchema, "可导入来源"),
      ...errors,
    },
  }),
  importProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.egoLiteImportProfile),
    summary: "从本机其他浏览器增量导入指定 Profile（不重启、不覆盖现有数据）",
    request: { body: jsonBody(EgoLiteImportProfileBodySchema) },
    responses: {
      201: jsonContent(EgoLiteImportProfileResponseSchema, "导入结果"),
      ...errors,
    },
  }),
  openSpace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.egoLiteSpacesOpen),
    summary: "在指定 Profile 下创建或复用 TaskSpace，可选打开初始 URL",
    request: { body: jsonBody(EgoLiteOpenSpaceBodySchema) },
    responses: {
      200: jsonContent(EgoLiteOpenSpaceResponseSchema, "已打开任务空间"),
      ...errors,
    },
  }),
  closeSpace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.egoLiteSpacesClose),
    summary: "关闭 Agent 拥有的 TaskSpace（释放其中由 Agent 打开的标签页）",
    request: { body: jsonBody(EgoLiteCloseSpaceBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "关闭结果"),
      ...errors,
    },
  }),
} as const
