import type { TaskRecord } from "@shared/api-contract"
import { toast } from "sonner"
import { taskKindLabel } from "./labels"

type CompletionHandler = (task: TaskRecord) => void | Promise<void>

/**
 * 同一个 kind 可以有多个处理：统一索引重建既影响文件管理，也影响磁盘增长，
 * 两个页面都要刷新；后注册的不再覆盖先注册的。
 */
const handlers = new Map<string, Set<CompletionHandler>>()

/**
 * 各域在模块加载时登记自己任务种类的完成处理（刷新缓存、更新选择等）。
 *
 * 任务中心因此不需要引用任何域页面或私有 store，只按 kind 回调；域之间也不互相
 * 引用实现。返回注销函数，页面卸载时移除自己的处理，避免长期累积。
 */
export const registerTaskCompletion = (
  kind: string,
  handler: CompletionHandler
): (() => void) => {
  const forKind = handlers.get(kind) ?? new Set<CompletionHandler>()
  forKind.add(handler)
  handlers.set(kind, forKind)
  return () => {
    forKind.delete(handler)
    if (forKind.size === 0) handlers.delete(kind)
  }
}

export const runTaskCompletion = async (task: TaskRecord): Promise<void> => {
  const forKind = handlers.get(task.kind)
  if (!forKind) return
  // 逐个执行：一个域的处理失败不能阻断其它域的刷新
  for (const handler of [...forKind]) {
    try {
      await handler(task)
    } catch {
      // 完成回调只负责刷新，失败不影响任务本身的终态
    }
  }
}

const NOTIFIED_LIMIT = 500
const notified: string[] = []
const notifiedSet = new Set<string>()

/**
 * 终态只通知一次。快速完成路径与任务查询路径共用这一份去重，
 * 避免同一个动作被提示两遍。
 */
export const markTaskNotified = (taskId: string): boolean => {
  if (notifiedSet.has(taskId)) return false
  notifiedSet.add(taskId)
  notified.push(taskId)
  if (notified.length > NOTIFIED_LIMIT) {
    const dropped = notified.shift()
    if (dropped) notifiedSet.delete(dropped)
  }
  return true
}

export const isTaskTerminal = (task: TaskRecord): boolean =>
  task.status !== "running"

/**
 * 终态提示：快速完成路径、任务查询路径、恢复核实路径共用这一处，
 * 并由 markTaskNotified 保证同一个任务只提示一次。
 * 受理不是成功，因此这里只描述真实终态。
 */
export const notifyTaskTerminal = (task: TaskRecord): void => {
  if (task.status === "done") {
    toast.success(`已完成：${taskKindLabel(task.kind)}`)
    return
  }
  if (task.status === "partial") {
    toast.warning(task.message ?? `部分完成：${taskKindLabel(task.kind)}`)
    return
  }
  if (task.status === "failed") {
    toast.error(task.error ?? `失败：${taskKindLabel(task.kind)}`)
    return
  }
  if (task.status === "unknown") {
    toast.error(task.error ?? "这次操作的结果无法确认，请重新读取目标")
  }
}
