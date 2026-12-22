import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { Button } from "@freewind-ui/primitives/button"
import {
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@freewind-ui/primitives/context-menu"
import {
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import { cn } from "cn"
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

type EventDetails = { cancel: () => void }

const DEFAULT_ANCHOR: AnchorRect = { left: 16, top: 56, width: 1, height: 1 }

/**
 * 气泡本体与各类菜单弹层的插槽：点击这些区域内的确认/取消按钮时，
 * 不能再覆盖已捕获的锚点，否则气泡会跳位。
 */
const POPUP_SLOT_SELECTOR = [
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="confirm-menu-content"]',
].join(",")

let pointerAnchor: PointerAnchor | null = null
let pointerListenerInstalled = false

const installPointerAnchor = () => {
  if (pointerListenerInstalled || typeof document === "undefined") return
  pointerListenerInstalled = true
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target || target.closest(POPUP_SLOT_SELECTOR)) {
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
      !active.closest(POPUP_SLOT_SELECTOR)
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
  return DEFAULT_ANCHOR
}

/** 已带「确认」前缀的动作文案不再重复拼接，避免出现「确认确认删除」。 */
const confirmButtonLabel = (actionText: string) =>
  actionText.startsWith("确认") ? actionText : `确认${actionText}`

/** 尖角与弹层同底色，只保留朝外两侧描边，靠 data-side 自适应翻转。 */
const arrowClass = cn(
  "absolute size-2.5 rotate-45 border-border bg-popover",
  "data-[side=bottom]:-top-[5px] data-[side=bottom]:border-t data-[side=bottom]:border-l",
  "data-[side=top]:-bottom-[5px] data-[side=top]:border-r data-[side=top]:border-b",
  "data-[side=left]:-right-[5px] data-[side=left]:border-t data-[side=left]:border-r",
  "data-[side=right]:-left-[5px] data-[side=right]:border-b data-[side=right]:border-l"
)

const useConfirmAction = ({
  busy = false,
  disabled = false,
  onConfirm,
}: Pick<ConfirmMenuProps, "busy" | "disabled" | "onConfirm">) => {
  const [pending, setPending] = useState(false)
  const locked = busy || pending || disabled

  const confirm = async () => {
    if (locked) return
    const result = onConfirm()
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(true)
      try {
        await result
      } catch {
        // 失败时保持确认界面打开，交给调用方展示原因。
      } finally {
        setPending(false)
      }
    }
  }

  return { pending, locked, confirm }
}

type ConfirmPromptProps = {
  question: string
  actionText: string
  variant: "default" | "destructive"
  pending: boolean
  locked: boolean
  onCancel: () => void
  onConfirm: () => void
}

const ConfirmPrompt = ({
  question,
  actionText,
  variant,
  pending,
  locked,
  onCancel,
  onConfirm,
}: ConfirmPromptProps) => (
  <>
    <p className="max-w-56 text-sm leading-snug font-medium break-all">
      {question}
    </p>
    <div className="flex justify-end gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={locked}
        onClick={onCancel}
      >
        取消
      </Button>
      <Button
        type="button"
        variant={variant === "destructive" ? "destructive" : "default"}
        size="sm"
        disabled={locked}
        onClick={onConfirm}
      >
        {pending ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : null}
        {confirmButtonLabel(actionText)}
      </Button>
    </div>
  </>
)

export type ConfirmMenuProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 按钮上展示真实动作动词，例如“删除”“卸载”“结束进程”。 */
  actionText: string
  /** 覆盖默认问句标题，用于写明本次操作的具体对象。 */
  title?: string
  variant?: "default" | "destructive"
  busy?: boolean
  disabled?: boolean
  onConfirm: () => unknown
}

/**
 * 独立操作二次确认：锚定在触发控件附近、带描边尖角的气泡，第一行问句标题，
 * 第二行取消与确认动作双按钮。点击外部或 Esc 关闭，提交中锁定全部操作。
 */
