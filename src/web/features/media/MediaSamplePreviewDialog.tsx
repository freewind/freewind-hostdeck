import { mediaSampleFileUrl } from "@shared/client-api"
import { Button } from "@web/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useEffect } from "react"

export type MediaSamplePreviewState = {
  title: string
  subtitle?: string
  fingerprint: string
  files: string[]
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
  const total = state?.files.length ?? 0
  const index = state ? Math.min(Math.max(0, state.index), total - 1) : 0
  const fileName = state?.files[index] ?? null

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

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) onChange(null)
      }}
    >
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">
            {state ? state.title : "样图预览"}
          </DialogTitle>
          <DialogDescription className="truncate">
            {state && fileName
              ? `${index + 1} / ${total} · ${fileName}${state.subtitle ? ` · ${state.subtitle}` : ""}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {state && fileName ? (
          <div className="space-y-3">
            <div className="relative flex max-h-[70vh] min-h-48 items-center justify-center overflow-hidden rounded-md border bg-muted/30">
              <img
                src={mediaSampleFileUrl(state.fingerprint, fileName)}
                alt={`${state.title} 样图 ${index + 1}`}
                className="max-h-[70vh] w-auto object-contain"
              />
              {total > 1 ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="上一张样图"
                    className="absolute left-2 top-1/2 -translate-y-1/2 shadow"
                    onClick={() =>
                      onChange({ ...state, index: (index - 1 + total) % total })
                    }
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="下一张样图"
                    className="absolute right-2 top-1/2 -translate-y-1/2 shadow"
                    onClick={() =>
                      onChange({ ...state, index: (index + 1) % total })
                    }
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </>
              ) : null}
            </div>

            {total > 1 ? (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {state.files.map((name, i) => (
                  <button
                    key={name}
                    type="button"
                    aria-label={`切换到第 ${i + 1} 张样图`}
                    aria-current={i === index}
                    onClick={() => onChange({ ...state, index: i })}
                    className={`h-14 w-20 shrink-0 overflow-hidden rounded border bg-muted/30 transition ${
                      i === index
                        ? "ring-2 ring-primary ring-offset-1"
                        : "opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={mediaSampleFileUrl(state.fingerprint, name)}
                      alt={name}
                      loading="lazy"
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
