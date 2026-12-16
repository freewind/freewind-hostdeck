import { Button } from "@web/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@web/components/ui/popover"
import { LoaderCircle } from "lucide-react"
import { type ReactNode, useRef, useState } from "react"

type AnchorRect = {
  left: number
  top: number
  width: number
  height: number
}

type PointerAnchor = {
  rect: AnchorRect
  at: number
}

let pointerAnchor: PointerAnchor | null = null
let pointerListenerInstalled = false

const installPointerAnchor = () => {
  if (pointerListenerInstalled || typeof document === "undefined") return
  pointerListenerInstalled = true
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target || target.closest('[data-slot="popover-content"]')) return
      const interactive = target.closest(
        'button,[role="menuitem"],[role="button"],[role="switch"],a,input,select,textarea'
      )
      const rect = (interactive ?? target).getBoundingClientRect()
      pointerAnchor = {
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        at: Date.now(),
      }
    },
    true
  )
}

const captureAnchor = (): AnchorRect => {
  if (typeof document !== "undefined") {
    if (pointerAnchor && Date.now() - pointerAnchor.at < 2000) {
      return pointerAnchor.rect
    }
    const active = document.activeElement
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !active.closest('[data-slot="popover-content"]')
    ) {
      const rect = active.getBoundingClientRect()
      if (rect.width > 0 || rect.height > 0) {
        return {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        }
      }
    }
  }
  return { left: 16, top: 56, width: 1, height: 1 }
}

export type ConfirmPopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** 按钮上展示真实动作动词，例如“删除”“卸载”“结束进程”。 */
  actionText: string
  variant?: "default" | "destructive"
  busy?: boolean
  onConfirm: () => void | Promise<void>
  children?: ReactNode
  align?: "start" | "center" | "end"
}

/**
 * 就地二次确认：锚定在触发操作附近弹出 Shadcn Popover。
 * 弹层内只保留一个确认按钮，关闭依赖点击外部或 Esc，不再放取消等文字按钮。
 */
export const ConfirmPopover = ({
  open,
  onOpenChange,
  title,
  description,
  actionText,
  variant = "default",
  busy = false,
  onConfirm,
  children,
  align = "start",
}: ConfirmPopoverProps) => {
  installPointerAnchor()
  const [pending, setPending] = useState(false)
  const anchorRef = useRef<AnchorRect>({
    left: 16,
    top: 56,
    width: 1,
    height: 1,
  })
  const wasOpenRef = useRef(false)

  if (open && !wasOpenRef.current) {
    anchorRef.current = captureAnchor()
  }
  wasOpenRef.current = open

  const locked = busy || pending

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && locked) return
    onOpenChange(nextOpen)
  }

  const handleConfirm = async () => {
    if (locked) return
    const result = onConfirm()
    if (result && typeof (result as Promise<void>).then === "function") {
      setPending(true)
      try {
        await result
      } catch {
        // 失败时保持弹层打开，交给调用方展示失败原因。
      } finally {
        setPending(false)
      }
    }
  }

  const rect = anchorRef.current

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            style={{
              position: "fixed",
              left: rect.left,
              top: rect.top,
              width: Math.max(1, rect.width),
              height: Math.max(1, rect.height),
              opacity: 0,
              pointerEvents: "none",
              border: 0,
              padding: 0,
            }}
          />
        }
      />
      <PopoverContent
        side="bottom"
        align={align}
        sideOffset={6}
        className="w-72 max-w-[calc(100vw-1rem)] p-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-col gap-2">
          <div className="text-sm font-medium text-foreground">{title}</div>
          {description ? (
            <div className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
              {description}
            </div>
          ) : null}
          {children}
          <div className="flex justify-end pt-0.5">
            <Button
              type="button"
              size="sm"
              variant={variant === "destructive" ? "destructive" : "default"}
              disabled={locked}
              onClick={() => void handleConfirm()}
            >
              {pending ? <LoaderCircle className="animate-spin" /> : null}
              {actionText}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
