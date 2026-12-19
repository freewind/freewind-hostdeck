import { mediaSampleLiveFrameUrl } from "@shared/client-api"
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

export type MediaSamplePreviewState = {
  title: string
  subtitle?: string
  itemId: string
  count: number
  index: number
}

type MediaSamplePreviewDialogProps = {
  state: MediaSamplePreviewState | null
  onChange: (next: MediaSamplePreviewState | null) => void
}

export const MediaSamplePreviewDialog = ({
  state,
  onChange,
}: MediaSamplePreviewDialogProps) => {
  const [zoomedKey, setZoomedKey] = useState<string | null>(null)
  const total = state?.count ?? 0
  const index = state ? Math.min(Math.max(0, state.index), total - 1) : 0
  const frameNumber = index + 1
  const currentKey = state ? `${state.itemId}:${total}:${frameNumber}` : null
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

  const thumbUrl = state
    ? mediaSampleLiveFrameUrl(state.itemId, frameNumber, { count: total })
    : ""
  const originalUrl = state
    ? mediaSampleLiveFrameUrl(state.itemId, frameNumber, {
        count: total,
        full: true,
      })
    : ""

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
        {state ? (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pr-8">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-sm font-medium">
                  {state.title}
                </DialogTitle>
                <DialogDescription className="truncate text-xs">
                  {`${frameNumber} / ${total} · 第 ${frameNumber} 帧${state.subtitle ? ` · ${state.subtitle}` : ""}`}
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
                      href={originalUrl}
                      download={`${state.title}-sample-${String(frameNumber).padStart(2, "0")}.jpg`}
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
                  thumbUrl={thumbUrl}
                  originalUrl={originalUrl}
                  alt={`${state.title} 样图 ${frameNumber}`}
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

            {total > 1 ? (
              <div className="flex w-full min-w-0 gap-1.5 overflow-x-auto pb-1">
                {Array.from({ length: total }, (_, i) => i + 1).map(
                  (num, i) => (
                    <button
                      key={num}
                      type="button"
                      aria-label={`切换到第 ${num} 张样图`}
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
                        url={mediaSampleLiveFrameUrl(state.itemId, num, {
                          count: total,
                        })}
                        alt={`第 ${num} 帧`}
                        ignoreScrollPause
                        className="size-full object-cover"
                      />
                    </button>
                  )
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
