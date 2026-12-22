import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@freewind-ui/primitives/context-menu"
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  RecycleContextMenuItems,
  RecycleDropdownMenuItems,
} from "@web/components/custom/RecycleActionButton"
import { DatabaseZap, RefreshCw } from "lucide-react"

export type MediaDirectoryMenuItemsProps = {
  onRefresh?: () => void
  refreshing?: boolean
  onUpdateData?: () => void
  updating?: boolean
  onRecycle?: () => void
  onPermanentDelete?: () => void
  deleteDisabled?: boolean
  recycleLabel?: string
  permanentLabel?: string
}

export const MediaDirectoryDropdownMenuItems = ({
  onRefresh,
  refreshing = false,
  onUpdateData,
  updating = false,
  onRecycle,
  onPermanentDelete,
  deleteDisabled = false,
  recycleLabel,
  permanentLabel,
}: MediaDirectoryMenuItemsProps) => {
  const hasTopActions = Boolean(onRefresh || onUpdateData)
  const hasDeleteActions = Boolean(onRecycle || onPermanentDelete)

  return (
    <>
      {onRefresh ? (
        <DropdownMenuItem disabled={refreshing || updating} onClick={onRefresh}>
          <RefreshCw />
          刷新
        </DropdownMenuItem>
      ) : null}
      {onUpdateData ? (
        <DropdownMenuItem disabled={updating} onClick={onUpdateData}>
          <DatabaseZap />
          {updating ? "更新数据中…" : "更新数据"}
        </DropdownMenuItem>
      ) : null}
      {hasTopActions && hasDeleteActions ? <DropdownMenuSeparator /> : null}
      {hasDeleteActions ? (
        <RecycleDropdownMenuItems
          recycleLabel={
            recycleLabel ?? (deleteDisabled ? "根目录不可回收" : "回收")
          }
          permanentLabel={
            permanentLabel ?? (deleteDisabled ? "根目录不可删除" : "删除")
          }
          disabled={deleteDisabled}
          onRecycle={onRecycle}
          onPermanentDelete={onPermanentDelete}
        />
      ) : null}
    </>
  )
}

export const MediaDirectoryContextMenuItems = ({
  onRefresh,
  refreshing = false,
  onUpdateData,
  updating = false,
  onRecycle,
  onPermanentDelete,
  deleteDisabled = false,
  recycleLabel,
  permanentLabel,
}: MediaDirectoryMenuItemsProps) => {
  const hasTopActions = Boolean(onRefresh || onUpdateData)
  const hasDeleteActions = Boolean(onRecycle || onPermanentDelete)

  return (
    <>
      {onRefresh ? (
        <ContextMenuItem disabled={refreshing || updating} onClick={onRefresh}>
          <RefreshCw />
          刷新
        </ContextMenuItem>
      ) : null}
      {onUpdateData ? (
        <ContextMenuItem disabled={updating} onClick={onUpdateData}>
          <DatabaseZap />
          {updating ? "更新数据中…" : "更新数据"}
        </ContextMenuItem>
      ) : null}
      {hasTopActions && hasDeleteActions ? <ContextMenuSeparator /> : null}
      {hasDeleteActions ? (
        <RecycleContextMenuItems
          recycleLabel={
            recycleLabel ?? (deleteDisabled ? "根目录不可回收" : "回收")
          }
          permanentLabel={
            permanentLabel ?? (deleteDisabled ? "根目录不可删除" : "删除")
          }
          disabled={deleteDisabled}
          onRecycle={onRecycle}
          onPermanentDelete={onPermanentDelete}
        />
      ) : null}
    </>
  )
}
