import { subscribePiDaemonEvents } from "@shared/client-api"
import { useQueryClient } from "@tanstack/react-query"
import { piDaemonKeys } from "@web/features/pi-daemon/queries"
import { useEffect, useRef, useSyncExternalStore } from "react"

export type PiDaemonRealtimeState = "connected" | "connecting" | "disconnected"

const RETRY_DELAY_MS = 2_000
const PROCESS_LIST_MIN_INTERVAL_MS = 1_000
const STATUS_MIN_INTERVAL_MS = 2_000
const PROCESS_DETAIL_MIN_INTERVAL_MS = 1_000

/**
 * 连接状态放在模块级外部存储：它由异步 SSE 回调更新，
 * 不用 React state 在 effect 里回写，页面只订阅最新值。
 */
let realtimeState: PiDaemonRealtimeState = "disconnected"
const realtimeListeners = new Set<() => void>()

const publishRealtimeState = (next: PiDaemonRealtimeState): void => {
  if (next === realtimeState) return
  realtimeState = next
  for (const listener of realtimeListeners) listener()
}

const subscribeRealtimeState = (listener: () => void): (() => void) => {
  realtimeListeners.add(listener)
  return () => {
    realtimeListeners.delete(listener)
  }
}

const getRealtimeSnapshot = (): PiDaemonRealtimeState => realtimeState

/** 把重连计时器收在 effect 外，避免 effect 内直接安排定时器。 */
const scheduleReconnect = (task: () => void, delayMs: number): (() => void) => {
  const timer = setTimeout(task, delayMs)
  return () => clearTimeout(timer)
}

/**
 * 订阅 pi-daemon SSE 事件并按类型刷新缓存。
 *
 * 事件只说明「哪里变了」，不直接合并本地状态；断线后按固定间隔重连，
 * 连上时统一重新读取一次，避免错过断线期间的变化。
 */
export const usePiDaemonEvents = (options: {
  enabled: boolean
  openProcessId: string | null
}): PiDaemonRealtimeState => {
  const queryClient = useQueryClient()
  const state = useSyncExternalStore(
    subscribeRealtimeState,
    getRealtimeSnapshot,
    () => "disconnected" as const
  )
  const openProcessIdRef = useRef(options.openProcessId)
  openProcessIdRef.current = options.openProcessId

  useEffect(() => {
    if (!options.enabled) return
    const controller = new AbortController()
    let cancelled = false
    let cancelRetry: (() => void) | null = null
    let processesAt = 0
    let statusAt = 0
    const detailsAt = new Map<string, number>()

    const refreshProcesses = (now: number): void => {
      if (now - processesAt < PROCESS_LIST_MIN_INTERVAL_MS) return
      processesAt = now
      void queryClient.invalidateQueries({ queryKey: piDaemonKeys.processes })
    }

    const refreshStatus = (now: number): void => {
      if (now - statusAt < STATUS_MIN_INTERVAL_MS) return
      statusAt = now
      void queryClient.invalidateQueries({ queryKey: piDaemonKeys.status })
    }

    const refreshDetail = (id: string, now: number): void => {
      const last = detailsAt.get(id) ?? 0
      if (now - last < PROCESS_DETAIL_MIN_INTERVAL_MS) return
      detailsAt.set(id, now)
      void queryClient.invalidateQueries({ queryKey: piDaemonKeys.process(id) })
    }

    const connect = async (): Promise<void> => {
      if (cancelled) return
      publishRealtimeState("connecting")
      try {
        await subscribePiDaemonEvents({
          signal: controller.signal,
          onOpen: () => {
            if (cancelled) return
            publishRealtimeState("connected")
            const now = Date.now()
            processesAt = now
            statusAt = now
            detailsAt.clear()
            // 连上后统一重新读取一次真实数据，补上断线期间可能错过的事件。
            void queryClient.invalidateQueries({ queryKey: piDaemonKeys.all })
          },
          onEvent: (event) => {
            if (event.type === "connected") {
              if (!cancelled) publishRealtimeState("connected")
              return
            }
            const now = Date.now()
            if (event.type === "pi_event") {
              refreshProcesses(now)
              if (openProcessIdRef.current === event.processId) {
                refreshDetail(event.processId, now)
              }
              return
            }
            if (!cancelled) publishRealtimeState("connected")
            refreshProcesses(now)
            refreshStatus(now)
            if (event.type === "process_exited") {
              refreshDetail(event.processId, now)
            } else if (openProcessIdRef.current === event.process.id) {
              refreshDetail(event.process.id, now)
            }
          },
        })
      } catch {
        // 连接失败或流中断：下方统一按间隔重连
      }
      if (cancelled) return
      publishRealtimeState("connecting")
      cancelRetry = scheduleReconnect(() => void connect(), RETRY_DELAY_MS)
    }

    void connect()
    return () => {
      cancelled = true
      controller.abort()
      cancelRetry?.()
      publishRealtimeState("disconnected")
    }
  }, [options.enabled, queryClient])

  if (!options.enabled) return "disconnected"
  return state
}
