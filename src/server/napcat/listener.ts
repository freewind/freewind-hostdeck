import { logduck } from "@server/common/logduck/client"
import { runNapcatAiReply } from "./ai"
import { extractMessageText } from "./service"
import {
  DEFAULT_NAPCAT_INSTANCE,
  getNapcatStore,
  normalizeNapcatInstance,
} from "./store"

const RECONNECT_MS = 5_000
const MAX_SEEN_IDS = 500

type IncomingOnebotEvent = {
  post_type?: string
  message_type?: "private" | "group"
  message_id?: number | string
  self_id?: number | string
  user_id?: number | string
  group_id?: number | string
  raw_message?: string
  message?: string | { type?: string; data?: Record<string, unknown> }[]
}

const isMentioningSelf = (
  event: IncomingOnebotEvent,
  selfId: string
): boolean => {
  if (!Array.isArray(event.message)) return false
  return event.message.some(
    (seg) => seg.type === "at" && String(seg.data?.qq ?? "") === selfId
  )
}

class InstanceWsWorker {
  private socket: WebSocket | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  private started = false
  private currentKey = ""
  private connected = false
  private lastError: string | null = null
  private readonly seenIds = new Set<string>()
  private readonly seenOrder: string[] = []

  constructor(private readonly instance: string) {}

  getStatus(): { wsConnected: boolean; wsError: string | null } {
    return { wsConnected: this.connected, wsError: this.lastError }
  }

  start(): void {
    this.started = true
    void this.connectIfNeeded()
  }

  reload(): void {
    if (!this.started) return
    this.currentKey = ""
    this.closeSocket()
    this.clearReconnect()
    void this.connectIfNeeded()
  }

  stop(): void {
    this.started = false
    this.clearReconnect()
    this.closeSocket()
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private closeSocket(): void {
    if (this.socket) {
      try {
        this.socket.close()
      } catch {
        // 忽略关闭异常。
      }
      this.socket = null
    }
    this.connected = false
  }

  private scheduleReconnect(): void {
    if (!this.started || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      void this.connectIfNeeded()
    }, RECONNECT_MS)
    this.reconnectTimer.unref()
  }

  private markSeen(id: string): boolean {
    if (this.seenIds.has(id)) return false
    this.seenIds.add(id)
    this.seenOrder.push(id)
    if (this.seenOrder.length > MAX_SEEN_IDS) {
      const oldest = this.seenOrder.shift()
      if (oldest) this.seenIds.delete(oldest)
    }
    return true
  }

  private async connectIfNeeded(): Promise<void> {
    if (!this.started) return
    const store = getNapcatStore()
    let settings: ReturnType<typeof store.getSettings>
    try {
      const container = await store.resolveContainer(this.instance)
      if (!this.started) return
      settings = store.getSettings(this.instance, container)
    } catch (error) {
      this.connected = false
      const detail = error instanceof Error ? error.message : String(error)
      this.lastError = detail
      logduck.warn(`NapCat(${this.instance}) 读取 WS 配置失败：${detail}`, {
        tag: "napcat",
        extra: { instance: this.instance },
      })
      return
    }
    if (!settings.wsUrl) {
      this.connected = false
      this.lastError = "未配置 WebSocket 地址"
      return
    }
    const url = settings.accessToken
      ? `${settings.wsUrl}?access_token=${encodeURIComponent(settings.accessToken)}`
      : settings.wsUrl
    const key = url
    if (this.socket && this.currentKey === key) return

    this.closeSocket()
    this.currentKey = key
    this.lastError = null

    try {
      const ws = new WebSocket(url)
      this.socket = ws

      ws.addEventListener("open", () => {
        if (this.socket !== ws) return
        this.connected = true
        this.lastError = null
      })

      ws.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return
        void this.handleRawMessage(event.data)
      })

      ws.addEventListener("error", () => {
        if (this.socket !== ws) return
        this.lastError = `无法连接 NapCat WebSocket（${settings.wsUrl}）`
      })

