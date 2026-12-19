import { DialogContent } from "@web/components/ui/dialog"
import { cn } from "cn"
import type { ComponentProps } from "react"

export type WideDialogSize = "md" | "lg" | "xl" | "wide" | "full"
export type WideDialogLayout = "scroll" | "flex"

/**
 * 桌面端宽弹窗尺寸表：
 * base-mira 的 `.cn-dialog-content` 在 CSS 层写了 `sm:max-w-sm`，
 * 普通 utility 无法覆盖，因此这里统一使用 Tailwind `!` 重要修饰符。
 */
const WIDE_DIALOG_SIZE_CLASSES: Record<WideDialogSize, string> = {
  md: "sm:max-w-2xl!",
  lg: "sm:max-w-3xl!",
  xl: "sm:max-w-4xl!",
  wide: "sm:max-w-5xl!",
  full: "sm:max-w-[calc(100vw-3rem)]!",
}

/**
 * `.cn-dialog-content` 默认是 `grid`，`flex` 布局同样需要 `!` 才能让内部滚动区生效。
 */
const WIDE_DIALOG_LAYOUT_CLASSES: Record<WideDialogLayout, string> = {
  scroll: "max-h-[88svh] overflow-y-auto",
  flex: "flex! max-h-[88svh] flex-col! gap-3 overflow-hidden",
}

export type WideDialogContentProps = ComponentProps<typeof DialogContent> & {
  /** 桌面端宽度档位，默认 `wide`（max-w-5xl）。 */
  size?: WideDialogSize
  /** `scroll` 整窗滚动；`flex` 适合顶部筛选栏固定 + 内部列表独立滚动。 */
  layout?: WideDialogLayout
}

/**
 * 项目统一的宽 Dialog 内容容器（不修改官方 shadcn 源码）。
 * 手机端自动保留左右安全留白（`max-w-[calc(100vw-1.5rem)]!`）。
 */
export const WideDialogContent = ({
  size = "wide",
  layout = "scroll",
  className,
  ...props
}: WideDialogContentProps) => (
  <DialogContent
    className={cn(
      "w-[calc(100vw-1.5rem)]! max-w-[calc(100vw-1.5rem)]!",
      WIDE_DIALOG_SIZE_CLASSES[size],
      WIDE_DIALOG_LAYOUT_CLASSES[layout],
      className
    )}
    {...props}
  />
)
