import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  TaskIdPathParamsSchema,
  TaskListQuerySchema,
  TaskListResponseSchema,
  TaskRecordSchema,
} from "../schemas/tasks"

const taskErrors = errorResponses(400, 401, 500)

/** 任务查询只读，不产生业务写入副作用。 */
export const tasksRoutes = {
  listTasks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.tasks),
    summary: "获取任务列表",
    request: { query: TaskListQuerySchema },
    responses: {
      200: jsonContent(TaskListResponseSchema, "任务列表"),
      ...taskErrors,
    },
  }),
  getTask: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.task),
    summary: "获取任务详情",
    request: { params: TaskIdPathParamsSchema },
    responses: {
      200: jsonContent(TaskRecordSchema, "任务详情"),
      ...taskErrors,
      ...errorResponses(404),
    },
  }),
  cancelTask: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.taskCancel),
    summary: "取消任务",
    request: { params: TaskIdPathParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已请求停止任务"),
      ...taskErrors,
      ...errorResponses(404, 409),
    },
  }),
} as const
