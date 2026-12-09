import { type AppEnv, createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import type {
  DatabaseDeleteResult,
  DatabaseRecordResponse,
  DatabaseRecordsResponse,
  DatabaseScope,
  DatabaseTable,
  DatabaseTablesResponse,
} from "@shared/api-contract"
import { databaseRoutes } from "@shared/api-contract/routes/database"
import type { Context } from "hono"
import { DatabaseMutationError } from "./mutation-protocol"
import {
  createMutationRunner,
  type DatabaseMutationRunner,
  type MutationDeleteInput,
  type MutationInsertInput,
  type MutationUpdateInput,
} from "./mutation-runner"
import { DatabaseQueryError } from "./query-protocol"
import {
  createQueryRunner,
  type DatabaseGetRecordInput,
  type DatabaseListRecordsInput,
  type DatabaseQueryRunner,
} from "./query-runner"

export type DatabaseService = {
  listTables: (database: DatabaseScope) => Promise<DatabaseTablesResponse>
  getTable: (table: string, database: DatabaseScope) => Promise<DatabaseTable>
  listRecords: (
    input: DatabaseListRecordsInput
  ) => Promise<DatabaseRecordsResponse>
  getRecord: (input: DatabaseGetRecordInput) => Promise<DatabaseRecordResponse>
  insert: (input: MutationInsertInput) => Promise<DatabaseRecordResponse>
  update: (input: MutationUpdateInput) => Promise<DatabaseRecordResponse>
  delete: (input: MutationDeleteInput) => Promise<DatabaseDeleteResult>
  shutdown: () => void
}

export type DatabaseServiceOptions = {
  env?: NodeJS.ProcessEnv
  queryRunner?: DatabaseQueryRunner
  mutationRunner?: DatabaseMutationRunner
}

export const createDatabaseService = (
  options: DatabaseServiceOptions = {}
): DatabaseService => {
  const query = options.queryRunner ?? createQueryRunner({ env: options.env })
  const mutation =
    options.mutationRunner ?? createMutationRunner({ env: options.env })
  return {
    listTables: (database) => query.listTables(database),
    getTable: (table, database) => query.getTable(table, database),
    listRecords: (input) => query.listRecords(input),
    getRecord: (input) => query.getRecord(input),
    insert: (input) => mutation.insert(input),
    update: (input) => mutation.update(input),
    delete: (input) => mutation.delete(input),
    shutdown: () => {
      query.shutdown()
      mutation.shutdown()
    },
  }
}

type ErrorStatus = 400 | 403 | 404 | 409 | 429 | 500

type ErrorBody = {
  message: string
  executionStatus?: "not_started" | "failed" | "unknown"
}

const mapError = (error: unknown): { status: ErrorStatus; body: ErrorBody } => {
  if (error instanceof DatabaseMutationError) {
    return {
      status: error.httpStatus,
      body: {
        message: error.message,
        executionStatus: error.executionStatus,
      },
    }
  }
  if (error instanceof DatabaseQueryError) {
    return { status: error.httpStatus, body: { message: error.message } }
  }
  return publicSystemError(error)
}

const respondDatabaseError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = mapError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
      return c.json(mapped.body, 409)
    case 429:
      return c.json(mapped.body, 429)
    case 500:
      return c.json(mapped.body, 500)
  }
}

export const createDatabaseApp = (service: DatabaseService) =>
  createDomainApp()
    .openapi(databaseRoutes.listDatabaseTables, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await service.listTables(query.database), 200)
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.getDatabaseTable, async (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(await service.getTable(params.table, query.database), 200)
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.listDatabaseRecords, async (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(
          await service.listRecords({
            database: query.database,
            table: params.table,
            page: query.page,
            pageSize: query.pageSize,
            filters: query.filters,
            sorts: query.sorts,
          }),
          200
        )
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.getDatabaseRecord, async (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(
          await service.getRecord({
            database: query.database,
            table: params.table,
            key: query.key,
          }),
          200
        )
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.createDatabaseRecord, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(
          await service.insert({
            database: body.database,
            table: params.table,
            values: body.values,
          }),
          201
        )
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.updateDatabaseRecord, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(
          await service.update({
            database: body.database,
            table: params.table,
            key: body.key,
            expectedSignature: body.expectedSignature,
            values: body.values,
          }),
          200
        )
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
    .openapi(databaseRoutes.deleteDatabaseRecords, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(
          await service.delete({
            database: body.database,
            table: params.table,
            items: body.items,
          }),
          200
        )
      } catch (error) {
        return respondDatabaseError(c, error)
      }
    })
