import type { MediaItem, MediaSamplesMapItem } from "@shared/api-contract"
import {
  mediaSampleFileUrl,
  mediaStreamUrl,
  mediaThumbUrl,
} from "@shared/client-api"
import { formatBytes } from "@shared/format"
import { formatDurationSec } from "@shared/media"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Button } from "@web/components/ui/button"
import { Check, Download, Heart, Play, RotateCcw, Trash2 } from "lucide-react"
import { type MouseEvent, useRef, useState } from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  MediaSamplePreviewDialog,
  type MediaSamplePreviewState,
} from "./MediaSamplePreviewDialog"
import { MediaThumbImage } from "./MediaThumbImage"

type MediaSampleGroupsViewProps = {
  items: MediaItem[]
  sampleMap: Map<string, MediaSamplesMapItem>
  selectedSet: Set<string>
  columns: number
  isTrash?: boolean
  onOpenItem: (item: MediaItem, event: MouseEvent) => void
  onToggleSelect: (item: MediaItem, event: MouseEvent) => void
  onToggleFavorite?: (item: MediaItem) => void
  onTrashItem?: (item: MediaItem) => void
  onRestoreItem?: (item: MediaItem) => void
  onPermanentDeleteItem?: (item: MediaItem) => void
}

export const MediaSampleGroupsView = ({
  items,
  sampleMap,
  selectedSet,
  columns,
  isTrash = false,
  onOpenItem,
  onToggleSelect,
  onToggleFavorite,
  onTrashItem,
  onRestoreItem,
  onPermanentDeleteItem,
}: MediaSampleGroupsViewProps) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [previewState, setPreviewState] =
    useState<MediaSamplePreviewState | null>(null)

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 280,
    overscan: 6,
  })

  const gridStyle = {
    gridTemplateColumns: `repeat(${Math.max(2, Math.min(8, columns))}, minmax(0, 1fr))`,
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
            const item = items[virtualRow.index]
            if (!item) return null
            const selected = selectedSet.has(item.id)
            const sample =
              item.kind === "videos" ? sampleMap.get(item.path) : undefined
            const sampleFiles = sample?.files ?? []
            return (
              <div
                key={item.id}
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
                  {/* 组头：像目录分组一样显示视频文件名、基础信息与样图张数 */}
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
                        {sample ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {sampleFiles.length} 张样图
                          </Badge>
                        ) : item.kind === "videos" ? (
                          <Badge variant="outline" className="text-[10px]">
                            暂无样图
                          </Badge>
                        ) : null}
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
                      aria-label={
                        item.kind === "photos"
                          ? `预览 ${item.name}`
                          : `播放 ${item.name}`
                      }
                      onClick={(event) => onOpenItem(item, event)}
                      className="group relative aspect-video cursor-pointer overflow-hidden rounded border bg-muted/30 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {item.kind !== "music" ? (
                        <MediaThumbImage
                          url={mediaThumbUrl(item.id)}
                          alt={item.name}
                          className="size-full object-cover transition duration-200 group-hover:scale-[1.03]"
                        />
                      ) : null}
                      {item.kind === "videos" ? (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                          <span className="flex size-9 items-center justify-center rounded-full bg-black/60 shadow">
                            <Play className="size-4 fill-current" />
                          </span>
                        </span>
                      ) : null}
                      <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        视频
                      </span>
                    </button>

                    {sample
                      ? sampleFiles.map((fileName, idx) => (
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
                            <img
                              src={mediaSampleFileUrl(
                                sample.fingerprint,
                                fileName
                              )}
                              alt={`${item.name} 样图 ${idx + 1}`}
                              loading="lazy"
                              className="size-full object-cover transition duration-200 group-hover:scale-[1.03]"
                            />
                            <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/60 px-1 font-mono text-[10px] text-white tabular-nums">
                              {idx + 1}
                            </span>
                          </button>
                        ))
                      : null}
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
