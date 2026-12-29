import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  AndroidQqActionBodySchema,
  AndroidQqChatsResponseSchema,
  AndroidQqDeviceQuerySchema,
  AndroidQqGroupsQuerySchema,
  AndroidQqGroupsResponseSchema,
  AndroidQqMessagesQuerySchema,
  AndroidQqMessagesResponseSchema,
  AndroidQqOcrResponseSchema,
  AndroidQqOpenBodySchema,
  AndroidQqSendBodySchema,
  AndroidQqStatusResponseSchema,
} from "../schemas/android-qq"

export const androidQqRoutes = {
  getAndroidQqStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidQqStatus),
    summary: "获取手机 QQ（ADB + 无障碍 UI）连接与当前界面状态",
    request: { query: AndroidQqDeviceQuerySchema },
    responses: {
      200: jsonContent(AndroidQqStatusResponseSchema, "手机 QQ 状态"),
      ...commonErrorResponses,
    },
  }),
  listAndroidQqChats: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidQqChats),
    summary: "切到手机 QQ「消息」页并读取最近会话列表",
    request: { query: AndroidQqDeviceQuerySchema },
    responses: {
      200: jsonContent(AndroidQqChatsResponseSchema, "最近会话列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listAndroidQqGroups: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidQqGroups),
    summary: "切到手机 QQ「联系人 → 群聊」页并滚动读取群名列表",
    request: { query: AndroidQqGroupsQuerySchema },
    responses: {
      200: jsonContent(AndroidQqGroupsResponseSchema, "群聊名称列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  openAndroidQqChat: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidQqOpen),
    summary: "通过手机 QQ 搜索并打开指定好友/群聊（支持中文名或 QQ 号）",
    request: { body: jsonBody(AndroidQqOpenBodySchema) },
    responses: {
      200: jsonContent(AndroidQqMessagesResponseSchema, "已打开会话的消息"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  getAndroidQqMessages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidQqMessages),
    summary: "读取手机 QQ 当前打开会话的可见消息",
    request: { query: AndroidQqMessagesQuerySchema },
    responses: {
      200: jsonContent(AndroidQqMessagesResponseSchema, "可见消息列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  sendAndroidQqMessage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidQqSend),
    summary: "通过剪贴板粘贴在手机 QQ 发送消息（可选引用回复与 @成员）",
    request: { body: jsonBody(AndroidQqSendBodySchema) },
    responses: {
      200: jsonContent(AndroidQqMessagesResponseSchema, "发送后的会话消息"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  runAndroidQqAction: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.androidQqAction),
    summary: "执行手机 QQ 界面辅助动作（返回/主页/滑动/点击截图坐标）",
    request: { body: jsonBody(AndroidQqActionBodySchema) },
    responses: {
      200: jsonContent(AndroidQqStatusResponseSchema, "执行后的当前状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  inspectAndroidQqOcr: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.androidQqOcr),
    summary: "截取手机当前屏幕并调用本机统一 OCR 接口识别文字、标题与坐标",
    request: { query: AndroidQqDeviceQuerySchema },
    responses: {
      200: jsonContent(AndroidQqOcrResponseSchema, "屏幕 OCR 识别结果"),
      ...errorResponses(409, 500),
      ...commonErrorResponses,
    },
  }),
} as const
