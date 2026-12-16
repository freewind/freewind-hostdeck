import {
  ConfirmContextSubmenu,
  ConfirmSubmenu,
} from "@web/components/custom/ConfirmMenu"
import { Button } from "@web/components/ui/button"
import { ContextMenuItem } from "@web/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { cn } from "@web/lib/utils"
import { ChevronDown, Trash2 } from "lucide-react"
import type { ReactNode } from "react"

export type PermanentConfirmCopy = {
  title: ReactNode
  description?: ReactNode
}

export type RecycleMenuItemsProps = {
  /** 回收项文案，默认“回收”。 */
  recycleLabel?: string
  /** 真实删除项文案，默认“删除”。 */
  permanentLabel?: string
  disabled?: boolean
  onRecycle?: () => void
  onPermanentDelete?: () => void
  /** 提供后在菜单项二级菜单中就地确认并直接执行永久删除。 */
  permanentConfirm?: PermanentConfirmCopy
}

/**
 * 可复用的 DropdownMenu 回收 + 真实删除菜单项组。
 */
export const RecycleDropdownMenuItems = ({
  recycleLabel = "回收",
  permanentLabel = "删除",
  disabled = false,
  onRecycle,
  onPermanentDelete,
  permanentConfirm,
}: RecycleMenuItemsProps) => (
  <>
    {onRecycle ? (
      <DropdownMenuItem disabled={disabled} onClick={onRecycle}>
        <Trash2 />
        {recycleLabel}
      </DropdownMenuItem>
    ) : null}
    {onPermanentDelete ? (
      permanentConfirm ? (
        <ConfirmSubmenu
          title={permanentConfirm.title}
          description={permanentConfirm.description}
          actionText={permanentLabel.replace(/^确认/, "")}
          variant="destructive"
          disabled={disabled}
          onConfirm={onPermanentDelete}
        >
          <Trash2 />
          {permanentLabel}
        </ConfirmSubmenu>
      ) : (
        <DropdownMenuItem
          variant="destructive"
          disabled={disabled}
          onClick={onPermanentDelete}
        >
          <Trash2 />
          {permanentLabel}
        </DropdownMenuItem>
      )
    ) : null}
  </>
)

/**
 * 可复用的 ContextMenu（右键菜单）回收 + 真实删除菜单项组。
 */
export const RecycleContextMenuItems = ({
  recycleLabel = "回收",
  permanentLabel = "删除",
  disabled = false,
  onRecycle,
  onPermanentDelete,
  permanentConfirm,
}: RecycleMenuItemsProps) => (
  <>
    {onRecycle ? (
      <ContextMenuItem disabled={disabled} onClick={onRecycle}>
        <Trash2 />
        {recycleLabel}
      </ContextMenuItem>
    ) : null}
    {onPermanentDelete ? (
      permanentConfirm ? (
        <ConfirmContextSubmenu
          title={permanentConfirm.title}
          description={permanentConfirm.description}
          actionText={permanentLabel.replace(/^确认/, "")}
          variant="destructive"
          disabled={disabled}
          onConfirm={onPermanentDelete}
        >
          <Trash2 />
          {permanentLabel}
        </ConfirmContextSubmenu>
      ) : (
        <ContextMenuItem
          variant="destructive"
          disabled={disabled}
          onClick={onPermanentDelete}
        >
          <Trash2 />
          {permanentLabel}
        </ContextMenuItem>
      )
    ) : null}
  </>
)

type RecycleActionButtonProps = {
  /** 主按钮文案，默认“回收”。 */
  label?: string
  /** 下拉菜单中永久删除项文案，默认“删除”。 */
  permanentLabel?: string
  /** 下拉触发按钮的可访问名称。 */
  menuAriaLabel?: string
  size?: "xs" | "sm"
  variant?: "outline" | "destructive"
  disabled?: boolean
  className?: string
  onRecycle: () => void
  onPermanentDelete: () => void
}

/**
 * 统一的「回收 + 下拉真实删除」分体按钮：
 * 主按钮点击执行回收（移入废纸篓），右侧下拉菜单提供真实永久删除入口。
 */
export const RecycleActionButton = ({
  label = "回收",
  permanentLabel = "删除",
  menuAriaLabel = "更多回收与删除选项",
  size = "sm",
  variant = "outline",
  disabled = false,
  className,
  onRecycle,
  onPermanentDelete,
}: RecycleActionButtonProps) => {
  const iconClass = size === "xs" ? "size-3" : "size-3.5"
  const outlineDangerClass =
    variant === "outline" ? "text-destructive hover:text-destructive" : ""

  return (
    <div className={cn("inline-flex items-center", className)}>
      <Button
        type="button"
        variant={variant}
        size={size}
        disabled={disabled}
        onClick={onRecycle}
        className={cn("gap-1 rounded-r-none border-r-0", outlineDangerClass)}
      >
        <Trash2 className={iconClass} aria-hidden="true" />
        <span>{label}</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant={variant}
              size={size}
              disabled={disabled}
              aria-label={menuAriaLabel}
              className={cn("rounded-l-none px-1.5", outlineDangerClass)}
            />
          }
        >
          <ChevronDown className={iconClass} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <RecycleDropdownMenuItems
            recycleLabel={label}
            permanentLabel={permanentLabel}
            disabled={disabled}
            onRecycle={onRecycle}
            onPermanentDelete={onPermanentDelete}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
