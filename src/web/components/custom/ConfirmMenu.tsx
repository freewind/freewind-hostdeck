import {
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@web/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { cn } from "cn"
import { Check, LoaderCircle } from "lucide-react"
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
      if (!target || target.closest('[data-slot="dropdown-menu-content"]')) {
        return
      }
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
      !active.closest('[data-slot="dropdown-menu-content"]')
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

const confirmItemClass = (variant: "default" | "destructive") =>
  cn(
    "cursor-pointer justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold whitespace-nowrap [&_svg]:!text-current",
    variant === "destructive"
      ? "bg-destructive text-white hover:bg-destructive/90 focus:bg-destructive/90 focus:text-white data-highlighted:bg-destructive/90 data-highlighted:text-white"
      : "bg-foreground text-background hover:bg-foreground/90 focus:bg-foreground/90 focus:text-background data-highlighted:bg-foreground/90 data-highlighted:text-background"
  )

export type ConfirmMenuProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 按钮上展示真实动作动词，例如“删除”“卸载”“结束进程”。 */
  actionText: string
  variant?: "default" | "destructive"
  busy?: boolean
  disabled?: boolean
  onConfirm: () => unknown
}

/**
 * 独立操作二次确认：锚定在触发控件附近自适应弹出紧凑气泡（PopConfirm 风格）。
 * 仅保留单个高对比度反色动作按钮与后置确认勾图标，点击外部或 Esc 关闭。
 */
export const ConfirmMenu = ({
  open,
  onOpenChange,
  actionText,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
}: ConfirmMenuProps) => {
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

  const locked = busy || pending || disabled

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && locked) return
    onOpenChange(nextOpen)
  }

  const handleConfirm = async () => {
    if (locked) return
    const result = onConfirm()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true)
      try {
        await result
      } catch {
        // 失败时保持菜单打开，交给调用方展示失败原因。
      } finally {
        setPending(false)
      }
    }
  }

  const rect = anchorRef.current

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger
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
      <DropdownMenuContent
        side="top"
        sideOffset={6}
        className="w-auto min-w-0 p-1.5"
      >
        <DropdownMenuItem
          disabled={locked}
          closeOnClick={false}
          className={confirmItemClass(variant)}
          onClick={() => void handleConfirm()}
        >
          {actionText}
          {pending ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Check aria-hidden="true" />
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export type ConfirmSubmenuProps = Omit<
  ConfirmMenuProps,
  "open" | "onOpenChange"
> & {
  /** 二级菜单触发项内容，例如图标与动作名。 */
  children: ReactNode
}

/**
 * 已在 DropdownMenu 中的待确认动作：二级菜单内仅弹出单个高对比度反色确认按钮。
 */
export const ConfirmSubmenu = ({
  actionText,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
  children,
}: ConfirmSubmenuProps) => {
  const [pending, setPending] = useState(false)
  const locked = busy || pending || disabled

  const handleConfirm = async () => {
    if (locked) return
    const result = onConfirm()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true)
      try {
        await result
      } catch {
        // 失败处理由调用方负责。
      } finally {
        setPending(false)
      }
    }
  }

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        disabled={disabled}
        className={
          variant === "destructive"
            ? "text-destructive focus:text-destructive"
            : undefined
        }
      >
        {children}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-auto min-w-0 p-1.5">
        <DropdownMenuItem
          disabled={locked}
          className={confirmItemClass(variant)}
          onClick={() => void handleConfirm()}
        >
          {actionText}
          {pending ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Check aria-hidden="true" />
          )}
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export type ConfirmContextSubmenuProps = Omit<
  ConfirmSubmenuProps,
  "children"
> & {
  children: ReactNode
}

/** ContextMenu（右键菜单）中的待确认动作：二级菜单内仅弹出单个高对比度反色确认按钮。 */
export const ConfirmContextSubmenu = ({
  actionText,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
  children,
}: ConfirmContextSubmenuProps) => {
  const [pending, setPending] = useState(false)
  const locked = busy || pending || disabled

  const handleConfirm = async () => {
    if (locked) return
    const result = onConfirm()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true)
      try {
        await result
      } catch {
        // 失败处理由调用方负责。
      } finally {
        setPending(false)
      }
    }
  }

  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger
        disabled={disabled}
        className={
          variant === "destructive"
            ? "text-destructive focus:text-destructive"
            : undefined
        }
      >
        {children}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-auto min-w-0 p-1.5">
        <ContextMenuItem
          disabled={locked}
          className={confirmItemClass(variant)}
          onClick={() => void handleConfirm()}
        >
          {actionText}
          {pending ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Check aria-hidden="true" />
          )}
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