      ws.addEventListener("close", () => {
        if (this.socket !== ws) return
        this.socket = null
        this.connected = false
        this.scheduleReconnect()
      })
    } catch (error) {
      this.connected = false
      this.lastError = error instanceof Error ? error.message : String(error)
      this.scheduleReconnect()
    }
  }

  private async handleRawMessage(raw: string): Promise<void> {
    let event: IncomingOnebotEvent
    try {
      event = JSON.parse(raw) as IncomingOnebotEvent
    } catch {
      return
    }
    if (event.post_type !== "message") return
    const selfId = event.self_id !== undefined ? String(event.self_id) : ""
    const userId = event.user_id !== undefined ? String(event.user_id) : ""
    if (!userId || (selfId && userId === selfId)) return

    const msgId = event.message_id !== undefined ? String(event.message_id) : ""
    if (msgId && !this.markSeen(msgId)) return

    const store = getNapcatStore()
    const container = await store.resolveContainer(this.instance)
    const settings = store.getSettings(this.instance, container)
    if (!settings.aiProviderId || !settings.aiModelId) return

    const text = extractMessageText(event.message, event.raw_message)
    if (!text || text === "[空消息]") return

    if (event.message_type === "private") {
      if (!settings.autoReplyPrivate) return
      try {
        await runNapcatAiReply(
          {
            type: "private",
            targetId: userId,
            instruction: text,
            send: true,
          },
          store,
          this.instance
        )
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        console.warn(
          `[hostdeck] napcat(${this.instance}) 私聊自动回复失败：${detail}`
        )
      }
      return
    }

    if (event.message_type === "group") {
      if (!settings.autoReplyGroup) return
      const groupId = event.group_id !== undefined ? String(event.group_id) : ""
      if (!groupId) return
      if (selfId && !isMentioningSelf(event, selfId)) return
      try {
        await runNapcatAiReply(
          {
            type: "group",
            targetId: groupId,
            instruction: text,
            send: true,
          },
          store,
          this.instance
        )
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        console.warn(
          `[hostdeck] napcat(${this.instance}) 群聊自动回复失败：${detail}`
        )
      }
    }
  }
}

class NapcatWsListenerManager {
  private readonly workers = new Map<string, InstanceWsWorker>()
  private started = false

  private ensureWorker(instance: string): InstanceWsWorker {
    const normalized = normalizeNapcatInstance(instance)
    let worker = this.workers.get(normalized)
    if (!worker) {
      worker = new InstanceWsWorker(normalized)
      this.workers.set(normalized, worker)
      if (this.started) {
        worker.start()
      }
    }
    return worker
  }

  getStatus(instance: string = DEFAULT_NAPCAT_INSTANCE): {
    wsConnected: boolean
    wsError: string | null
  } {
    const normalized = normalizeNapcatInstance(instance)
    if (this.started) {
      return this.ensureWorker(normalized).getStatus()
    }
    return (
      this.workers.get(normalized)?.getStatus() ?? {
        wsConnected: false,
        wsError: null,
      }
    )
  }

  start(): void {
    this.started = true
    void this.syncWorkers()
  }

  reload(instance?: string | null): void {
    if (!this.started) return
    if (instance) {
      this.ensureWorker(instance).reload()
      return
    }
    for (const worker of this.workers.values()) {
      worker.reload()
    }
    void this.syncWorkers()
  }

  stop(): void {
    this.started = false
    for (const worker of this.workers.values()) {
      worker.stop()
    }
  }

  private async syncWorkers(): Promise<void> {
    if (!this.started) return
    try {
      const { instances } = await getNapcatStore().listInstances()
      if (!this.started) return
      for (const item of instances) {
        this.ensureWorker(item.name)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`同步 NapCat WS 监听实例失败：${detail}`, {
        tag: "napcat",
      })
    }
  }
}

export const napcatWsListener = new NapcatWsListenerManager()
