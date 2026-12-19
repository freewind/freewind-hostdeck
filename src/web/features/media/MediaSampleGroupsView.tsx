import type { MediaItem, MediaSamplesMapItem } from "@shared/api-contract"
import {
  mediaSampleThumbUrl,
  mediaStreamUrl,
  mediaThumbUrl,
} from "@shared/client-api"
import { formatBytes } from "@shared/format"
import { formatDurationSec } from "@shared/media"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Button } from "@web/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import {
  Check,
  Download,
  Folder,
  Heart,
  MoreHorizontal,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react"
import { type MouseEvent, useMemo, useRef, useState } from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { MediaDirectoryDropdownMenuItems } from "./MediaDirectoryMenuItems"
import { MediaGridCard } from "./MediaGridCard"
import {
  MediaSamplePreviewDialog,
  type MediaSamplePreviewState,
} from "./MediaSamplePreviewDialog"
import { MediaThumbImage } from "./MediaThumbImage"
import type { MediaDirectoryGroup } from "./VirtualMediaView"

type SampleViewRow =
  | {
      kind: "dir-header"
      key: string
      group: MediaDirectoryGroup<MediaItem>
    }
  | {
      kind: "video-sample"
      key: string
      item: MediaItem
      sample: MediaSamplesMapItem
    }
  | {
      kind: "media-row"
      key: string
      items: MediaItem[]
    }

type MediaSampleGroupsViewProps = {
  items: MediaItem[]
  directoryGroups?: MediaDirectoryGroup<MediaItem>[]
  groupByDirectory?: boolean
  sampleMap: Map<string, MediaSamplesMapItem>
  selectedSet: Set<string>
  columns: number
  showFileName?: boolean
  currentMusicId?: string | null
  playing?: boolean
  isTrash?: boolean
  resolveItem?: (item: MediaItem) => MediaItem
  onOpenItem: (item: MediaItem, event: MouseEvent) => void
  onToggleSelect: (item: MediaItem, event: MouseEvent) => void
  onToggleFavorite?: (item: MediaItem) => void
  onTrashItem?: (item: MediaItem) => void
  onRestoreItem?: (item: MediaItem) => void
  onPermanentDeleteItem?: (item: MediaItem) => void
  onRefreshDirectory?: () => void
  onUpdateDirectoryData?: (group: MediaDirectoryGroup<MediaItem>) => void
  updatingDirPath?: string | null
  onGenerateDirectoryVideoSamples?: (
    group: MediaDirectoryGroup<MediaItem>
  ) => void
  generatingSamplesDirPath?: string | null
  onDeleteDirectory?: (
    group: MediaDirectoryGroup<MediaItem>,
    permanent: boolean
  ) => void
  canDeleteDirectory?: (group: MediaDirectoryGroup<MediaItem>) => boolean
}

const pushSectionRows = (
  result: SampleViewRow[],
  sectionItems: readonly MediaItem[],
  sampleMap: Map<string, MediaSamplesMapItem>,
  clampedCols: number,
  keyPrefix: string
) => {
  let buffer: MediaItem[] = []
  let rowIndex = 0
  const flushBuffer = () => {
    for (let i = 0; i < buffer.length; i += clampedCols) {
      const chunk = buffer.slice(i, i + clampedCols)
      const first = chunk[0]
      if (first) {
        result.push({
          kind: "media-row",
          key: `${keyPrefix}row:${rowIndex}:${first.id}`,
          items: chunk,
        })
        rowIndex += 1
      }
    }
    buffer = []
  }

  for (const item of sectionItems) {
    const sample = item.kind === "videos" ? sampleMap.get(item.path) : undefined
    // 只有带样图的视频才拆成「视频 + 样图」独立块；无样图视频、图片、音乐保持原样网格
    if (sample && sample.files.length > 0) {
      flushBuffer()
      result.push({
        kind: "video-sample",
        key: `${keyPrefix}video:${item.id}`,
        item,
        sample,
      })
    } else {
      buffer.push(item)
    }
  }
  flushBuffer()
}

