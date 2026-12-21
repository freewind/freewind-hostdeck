import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
  publicErrorResponses,
} from "../openapi"
import {
  CreateScheduleJobBodySchema,
  RunSystemCrontabBodySchema,
  RunSystemCrontabResponseSchema,
  ScheduleIdParamsSchema,
  ScheduleJobListResponseSchema,
  ScheduleJobSchema,
  SchedulePreviewBodySchema,
  SchedulePreviewResponseSchema,
  ScheduleRunAcceptedSchema,
  ScheduleRunDetailSchema,
  ScheduleRunIdParamsSchema,
  ScheduleRunsQuerySchema,
  ScheduleRunsResponseSchema,
  SystemCrontabSchema,
  SystemSchedulesResponseSchema,
  UpdateScheduleJobBodySchema,
  UpdateSystemCrontabBodySchema,
} from "../schemas/schedules"

export const schedulesRoutes = {
  listSchedules: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.schedules),
    summary: "获取内置定时任务列表",
    responses: {
      200: jsonContent(ScheduleJobListResponseSchema, "内置定时任务列表"),
      ...commonErrorResponses,
    },
  }),
  createSchedule: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.schedules),
    summary: "新建内置定时任务",
    request: {
      body: jsonBody(CreateScheduleJobBodySchema),
    },
    responses: {
      201: jsonContent(ScheduleJobSchema, "已创建的定时任务"),
      ...publicErrorResponses,
    },
  }),
  previewSchedule: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.schedulePreview),
    summary: "预览定时表达式与未来执行时间",
    request: {
      body: jsonBody(SchedulePreviewBodySchema),
    },
    responses: {
      200: jsonContent(SchedulePreviewResponseSchema, "预览结果"),
      ...commonErrorResponses,
    },
  }),
  listRecentScheduleRuns: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.scheduleRecentRuns),
    summary: "获取全部定时任务最近运行记录",
    request: { query: ScheduleRunsQuerySchema },
    responses: {
      200: jsonContent(ScheduleRunsResponseSchema, "最近运行记录"),
      ...commonErrorResponses,
    },
  }),
  getScheduleRunDetail: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.scheduleRunDetail),
    summary: "获取单次运行详情与输出日志",
    request: { params: ScheduleRunIdParamsSchema },
    responses: {
      200: jsonContent(ScheduleRunDetailSchema, "运行详情"),
      ...commonErrorResponses,
    },
  }),
  listSystemSchedules: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.schedulesSystem),
    summary: "获取系统原生定时任务列表",
    responses: {
      200: jsonContent(SystemSchedulesResponseSchema, "系统定时任务列表"),
      ...commonErrorResponses,
    },
  }),
  updateSystemCrontab: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.schedulesSystemCrontab),
    summary: "保存用户 Crontab",
    request: {
      body: jsonBody(UpdateSystemCrontabBodySchema),
    },
    responses: {
      200: jsonContent(SystemCrontabSchema, "保存后的 Crontab"),
      ...publicErrorResponses,
    },
  }),
  runSystemCrontabCommand: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.schedulesSystemCrontabRun),
    summary: "立即执行一条 Crontab 命令",
    request: {
      body: jsonBody(RunSystemCrontabBodySchema),
    },
    responses: {
      200: jsonContent(RunSystemCrontabResponseSchema, "命令执行结果"),
      ...publicErrorResponses,
    },
  }),
  getSchedule: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.schedule),
    summary: "获取单个定时任务详情",
    request: { params: ScheduleIdParamsSchema },
    responses: {
      200: jsonContent(ScheduleJobSchema, "定时任务详情"),
      ...commonErrorResponses,
    },
  }),
  updateSchedule: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.schedule),
    summary: "更新内置定时任务",
    request: {
      params: ScheduleIdParamsSchema,
      body: jsonBody(UpdateScheduleJobBodySchema),
    },
    responses: {
      200: jsonContent(ScheduleJobSchema, "更新后的定时任务"),
      ...publicErrorResponses,
    },
  }),
  deleteSchedule: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.schedule),
    summary: "删除内置定时任务",
    request: { params: ScheduleIdParamsSchema },
    responses: {
      204: noContent("已删除"),
      ...commonErrorResponses,
    },
  }),
  runScheduleNow: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.scheduleRun),
    summary: "立即执行内置定时任务",
    request: { params: ScheduleIdParamsSchema },
    responses: {
      202: jsonContent(ScheduleRunAcceptedSchema, "已触发执行"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  listScheduleRuns: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.scheduleRuns),
    summary: "获取指定定时任务的运行历史",
    request: {
      params: ScheduleIdParamsSchema,
      query: ScheduleRunsQuerySchema,
    },
    responses: {
      200: jsonContent(ScheduleRunsResponseSchema, "任务运行历史"),
      ...commonErrorResponses,
    },
  }),
} as const
