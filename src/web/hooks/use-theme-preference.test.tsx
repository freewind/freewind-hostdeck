// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  setThemePreference,
  THEME_STORAGE_KEY,
  useResolvedTheme,
  useThemePreference,
} from "./use-theme-preference"

type MediaListener = (event: MediaQueryListEvent) => void

let systemDark = false
const mediaListeners = new Set<MediaListener>()

const emitSystemDark = (next: boolean) => {
  systemDark = next
  const event = {
    matches: next,
    media: "(prefers-color-scheme: dark)",
  } as MediaQueryListEvent
  for (const listener of mediaListeners) listener(event)
}

const Probe = () => {
  const pref = useThemePreference()
  const resolved = useResolvedTheme(pref)
  return (
    <div>
      <span data-testid="pref">{pref}</span>
      <span data-testid="resolved">{resolved}</span>
    </div>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  systemDark = false
  mediaListeners.clear()
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query === "(prefers-color-scheme: dark)" ? systemDark : false
      },
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: (_type: string, listener: MediaListener) => {
        mediaListeners.add(listener)
      },
      removeEventListener: (_type: string, listener: MediaListener) => {
        mediaListeners.delete(listener)
      },
      dispatchEvent: vi.fn(),
    })),
  })
})

afterEach(() => {
  cleanup()
})

describe("useThemePreference / useResolvedTheme", () => {
  it("默认跟随系统，初始与系统切换都会即时生效", () => {
    systemDark = true
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("dark")

    act(() => {
      emitSystemDark(false)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("light")

    act(() => {
      emitSystemDark(true)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("dark")
  })

  it("手动选择 light/dark 后持久化到 localStorage 且不随系统切换改变", () => {
    render(<Probe />)
    act(() => {
      setThemePreference("dark")
    })
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
    expect(screen.getByTestId("pref").textContent).toBe("dark")
    expect(screen.getByTestId("resolved").textContent).toBe("dark")

    act(() => {
      emitSystemDark(false)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("dark")

    act(() => {
      setThemePreference("system")
    })
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("light")
  })

  it("挂载时读取 localStorage 中持久化的偏好，非法值按 system 处理", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark")
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("dark")
    expect(screen.getByTestId("resolved").textContent).toBe("dark")

    cleanup()
    window.localStorage.setItem(THEME_STORAGE_KEY, "invalid")
    systemDark = true
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("dark")
  })
})
