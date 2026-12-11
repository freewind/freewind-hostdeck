import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  DeleteScansQuerySchema,
  DiskGrowthSettingsSchema,
  EntriesQuerySchema,
  EntriesResponseSchema,
  EntryPathBodySchema,
  EntryPathQuerySchema,
  ScansResponseSchema,
  ScanTaskResultSchema,
  TreeQuerySchema,
  TreeResponseSchema,
} from "../schemas/disk-growth"
import { DiskSnapshotDeleteResultSchema } from "../schemas/tasks"

const conflictError = errorResponses(409)

export const diskGrowthRoutes = {
  listScans: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.diskGrowthScans),
    responses: {
      200: jsonContent(ScansResponseSchema, "磁盘扫描快照列表"),
      ...commonErrorResponses,
    },
  }),
  listEntries: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.diskGrowthEntries),
    request: { query: EntriesQuerySchema },
    responses: {
      200: jsonContent(EntriesResponseSchema, "目录条目列表"),
      ...commonErrorResponses,
    },
  }),
  subtree: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.diskGrowthTree),
    request: { query: TreeQuerySchema },
    responses: {
      200: jsonContent(TreeResponseSchema, "子树结构"),
      ...commonErrorResponses,
    },
  }),
  // 扫描是长任务：阈值内完成返回 201 与快照信息，否则返回 202 与任务标识。
  startScan: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.diskGrowthScan),
    request: { headers: TaskRequestIdHeadersSchema },
    responses: {
      201: jsonContent(ScanTaskResultSchema, "扫描完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  revealEntry: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.diskGrowthReveal),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(EntryPathBodySchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已在 Finder 中显示"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  deleteScans: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.diskGrowthScans),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: DeleteScansQuerySchema,
    },
    responses: {
      200: jsonContent(DiskSnapshotDeleteResultSchema, "已删除快照"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  getSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.diskGrowthSettings),
    responses: {
      200: jsonContent(DiskGrowthSettingsSchema, "获取磁盘增长设置"),
      ...commonErrorResponses,
    },
  }),
  updateSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.diskGrowthSettings),
    request: {
      body: jsonBody(DiskGrowthSettingsSchema),
    },
    responses: {
      200: jsonContent(DiskGrowthSettingsSchema, "更新磁盘增长设置"),
      ...commonErrorResponses,
    },
  }),
  trashEntry: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.diskGrowthEntry),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: EntryPathQuerySchema,
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "已移入废纸篓"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
} as const
