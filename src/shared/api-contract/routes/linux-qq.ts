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
  LinuxQqContactsResponseSchema,
  LinuxQqCreateBodySchema,
  LinuxQqHistoryQuerySchema,
  LinuxQqHistoryResponseSchema,
  LinuxQqHistorySyncBodySchema,
  LinuxQqHistorySyncResponseSchema,
  LinuxQqInputBodySchema,
  LinuxQqInstancePathParamsSchema,
  LinuxQqInstanceSchema,
  LinuxQqInstancesResponseSchema,
  LinuxQqLogsQuerySchema,
  LinuxQqLogsResponseSchema,
  LinuxQqMetaUpdateBodySchema,
  LinuxQqOcrResponseSchema,
  LinuxQqOpenChatBodySchema,
  LinuxQqOpenChatResponseSchema,
  LinuxQqSearchBodySchema,
  LinuxQqSearchResponseSchema,
  LinuxQqSendBodySchema,
  LinuxQqSendResponseSchema,
  LinuxQqSessionsResponseSchema,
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
  listLinuxQqSessions: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqSessions),
    summary:
      "通过 AT-SPI 读取官方 Linux QQ 左侧最近会话、当前登录昵称与当前打开对象",
    request: { params: LinuxQqInstancePathParamsSchema },
    responses: {
      200: jsonContent(LinuxQqSessionsResponseSchema, "会话列表与界面状态"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  listLinuxQqContacts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqContacts),
    summary:
      "通过 AT-SPI 切换到「联系人」读取好友与群聊列表（读取后自动恢复到「消息」页）",
    request: { params: LinuxQqInstancePathParamsSchema },
    responses: {
      200: jsonContent(LinuxQqContactsResponseSchema, "好友与群聊列表"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  searchLinuxQqContacts: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqSearch),
    summary: "通过 AT-SPI 搜索联系人或群候选列表（不切换当前会话）",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqSearchBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqSearchResponseSchema, "搜索候选列表"),
      ...errorResponses(400, 404, 409),
      ...commonErrorResponses,
    },
  }),
  openLinuxQqChat: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqOpenChat),
    summary: "通过 AT-SPI 切换或搜索打开指定联系人/群会话",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqOpenChatBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqOpenChatResponseSchema, "打开会话结果"),
      ...errorResponses(400, 404, 409),
      ...commonErrorResponses,
    },
  }),
  sendLinuxQqMessage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqSend),
    summary:
      "通过 AT-SPI 核对输入框目标名后粘贴文本/图片并点击发送按钮（防发错人）",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqSendBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqSendResponseSchema, "发送结果"),
      ...errorResponses(400, 404, 409),
      ...commonErrorResponses,
    },
  }),
  syncLinuxQqHistory: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.linuxQqHistorySync),
    summary:
      "通过 AT-SPI 滚动「聊天记录」弹窗抓取全量历史或增量新消息并归档到 SQLite",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      body: jsonBody(LinuxQqHistorySyncBodySchema),
    },
    responses: {
      200: jsonContent(LinuxQqHistorySyncResponseSchema, "同步统计结果"),
      ...errorResponses(400, 404, 409),
      ...commonErrorResponses,
    },
  }),
  listLinuxQqHistory: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.linuxQqHistory),
    summary: "查询 HostDeck 本地 SQLite 归档的 Linux QQ 历史消息",
    request: {
      params: LinuxQqInstancePathParamsSchema,
      query: LinuxQqHistoryQuerySchema,
    },
    responses: {
      200: jsonContent(LinuxQqHistoryResponseSchema, "归档历史消息"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
} as const
