import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  fullErrorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  DatabaseDeleteBodySchema,
  DatabaseDeleteResultSchema,
  DatabaseInsertBodySchema,
  DatabaseRecordQuerySchema,
  DatabaseRecordResponseSchema,
  DatabaseRecordsQuerySchema,
  DatabaseRecordsResponseSchema,
  DatabaseScopeQuerySchema,
  DatabaseTablePathParamsSchema,
  DatabaseTableSchema,
  DatabaseTablesResponseSchema,
  DatabaseUpdateBodySchema,
} from "../schemas/database"

export const databaseRoutes = {
  listDatabaseTables: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseTables),
    summary: "获取表与视图列表",
    request: { query: DatabaseScopeQuerySchema },
    responses: {
      200: jsonContent(DatabaseTablesResponseSchema, "表与视图列表"),
      ...fullErrorResponses,
    },
  }),
  getDatabaseTable: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseTable),
    summary: "获取表结构详情",
    request: {
      params: DatabaseTablePathParamsSchema,
      query: DatabaseScopeQuerySchema,
    },
    responses: {
      200: jsonContent(DatabaseTableSchema, "表结构详情"),
      ...fullErrorResponses,
    },
  }),
  listDatabaseRecords: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseRecords),
    summary: "获取分页记录列表",
    request: {
      params: DatabaseTablePathParamsSchema,
      query: DatabaseRecordsQuerySchema,
    },
    responses: {
      200: jsonContent(DatabaseRecordsResponseSchema, "分页记录列表"),
      ...fullErrorResponses,
    },
  }),
  getDatabaseRecord: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.databaseRecord),
    summary: "获取单条记录详情",
    request: {
      params: DatabaseTablePathParamsSchema,
      query: DatabaseRecordQuerySchema,
    },
    responses: {
      200: jsonContent(DatabaseRecordResponseSchema, "单条记录详情"),
      ...fullErrorResponses,
    },
  }),
  createDatabaseRecord: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.databaseRecords),
    summary: "创建记录",
    request: {
      params: DatabaseTablePathParamsSchema,
      body: jsonBody(DatabaseInsertBodySchema),
    },
    responses: {
      201: jsonContent(DatabaseRecordResponseSchema, "已创建记录"),
      ...fullErrorResponses,
    },
  }),
  updateDatabaseRecord: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.databaseRecords),
    summary: "更新记录",
    request: {
      params: DatabaseTablePathParamsSchema,
      body: jsonBody(DatabaseUpdateBodySchema),
    },
    responses: {
      200: jsonContent(DatabaseRecordResponseSchema, "已更新记录"),
      ...fullErrorResponses,
    },
  }),
  deleteDatabaseRecords: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.databaseRecordDelete),
    summary: "批量删除记录",
    request: {
      params: DatabaseTablePathParamsSchema,
      body: jsonBody(DatabaseDeleteBodySchema),
    },
    responses: {
      200: jsonContent(DatabaseDeleteResultSchema, "批量删除结果"),
      ...fullErrorResponses,
    },
  }),
} as const
