import {
  mediaSampleFileUrl,
  mediaSampleLiveFrameUrl,
  mediaSampleThumbUrl,
} from "@shared/client-api"
import { Button } from "@web/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@web/components/ui/dialog"
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useEffect, useState } from "react"
import { MediaPhotoPreviewImage } from "./MediaPhotoPreviewImage"
import { MediaThumbImage } from "./MediaThumbImage"

export type MediaSamplePreviewSource =
  | {
      kind: "stored"
      fingerprint: string
      files: string[]
    }
  | {
      kind: "live"
      itemId: string
      count: number
    }

export type MediaSamplePreviewState = {
  title: string
  subtitle?: string
  source: MediaSamplePreviewSource
  index: number
}

type MediaSamplePreviewDialogProps = {
  state: MediaSamplePreviewState | null
  onChange: (next: MediaSamplePreviewState | null) => void
}

type SampleFrameEntry = {
  key: string
  label: string
  downloadName: string
  thumbUrl: string
  originalUrl: string
}

const buildFrameEntry = (
  source: MediaSamplePreviewSource,
  index: number,
  title: string
): SampleFrameEntry | null => {
  if (source.kind === "stored") {
    const fileName = source.files[index]
    if (!fileName) return null
    return {
      key: `${source.fingerprint}/${fileName}`,
      label: fileName,
      downloadName: `${title}-${fileName}`,
      thumbUrl: mediaSampleThumbUrl(source.fingerprint, fileName),
      originalUrl: mediaSampleFileUrl(source.fingerprint, fileName),
    }
  }
  const frameNumber = index + 1
  if (frameNumber < 1 || frameNumber > source.count) return null
  const label = `第 ${frameNumber} 帧`
  return {
    key: `live:${source.itemId}:${source.count}:${frameNumber}`,
    label,
    downloadName: `${title}-sample-${String(frameNumber).padStart(2, "0")}.jpg`,
    thumbUrl: mediaSampleLiveFrameUrl(source.itemId, frameNumber, {
      count: source.count,
      size: 320,
    }),
    originalUrl: mediaSampleLiveFrameUrl(source.itemId, frameNumber, {
      count: source.count,
      full: true,
    }),
  }
}

export const MediaSamplePreviewDialog = ({
  state,
  onChange,
}: MediaSamplePreviewDialogProps) => {
  const [zoomedKey, setZoomedKey] = useState<string | null>(null)
  const total = state
    ? state.source.kind === "stored"
      ? state.source.files.length
      : state.source.count
    : 0
  const index = state ? Math.min(Math.max(0, state.index), total - 1) : 0
  const current = state
    ? buildFrameEntry(state.source, index, state.title)
    : null
  const currentKey = current?.key ?? null
  const zoomed = currentKey !== null && zoomedKey === currentKey

  const toggleZoom = () => {
    if (!currentKey) return
    setZoomedKey((prev) => (prev === currentKey ? null : currentKey))
  }

  useEffect(() => {
    if (!state || total <= 1) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        onChange({ ...state, index: (index - 1 + total) % total })
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        onChange({ ...state, index: (index + 1) % total })
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [state, index, total, onChange])

  const step = (delta: number) => {
    if (!state || total <= 1) return
    setZoomedKey(null)
    onChange({ ...state, index: (index + delta + total) % total })
  }

  const stripEntries =
    state && total > 1
      ? Array.from({ length: total }, (_, i) =>
          buildFrameEntry(state.source, i, state.title)
        ).filter((entry): entry is SampleFrameEntry => entry !== null)
      : []

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) {
          setZoomedKey(null)
          onChange(null)
        }
      }}
    >
      <DialogContent
        className="overflow-hidden p-3 sm:p-4"
        style={{ width: "min(94vw, 1024px)", maxWidth: "calc(100vw - 2rem)" }}
      >
        {state && current ? (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pr-8">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-sm font-medium">
                  {state.title}
                </DialogTitle>
                <DialogDescription className="truncate text-xs">
                  {`${index + 1} / ${total} · ${current.label}${state.subtitle ? ` · ${state.subtitle}` : ""}`}
                </DialogDescription>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleZoom}
                >
                  {zoomed ? (
                    <ZoomOut className="size-4" />
                  ) : (
                    <ZoomIn className="size-4" />
                  )}
                  {zoomed ? "适应窗口" : "放大"}
                </Button>
                <Button
                  nativeButton={false}
                  variant="outline"
                  size="sm"
                  render={
                    <a
                      href={current.originalUrl}
                      download={current.downloadName}
                    />
                  }
                >
                  <Download className="size-4" />
                  下载原图
                </Button>
              </div>
            </div>

            <div className="relative flex max-h-[70vh] min-h-64 min-w-0 overflow-auto rounded-md bg-black/90 p-2">
              <button
                type="button"
                aria-label={zoomed ? "缩小至适应窗口" : "放大预览图片"}
                onClick={toggleZoom}
                className={
                  zoomed
                    ? "m-auto flex w-[180%] shrink-0 items-center justify-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : "m-auto flex items-center justify-center border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                }
              >
                <MediaPhotoPreviewImage
                  thumbUrl={current.thumbUrl}
                  originalUrl={current.originalUrl}
                  alt={`${state.title} 样图 ${index + 1}`}
                  zoomed={zoomed}
                />
              </button>
              {total > 1 ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="上一张样图"
                    className="absolute top-1/2 left-2 -translate-y-1/2 opacity-85"
                    onClick={() => step(-1)}
                  >
                    <ChevronLeft className="size-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="下一张样图"
                    className="absolute top-1/2 right-2 -translate-y-1/2 opacity-85"
                    onClick={() => step(1)}
                  >
                    <ChevronRight className="size-5" />
                  </Button>
                </>
              ) : null}
            </div>

            {stripEntries.length > 1 ? (
              <div className="flex w-full min-w-0 gap-1.5 overflow-x-auto pb-1">
                {stripEntries.map((entry, i) => (
                  <button
                    key={entry.key}
                    type="button"
                    aria-label={`切换到第 ${i + 1} 张样图`}
                    aria-current={i === index}
                    onClick={() => {
                      setZoomedKey(null)
                      onChange({ ...state, index: i })
                    }}
                    className={`h-14 w-20 shrink-0 cursor-pointer overflow-hidden rounded border bg-muted/30 transition ${
                      i === index
                        ? "ring-2 ring-primary ring-offset-1"
                        : "opacity-70 hover:opacity-100"
                    }`}
                  >
                    <MediaThumbImage
                      url={entry.thumbUrl}
                      alt={entry.label}
                      ignoreScrollPause
                      className="size-full object-cover"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
