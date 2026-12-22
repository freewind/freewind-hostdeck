import { Button, type ButtonProps } from "@freewind-ui/primitives/button"
import type { ReactNode } from "react"

type ActionButtonProps = Omit<ButtonProps, "loading" | "loadingLabel"> & {
  /** 动作进行中：按钮不可重复点击，并显示加载指示。 */
  busy?: boolean
  /** 进行态文案；不传则保留原内容，避免按钮宽度跳动。 */
  busyLabel?: ReactNode
}

/**
 * 发起异步动作的按钮：直接复用 Freewind UI Button 的 loading / loadingLabel。
 */
export const ActionButton = ({
  busy = false,
  busyLabel,
  ...props
}: ActionButtonProps) => (
  <Button {...props} loading={busy} loadingLabel={busyLabel} />
)
