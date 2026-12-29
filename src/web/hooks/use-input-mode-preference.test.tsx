// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  INPUT_MODE_STORAGE_KEY,
  setInputModePreference,
  useInputModePreference,
  useResolvedInputMode,
} from "./use-input-mode-preference"

type MediaListener = (event: MediaQueryListEvent) => void

let coarsePointer = false
const mediaListeners = new Set<MediaListener>()

const emitCoarsePointer = (next: boolean) => {
  coarsePointer = next
  const event = {
    matches: next,
    media: "(pointer: coarse)",
  } as MediaQueryListEvent
  for (const listener of mediaListeners) listener(event)
}

const Probe = () => {
  const pref = useInputModePreference()
  const resolved = useResolvedInputMode(pref)
  return (
    <div>
      <span data-testid="pref">{pref}</span>
      <span data-testid="resolved">{resolved}</span>
    </div>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  coarsePointer = false
  mediaListeners.clear()
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query === "(pointer: coarse)" ? coarsePointer : false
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

describe("useInputModePreference / useResolvedInputMode", () => {
  it("默认跟随设备，初始与设备指针变化都会即时生效", () => {
    coarsePointer = true
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("touch")

    act(() => {
      emitCoarsePointer(false)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("pointer")

    act(() => {
      emitCoarsePointer(true)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("touch")
  })

  it("手动选择 pointer/touch 后持久化到 localStorage 且不随设备变化改变", () => {
    render(<Probe />)
    act(() => {
      setInputModePreference("touch")
    })
    expect(window.localStorage.getItem(INPUT_MODE_STORAGE_KEY)).toBe("touch")
    expect(screen.getByTestId("pref").textContent).toBe("touch")
    expect(screen.getByTestId("resolved").textContent).toBe("touch")

    act(() => {
      emitCoarsePointer(false)
    })
    expect(screen.getByTestId("resolved").textContent).toBe("touch")

    act(() => {
      setInputModePreference("system")
    })
    expect(window.localStorage.getItem(INPUT_MODE_STORAGE_KEY)).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("pointer")
  })

  it("挂载时读取 localStorage 中持久化的偏好，非法值按 system 处理", () => {
    window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, "touch")
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("touch")
    expect(screen.getByTestId("resolved").textContent).toBe("touch")

    cleanup()
    window.localStorage.setItem(INPUT_MODE_STORAGE_KEY, "invalid")
    coarsePointer = true
    render(<Probe />)
    expect(screen.getByTestId("pref").textContent).toBe("system")
    expect(screen.getByTestId("resolved").textContent).toBe("touch")
  })
})
