import { DialogContent } from "@freewind-ui/primitives/dialog"
import { cn } from "cn"
import type { ComponentProps } from "react"

export type WideDialogSize = "md" | "lg" | "xl" | "wide" | "full"
export type WideDialogLayout = "scroll" | "flex"

const WIDE_DIALOG_SIZE_CLASSES: Record<WideDialogSize, string> = {
  md: "sm:max-w-2xl",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-4xl",
  wide: "sm:max-w-5xl",
  full: "sm:max-w-[calc(100vw-3rem)]",
}

const WIDE_DIALOG_LAYOUT_CLASSES: Record<WideDialogLayout, string> = {
  scroll: "max-h-[88svh] overflow-y-auto",
  flex: "flex max-h-[88svh] flex-col gap-3 overflow-hidden",
}

export type WideDialogContentProps = Omit<
  ComponentProps<typeof DialogContent>,
  "size"
> & {
  size?: WideDialogSize
  layout?: WideDialogLayout
}

/**
 * 项目统一的宽 Dialog 内容容器：复用 Freewind UI DialogContent。
 */
export const WideDialogContent = ({
  size = "wide",
  layout = "scroll",
  className,
  ...props
}: WideDialogContentProps) => (
  <DialogContent
    variant={size === "full" ? "fullscreen" : "default"}
    size={size === "wide" || size === "xl" ? "lg" : "md"}
    className={cn(
      "w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)]",
      WIDE_DIALOG_SIZE_CLASSES[size],
      WIDE_DIALOG_LAYOUT_CLASSES[layout],
      className
    )}
    {...props}
  />
)
