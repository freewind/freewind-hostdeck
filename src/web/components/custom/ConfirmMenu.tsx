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
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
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

export type ConfirmMenuProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** 按钮上展示真实动作动词，例如“删除”“卸载”“结束进程”。 */
  actionText: string
  variant?: "default" | "destructive"
  busy?: boolean
  disabled?: boolean
  onConfirm: () => unknown
  children?: ReactNode
  align?: "start" | "center" | "end"
}

const ConfirmBody = ({
  title,
  description,
  children,
}: Pick<ConfirmMenuProps, "title" | "description" | "children">) => (
  <>
    <div className="px-2.5 py-2">
      <div className="text-sm font-medium text-foreground">{title}</div>
      {description ? (
        <div className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
          {description}
        </div>
      ) : null}
    </div>
    {children}
    <DropdownMenuSeparator />
  </>
)

/**
 * 独立危险操作确认：锚定在触发控件附近弹出的 DropdownMenu。
 * 菜单内只保留一个展示真实动作的菜单项，点击外部或 Esc 关闭。
 */
export const ConfirmMenu = ({
  open,
  onOpenChange,
  title,
  description,
  actionText,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
  children,
  align = "start",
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
        side="bottom"
        align={align}
        sideOffset={6}
        className="w-72 max-w-[calc(100vw-1rem)] p-1.5"
      >
        <ConfirmBody title={title} description={description}>
          {children}
        </ConfirmBody>
        <DropdownMenuItem
          variant={variant === "destructive" ? "destructive" : "default"}
          disabled={locked}
          closeOnClick={false}
          onClick={() => void handleConfirm()}
        >
          {pending ? <LoaderCircle className="animate-spin" /> : null}
          {actionText}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export type ConfirmSubmenuProps = Omit<
  ConfirmMenuProps,
  "open" | "onOpenChange" | "align"
> & {
  /** 二级菜单触发项内容，例如图标与动作名。 */
  children: ReactNode
}

/**
 * 已在 DropdownMenu 中的待确认动作：直接在原菜单项的二级菜单里展示说明与真实动作项。
 */
export const ConfirmSubmenu = ({
  title,
  description,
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
      <DropdownMenuSubContent className="w-72 max-w-[calc(100vw-1rem)] p-1.5">
        <div className="px-2.5 py-2">
          <div className="text-sm font-medium text-foreground">{title}</div>
          {description ? (
            <div className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant={variant === "destructive" ? "destructive" : "default"}
          disabled={locked}
          onClick={() => void handleConfirm()}
        >
          {pending ? <LoaderCircle className="animate-spin" /> : null}
          {actionText}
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

/** ContextMenu（右键菜单）中的待确认动作：同样在二级菜单内展示说明与真实动作项。 */
export const ConfirmContextSubmenu = ({
  title,
  description,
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
      <ContextMenuSubContent className="w-72 max-w-[calc(100vw-1rem)] p-1.5">
        <div className="px-2.5 py-2">
          <div className="text-sm font-medium text-foreground">{title}</div>
          {description ? (
            <div className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        <DropdownMenuSeparator />
        <ContextMenuItem
          variant={variant === "destructive" ? "destructive" : "default"}
          disabled={locked}
          onClick={() => void handleConfirm()}
        >
          {pending ? <LoaderCircle className="animate-spin" /> : null}
          {actionText}
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
