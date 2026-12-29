import type { InputModePreference } from "@freewind-ui/components/input-mode-toggle"
import { detectInputMode } from "@freewind-ui/input-mode"
import type { InputMode } from "@freewind-ui/utils"
import { useSyncExternalStore } from "react"

export const INPUT_MODE_STORAGE_KEY = "hostdeck.input-mode"

const COARSE_POINTER_QUERY = "(pointer: coarse)"

const listeners = new Set<() => void>()

const isInputModePreference = (value: unknown): value is InputModePreference =>
  value === "pointer" || value === "touch" || value === "system"

export const readInputModePreference = (): InputModePreference => {
  if (typeof window === "undefined") return "system"
  try {
    const raw = window.localStorage.getItem(INPUT_MODE_STORAGE_KEY)
    return isInputModePreference(raw) ? raw : "system"
  } catch {
    return "system"
  }
}

export const setInputModePreference = (next: InputModePreference): void => {
  try {
    window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, next)
  } catch {
    // 禁用存储时仍通知当前页面切换交互模式
  }
  for (const listener of listeners) listener()
}

const subscribeInputModePreference = (onChange: () => void): (() => void) => {
  listeners.add(onChange)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === INPUT_MODE_STORAGE_KEY) {
      onChange()
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage)
  }
  return () => {
    listeners.delete(onChange)
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage)
    }
  }
}

const subscribeSystemInputMode = (onChange: () => void): (() => void) => {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {}
  }
  const mq = window.matchMedia(COARSE_POINTER_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

/** 读取并订阅持久化的交互端偏好（pointer / touch / system，默认跟随设备）。 */
export const useInputModePreference = (): InputModePreference =>
  useSyncExternalStore(
    subscribeInputModePreference,
    readInputModePreference,
    () => "system"
  )

/** 将交互端偏好解析为实际生效的输入模式，并在 system 模式下持续监听设备指针能力变化。 */
export const useResolvedInputMode = (pref: InputModePreference): InputMode => {
  const systemMode = useSyncExternalStore<InputMode>(
    subscribeSystemInputMode,
    detectInputMode,
    () => "pointer"
  )
  if (pref === "pointer" || pref === "touch") return pref
  return systemMode
}
