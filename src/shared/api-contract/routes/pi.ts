import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  noContent,
  publicErrorResponses,
} from "../openapi"
import {
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  PiBenchmarkDeleteSchema,
  PiBenchmarkErrorSchema,
  PiBenchmarkListSchema,
  PiBenchmarkRequestSchema,
  PiBenchmarkResultSchema,
  PiModelsResponseSchema,
  PiProviderApiKeySchema,
  PiProviderDeleteBodySchema,
  PiProviderIdSchema,
  PiProviderMutationSchema,
  PiProviderWriteResultSchema,
  PiSettingsMutationSchema,
  PiSettingsResponseSchema,
} from "../schemas/pi"
import {
  PiLabClearSchema,
  PiLabListSchema,
  PiLabPathSchema,
  PiLabRequestSchema,
  PiLabResultSchema,
} from "../schemas/pi-lab"

export const piRoutes = {
  startPiLab: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piLabRuns),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(PiLabRequestSchema),
    },
    responses: {
      200: jsonContent(PiLabResultSchema, "实验室探测结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...publicErrorResponses,
    },
  }),
  listPiLab: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piLabRuns),
    responses: {
      200: jsonContent(PiLabListSchema, "实验室记录列表"),
      ...publicErrorResponses,
    },
  }),
  readPiLab: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piLabRun),
    request: { params: PiLabPathSchema },
    responses: {
      200: jsonContent(PiLabResultSchema, "实验室记录详情"),
      ...publicErrorResponses,
    },
  }),
  cancelPiLab: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piLabCancel),
    request: {
      params: PiLabPathSchema,
      body: jsonBody(PiLabPathSchema),
    },
    responses: {
      204: noContent("已取消实验"),
      ...publicErrorResponses,
    },
  }),
  clearPiLab: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.piLabSession),
    request: { body: jsonBody(PiLabClearSchema) },
    responses: {
      204: noContent("已清理实验室会话"),
      ...publicErrorResponses,
    },
  }),
  listPiModels: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piModels),
    responses: {
      200: jsonContent(PiModelsResponseSchema, "模型与供应商列表"),
      ...publicErrorResponses,
    },
  }),
  addPiProvider: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piModels),
    request: { body: jsonBody(PiProviderMutationSchema) },
    responses: {
      201: jsonContent(PiProviderWriteResultSchema, "已添加供应商"),
      ...publicErrorResponses,
    },
  }),
  updatePiProvider: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.piProvider),
    request: {
      params: PiProviderIdSchema,
      body: jsonBody(PiProviderMutationSchema),
    },
    responses: {
      200: jsonContent(PiProviderWriteResultSchema, "已更新供应商"),
      ...publicErrorResponses,
    },
  }),
  readPiProviderApiKey: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piProviderApiKey),
    request: { params: PiProviderIdSchema },
    responses: {
      200: jsonContent(PiProviderApiKeySchema, "供应商 API Key"),
      ...publicErrorResponses,
    },
  }),
  getPiSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piSettings),
    responses: {
      200: jsonContent(PiSettingsResponseSchema, "Pi 设置"),
      ...publicErrorResponses,
    },
  }),
  savePiSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.piSettings),
    request: { body: jsonBody(PiSettingsMutationSchema) },
    responses: {
      200: jsonContent(PiSettingsResponseSchema, "已保存 Pi 设置"),
      ...publicErrorResponses,
    },
  }),
  startPiBenchmark: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piBenchmarks),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(PiBenchmarkRequestSchema),
    },
    responses: {
      200: jsonContent(PiBenchmarkResultSchema, "测速结果"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      400: jsonContent(PiBenchmarkErrorSchema, "请求参数错误"),
      403: jsonContent(PiBenchmarkErrorSchema, "没有操作权限"),
      404: jsonContent(PiBenchmarkErrorSchema, "目标不存在"),
      409: jsonContent(PiBenchmarkErrorSchema, "状态冲突"),
      500: jsonContent(PiBenchmarkErrorSchema, "内部错误"),
    },
  }),
  listPiBenchmarks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piBenchmarks),
    responses: {
      200: jsonContent(PiBenchmarkListSchema, "测速历史"),
      ...publicErrorResponses,
    },
  }),
  deletePiBenchmarks: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.piBenchmarks),
    request: { body: jsonBody(PiBenchmarkDeleteSchema) },
    responses: {
      204: noContent("已删除测速记录"),
      ...publicErrorResponses,
    },
  }),
  deletePiProvider: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.piProvider),
    request: {
      params: PiProviderIdSchema,
      body: jsonBody(PiProviderDeleteBodySchema),
    },
    responses: {
      204: noContent("已删除供应商"),
      ...publicErrorResponses,
    },
  }),
} as const
