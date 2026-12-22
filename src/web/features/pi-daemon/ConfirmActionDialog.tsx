import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { ReactNode } from "react"

type ConfirmActionDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: ReactNode
  confirmLabel: string
  busyLabel?: string
  busy?: boolean
  destructive?: boolean
  onConfirm: () => void
}

/**
 * 危险动作二次确认：用官方 AlertDialog 写清目标与影响，按钮用动作化文案。
 * 提交中禁用确认与取消，避免重复提交。
 */
export const ConfirmActionDialog = (props: ConfirmActionDialogProps) => (
  <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{props.title}</AlertDialogTitle>
        <AlertDialogDescription className="space-y-2 text-left">
          {props.description}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={props.busy}>取消</AlertDialogCancel>
        <AlertDialogAction
          variant={props.destructive ? "destructive" : "default"}
          disabled={props.busy}
          aria-busy={props.busy || undefined}
          onClick={props.onConfirm}
        >
          {props.busy ? <Spinner aria-hidden="true" /> : null}
          {props.busy && props.busyLabel !== undefined
            ? props.busyLabel
            : props.confirmLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
)