export const MediaSampleGroupsView = ({
  items,
  directoryGroups,
  groupByDirectory = false,
  sampleMap,
  selectedSet,
  columns,
  showFileName = false,
  currentMusicId = null,
  playing = false,
  isTrash = false,
  resolveItem,
  onOpenItem,
  onToggleSelect,
  onToggleFavorite,
  onTrashItem,
  onRestoreItem,
  onPermanentDeleteItem,
  onRefreshDirectory,
  onUpdateDirectoryData,
  updatingDirPath = null,
  onGenerateDirectoryVideoSamples,
  generatingSamplesDirPath = null,
  onDeleteDirectory,
  canDeleteDirectory,
}: MediaSampleGroupsViewProps) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [previewState, setPreviewState] =
    useState<MediaSamplePreviewState | null>(null)

  const clampedCols = Math.max(2, Math.min(8, columns))

  const rows = useMemo<SampleViewRow[]>(() => {
    const result: SampleViewRow[] = []
    if (groupByDirectory && directoryGroups) {
      for (const group of directoryGroups) {
        result.push({
          kind: "dir-header",
          key: `dir:${group.dirPath}`,
          group,
        })
        pushSectionRows(
          result,
          group.items,
          sampleMap,
          clampedCols,
          `dir:${group.dirPath}:`
        )
      }
    } else {
      pushSectionRows(result, items, sampleMap, clampedCols, "")
    }
    return result
  }, [groupByDirectory, directoryGroups, items, sampleMap, clampedCols])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const row = rows[index]
      if (row?.kind === "dir-header") return 44
      if (row?.kind === "video-sample") return 280
      return 180
    },
    overscan: 6,
  })

  const gridStyle = {
    gridTemplateColumns: `repeat(${clampedCols}, minmax(0, 1fr))`,
  }

  return (
    <>
      <div ref={scrollRef} className="h-full overflow-y-auto px-3 py-2 sm:px-4">
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            position: "relative",
            width: "100%",
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index]
            if (!row) return null

            if (row.kind === "dir-header") {
              const { group } = row
              const isUpdating = updatingDirPath === group.dirPath
              const isGenerating = generatingSamplesDirPath === group.dirPath
              const canDelete = canDeleteDirectory
                ? canDeleteDirectory(group)
                : false
              return (
                <div
                  key={row.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="pt-2 pb-1.5"
                >
                  <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-2.5 py-1.5">
                    <Folder
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span
                      title={group.dirPath}
                      className="min-w-0 flex-1 truncate text-sm font-medium"
                    >
                      {group.title}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {group.items.length} 项
                    </Badge>
                    {onRefreshDirectory ||
                    onUpdateDirectoryData ||
                    onGenerateDirectoryVideoSamples ||
                    onDeleteDirectory ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`更多操作：${group.title}`}
                            />
                          }
                        >
                          <MoreHorizontal className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <MediaDirectoryDropdownMenuItems
                            onRefresh={onRefreshDirectory}
                            onUpdateData={
                              onUpdateDirectoryData
                                ? () => onUpdateDirectoryData(group)
                                : undefined
                            }
                            updating={isUpdating}
                            onGenerateVideoSamples={
                              onGenerateDirectoryVideoSamples
                                ? () => onGenerateDirectoryVideoSamples(group)
                                : undefined
                            }
                            generatingSamples={isGenerating}
                            deleteDisabled={!canDelete}
                            onRecycle={
                              onDeleteDirectory
                                ? () => onDeleteDirectory(group, false)
                                : undefined
                            }
                            onPermanentDelete={
                              onDeleteDirectory
                                ? () => onDeleteDirectory(group, true)
                                : undefined
                            }
                          />
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                </div>
              )
            }

            if (row.kind === "media-row") {
              return (
                <div
                  key={row.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="pb-2"
                >
                  <div className="grid gap-2" style={gridStyle}>
                    {row.items.map((rawItem) => {
                      const item = resolveItem ? resolveItem(rawItem) : rawItem
                      return (
                        <MediaGridCard
                          key={item.id}
                          item={item}
                          selected={selectedSet.has(item.id)}
                          isCurrentMusic={
                            item.kind === "music" && currentMusicId === item.id
                          }
                          playing={playing}
                          showFileName={showFileName}
                          onOpen={(event) => onOpenItem(item, event)}
                          onToggleSelect={(event) =>
                            onToggleSelect(item, event)
                          }
                          onToggleFavorite={
                            isTrash || !onToggleFavorite
                              ? undefined
                              : () => onToggleFavorite(item)
                          }
                        />
                      )
                    })}
                  </div>
                </div>
              )
            }

            const item = resolveItem ? resolveItem(row.item) : row.item
            const { sample } = row
            const sampleFiles = sample.files
            const selected = selectedSet.has(item.id)
            return (
              <div
                key={row.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                className="pb-3"
              >
                <div
                  className={`overflow-hidden rounded-md border bg-card ${
                    selected ? "ring-2 ring-primary ring-offset-1" : ""
                  }`}
                >
                  {/* 组头：显示视频文件名、样图张数、大小与时长 */}
                  <div className="flex items-center gap-2 border-b bg-muted/35 px-3 py-2">
                    <button
                      type="button"
                      aria-label={`选择 ${item.name}`}
                      aria-pressed={selected}
                      onClick={(event) => onToggleSelect(item, event)}
                      className={`flex size-5 shrink-0 items-center justify-center rounded border transition ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/40 text-transparent hover:border-foreground"
                      }`}
                    >
                      <Check className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(event) => onOpenItem(item, event)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium">
                          {item.name}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {sampleFiles.length} 张样图
                        </Badge>
                      </div>
                    </button>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatBytes(item.size)}
                      {item.durationSec !== null
                        ? ` · ${formatDurationSec(item.durationSec)}`
                        : ""}
                    </span>
                  </div>

                  {/* 组内网格：第 1 格为视频本体，后续为该视频的托管样图 */}
                  <div className="grid gap-1.5 p-2" style={gridStyle}>
                    <button
                      type="button"
                      aria-label={`播放 ${item.name}`}
                      onClick={(event) => onOpenItem(item, event)}
                      className="group relative aspect-video cursor-pointer overflow-hidden rounded border bg-muted/30 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MediaThumbImage
                        url={mediaThumbUrl(item.id)}
                        alt={item.name}
                        className="size-full object-cover transition duration-200 group-hover:scale-[1.03]"
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                        <span className="flex size-9 items-center justify-center rounded-full bg-black/60 shadow">
                          <Play className="size-4 fill-current" />
                        </span>
                      </span>
                      <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        视频
                      </span>
                    </button>

                    {sampleFiles.map((fileName, idx) => (
                      <button
                        key={fileName}
                        type="button"
                        aria-label={`预览 ${item.name} 样图 ${idx + 1}`}
                        onClick={() =>
                          setPreviewState({
                            title: item.name,
                            subtitle: item.path,
                            fingerprint: sample.fingerprint,
                            files: sampleFiles,
                            index: idx,
                          })
                        }
                        className="group relative aspect-video cursor-pointer overflow-hidden rounded border bg-muted/30 transition hover:ring-2 hover:ring-primary"
                      >
                        <MediaThumbImage
                          url={mediaSampleThumbUrl(
                            sample.fingerprint,
                            fileName
                          )}
                          alt={`${item.name} 样图 ${idx + 1}`}
                          className="size-full object-cover transition duration-200 group-hover:scale-[1.03]"
                        />
                        <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/60 px-1 font-mono text-[10px] text-white tabular-nums">
                          {idx + 1}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* 组尾操作栏：只针对视频文件本身 */}
                  <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-2 py-1">
                    {isTrash ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => onRestoreItem?.(item)}
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          <span>恢复</span>
                        </Button>
                        <Button
                          nativeButton={false}
                          variant="ghost"
                          size="xs"
                          aria-label={`下载 ${item.name}`}
                          render={
                            <a
                              href={mediaStreamUrl(item.id, true)}
                              download={item.name}
                            />
                          }
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          <span>下载</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="text-destructive hover:text-destructive"
                          onClick={() => onPermanentDeleteItem?.(item)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          <span>彻底删除</span>
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-pressed={item.favorite}
                          onClick={() => onToggleFavorite?.(item)}
                        >
                          <Heart
                            className={`size-3.5 ${
                              item.favorite ? "fill-red-500 text-red-500" : ""
                            }`}
                            aria-hidden="true"
                          />
                          <span>{item.favorite ? "已收藏" : "收藏"}</span>
                        </Button>
                        <Button
                          nativeButton={false}
                          variant="ghost"
                          size="xs"
                          aria-label={`下载 ${item.name}`}
                          render={
                            <a
                              href={mediaStreamUrl(item.id, true)}
                              download={item.name}
                            />
                          }
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          <span>下载</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => onTrashItem?.(item)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          <span>回收</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <MediaSamplePreviewDialog
        state={previewState}
        onChange={setPreviewState}
      />
    </>
  )
}
