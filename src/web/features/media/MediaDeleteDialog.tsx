import type { MediaItem } from "@shared/api-contract"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"

type MediaDeleteDialogProps = {
  open: boolean
  items: MediaItem[]
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  busy?: boolean
}

export const MediaDeleteDialog = ({
  open,
  items,
  onOpenChange,
  onConfirm,
  busy = false,
}: MediaDeleteDialogProps) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          从磁盘删除选中的 {items.length} 个文件？
        </AlertDialogTitle>
        <AlertDialogDescription>
          删除后无法恢复，以下文件将从配置目录及索引中永久移除：
        </AlertDialogDescription>
      </AlertDialogHeader>
      <ul className="max-h-48 overflow-y-auto rounded-md border p-2 text-xs">
        {items.map((item) => (
          <li key={item.id} className="py-0.5 break-all">
            {item.name}
          </li>
        ))}
      </ul>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
        <ActionButton
          variant="destructive"
          busy={busy}
          busyLabel="删除中…"
          onClick={() => void onConfirm()}
        >
          确认删除
        </ActionButton>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
)
