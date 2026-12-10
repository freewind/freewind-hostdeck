import { Button } from "@web/components/ui/button"
import { Spinner } from "@web/components/ui/spinner"
import type { ComponentProps, ReactNode } from "react"

type ActionButtonProps = ComponentProps<typeof Button> & {
  /** 动作进行中：按钮不可重复点击，并显示加载指示。 */
  busy?: boolean
  /** 进行态文案；不传则保留原内容，避免按钮宽度跳动。 */
  busyLabel?: ReactNode
}

/**
 * 发起异步动作的按钮。
 *
 * 只用官方 Button 与 Spinner 组合，不改组件源码；busy 期间禁用并把状态暴露给辅助技术。
 */
export const ActionButton = ({
  busy = false,
  busyLabel,
  disabled,
  children,
  ...props
}: ActionButtonProps) => (
  <Button {...props} disabled={disabled || busy} aria-busy={busy || undefined}>
    {busy ? <Spinner aria-hidden /> : null}
    {busy && busyLabel !== undefined ? busyLabel : children}
  </Button>
)
