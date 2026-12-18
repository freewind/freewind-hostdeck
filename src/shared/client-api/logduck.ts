import type { LogDuckLogInput } from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"

export const LOGDUCK_APP = "freewind-hostdeck"

const DEVICE_ID_KEY = "logduck_device_id"

declare const __HOSTDECK_VERSION__: string | undefined

/** 构建期注入的同一版本号；未经 Vite define 时退回 dev 版本，不伪造 sha。 */
export const webAppVersion = (): string =>
  typeof __HOSTDECK_VERSION__ === "string" && __HOSTDECK_VERSION__
    ? __HOSTDECK_VERSION__
    : "0.0.1+dev"

export const newTraceId = (): string => {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return `trace_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** 浏览器设备标识：首次生成后持久化复用，不随刷新变化。 */
export const getWebDeviceId = (): string => {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY)
    if (existing) return existing
    const created = `web_${newTraceId().slice("trace_".length)}`
    window.localStorage.setItem(DEVICE_ID_KEY, created)
    return created
  } catch {
    // 隐私模式等写不了 localStorage 时退回内存值，不阻塞业务。
    return "web_ephemeral"
  }
}

/**
 * 上报 LogDuck 日志（web → 同源代理 → 集中日志服务）。
 *
 * 走裸 fetch 而不是 hc：页面隐藏时要用 sendBeacon，keepalive 与 beacon 都不能带自定义头；
 * 路径固定同源，不随选中主机走远程代理。返回是否已送达，供调用方决定是否写本地兜底。
 */
export const sendLogDuckLogs = async (
  entries: LogDuckLogInput[]
): Promise<boolean> => {
  if (entries.length === 0) return true
  try {
    const response = await fetch(ApiPath.logduckLogs, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entries),
      keepalive: true,
      credentials: "same-origin",
    })
    return response.ok
  } catch {
    return false
  }
}

/** 页面隐藏 / 卸载时的甩出路径；返回是否成功交给浏览器发送。 */
export const sendLogDuckLogsBeacon = (entries: LogDuckLogInput[]): boolean => {
  if (entries.length === 0) return true
  if (typeof navigator === "undefined" || !navigator.sendBeacon) return false
  const blob = new Blob([JSON.stringify(entries)], {
    type: "application/json",
  })
  return navigator.sendBeacon(ApiPath.logduckLogs, blob)
}
