import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  ChatExportQqGroupParamsSchema,
  ChatExportQqGroupsQuerySchema,
  ChatExportQqGroupsResponseSchema,
  ChatExportQqJobIdParamsSchema,
  ChatExportQqJobSchema,
  ChatExportQqJobsResponseSchema,
  ChatExportQqMessagesQuerySchema,
  ChatExportQqMessagesResponseSchema,
  ChatExportQqScrollBodySchema,
  ChatExportQqStatusSchema,
  ChatExportQqSyncBodySchema,
  ChatExportQqSyncResponseSchema,
} from "../schemas/chat-export"
import { ActionResponseSchema } from "../schemas/common"

const errors = errorResponses(400, 403, 404, 409, 500)

export const chatExportRoutes = {
  getQqStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.chatExportQqStatus),
    summary: "获取 QQ 导出所需的 Android 设备状态、同步摘要与活动任务",
    responses: {
      200: jsonContent(ChatExportQqStatusSchema, "QQ 导出状态"),
      ...errors,
    },
  }),
  syncQq: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.chatExportQqSync),
    summary: "从已 root Android 设备拉取并解密 QQ NT 数据库",
    request: { body: jsonBody(ChatExportQqSyncBodySchema) },
    responses: {
      200: jsonContent(ChatExportQqSyncResponseSchema, "同步结果"),
      ...errors,
    },
  }),
  listQqGroups: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.chatExportQqGroups),
    summary: "列出已解密 QQ 群聊及消息统计",
    request: { query: ChatExportQqGroupsQuerySchema },
    responses: {
      200: jsonContent(ChatExportQqGroupsResponseSchema, "群聊列表"),
      ...errors,
    },
  }),
  listQqMessages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.chatExportQqMessages),
    summary: "读取指定 QQ 群聊已解密的消息记录",
    request: {
      params: ChatExportQqGroupParamsSchema,
      query: ChatExportQqMessagesQuerySchema,
    },
    responses: {
      200: jsonContent(ChatExportQqMessagesResponseSchema, "群聊消息"),
      ...errors,
    },
  }),
  startQqScroll: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.chatExportQqScroll),
    summary: "启动后台任务在设备上打开指定群聊并向上滚动抓取历史消息",
    request: {
      params: ChatExportQqGroupParamsSchema,
      body: jsonBody(ChatExportQqScrollBodySchema),
    },
    responses: {
      202: jsonContent(ChatExportQqJobSchema, "已受理的滚动抓取任务"),
      ...errors,
    },
  }),
  resetQqCursor: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.chatExportQqCursor),
    summary: "重置指定 QQ 群的增量导出游标",
    request: {
      params: ChatExportQqGroupParamsSchema,
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已重置导出游标"),
      ...errors,
    },
  }),
  listQqJobs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.chatExportQqJobs),
    summary: "查询 QQ 滚动抓取任务列表与实时进度日志",
    responses: {
      200: jsonContent(ChatExportQqJobsResponseSchema, "任务列表"),
      ...errors,
    },
  }),
  cancelQqJob: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.chatExportQqJobCancel),
    summary: "停止正在运行的 QQ 滚动抓取任务",
    request: { params: ChatExportQqJobIdParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "取消指令已发送"),
      ...errors,
    },
  }),
} as const
