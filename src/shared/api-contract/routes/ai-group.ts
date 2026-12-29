import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  AiGroupConsensusCreateSchema,
  AiGroupConsensusItemSchema,
  AiGroupConsensusPathSchema,
  AiGroupConsensusSummarizeResultSchema,
  AiGroupMemeAnalyzeRequestSchema,
  AiGroupMemeAnalyzeResponseSchema,
  AiGroupMemeCreateSchema,
  AiGroupMemeListSchema,
  AiGroupMemePathSchema,
  AiGroupMemeSchema,
  AiGroupMemeUpdateSchema,
  AiGroupMessagePathSchema,
  AiGroupMessageReactionSchema,
  AiGroupMessageSchema,
  AiGroupOverviewSchema,
  AiGroupPersonaBrainRefreshResultSchema,
  AiGroupPersonaBrainSchema,
  AiGroupPersonaBrainUpdateSchema,
  AiGroupPersonaPathSchema,
  AiGroupPersonaStateSchema,
  AiGroupPersonaUpdateSchema,
  AiGroupSendMessageResultSchema,
  AiGroupSendMessageSchema,
  AiGroupSettingsSchema,
  AiGroupSettingsUpdateSchema,
  AiGroupTriggerRoundResultSchema,
  AiGroupTriggerRoundSchema,
} from "../schemas/ai-group"
import { ActionResponseSchema } from "../schemas/common"

const groupErrors = errorResponses(400, 401, 403, 404, 409, 500)