export const ConfirmMenu = ({
  open,
  onOpenChange,
  actionText,
  title,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
}: ConfirmMenuProps) => {
  installPointerAnchor()
  const { pending, locked, confirm } = useConfirmAction({
    busy,
    disabled,
    onConfirm,
  })
  const anchorRef = useRef<AnchorRect>(DEFAULT_ANCHOR)
  const wasOpenRef = useRef(false)

  if (open && !wasOpenRef.current) {
    anchorRef.current = captureAnchor()
  }
  wasOpenRef.current = open

  const handleOpenChange = (nextOpen: boolean, details: EventDetails) => {
    if (!nextOpen && locked) {
      details.cancel()
      return
    }
    onOpenChange(nextOpen)
  }

  const rect = anchorRef.current

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger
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
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          className="isolate z-50"
          side="top"
          sideOffset={8}
          collisionPadding={8}
          arrowPadding={8}
        >
          <PopoverPrimitive.Popup
            data-slot="confirm-menu-content"
            className="flex w-auto max-w-[min(18rem,calc(100vw-1rem))] flex-col gap-2 rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-md outline-hidden"
          >
            <ConfirmPrompt
              question={title ?? `确认${actionText}？`}
              actionText={actionText}
              variant={variant}
              pending={Boolean(busy) || pending}
              locked={locked}
              onCancel={() => onOpenChange(false)}
              onConfirm={() => void confirm()}
            />
            <PopoverPrimitive.Arrow className={arrowClass} />
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

export type ConfirmSubmenuProps = Omit<
  ConfirmMenuProps,
  "open" | "onOpenChange"
> & {
  /** 二级菜单触发项内容，例如图标与动作名。 */
  children: ReactNode
}

/** DropdownMenu 内的待确认动作：问句标题 + 取消与确认双按钮。 */
export const ConfirmSubmenu = ({
  actionText,
  title,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
  children,
}: ConfirmSubmenuProps) => {
  const { pending, locked, confirm } = useConfirmAction({
    busy,
    disabled,
    onConfirm,
  })
  const [open, setOpen] = useState(false)

  const handleOpenChange = (nextOpen: boolean, details: EventDetails) => {
    if (!nextOpen && locked) {
      details.cancel()
      return
    }
    setOpen(nextOpen)
  }

  return (
    <DropdownMenuSub open={open} onOpenChange={handleOpenChange}>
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
        <div className="flex flex-col gap-2 p-1">
          <ConfirmPrompt
            question={title ?? `确认${actionText}？`}
            actionText={actionText}
            variant={variant}
            pending={Boolean(busy) || pending}
            locked={locked}
            onCancel={() => setOpen(false)}
            onConfirm={() => {
              setOpen(false)
              void confirm()
            }}
          />
        </div>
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

/** ContextMenu（右键菜单）中的待确认动作：问句标题 + 取消与确认双按钮。 */
export const ConfirmContextSubmenu = ({
  actionText,
  title,
  variant = "default",
  busy = false,
  disabled = false,
  onConfirm,
  children,
}: ConfirmContextSubmenuProps) => {
  const { pending, locked, confirm } = useConfirmAction({
    busy,
    disabled,
    onConfirm,
  })
  const [open, setOpen] = useState(false)

  const handleOpenChange = (nextOpen: boolean, details: EventDetails) => {
    if (!nextOpen && locked) {
      details.cancel()
      return
    }
    setOpen(nextOpen)
  }

  return (
    <ContextMenuSub open={open} onOpenChange={handleOpenChange}>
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
        <div className="flex flex-col gap-2 p-1">
          <ConfirmPrompt
            question={title ?? `确认${actionText}？`}
            actionText={actionText}
            variant={variant}
            pending={Boolean(busy) || pending}
            locked={locked}
            onCancel={() => setOpen(false)}
            onConfirm={() => {
              setOpen(false)
              void confirm()
            }}
          />
        </div>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}
