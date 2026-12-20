import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, jsonBody, jsonContent } from "../openapi"
import {
  ApiErrorSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  DatabaseBackupCreatedSchema,
  DatabaseBackupDeleteBodySchema,
  DatabaseBackupDeleteResultSchema,
  DatabaseBackupErrorSchema,
  DatabaseBackupIdPathParamsSchema,
  DatabaseBackupSchema,
  DatabaseBackupsQuerySchema,
  DatabaseBackupsResponseSchema,
  DatabaseRestorePlanBodySchema,
  DatabaseRestorePlanSchema,
  DatabaseRestoreStateSchema,
} from "../schemas/database-backups"

const backupErrors = {
  400: jsonContent(DatabaseBackupErrorSchema, "备份参数错误"),
  401: jsonContent(ApiErrorSchema, "未认证"),
  403: jsonContent(DatabaseBackupErrorSchema, "没有权限"),
  404: jsonContent(DatabaseBackupErrorSchema, "备份不存在"),
  409: jsonContent(DatabaseBackupErrorSchema, "状态冲突"),
  429: jsonContent(DatabaseBackupErrorSchema, "请求过于频繁"),
  500: jsonContent(ApiErrorSchema, "内部错误"),
}

export const databaseBackupRoutes = {
  listDatabaseBackups: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseBackups),
    summary: "获取数据库备份列表",
    request: { query: DatabaseBackupsQuerySchema },
    responses: {
      200: jsonContent(DatabaseBackupsResponseSchema, "备份列表"),
      ...backupErrors,
    },
  }),
  getDatabaseBackup: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseBackup),
    summary: "获取备份详情",
    request: { params: DatabaseBackupIdPathParamsSchema },
    responses: {
      200: jsonContent(DatabaseBackupSchema, "备份详情"),
      ...backupErrors,
    },
  }),
  createDatabaseBackup: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.databaseBackups),
    summary: "创建数据库备份",
    request: { headers: TaskRequestIdHeadersSchema },
    responses: {
      201: jsonContent(DatabaseBackupCreatedSchema, "备份已创建"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...backupErrors,
      400: jsonContent(ApiErrorSchema, "请求参数错误"),
      403: jsonContent(ApiErrorSchema, "没有权限"),
      404: jsonContent(ApiErrorSchema, "目标不存在"),
      409: jsonContent(ApiErrorSchema, "任务状态冲突"),
    },
  }),
  deleteDatabaseBackups: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.databaseBackupsDelete),
    summary: "删除数据库备份",
    request: { body: jsonBody(DatabaseBackupDeleteBodySchema) },
    responses: {
      200: jsonContent(DatabaseBackupDeleteResultSchema, "备份删除结果"),
      ...backupErrors,
    },
  }),
  planDatabaseRestore: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.databaseBackupRestore),
    summary: "提交数据库恢复计划",
    request: { body: jsonBody(DatabaseRestorePlanBodySchema) },
    responses: {
      201: jsonContent(DatabaseRestorePlanSchema, "已提交恢复计划"),
      ...backupErrors,
    },
  }),
  getDatabaseRestoreState: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseBackupRestore),
    summary: "获取数据库恢复状态",
    responses: {
      200: jsonContent(DatabaseRestoreStateSchema, "恢复状态"),
      ...backupErrors,
    },
  }),
  cancelDatabaseRestore: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.databaseBackupRestore),
    summary: "取消数据库恢复计划",
    responses: {
      200: jsonContent(DatabaseRestorePlanSchema, "已取消恢复计划"),
      ...backupErrors,
    },
  }),
} as const
