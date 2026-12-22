import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@freewind-ui/primitives/resizable"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { type ReactNode, useState } from "react"
import type { GroupProps } from "react-resizable-panels"

const STORAGE_KEY = "hostdeck.desktop-main-width-percent"
const DEFAULT_SPACER_WIDTH_PX = 100
const MIN_MAIN_WIDTH_PX = 320
const MAIN_PANEL_ID = "main"
const SPACER_PANEL_ID = "spacer"

const clampMainPercent = (value: number): number | undefined => {
  if (!Number.isFinite(value) || value <= 0) return undefined
  return Math.min(100, Math.max(10, Math.round(value * 10) / 10))
}

export const readStoredMainPercent = (): number | undefined => {
  if (typeof window === "undefined") return undefined
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return undefined
    return clampMainPercent(Number(raw))
  } catch {
    return undefined
  }
}

export const saveStoredMainPercent = (percent: number): void => {
  if (typeof window === "undefined") return
  const clamped = clampMainPercent(percent)
  if (clamped === undefined) return
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clamped))
  } catch {
    // 禁用存储时忽略持久化
  }
}

type DesktopResizableShellProps = {
  children: ReactNode
}

/**
 * 桌面端最外层左右可拖拽分栏：主应用放在左栏，右栏仅作空白调节区。
 * 初次访问时右栏默认保留 100px，用户拖拽后的比例会持久化到 localStorage。
 */
export const DesktopResizableShell = ({
  children,
}: DesktopResizableShellProps) => {
  const isDesktop = useIsDesktop()
  const [storedMainPercent] = useState(readStoredMainPercent)

  if (!isDesktop) {
    return <>{children}</>
  }

  const handleLayoutChanged: NonNullable<GroupProps["onLayoutChanged"]> = (
    layout,
    meta
  ) => {
    // 仅在用户主动拖拽或键盘调整后持久化，避免初始挂载把默认 100px 提前固化成百分比。
    if (!meta.isUserInteraction) return
    const nextLayout = meta.requestedLayout ?? layout
    const nextPercent = nextLayout[MAIN_PANEL_ID]
    if (typeof nextPercent === "number") {
      saveStoredMainPercent(nextPercent)
    }
  }

  const mainDefaultSize =
    storedMainPercent !== undefined ? `${storedMainPercent}%` : undefined
  const spacerDefaultSize =
    storedMainPercent !== undefined
      ? `${Math.round((100 - storedMainPercent) * 10) / 10}%`
      : DEFAULT_SPACER_WIDTH_PX

  return (
    <div className="h-svh w-full overflow-hidden">
      <ResizablePanelGroup
        orientation="horizontal"
        onLayoutChanged={handleLayoutChanged}
      >
        <ResizablePanel
          id={MAIN_PANEL_ID}
          defaultSize={mainDefaultSize}
          minSize={MIN_MAIN_WIDTH_PX}
          className="min-h-0 min-w-0 overflow-hidden [contain:layout]"
        >
          {children}
        </ResizablePanel>
        <ResizableHandle
          withHandle
          aria-label="调整主界面宽度"
          className="transition-colors after:w-2 hover:bg-foreground/30 data-[separator=active]:bg-primary"
        />
        <ResizablePanel
          id={SPACER_PANEL_ID}
          defaultSize={spacerDefaultSize}
          minSize="0%"
          className="bg-muted/30"
        />
      </ResizablePanelGroup>
    </div>
  )
}
