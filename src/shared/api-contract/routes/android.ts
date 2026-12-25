import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  AndroidAvdActionBodySchema,
  AndroidAvdCreateBodySchema,
  AndroidAvdLogsQuerySchema,
  AndroidAvdsResponseSchema,
  AndroidLogsResponseSchema,
  AndroidOverviewSchema,
  AndroidRedroidActionBodySchema,
  AndroidRedroidLogsQuerySchema,
  AndroidRedroidResponseSchema,
  AndroidRedroidStartBodySchema,
  AndroidRedroidViewBodySchema,
  AndroidRedroidVmActionBodySchema,
} from "../schemas/android"
import { ActionResponseSchema } from "../schemas/common"

export const androidRoutes = {
  getAndroidOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidOverview),
    summary: "获取 Android 虚拟化总览",
    responses: {
      200: jsonContent(AndroidOverviewSchema, "Android 虚拟化总览"),
      ...commonErrorResponses,
    },
  }),
  listAndroidAvds: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidAvds),
    summary: "获取 Android AVD 列表与运行状态",
    responses: {
      200: jsonContent(AndroidAvdsResponseSchema, "AVD 列表"),
      ...commonErrorResponses,
    },
  }),
  createAndroidAvd: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidAvds),
    summary: "新建轻量 Android AVD",
    request: { body: jsonBody(AndroidAvdCreateBodySchema) },
    responses: {
      201: jsonContent(ActionResponseSchema, "AVD 已创建"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnAndroidAvd: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidAvdAction),
    summary: "启动或停止 Android AVD",
    request: { body: jsonBody(AndroidAvdActionBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作已执行"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getAndroidAvdLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidAvdLogs),
    summary: "读取 AVD 运行日志",
    request: { query: AndroidAvdLogsQuerySchema },
    responses: {
      200: jsonContent(AndroidLogsResponseSchema, "AVD 日志"),
      ...commonErrorResponses,
    },
  }),
  getAndroidRedroid: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidRedroid),
    summary: "获取 Lima + Redroid 状态与容器列表",
    responses: {
      200: jsonContent(AndroidRedroidResponseSchema, "Redroid 状态与容器"),
      ...commonErrorResponses,
    },
  }),
  actOnAndroidRedroidVm: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidRedroidVm),
    summary: "启动或停止 Lima redroid 虚拟机",
    request: { body: jsonBody(AndroidRedroidVmActionBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "VM 操作已完成"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  startAndroidRedroidContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidRedroidStart),
    summary: "创建或启动指定编号的 Redroid 容器",
    request: { body: jsonBody(AndroidRedroidStartBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "容器已启动"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  actOnAndroidRedroidContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidRedroidAction),
    summary: "停止或删除指定 Redroid 容器",
    request: { body: jsonBody(AndroidRedroidActionBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作已完成"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  viewAndroidRedroidContainer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidRedroidView),
    summary: "在宿主机启动 scrcpy 投屏指定 Redroid 容器",
    request: { body: jsonBody(AndroidRedroidViewBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "scrcpy 已启动"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getAndroidRedroidLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidRedroidLogs),
    summary: "读取指定 Redroid 容器日志",
    request: { query: AndroidRedroidLogsQuerySchema },
    responses: {
      200: jsonContent(AndroidLogsResponseSchema, "容器日志"),
      ...commonErrorResponses,
    },
  }),
} as const
