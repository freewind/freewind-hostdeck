import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  GroupStageCompileBodySchema,
  GroupStageLineCreateBodySchema,
  GroupStageLinePathSchema,
  GroupStageLinesReorderBodySchema,
  GroupStageLineUpdateBodySchema,
  GroupStageRunStartBodySchema,
  GroupStageSceneCreateBodySchema,
  GroupStageSceneDetailSchema,
  GroupStageScenePathSchema,
  GroupStageScenesResponseSchema,
  GroupStageSceneUpdateBodySchema,
} from "../schemas/group-stage"

export const groupStageRoutes = {
  listGroupStageScenes: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.groupStageScenes),
    summary: "获取所有群聊编排场景列表",
    responses: {
      200: jsonContent(GroupStageScenesResponseSchema, "场景列表"),
      ...commonErrorResponses,
    },
  }),
  createGroupStageScene: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageScenes),
    summary: "创建群聊编排场景",
    request: { body: jsonBody(GroupStageSceneCreateBodySchema) },
    responses: {
      201: jsonContent(GroupStageSceneDetailSchema, "已创建的场景详情"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  getGroupStageScene: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.groupStageScene),
    summary: "获取群聊编排场景详情（含台词与运行状态）",
    request: { params: GroupStageScenePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  updateGroupStageScene: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.groupStageScene),
    summary: "更新群聊编排场景配置与参演端",
    request: {
      params: GroupStageScenePathSchema,
      body: jsonBody(GroupStageSceneUpdateBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "更新后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  deleteGroupStageScene: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.groupStageScene),
    summary: "删除群聊编排场景",
    request: { params: GroupStageScenePathSchema },
    responses: {
      204: { description: "已删除" },
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  compileGroupStageScript: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageCompile),
    summary: "结合参考素材与参演角色用 AI 生成/续写群聊剧本",
    request: {
      params: GroupStageScenePathSchema,
      body: jsonBody(GroupStageCompileBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "生成剧本后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  addGroupStageLine: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageLines),
    summary: "向剧本末尾添加一条台词",
    request: {
      params: GroupStageScenePathSchema,
      body: jsonBody(GroupStageLineCreateBodySchema),
    },
    responses: {
      201: jsonContent(GroupStageSceneDetailSchema, "更新后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  reorderGroupStageLines: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.groupStageLines),
    summary: "按给定顺序重排剧后台词",
    request: {
      params: GroupStageScenePathSchema,
      body: jsonBody(GroupStageLinesReorderBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "更新后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  updateGroupStageLine: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.groupStageLine),
    summary: "修改单条台词（内容/发言人/延迟/触发条件/状态）",
    request: {
      params: GroupStageLinePathSchema,
      body: jsonBody(GroupStageLineUpdateBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "更新后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  deleteGroupStageLine: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.groupStageLine),
    summary: "删除单条台词",
    request: { params: GroupStageLinePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "更新后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  runGroupStageSingleLine: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageLineRun),
    summary: "立即执行单条台词（支持预演模式）",
    request: {
      params: GroupStageLinePathSchema,
      body: jsonBody(GroupStageRunStartBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "执行后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  startGroupStageRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageRunStart),
    summary: "启动后台自动演练（支持预演模式）",
    request: {
      params: GroupStageScenePathSchema,
      body: jsonBody(GroupStageRunStartBodySchema),
    },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "启动后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  pauseGroupStageRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageRunPause),
    summary: "暂停后台演练",
    request: { params: GroupStageScenePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "暂停后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  resumeGroupStageRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageRunResume),
    summary: "继续后台演练（也可放行手动触发台词）",
    request: { params: GroupStageScenePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "继续后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  stopGroupStageRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageRunStop),
    summary: "停止后台演练",
    request: { params: GroupStageScenePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "停止后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  resetGroupStageRun: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.groupStageRunReset),
    summary: "重置剧本全部台词为待发状态",
    request: { params: GroupStageScenePathSchema },
    responses: {
      200: jsonContent(GroupStageSceneDetailSchema, "重置后的场景详情"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
} as const
