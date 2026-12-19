import {
  RecycleContextMenuItems,
  RecycleDropdownMenuItems,
} from "@web/components/custom/RecycleActionButton"
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from "@web/components/ui/context-menu"
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@web/components/ui/dropdown-menu"
import { Clapperboard, DatabaseZap, Image, RefreshCw } from "lucide-react"

export type MediaDirectoryMenuItemsProps = {
  onRefresh?: () => void
  refreshing?: boolean
  onUpdateData?: () => void
  updating?: boolean
  onGenerateVideoSamples?: () => void
  generatingSamples?: boolean
  videoSamplesDisabled?: boolean
  videoSamplesLabel?: string
  onPrewarmThumbs?: () => void
  prewarmingThumbs?: boolean
  prewarmThumbsLabel?: string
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
  onGenerateVideoSamples,
  generatingSamples = false,
  videoSamplesDisabled = false,
  videoSamplesLabel,
  onPrewarmThumbs,
  prewarmingThumbs = false,
  prewarmThumbsLabel,
  onRecycle,
  onPermanentDelete,
  deleteDisabled = false,
  recycleLabel,
  permanentLabel,
}: MediaDirectoryMenuItemsProps) => {
  const hasTopActions = Boolean(
    onRefresh || onUpdateData || onGenerateVideoSamples || onPrewarmThumbs
  )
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
      {onGenerateVideoSamples ? (
        <DropdownMenuItem
          disabled={generatingSamples || videoSamplesDisabled}
          onClick={onGenerateVideoSamples}
        >
          <Clapperboard />
          {generatingSamples
            ? "生成样图中…"
            : (videoSamplesLabel ?? "生成视频样图")}
        </DropdownMenuItem>
      ) : null}
      {onPrewarmThumbs ? (
        <DropdownMenuItem disabled={prewarmingThumbs} onClick={onPrewarmThumbs}>
          <Image />
          {prewarmingThumbs
            ? "启动缩略图中…"
            : (prewarmThumbsLabel ?? "生成缩略图")}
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
  onGenerateVideoSamples,
  generatingSamples = false,
  videoSamplesDisabled = false,
  videoSamplesLabel,
  onRecycle,
  onPermanentDelete,
  deleteDisabled = false,
  recycleLabel,
  permanentLabel,
}: MediaDirectoryMenuItemsProps) => {
  const hasTopActions = Boolean(
    onRefresh || onUpdateData || onGenerateVideoSamples
  )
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
      {onGenerateVideoSamples ? (
        <ContextMenuItem
          disabled={generatingSamples || videoSamplesDisabled}
          onClick={onGenerateVideoSamples}
        >
          <Clapperboard />
          {generatingSamples
            ? "生成样图中…"
            : (videoSamplesLabel ?? "生成视频样图")}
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
