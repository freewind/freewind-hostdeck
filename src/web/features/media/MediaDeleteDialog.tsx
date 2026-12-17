import { ConfirmMenu } from "@web/components/custom/ConfirmMenu"

type MediaDeleteDialogProps = {
  open: boolean
  permanent?: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  busy?: boolean
}

export const MediaDeleteDialog = ({
  open,
  permanent = false,
  onOpenChange,
  onConfirm,
  busy = false,
}: MediaDeleteDialogProps) => (
  <ConfirmMenu
    open={open}
    onOpenChange={onOpenChange}
    actionText={permanent ? "删除" : "回收"}
    variant="destructive"
    busy={busy}
    onConfirm={() => void onConfirm()}
  />
)

export const MediaDeleteDirectoryDialog = ({
  open,
  permanent = false,
  onOpenChange,
  onConfirm,
  busy = false,
}: MediaDeleteDialogProps) => (
  <ConfirmMenu
    open={open}
    onOpenChange={onOpenChange}
    actionText={permanent ? "删除目录" : "回收目录"}
    variant="destructive"
    busy={busy}
    onConfirm={() => void onConfirm()}
  />
)