export const aiGroupRoutes = {
  getAiGroupOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiGroupOverview),
    summary: "获取 AI 群聊总览（设置、角色状态、消息、梗图与模型列表）",
    responses: {
      200: jsonContent(AiGroupOverviewSchema, "AI 群聊总览"),
      ...groupErrors,
    },
  }),
  sendAiGroupMessage: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupMessages),
    summary: "向 AI 群聊发送一条消息并异步触发群友反应",
    request: { body: jsonBody(AiGroupSendMessageSchema) },
    responses: {
      201: jsonContent(AiGroupSendMessageResultSchema, "已发送群消息"),
      ...groupErrors,
    },
  }),
  clearAiGroupMessages: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiGroupMessages),
    summary: "清空 AI 群聊消息记录",
    responses: {
      200: jsonContent(ActionResponseSchema, "已清空"),
      ...groupErrors,
    },
  }),
  deleteAiGroupMessage: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiGroupMessage),
    summary: "删除单条 AI 群聊消息",
    request: { params: AiGroupMessagePathSchema },
    responses: {
      204: noContent("已删除消息"),
      ...groupErrors,
    },
  }),
  setAiGroupMessageReaction: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiGroupMessageReaction),
    summary: "对单条 AI 群聊回复点赞（1）、点踩（-1）或取消评价（null）",
    request: {
      params: AiGroupMessagePathSchema,
      body: jsonBody(AiGroupMessageReactionSchema),
    },
    responses: {
      200: jsonContent(AiGroupMessageSchema, "已更新评价"),
      ...groupErrors,
    },
  }),
  triggerAiGroupRound: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupTrigger),
    summary: "手动触发一轮 AI 群友主动冒泡/互聊",
    request: { body: jsonBody(AiGroupTriggerRoundSchema) },
    responses: {
      202: jsonContent(AiGroupTriggerRoundResultSchema, "已触发一轮群聊"),
      ...groupErrors,
    },
  }),
  updateAiGroupSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiGroupSettings),
    summary: "更新 AI 群聊设置",
    request: { body: jsonBody(AiGroupSettingsUpdateSchema) },
    responses: {
      200: jsonContent(AiGroupSettingsSchema, "已更新设置"),
      ...groupErrors,
    },
  }),
  updateAiGroupPersona: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiGroupPersona),
    summary: "更新某个群友角色的启用状态、心情或知识状态",
    request: {
      params: AiGroupPersonaPathSchema,
      body: jsonBody(AiGroupPersonaUpdateSchema),
    },
    responses: {
      200: jsonContent(AiGroupPersonaStateSchema, "已更新角色状态"),
      ...groupErrors,
    },
  }),
  getAiGroupPersonaBrain: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiGroupPersonaBrain),
    summary: "读取某位 AI 群友独立的知识库与记忆 Markdown 文件",
    request: { params: AiGroupPersonaPathSchema },
    responses: {
      200: jsonContent(AiGroupPersonaBrainSchema, "角色知识库与记忆"),
      ...groupErrors,
    },
  }),
  updateAiGroupPersonaBrain: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiGroupPersonaBrain),
    summary: "保存某位 AI 群友独立的知识库与记忆 Markdown 文件",
    request: {
      params: AiGroupPersonaPathSchema,
      body: jsonBody(AiGroupPersonaBrainUpdateSchema),
    },
    responses: {
      200: jsonContent(AiGroupPersonaBrainSchema, "已保存角色知识库"),
      ...groupErrors,
    },
  }),
  refreshAiGroupPersonaBrain: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupPersonaBrainRefresh),
    summary: "让某位 AI 群友结合自身角色与群聊历史搜新东西并沉淀到独立知识库",
    request: { params: AiGroupPersonaPathSchema },
    responses: {
      200: jsonContent(AiGroupPersonaBrainRefreshResultSchema, "已沉淀"),
      ...groupErrors,
    },
  }),
  listAiGroupMemes: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiGroupMemes),
    summary: "获取群聊梗图库列表",
    responses: {
      200: jsonContent(AiGroupMemeListSchema, "梗图列表"),
      ...groupErrors,
    },
  }),
  analyzeAiGroupMeme: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupMemeAnalyze),
    summary: "用 AI 识别梗图内容并生成标题、适用场景描述与标签",
    request: { body: jsonBody(AiGroupMemeAnalyzeRequestSchema) },
    responses: {
      200: jsonContent(AiGroupMemeAnalyzeResponseSchema, "识别结果"),
      ...groupErrors,
    },
  }),
  createAiGroupMeme: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupMemes),
    summary: "上传一张新梗图到群聊梗图库",
    request: { body: jsonBody(AiGroupMemeCreateSchema) },
    responses: {
      201: jsonContent(AiGroupMemeSchema, "已新增梗图"),
      ...groupErrors,
    },
  }),
  updateAiGroupMeme: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiGroupMeme),
    summary: "更新梗图的标题、描述与标签",
    request: {
      params: AiGroupMemePathSchema,
      body: jsonBody(AiGroupMemeUpdateSchema),
    },
    responses: {
      200: jsonContent(AiGroupMemeSchema, "已更新梗图"),
      ...groupErrors,
    },
  }),
  deleteAiGroupMeme: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiGroupMeme),
    summary: "删除一张梗图",
    request: { params: AiGroupMemePathSchema },
    responses: {
      204: noContent("已删除梗图"),
      ...groupErrors,
    },
  }),
  addAiGroupConsensus: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupConsensus),
    summary: "新增一条群内隐性共识（底层常识）",
    request: { body: jsonBody(AiGroupConsensusCreateSchema) },
    responses: {
      201: jsonContent(AiGroupConsensusItemSchema, "已新增共识"),
      ...groupErrors,
    },
  }),
  deleteAiGroupConsensus: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiGroupConsensusItem),
    summary: "删除一条群内隐性共识",
    request: { params: AiGroupConsensusPathSchema },
    responses: {
      204: noContent("已删除共识"),
      ...groupErrors,
    },
  }),
  summarizeAiGroupConsensus: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiGroupConsensusSummarize),
    summary: "从当前群聊历史与点评中自动总结提炼群内隐性共识",
    responses: {
      200: jsonContent(AiGroupConsensusSummarizeResultSchema, "已提炼共识"),
      ...groupErrors,
    },
  }),
} as const
