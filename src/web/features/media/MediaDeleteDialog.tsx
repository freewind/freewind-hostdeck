import type { MediaItem } from "@shared/api-contract"
import { ConfirmPopover } from "@web/components/custom/ConfirmPopover"

type MediaDeleteDialogProps = {
  open: boolean
  items: MediaItem[]
  permanent?: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  busy?: boolean
}

export const MediaDeleteDialog = ({
  open,
  items,
  permanent = false,
  onOpenChange,
  onConfirm,
  busy = false,
}: MediaDeleteDialogProps) => (
  <ConfirmPopover
    open={open}
    onOpenChange={onOpenChange}
    title={
      permanent
        ? `永久删除选中的 ${items.length} 个文件？`
        : `回收选中的 ${items.length} 个文件？`
    }
    description={
      <>
        {permanent
          ? "删除后无法恢复，以下文件将从配置目录及索引中永久移除："
          : "以下文件将移入系统废纸篓，并从媒体索引中移除："}
        <ul className="mt-2 max-h-48 overflow-y-auto rounded-md border p-2 text-xs">
          {items.map((item) => (
            <li key={item.id} className="py-0.5 break-all">
              {item.name}
            </li>
          ))}
        </ul>
      </>
    }
    actionText={permanent ? "删除" : "回收"}
    variant="destructive"
    busy={busy}
    onConfirm={() => void onConfirm()}
  />
)

type MediaDeleteDirectoryDialogProps = {
  open: boolean
  title: string
  dirPath: string
  itemCount: number
  permanent?: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  busy?: boolean
}

export const MediaDeleteDirectoryDialog = ({
  open,
  title,
  dirPath,
  itemCount,
  permanent = false,
  onOpenChange,
  onConfirm,
  busy = false,
}: MediaDeleteDirectoryDialogProps) => (
  <ConfirmPopover
    open={open}
    onOpenChange={onOpenChange}
    title={permanent ? "从磁盘永久删除该目录？" : "回收该目录到废纸篓？"}
    description={
      <>
        {permanent
          ? `删除后无法恢复，将从磁盘永久移除该目录及其中的全部文件与子目录（当前索引包含 ${itemCount} 项媒体文件）：`
          : `将把该目录及其中的全部文件与子目录移入系统废纸篓（当前索引包含 ${itemCount} 项媒体文件）：`}
        <div className="mt-2 space-y-1 rounded-md border bg-muted/40 p-2.5 text-xs">
          <div className="font-medium break-all">{title}</div>
          <div className="font-mono text-[11px] text-muted-foreground break-all">
            {dirPath}
          </div>
        </div>
      </>
    }
    actionText={permanent ? "删除目录" : "回收目录"}
    variant="destructive"
    busy={busy}
    onConfirm={() => void onConfirm()}
  />
)
