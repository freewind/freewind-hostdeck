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
  NapcatAiReplyBodySchema,
  NapcatAiReplyResponseSchema,
  NapcatAutoLoginResponseSchema,
  NapcatContactsResponseSchema,
  NapcatGroupInfoResponseSchema,
  NapcatGroupKickBodySchema,
  NapcatGroupLeaveBodySchema,
  NapcatGroupMemberPathParamsSchema,
  NapcatGroupMembersResponseSchema,
  NapcatGroupPathParamsSchema,
  NapcatInstanceQuerySchema,
  NapcatInstancesResponseSchema,
  NapcatMessagesQuerySchema,
  NapcatMessagesResponseSchema,
  NapcatProfileQuerySchema,
  NapcatProfileResponseSchema,
  NapcatRecallMessageBodySchema,
  NapcatSendGroupNoticeBodySchema,
  NapcatSendMessageBodySchema,
  NapcatSendMessageResponseSchema,
  NapcatSetFriendRemarkBodySchema,
  NapcatSetGroupAdminBodySchema,
  NapcatSetGroupBanBodySchema,
  NapcatSetGroupCardBodySchema,
  NapcatSetGroupNameBodySchema,
  NapcatSetGroupWholeBanBodySchema,
  NapcatSetOnlineStatusBodySchema,
  NapcatSettingsSchema,
  NapcatSettingsUpdateBodySchema,
  NapcatStatusResponseSchema,
  NapcatUpdateAvatarBodySchema,
  NapcatUpdateProfileBodySchema,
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
      ...errorResponses(409),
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
      ...errorResponses(409),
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
      ...errorResponses(409),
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
    summary: "通过 NapCat 发送私聊或群聊消息（支持引用回复、@成员、图片）",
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
  recallNapcatMessage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatMessagesRecall),
    summary: "撤回指定消息",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatRecallMessageBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "消息已撤回"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getNapcatProfile: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatProfile),
    summary: "查询当前机器人或指定 QQ 号的个人资料",
    request: { query: NapcatProfileQuerySchema },
    responses: {
      200: jsonContent(NapcatProfileResponseSchema, "个人资料"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  updateNapcatProfile: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatProfile),
    summary: "修改当前机器人昵称、个性签名与性别",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatUpdateProfileBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新资料"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  updateNapcatAvatar: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatProfileAvatar),
    summary: "修改当前机器人 QQ 头像",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatUpdateAvatarBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新头像"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatOnlineStatus: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatOnlineStatus),
    summary: "切换当前机器人 QQ 在线状态",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatSetOnlineStatusBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已切换在线状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatFriendRemark: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatFriendRemark),
    summary: "修改指定好友备注",
    request: {
      query: NapcatInstanceQuerySchema,
      body: jsonBody(NapcatSetFriendRemarkBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新好友备注"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getNapcatGroupInfo: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatGroupInfo),
    summary: "获取群聊详情与群公告列表",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
    },
    responses: {
      200: jsonContent(NapcatGroupInfoResponseSchema, "群聊详情与公告"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatGroupName: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatGroupName),
    summary: "修改群聊名称",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
      body: jsonBody(NapcatSetGroupNameBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已修改群名"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatGroupWholeBan: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatGroupWholeBan),
    summary: "开启或关闭全员禁言",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
      body: jsonBody(NapcatSetGroupWholeBanBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新全员禁言状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  sendNapcatGroupNotice: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatGroupNotices),
    summary: "发布群公告",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
      body: jsonBody(NapcatSendGroupNoticeBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已发布群公告"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  leaveNapcatGroup: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatGroupLeave),
    summary: "退出或解散指定群聊",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
      body: jsonBody(NapcatGroupLeaveBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已退出群聊"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listNapcatGroupMembers: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.napcatGroupMembers),
    summary: "获取群成员列表",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupPathParamsSchema,
    },
    responses: {
      200: jsonContent(NapcatGroupMembersResponseSchema, "群成员列表"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatGroupCard: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatGroupMemberCard),
    summary: "修改群成员名片",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupMemberPathParamsSchema,
      body: jsonBody(NapcatSetGroupCardBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已修改群名片"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatGroupBan: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatGroupMemberBan),
    summary: "禁言或解除禁言指定群成员",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupMemberPathParamsSchema,
      body: jsonBody(NapcatSetGroupBanBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新禁言状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  setNapcatGroupAdmin: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.napcatGroupMemberAdmin),
    summary: "设置或取消群管理员",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupMemberPathParamsSchema,
      body: jsonBody(NapcatSetGroupAdminBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已更新管理员状态"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  kickNapcatGroupMember: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.napcatGroupMemberKick),
    summary: "将指定成员踢出群聊",
    request: {
      query: NapcatInstanceQuerySchema,
      params: NapcatGroupMemberPathParamsSchema,
      body: jsonBody(NapcatGroupKickBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已踢出群成员"),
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
