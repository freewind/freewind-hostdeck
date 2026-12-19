import type { MediaItem, MediaSamplesMapItem } from "@shared/api-contract"
import { mediaSampleFileUrl, mediaThumbUrl } from "@shared/client-api"
import { formatBytes } from "@shared/format"
import { formatDurationSec } from "@shared/media"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Check, Heart, Play } from "lucide-react"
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
  onOpenItem: (item: MediaItem, event: MouseEvent) => void
  onToggleSelect: (item: MediaItem, event: MouseEvent) => void
  onToggleFavorite?: (item: MediaItem, event: MouseEvent) => void
}

export const MediaSampleGroupsView = ({
  items,
  sampleMap,
  selectedSet,
  onOpenItem,
  onToggleSelect,
  onToggleFavorite,
}: MediaSampleGroupsViewProps) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [previewState, setPreviewState] =
    useState<MediaSamplePreviewState | null>(null)

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 180,
    overscan: 6,
  })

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
                className="pb-2.5"
              >
                <div
                  className={`rounded-md border bg-card p-2.5 ${
                    selected ? "ring-2 ring-primary ring-offset-1" : ""
                  }`}
                >
                  <div className="flex items-center gap-2.5">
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
                      aria-label={
                        item.kind === "photos"
                          ? `预览 ${item.name}`
                          : `播放 ${item.name}`
                      }
                      onClick={(event) => onOpenItem(item, event)}
                      className="relative h-14 w-20 shrink-0 cursor-pointer overflow-hidden rounded border bg-muted/30"
                    >
                      {item.kind !== "music" ? (
                        <MediaThumbImage
                          url={mediaThumbUrl(item.id)}
                          alt={item.name}
                          className="size-full object-cover"
                        />
                      ) : null}
                      {item.kind === "videos" ? (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                          <Play className="size-4 fill-current" />
                        </span>
                      ) : null}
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
                            {sample.files.length} 张样图
                          </Badge>
                        ) : item.kind === "videos" ? (
                          <Badge variant="outline" className="text-[10px]">
                            暂无样图
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {formatBytes(item.size)}
                        {item.durationSec !== null
                          ? ` · ${formatDurationSec(item.durationSec)}`
                          : ""}
                      </div>
                    </button>

                    {onToggleFavorite ? (
                      <button
                        type="button"
                        aria-label={
                          item.favorite
                            ? `取消收藏 ${item.name}`
                            : `收藏 ${item.name}`
                        }
                        aria-pressed={item.favorite}
                        onClick={(event) => {
                          event.stopPropagation()
                          onToggleFavorite(item, event)
                        }}
                        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted"
                      >
                        <Heart
                          className={`size-4 ${
                            item.favorite ? "fill-red-500 text-red-500" : ""
                          }`}
                        />
                      </button>
                    ) : null}
                  </div>

                  {sample && sample.files.length > 0 ? (
                    <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
                      {sample.files.map((fileName, idx) => (
                        <button
                          key={fileName}
                          type="button"
                          aria-label={`预览 ${item.name} 样图 ${idx + 1}`}
                          onClick={() =>
                            setPreviewState({
                              title: item.name,
                              subtitle: item.path,
                              fingerprint: sample.fingerprint,
                              files: sample.files,
                              index: idx,
                            })
                          }
                          className="aspect-video cursor-pointer overflow-hidden rounded border bg-muted/30 transition hover:ring-2 hover:ring-primary"
                        >
                          <img
                            src={mediaSampleFileUrl(
                              sample.fingerprint,
                              fileName
                            )}
                            alt={`${item.name} 样图 ${idx + 1}`}
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  ) : null}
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
