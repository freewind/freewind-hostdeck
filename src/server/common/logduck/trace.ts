import { AsyncLocalStorage } from "node:async_hooks"
import { randomBytes } from "node:crypto"

const storage = new AsyncLocalStorage<string>()

export const newTraceId = (): string =>
  `trace_${randomBytes(8).toString("hex")}`

/** 把 trace_id 绑定到本次请求的异步上下文，日志与 span 自动带上，无需层层传参。 */
export const runWithTraceId = <T>(traceId: string, fn: () => T): T =>
  storage.run(traceId, fn)

export const currentTraceId = (): string | undefined => storage.getStore()
