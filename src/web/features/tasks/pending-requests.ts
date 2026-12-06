import { TaskAcceptedSchema } from "@shared/api-contract"
import { getActiveHostId, subscribeActiveHostId } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useSyncExternalStore } from "react"

const STORAGE_KEY = "computer-manager.pending-requests"
const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cachedHostId: string | null = null
let cachedItems: PendingRequest[] = []
const emptyItems: PendingRequest[] = []

const notify = (): void => {
  cachedRaw = null
  cachedHostId = null
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  const unsubscribeHost = subscribeActiveHostId(listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
    unsubscribeHost()
  }
}

/**
 * 已经发出、但还没有确认结果的操作。
 *
 * 只保留请求标识与展示用的最小信息：不存载荷，不存执行队列，也不做离线排队。
 * 它只用于在恢复前台或重开应用后回到后端核实，同一标识不会再次发起动作。
 */
export type PendingRequest = {
  requestId: string
  kind: string
  target: string
  startedAt: number
  /** 收到受理回执后才知道的任务标识；结果未知时仍为 null。 */
  taskId: string | null
  /** 所属主机 ID（未标记者按本机处理）。 */
  hostId?: string
}

const readAll = (): PendingRequest[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyItems
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return emptyItems
    return parsed.flatMap((item) => {
      if (typeof item !== "object" || item === null) return []
      const value = item as Record<string, unknown>
      if (typeof value.requestId !== "string" || !value.requestId) return []
      if (typeof value.kind !== "string" || !value.kind) return []
      if (typeof value.target !== "string") return []
      return [
        {
          requestId: value.requestId,
          kind: value.kind,
          target: value.target,
          startedAt:
            typeof value.startedAt === "number" &&
            Number.isFinite(value.startedAt)
              ? value.startedAt
              : 0,
          taskId:
            typeof value.taskId === "string" && value.taskId
              ? value.taskId
              : null,
          hostId:
            typeof value.hostId === "string" && value.hostId
              ? value.hostId
              : LOCAL_HOST_ID,
        },
      ]
    })
  } catch {
    // 存储不可读时不能让恢复流程崩溃；写操作仍会在持久化预检处被阻止。
    return emptyItems
  }
}

const read = (): PendingRequest[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const activeHostId = getActiveHostId()
    if (!raw) return emptyItems
    if (raw === cachedRaw && activeHostId === cachedHostId) return cachedItems
    cachedRaw = raw
    cachedHostId = activeHostId
    cachedItems = readAll().filter(
      (item) => (item.hostId ?? LOCAL_HOST_ID) === activeHostId
    )
    return cachedItems
  } catch {
    return emptyItems
  }
}

const write = (items: PendingRequest[]): boolean => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    notify()
    return true
  } catch {
    return false
  }
}

export const listPendingRequests = (): PendingRequest[] => read()

export const usePendingRequests = (): PendingRequest[] =>
  useSyncExternalStore(subscribe, read, () => emptyItems)

export const rememberPendingRequest = (
  request: PendingRequest
): PendingRequest[] => {
  const hostId = request.hostId ?? getActiveHostId()
  const entry: PendingRequest = { ...request, hostId }
  const nextAll = [
    ...readAll().filter((item) => item.requestId !== entry.requestId),
    entry,
  ]
  if (!write(nextAll)) {
    throw new Error("无法保存待核实记录")
  }
  return read()
}

/**
 * 核实到已知结果后清除；运行中或结果未知时保留。
 * 按任务标识匹配（受理回执给的是任务标识），结果未知时按请求标识匹配。
 */
export const forgetPendingRequest = (match: {
  requestId?: string
  taskId?: string
}): PendingRequest[] => {
  const activeHostId = getActiveHostId()
  const currentAll = readAll()
  const nextAll = currentAll.filter(
    (item) =>
      (item.hostId ?? LOCAL_HOST_ID) !== activeHostId ||
      !(
        (match.requestId !== undefined && item.requestId === match.requestId) ||
        (match.taskId !== undefined && item.taskId === match.taskId)
      )
  )
  if (!write(nextAll)) return read()
  return read()
}

export const clearPendingRequests = (): void => {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
    notify()
  } catch {
    // 测试清理与应用恢复不能因浏览器禁用存储而崩溃。
  }
}

/** 受理回执只带任务标识；把它和本地记住的请求标识关联起来。 */
export const pendingRequestKeyOf = (accepted: unknown): string | null => {
  const parsed = TaskAcceptedSchema.safeParse(accepted)
  return parsed.success ? parsed.data.taskId : null
}
