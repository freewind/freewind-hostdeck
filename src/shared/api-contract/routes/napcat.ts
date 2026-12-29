import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  NapcatAiReplyBodySchema,
  NapcatAiReplyResponseSchema,
  NapcatAutoLoginResponseSchema,
  NapcatContactsResponseSchema,
  NapcatInstanceQuerySchema,
  NapcatInstancesResponseSchema,
  NapcatMessagesQuerySchema,
  NapcatMessagesResponseSchema,
  NapcatSendMessageBodySchema,
  NapcatSendMessageResponseSchema,
  NapcatSettingsSchema,
  NapcatSettingsUpdateBodySchema,
  NapcatStatusResponseSchema,
} from "../schemas/napcat"

export const napcatRoutes = {
  listNapcatInstances: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatInstances),
    summary: "获取可用的 NapCat 实例列表",
    responses: {
      200: jsonContent(NapcatInstancesResponseSchema, "NapCat 实例列表"),
      ...commonErrorResponses,
    },
  }),
  getNapcatStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatStatus),
    summary: "获取 NapCat OneBot11 连接与在线状态",
    request: { query: NapcatInstanceQuerySchema },
    responses: {
      200: jsonContent(NapcatStatusResponseSchema, "NapCat 状态"),
      ...commonErrorResponses,
    },
  }),
  enableNapcatAutoLogin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatAutoLogin),
    summary: "将当前在线 QQ 号写入 NapCat webui.json 自动登录配置",
    request: { query: NapcatInstanceQuerySchema },
    responses: {
      200: jsonContent(NapcatAutoLoginResponseSchema, "已启用重启自动登录"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getNapcatSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatSettings),
    summary: "获取 NapCat OneBot11 HTTP 连接配置",
    request: { query: NapcatInstanceQuerySchema },
    responses: {
      200: jsonContent(NapcatSettingsSchema, "NapCat 配置"),
      ...commonErrorResponses,
    },
  }),
  updateNapcatSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatSettings),
    summary: "更新 NapCat OneBot11 HTTP 连接配置",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatSettingsUpdateBodySchema),
    },
    responses: {
      200: jsonContent(NapcatSettingsSchema, "已保存配置"),
      ...commonErrorResponses,
    },
  }),
  listNapcatContacts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatContacts),
    summary: "获取 QQ 好友与群聊列表",
    request: { query: NapcatInstanceQuerySchema },
    responses: {
      200: jsonContent(NapcatContactsResponseSchema, "好友与群聊列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listNapcatMessages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatMessages),
    summary: "获取指定好友或群聊最近消息",
    request: { query: NapcatMessagesQuerySchema },
    responses: {
      200: jsonContent(NapcatMessagesResponseSchema, "最近消息"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  sendNapcatMessage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatMessages),
    summary: "通过 NapCat 发送私聊或群聊消息（可供页面或 AI 调用）",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatSendMessageBodySchema),
    },
    responses: {
      200: jsonContent(NapcatSendMessageResponseSchema, "消息已发送"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  generateNapcatAiReply: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatAiReply),
    summary: "结合聊天上下文与可选参考材料，生成 3 个 QQ 候选回复",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatAiReplyBodySchema),
    },
    responses: {
      200: jsonContent(NapcatAiReplyResponseSchema, "AI 候选回复列表"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
} as const
