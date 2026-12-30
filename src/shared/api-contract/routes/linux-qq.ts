import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  LinuxQqActionBodySchema,
  LinuxQqAiSuggestBodySchema,
  LinuxQqAiSuggestResponseSchema,
  LinuxQqClipboardBodySchema,
  LinuxQqCreateBodySchema,
  LinuxQqInputBodySchema,
  LinuxQqInstancePathParamsSchema,
  LinuxQqInstanceSchema,
  LinuxQqInstancesResponseSchema,
  LinuxQqLogsQuerySchema,
  LinuxQqLogsResponseSchema,
  LinuxQqMetaUpdateBodySchema,
  LinuxQqOcrResponseSchema,
} from "../schemas/linux-qq"

export const linuxQqRoutes = {
  listLinuxQqInstances: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqInstances),
    summary: "获取纯官方 Linux QQ 容器实例列表与镜像状态",
    responses: {
      200: jsonContent(LinuxQqInstancesResponseSchema, "Linux QQ 实例列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  createLinuxQqInstance: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqInstances),
    summary: "创建纯官方 Linux QQ 容器（无注入，默认停在登录页）",
    request: { body: jsonBody(LinuxQqCreateBodySchema) },
    responses: {
      201: jsonContent(LinuxQqInstanceSchema, "已创建 Linux QQ 实例"),
      ...errorResponses(400, 409),
      ...commonErrorResponses,
    },
  }),
  runLinuxQqAction: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqAction),
    summary: "启停、重启或删除 Linux QQ 容器实例",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqActionBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  updateLinuxQqMeta: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.linuxQqMeta),
    summary: "更新 Linux QQ 实例的显示名、备注与关联 AI 角色",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqMetaUpdateBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqInstanceSchema, "更新后的实例"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  getLinuxQqLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqLogs),
    summary: "读取 Linux QQ 容器最近日志",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      query: LinuxQqLogsQuerySchema,
    },
    responses: {
      200: jsonContent(LinuxQqLogsResponseSchema, "容器日志"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  inspectLinuxQqOcr: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqOcr),
    summary: "截取 Linux QQ 屏幕并执行本地 OCR 识别界面状态与文字坐标",
    request: { params: LinuxQqInstancePathParamsSchema },
    responses: {
      200: jsonContent(LinuxQqOcrResponseSchema, "OCR 识别结果"),
      ...errorResponses(404, 409, 500),
      ...commonErrorResponses,
    },
  }),
  sendLinuxQqClipboard: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqClipboard),
    summary: "向 Linux QQ 容器剪贴板写入中文文本或图片，可选粘贴或回车发送",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqClipboardBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "发送结果"),
      ...errorResponses(400, 404, 409),
      ...commonErrorResponses,
    },
  }),
  runLinuxQqInput: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqInput),
    summary: "在 Linux QQ 容器 X11 屏幕执行点击、滚动或快捷键",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqInputBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "输入结果"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  suggestLinuxQqAiReply: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqAiSuggest),
    summary:
      "根据 OCR 上下文或提示词生成 AI 候选回复（人工确认粘贴，不自动发）",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqAiSuggestBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqAiSuggestResponseSchema, "候选回复列表"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
} as const
