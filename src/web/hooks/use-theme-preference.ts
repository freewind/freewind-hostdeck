import type { ThemePreference } from "@freewind-ui/components/theme-toggle"
import { useSyncExternalStore } from "react"

export const THEME_STORAGE_KEY = "hostdeck.theme"

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)"

const listeners = new Set<() => void>()

const isThemePreference = (value: unknown): value is ThemePreference =>
  value === "light" || value === "dark" || value === "system"

export const readThemePreference = (): ThemePreference => {
  if (typeof window === "undefined") return "system"
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemePreference(raw) ? raw : "system"
  } catch {
    return "system"
  }
}

export const setThemePreference = (next: ThemePreference): void => {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next)
  } catch {
    // 禁用存储时仍通知当前页面切换主题
  }
  for (const listener of listeners) listener()
}

const subscribeThemePreference = (onChange: () => void): (() => void) => {
  listeners.add(onChange)
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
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

const readSystemPrefersDark = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(DARK_MEDIA_QUERY).matches

const subscribeSystemPrefersDark = (onChange: () => void): (() => void) => {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {}
  }
  const mq = window.matchMedia(DARK_MEDIA_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

/** 读取并订阅持久化的主题偏好（light / dark / system，默认跟随系统）。 */
export const useThemePreference = (): ThemePreference =>
  useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    () => "system"
  )

/** 将主题偏好解析为实际生效的明暗模式，并在 system 模式下持续监听系统切换。 */
export const useResolvedTheme = (pref: ThemePreference): "light" | "dark" => {
  const systemDark = useSyncExternalStore(
    subscribeSystemPrefersDark,
    readSystemPrefersDark,
    () => false
  )
  if (pref === "light" || pref === "dark") return pref
  return systemDark ? "dark" : "light"
}
