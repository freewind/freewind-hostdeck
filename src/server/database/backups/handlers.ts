import {
  type AppEnv,
  type AppHono,
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
  streamToWebResponse,
  webBodyToReadable,
} from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type DatabaseBackupCreated,
  DatabaseBackupCreatedSchema,
  type DatabaseBackupErrorCode,
  DatabaseBackupIdPathParamsSchema,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { databaseBackupRoutes } from "@shared/api-contract/routes/database-backups"
import { ApiPath } from "@shared/api-path"
import { formatBytes } from "@shared/format"
import type { Context } from "hono"
import { DatabaseBackupError } from "./files"
import {
  cancelRestorePlan,
  readRestorePlan,
  submitRestorePlan,
  toContractRestorePlan,
} from "./restore-plan"
import { createDatabaseBackupService } from "./service"
import { DATABASE_BACKUP_CREATE_KIND, databaseBackupTaskTarget } from "./task"
import {
  BACKUP_UPLOAD_MAX_BYTES,
  BACKUP_UPLOAD_TIMEOUT_MS,
  openBackupDownload,
} from "./transfer"

type BackupErrorBody = {
  message: string
  code: DatabaseBackupErrorCode
}

type BackupErrorResponse =
  | { status: 400; body: BackupErrorBody }
  | { status: 403; body: BackupErrorBody }
  | { status: 404; body: BackupErrorBody }
  | { status: 409; body: BackupErrorBody }
  | { status: 500; body: { message: string } }

const toBackupErrorResponse = (error: unknown): BackupErrorResponse => {
  if (error instanceof DatabaseBackupError) {
    const body: BackupErrorBody = { message: error.message, code: error.code }
    switch (error.code) {
      case "backup_not_found":
        return { status: 404, body }
      case "signature_mismatch":
      case "restore_plan_pending":
      case "restore_not_cancellable":
        return { status: 409, body }
      case "backup_invalid":
      case "unsupported_format":
      case "too_large":
        return { status: 400, body }
    }
  }
  const mapped = publicSystemError(error)
  if (mapped.status === 500) return { status: 500, body: mapped.body }
  if (mapped.status === 404) {
    return {
      status: 404,
      body: { message: mapped.body.message, code: "backup_not_found" },
    }
  }
  if (mapped.status === 403) {
    return {
      status: 403,
      body: { message: mapped.body.message, code: "backup_invalid" },
    }
  }
  if (mapped.status === 409) {
    return {
      status: 409,
      body: { message: mapped.body.message, code: "backup_invalid" },
    }
  }
  return {
    status: 400,
    body: { message: mapped.body.message, code: "backup_invalid" },
  }
}

const respondBackupError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = toBackupErrorResponse(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
      return c.json(mapped.body, 409)
    case 500:
      return c.json(mapped.body, 500)
  }
}

/**
 * 注册顺序有意义：GET /backups/restore 排在 GET /backups/:backupId 之前。
 */
export const createDatabaseBackupsApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(databaseBackupRoutes.listDatabaseBackups, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(createDatabaseBackupService().list(query), 200)
      } catch (error) {
        return respondBackupError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.getDatabaseRestoreState, (c) => {
      try {
        const read = readRestorePlan()
        if (read.corrupt) {
          throw new PublicOperationError(500, "恢复计划文件损坏，无法读取状态")
        }
        const plan = read.plan
        return c.json(
          {
            plan: plan === null ? null : toContractRestorePlan(plan),
            verified: plan !== null && plan.status === "applied",
          },
          200
        )
      } catch (error) {
        return respondBackupError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.getDatabaseBackup, (c) => {
      const params = c.req.valid("param")
      try {
        const backup = createDatabaseBackupService().get(params.backupId)
        if (backup === null) {
          throw new DatabaseBackupError("backup_not_found", "备份不存在")
        }
        return c.json(backup, 200)
      } catch (error) {
        return respondBackupError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.createDatabaseBackup, async (c) => {
      const headers = c.req.valid("header")
      try {
        const rawRequestId = headers[TASK_REQUEST_ID_HEADER]
        const outcome = await runtime.runner.submit<DatabaseBackupCreated>({
          kind: DATABASE_BACKUP_CREATE_KIND,
          target: databaseBackupTaskTarget(),
          lockTarget: databaseBackupTaskTarget(),
          payload: { source: "manual" },
          requestId: typeof rawRequestId === "string" ? rawRequestId : null,
          toCompletedResponse: (result) => {
            const parsed = DatabaseBackupCreatedSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("备份任务结果不符合契约，不能作为完成结果返回")
            }
            return { status: 201 as const, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.deleteDatabaseBackups, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await createDatabaseBackupService().remove({
          items: body.items,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondBackupError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.planDatabaseRestore, (c) => {
      const body = c.req.valid("json")
      try {
        const plan = submitRestorePlan({
          backupId: body.backupId,
          expectedSignature: body.expectedSignature,
          backupCurrent: body.backupCurrent,
        })
        return c.json(toContractRestorePlan(plan), 201)
      } catch (error) {
        return respondBackupError(c, error)
      }
    })
    .openapi(databaseBackupRoutes.cancelDatabaseRestore, (c) => {
      try {
        return c.json(toContractRestorePlan(cancelRestorePlan()), 200)
      } catch (error) {
        return respondBackupError(c, error)
      }
    })

const toTransferErrorResponse = (
  error: unknown
): {
  status: 400 | 403 | 404 | 409 | 413 | 500
  body: { message: string; code?: string }
} => {
  const mapped = toBackupErrorResponse(error)
  if (error instanceof DatabaseBackupError && error.code === "too_large") {
    return { status: 413, body: { message: error.message, code: error.code } }
  }
  return { status: mapped.status, body: mapped.body }
}

const ORIGINAL_FILE_NAME_HEADER = "x-file-name"

const decodeOriginalFileName = (value: string | undefined): string | null => {
  if (value === undefined || value.length === 0) return null
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

export const registerDatabaseBackupTransferEndpoints = (app: AppHono): void => {
  app.post(ApiPath.databaseBackupUpload, async (c) => {
    try {
      const declared = Number(c.req.header("content-length") ?? 0)
      if (Number.isFinite(declared) && declared > BACKUP_UPLOAD_MAX_BYTES) {
        return c.json(
          {
            message: `上传文件超过 ${formatBytes(BACKUP_UPLOAD_MAX_BYTES)} 上限`,
            code: "too_large",
          },
          413
        )
      }
      const source = webBodyToReadable(c, BACKUP_UPLOAD_TIMEOUT_MS)
      const created = await createDatabaseBackupService().importUpload({
        source,
        declaredLength:
          Number.isFinite(declared) && declared > 0 ? declared : null,
        originalFileName: decodeOriginalFileName(
          c.req.header(ORIGINAL_FILE_NAME_HEADER)
        ),
      })
      return c.json(created, 201)
    } catch (error) {
      const mapped = toTransferErrorResponse(error)
      return c.json(mapped.body, mapped.status)
    }
  })

  app.get(ApiPath.databaseBackupDownload, (c) => {
    try {
      const params = DatabaseBackupIdPathParamsSchema.safeParse({
        backupId: c.req.param("backupId"),
      })
      if (!params.success) {
        return c.json(
          {
            message: "备份 ID 不合法",
            code: "backup_invalid",
          },
          400
        )
      }
      const handle = openBackupDownload({ backupId: params.data.backupId })
      return streamToWebResponse(handle.stream, 200, handle.headers)
    } catch (error) {
      const mapped = toTransferErrorResponse(error)
      return c.json(mapped.body, mapped.status)
    }
  })
}
