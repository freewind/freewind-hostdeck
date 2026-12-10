import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@web/components/ui/resizable"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { type ReactNode, useState } from "react"
import type { Layout } from "react-resizable-panels"

const STORAGE_KEY = "hostdeck.desktop-main-width-percent"
const DEFAULT_MAIN_PERCENT = 100
const MIN_MAIN_WIDTH_PX = 320
const MAIN_PANEL_ID = "main"
const SPACER_PANEL_ID = "spacer"

const clampMainPercent = (value: number): number => {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_MAIN_PERCENT
  return Math.min(100, Math.max(10, Math.round(value * 10) / 10))
}

export const readStoredMainPercent = (): number => {
  if (typeof window === "undefined") return DEFAULT_MAIN_PERCENT
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_MAIN_PERCENT
    return clampMainPercent(Number(raw))
  } catch {
    return DEFAULT_MAIN_PERCENT
  }
}

export const saveStoredMainPercent = (percent: number): void => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clampMainPercent(percent)))
  } catch {
    // 禁用存储时忽略持久化
  }
}

type DesktopResizableShellProps = {
  children: ReactNode
}

/**
 * 桌面端最外层左右可拖拽分栏：主应用放在左栏，右栏仅作空白调节区，
 * 方便在宽屏下把页面收窄浏览与操作；移动端保持全屏直出。
 */
export const DesktopResizableShell = ({
  children,
}: DesktopResizableShellProps) => {
  const isDesktop = useIsDesktop()
  const [defaultMainPercent] = useState(readStoredMainPercent)

  if (!isDesktop) {
    return <>{children}</>
  }

  const handleLayoutChanged = (layout: Layout): void => {
    const nextPercent = layout[MAIN_PANEL_ID]
    if (typeof nextPercent === "number") {
      saveStoredMainPercent(nextPercent)
    }
  }

  return (
    <div className="h-svh w-full overflow-hidden">
      <ResizablePanelGroup
        orientation="horizontal"
        onLayoutChanged={handleLayoutChanged}
      >
        <ResizablePanel
          id={MAIN_PANEL_ID}
          defaultSize={`${defaultMainPercent}%`}
          minSize={MIN_MAIN_WIDTH_PX}
          className="min-h-0 min-w-0 overflow-hidden [contain:layout]"
        >
          {children}
        </ResizablePanel>
        <ResizableHandle
          withHandle
          aria-label="调整主界面宽度"
          className="w-1.5 bg-muted/60 transition-colors hover:bg-muted data-[separator=active]:bg-primary/40"
        />
        <ResizablePanel
          id={SPACER_PANEL_ID}
          defaultSize={`${100 - defaultMainPercent}%`}
          minSize="0%"
          className="bg-muted/25"
        />
      </ResizablePanelGroup>
    </div>
  )
}
