import { execFile } from "node:child_process"
import type { NotificationItem } from "@shared/api-contract"
import {
  getNotificationStore,
  type NotificationCreateInput,
  type NotificationStore,
} from "./store"

export type PushNotificationOptions = {
  /** 是否尝试触发本机系统级通知（默认对 warn/error 自动触发）。 */
  systemNotify?: boolean
  store?: NotificationStore
}

const escapeAppleScriptString = (value: string): string =>
  value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll(/\r?\n/g, " ")
    .slice(0, 220)

/** Best-effort 触发宿主 OS 系统通知：macOS 用 osascript，Linux 有桌面环境才用 notify-send。 */
const sendOsNotification = (item: NotificationItem): void => {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return
  try {
    if (process.platform === "darwin") {
      const title = escapeAppleScriptString(item.title)
      const body = escapeAppleScriptString(item.message)
      const sound = item.level === "error" ? ' sound name "Basso"' : ""
      execFile(
        "osascript",
        ["-e", `display notification "${body}" with title "${title}"${sound}`],
        { timeout: 3_000 },
        () => {
          // 系统通知失败不影响应用内通知
        }
      )
      return
    }
    if (
      process.platform === "linux" &&
      (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)
    ) {
      const urgency =
        item.level === "error"
          ? "critical"
          : item.level === "warn"
            ? "normal"
            : "low"
      execFile(
        "notify-send",
        ["-u", urgency, item.title.slice(0, 120), item.message.slice(0, 240)],
        { timeout: 3_000 },
        () => {
          // 无桌面或 notify-send 不可用时静默跳过
        }
      )
    }
  } catch {
    // 忽略系统通知调用异常
  }
}

export const pushNotification = (
  input: NotificationCreateInput,
  options: PushNotificationOptions = {}
): NotificationItem => {
  if (
    !options.store &&
    (process.env.NODE_ENV === "test" || process.env.VITEST)
  ) {
    return {
      id: "test-noop",
      level: input.level,
      source: input.source,
      title: input.title,
      message: input.message,
      detail: input.detail ?? null,
      readAt: null,
      createdAt: Date.now(),
    }
  }
  const store = options.store ?? getNotificationStore()
  const item = store.create(input)
  const shouldSystemNotify =
    options.systemNotify ?? (input.level === "warn" || input.level === "error")
  if (shouldSystemNotify) {
    sendOsNotification(item)
  }
  return item
}
