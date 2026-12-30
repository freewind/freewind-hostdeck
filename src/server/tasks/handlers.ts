import { createDomainApp } from "@server/common/hono"
import { logduck } from "@server/common/logduck/client"
import { publicSystemError } from "@server/common/public-error"
import type { TaskRecord } from "@shared/api-contract"
import { tasksRoutes } from "@shared/api-contract/routes/tasks"
import { TaskRecordSchema } from "@shared/api-contract/schemas/tasks"
import type {
  TaskStatus,
  TaskStore,
  TaskStoredRow,
} from "../common/tasks/store"
import type { TaskRuntime } from "./runtime"

const ALL_STATUSES: TaskStatus[] = [
  "running",
  "done",
  "partial",
  "failed",
  "cancelled",
  "unknown",
]

const parseJson = (value: string | null): unknown => {
  if (value === null) return null
  try {
    return JSON.parse(value)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析任务记录 JSON 字段失败：${detail}`, { tag: "tasks" })
    throw new Error(`解析任务记录 JSON 字段失败：${detail}`, { cause: error })
  }
}

/** 只允许形如 disk_scan 的稳定标识进入查询，避免把任意输入当过滤条件。 */
const KIND_PATTERN = /^[a-z][a-z0-9_]{0,39}$/

/**
 * 把存储行转成契约里的任务记录。
 *
 * 结果里只有路径、数量和标识这类必要信息；原始载荷从不入库，凭据类内容不会
 * 因为任务记录而泄漏。无法通过契约校验的行（例如版本升级遗留）直接不返回。
 */
const toRecord = (row: TaskStoredRow): TaskRecord | null => {
  const parsed = TaskRecordSchema.safeParse({
    id: row.id,
    requestId: row.requestId,
    target: row.target,
    kind: row.kind,
    status: row.status,
    progress: parseJson(row.progress),
    message: row.message,
    error: row.error,
    result: parseJson(row.result),
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    updatedAt: row.updatedAt,
  })
  if (!parsed.success) {
    logduck.warn(`任务 ${row.id} 的记录无法通过校验，已跳过返回`, {
      tag: "fallback",
      extra: { task_id: row.id },
    })
    return null
  }
  return parsed.data
}

export const createTasksApp = (runtime: TaskRuntime | TaskStore) => {
  const store = "store" in runtime ? runtime.store : runtime
  const runner = "runner" in runtime ? runtime.runner : null
  return createDomainApp()
    .openapi(tasksRoutes.listTasks, (c) => {
      try {
        const query = c.req.valid("query")
        const kinds = query.kinds
          ? query.kinds
              .split(",")
              .map((item) => item.trim())
              .filter((item) => KIND_PATTERN.test(item))
          : undefined
        // 传了种类但没一个合法：按“匹配不到”处理，不能退化成不过滤而返回全部。
        if (kinds && kinds.length === 0) {
          return c.json(
            {
              tasks: [],
              page: query.page,
              pageSize: query.pageSize,
              total: 0,
            },
            200
          )
        }
        const { rows, total } = store.list({
          statuses: query.status === "all" ? ALL_STATUSES : ["running"],
          kinds,
          requestId: query.requestId,
          limit: query.pageSize,
          offset: (query.page - 1) * query.pageSize,
        })
        const tasks = rows
          .map(toRecord)
          .filter((record): record is TaskRecord => record !== null)
        return c.json(
          {
            tasks,
            page: query.page,
            pageSize: query.pageSize,
            total,
          },
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(tasksRoutes.getTask, (c) => {
      try {
        const params = c.req.valid("param")
        const row = store.get(params.id)
        const record = row ? toRecord(row) : null
        if (!record) {
          // 没有记录只说明查不到，不能推断该操作没有执行过。
          return c.json({ message: "没有找到该任务记录" }, 404)
        }
        return c.json(record, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(tasksRoutes.cancelTask, (c) => {
      try {
        const params = c.req.valid("param")
        if (!runner) {
          return c.json({ message: "当前任务运行时不支持停止操作" }, 409)
        }
        const outcome = runner.cancel(params.id)
        if (outcome.kind === "not_found") {
          return c.json({ message: outcome.message }, 404)
        }
        if (outcome.kind === "not_running") {
          return c.json({ message: outcome.message }, 409)
        }
        return c.json({ message: outcome.message }, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
}
