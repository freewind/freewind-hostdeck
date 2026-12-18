import { Readable } from "node:stream"
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web"
import type { HttpBindings } from "@hono/node-server"
import { OpenAPIHono } from "@hono/zod-openapi"
import type { TaskAccepted } from "@shared/api-contract"
import type { Context, TypedResponse } from "hono"
import { logduck } from "./logduck/client"
import { publicSystemError } from "./public-error"
import { toTaskHttpResponse } from "./tasks/response"
import type { TaskSubmitResult } from "./tasks/runner"

export type AppEnv = {
  Bindings: HttpBindings
}

export type AppHono = OpenAPIHono<AppEnv>

/**
 * 统一的领域子应用工厂：注入 Node HttpBindings 与公共 Zod 校验错误映射。
 * 校验失败时统一返回 400 与 `{ message, issues }`，便于前端统一解包提示。
 */
export const createDomainApp = (): OpenAPIHono<AppEnv> =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            message: result.error.issues[0]?.message ?? "请求参数无效",
            issues: result.error.issues,
          },
          400
        )
      }
      return undefined
    },
  })

/** 未预期 500 统一打 error（带当前请求 trace_id），业务已知错误不刷日志。 */
const logServerError = (message: string): void => {
  logduck.error(`接口内部错误：${message}`, {
    tag: "http",
    extra: { status: 500 },
  })
}

/** 把 PublicErrorStatus 分发为字面量状态码响应，满足 OpenAPIHono 严格类型校验。 */
export const respondPublicError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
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
      logServerError(mapped.body.message)
      return c.json(mapped.body, 500)
  }
}

/**
 * 当路由只声明了 400/403/404/500（未声明 409）时的错误映射。
 * 保留既有业务语义，仅避免在无冲突语义的读端点上扩展响应表。
 */
export const respondCommonError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
    case 500:
      if (mapped.status === 500) logServerError(mapped.body.message)
      return c.json(mapped.body, 500)
  }
}

type TaskConflictOrFailedBody = {
  message: string
  executionStatus: "not_started" | "failed" | "unknown"
}
type TaskFailedBody = { message: string; executionStatus: "failed" }

type TaskPendingOrErrorResponse =
  | TypedResponse<TaskAccepted, 202, "json">
  | TypedResponse<TaskFailedBody, 400, "json">
  | TypedResponse<TaskFailedBody, 403, "json">
  | TypedResponse<TaskFailedBody, 404, "json">
  | TypedResponse<TaskConflictOrFailedBody, 409, "json">
  | TypedResponse<TaskFailedBody, 500, "json">

/** 把任务提交结果分发为严格状态码的 JSON 响应。 */
export const respondTaskOutcome = <TBody, TStatus extends 200 | 201>(
  c: Context<AppEnv>,
  outcome: TaskSubmitResult<TBody>,
  completedStatus: TStatus
): TypedResponse<TBody, TStatus, "json"> | TaskPendingOrErrorResponse => {
  const res = toTaskHttpResponse(outcome, completedStatus)
  switch (res.status) {
    case 200:
    case 201:
      return c.json(
        res.body as TBody,
        completedStatus
      ) as unknown as TypedResponse<TBody, TStatus, "json">
    case 202:
      return c.json(res.body as TaskAccepted, 202)
    case 400:
      return c.json(res.body as TaskFailedBody, 400)
    case 403:
      return c.json(res.body as TaskFailedBody, 403)
    case 404:
      return c.json(res.body as TaskFailedBody, 404)
    case 409:
      return c.json(res.body as TaskConflictOrFailedBody, 409)
    case 500:
      return c.json(res.body as TaskFailedBody, 500)
  }
}

/** 把 Node 可读流转为标准流式 Web Response；客户端断开时销毁底层流句柄。 */
export const streamToWebResponse = (
  stream: Readable,
  status: number,
  headers: Record<string, string> | Headers,
  onCleanup?: () => void
): Response => {
  const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>
  const reader = webStream.getReader()
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    stream.destroy()
    onCleanup?.()
  }
  const guardedStream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          controller.close()
          if (!cleaned) {
            cleaned = true
            onCleanup?.()
          }
        } else {
          controller.enqueue(value)
        }
      } catch (error) {
        cleanup()
        controller.error(error)
      }
    },
    cancel() {
      void reader.cancel().catch(() => undefined)
      cleanup()
    },
  })
  return new Response(guardedStream, { status, headers })
}

/** 从 Hono Request 取出可读字节流用于大文件流式上传，同时关联底层 socket 超时。 */
export const webBodyToReadable = (
  c: Context<AppEnv>,
  timeoutMs?: number
): Readable => {
  const body = c.req.raw.body
  const readable = body
    ? Readable.fromWeb(body as NodeWebReadableStream<Uint8Array>)
    : Readable.from([])
  if (timeoutMs !== undefined) {
    const incoming = c.env?.incoming
    incoming?.setTimeout(timeoutMs, () => {
      const timeoutError = new Error("上传超时")
      incoming.destroy(timeoutError)
      readable.destroy(timeoutError)
    })
  }
  return readable
}
