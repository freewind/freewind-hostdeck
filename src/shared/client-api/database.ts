import type {
  DatabaseDeleteBody,
  DatabaseDeleteResult,
  DatabaseFilter,
  DatabaseInsertBody,
  DatabaseRecordLocatorKey,
  DatabaseRecordResponse,
  DatabaseRecordsResponse,
  DatabaseScope,
  DatabaseSort,
  DatabaseTable,
  DatabaseTablesResponse,
  DatabaseUpdateBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const databaseApi = createDomainClient<"database">()

/**
 * database 域的具名调用：只经 Hono RPC 客户端走契约，不直接拼路径，
 * 也不在这里另写请求链或错误处理。
 */

/** 筛选、排序与分页的入参；数组会序列化为 JSON 查询参数。 */
export type DatabaseRecordsQueryInput = {
  database: DatabaseScope
  page: number
  pageSize: number
  filters: DatabaseFilter[]
  sorts: DatabaseSort[]
}

// ---- 只读查询：支持取消（AbortSignal 透传到 fetch） ----

export const fetchDatabaseTables = async (
  database: DatabaseScope,
  options?: { signal?: AbortSignal }
): Promise<DatabaseTablesResponse> =>
  unwrapResponse<DatabaseTablesResponse>(
    await databaseApi.api.database.tables.$get(
      { query: { database } },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchDatabaseTable = async (
  table: string,
  database: DatabaseScope,
  options?: { signal?: AbortSignal }
): Promise<DatabaseTable> =>
  unwrapResponse<DatabaseTable>(
    await databaseApi.api.database.tables[":table"].$get(
      {
        param: { table },
        query: { database },
      },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchDatabaseRecords = async (
  table: string,
  query: DatabaseRecordsQueryInput,
  options?: { signal?: AbortSignal }
): Promise<DatabaseRecordsResponse> =>
  unwrapResponse<DatabaseRecordsResponse>(
    await databaseApi.api.database.tables[":table"].records.$get(
      {
        param: { table },
        query,
      },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

/** 单条记录：复合主键整体放进 query，由 buildSearchParams 序列化为 JSON 字符串。 */
export const fetchDatabaseRecord = async (
  table: string,
  key: DatabaseRecordLocatorKey,
  database: DatabaseScope,
  options?: { signal?: AbortSignal }
): Promise<DatabaseRecordResponse> =>
  unwrapResponse<DatabaseRecordResponse>(
    await databaseApi.api.database.tables[":table"].record.$get(
      {
        param: { table },
        query: { key, database },
      },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

// ---- 写操作：不走 202 受理、不自动重试 ----
//
// 成功即 200/201 的完成结果。结果无法确认时（网络中断、响应丢失，或服务端
// executionStatus=unknown）传输层抛出的 ApiRequestError.resultUnknown 为 true，
// 调用方必须重新读取目标核实，不能当成失败，也不能自动重发。

export const createDatabaseRecord = async (
  table: string,
  body: Omit<DatabaseInsertBody, "database">,
  database: DatabaseScope
): Promise<DatabaseRecordResponse> =>
  unwrapResponse<DatabaseRecordResponse>(
    await databaseApi.api.database.tables[":table"].records.$post({
      param: { table },
      json: { ...body, database },
    })
  )

export const updateDatabaseRecord = async (
  table: string,
  body: Omit<DatabaseUpdateBody, "database">,
  database: DatabaseScope
): Promise<DatabaseRecordResponse> =>
  unwrapResponse<DatabaseRecordResponse>(
    await databaseApi.api.database.tables[":table"].records.$patch({
      param: { table },
      json: { ...body, database },
    })
  )

/** 批量删除是原子动作：要么全删成功，要么整批回滚并以 409/404 报错。 */
export const deleteDatabaseRecords = async (
  table: string,
  body: Omit<DatabaseDeleteBody, "database">,
  database: DatabaseScope
): Promise<DatabaseDeleteResult> =>
  unwrapResponse<DatabaseDeleteResult>(
    await databaseApi.api.database.tables[":table"].records.delete.$post({
      param: { table },
      json: { ...body, database },
    })
  )
