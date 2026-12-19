import type { CleanupDeleteMode, CleanupItem } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"

type CleanupConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: CleanupItem[]
  mode: CleanupDeleteMode
  estimatedBytes: number
  unknownSizeCount: number
  hasMediumRisk: boolean
  busy: boolean
  onConfirm: () => void
}

const PREVIEW_LIMIT = 8

export const CleanupConfirmDialog = ({
  open,
  onOpenChange,
  items,
  mode,
  estimatedBytes,
  unknownSizeCount,
  hasMediumRisk,
  busy,
  onConfirm,
}: CleanupConfirmDialogProps) => {
  const isPermanent = mode === "permanent"
  const previewItems = items.slice(0, PREVIEW_LIMIT)
  const remaining = Math.max(0, items.length - previewItems.length)
  const actionLabel = isPermanent
    ? `永久删除 ${items.length} 项`
    : `移到废纸篓 ${items.length} 项`

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isPermanent ? "确认永久删除所选垃圾？" : "确认移到废纸篓？"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            即将{isPermanent ? "永久删除" : "移到废纸篓"}{" "}
            <strong className="text-foreground">{items.length}</strong> 项，
            {estimatedBytes > 0 ? (
              <>
                预计释放{" "}
                <strong className="text-foreground">
                  {formatBytes(estimatedBytes)}
                </strong>
                {unknownSizeCount > 0
                  ? `（另有 ${unknownSizeCount} 项尚未测出体积）`
                  : ""}
              </>
            ) : (
              "当前已选项尚未测出体积"
            )}
            。
            {isPermanent
              ? " 永久删除无法撤销，但项目构建产物与缓存通常可重新编译或下载。"
              : " 移到废纸篓后不会立刻释放磁盘空间，需手动清空废纸篓。"}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {hasMediumRisk ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            包含「应用与 IDE
            缓存」（中风险）：清理后部分应用可能需要重新建立索引或加载缓存。
          </div>
        ) : null}

        <div className="max-h-48 overflow-y-auto rounded-md border bg-muted/40 p-2.5 font-mono text-xs">
          <div className="flex flex-col gap-1">
            {previewItems.map((item) => (
              <div
                key={item.path}
                className="flex items-center justify-between gap-2"
              >
                <span className="min-w-0 truncate" title={item.path}>
                  {item.path}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {item.sizeBytes !== null ? formatBytes(item.sizeBytes) : "—"}
                </span>
              </div>
            ))}
            {remaining > 0 ? (
              <div className="pt-1 text-muted-foreground">
                … 另有 {remaining} 项
              </div>
            ) : null}
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || items.length === 0}
            variant={isPermanent ? "destructive" : "default"}
            onClick={(event) => {
              event.preventDefault()
              onConfirm()
            }}
          >
            {busy ? "正在提交…" : actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
