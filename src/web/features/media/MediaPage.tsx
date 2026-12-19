import type { MediaKind } from "@shared/media"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Button } from "@web/components/ui/button"
import { Switch } from "@web/components/ui/switch"
import {
  FileText,
  Film,
  Heart,
  Image,
  Images,
  LayoutGrid,
  type LucideIcon,
  Music,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { MediaLibraryPanel } from "./MediaLibraryPanel"
import { MediaSamplesPanel } from "./MediaSamplesPanel"
import { MediaThumbsPanel } from "./MediaThumbsPanel"
import {
  MEDIA_FILTER_OPTIONS,
  type MediaSection,
  useMediaKinds,
  useMediaSection,
} from "./useMediaTab"

const SHOW_FILENAME_STORAGE_KEY = "media.showFileName"
const SHOW_SAMPLES_STORAGE_KEY = "media.showSamples"

const readStoredFlag = (key: string): boolean => {
  try {
    return window.localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

const KIND_ICONS: Record<MediaKind, LucideIcon> = {
  photos: Images,
  videos: Film,
  music: Music,
}

type MediaPageViewProps = {
  kinds: readonly MediaKind[]
  onChangeKinds: (next: readonly MediaKind[]) => void
  section?: MediaSection
  onChangeSection?: (next: MediaSection) => void
  showFileName?: boolean
  onChangeShowFileName?: (next: boolean) => void
  showSamples?: boolean
  onChangeShowSamples?: (next: boolean) => void
}

export const MediaPageView = ({
  kinds,
  onChangeKinds,
  section = "library",
  onChangeSection,
  showFileName = false,
  onChangeShowFileName,
  showSamples = false,
  onChangeShowSamples,
}: MediaPageViewProps) => (
  <div className="flex h-full flex-col overflow-hidden">
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <PageHeader title="媒体库" />
        {onChangeSection ? (
          <fieldset
            aria-label="切换媒体库视图"
            className="m-0 inline-flex items-center rounded-md border bg-muted/40 p-0.5"
          >
            <Button
              type="button"
              variant={section === "library" ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={section === "library"}
              onClick={() => onChangeSection("library")}
              className={
                section === "library"
                  ? "bg-background text-foreground shadow-xs hover:bg-background"
                  : "text-muted-foreground hover:text-foreground"
              }
            >
              <Images className="size-3.5" aria-hidden="true" />
              <span>媒体库</span>
            </Button>
            <Button
              type="button"
              variant={section === "favorites" ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={section === "favorites"}
              onClick={() => onChangeSection("favorites")}
              className={
                section === "favorites"
                  ? "bg-background text-foreground shadow-xs hover:bg-background"
                  : "text-muted-foreground hover:text-foreground"
              }
            >
              <Heart className="size-3.5" aria-hidden="true" />
              <span>收藏</span>
            </Button>
            <Button
              type="button"
              variant={section === "trash" ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={section === "trash"}
              onClick={() => onChangeSection("trash")}
              className={
                section === "trash"
                  ? "bg-background text-foreground shadow-xs hover:bg-background"
                  : "text-muted-foreground hover:text-foreground"
              }
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>回收站</span>
            </Button>
            <Button
              type="button"
              variant={section === "thumbs" ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={section === "thumbs"}
              onClick={() => onChangeSection("thumbs")}
              className={
                section === "thumbs"
                  ? "bg-background text-foreground shadow-xs hover:bg-background"
                  : "text-muted-foreground hover:text-foreground"
              }
            >
              <Image className="size-3.5" aria-hidden="true" />
              <span>缩略图</span>
            </Button>
            <Button
              type="button"
              variant={section === "samples" ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={section === "samples"}
              onClick={() => onChangeSection("samples")}
              className={
                section === "samples"
                  ? "bg-background text-foreground shadow-xs hover:bg-background"
                  : "text-muted-foreground hover:text-foreground"
              }
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>样图</span>
            </Button>
          </fieldset>
        ) : null}
      </div>
      {section === "thumbs" || section === "samples" ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <fieldset
            aria-label="筛选显示的媒体类型"
            className="m-0 flex flex-wrap items-center gap-3 border-0 p-0"
          >
            {MEDIA_FILTER_OPTIONS.map((item) => {
              const Icon = KIND_ICONS[item.key]
              const checked = kinds.includes(item.key)
              const id = `media-kind-switch-${item.key}`
              return (
                <label
                  key={item.key}
                  htmlFor={id}
                  className="flex cursor-pointer items-center gap-1.5 text-xs font-medium select-none"
                >
                  <Switch
                    id={id}
                    size="sm"
                    aria-label={item.label}
                    checked={checked}
                    onCheckedChange={(nextChecked) => {
                      const next = nextChecked
                        ? [...kinds, item.key]
                        : kinds.filter((k) => k !== item.key)
                      if (next.length > 0) {
                        onChangeKinds(next)
                      }
                    }}
                  />
                  <Icon
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </label>
              )
            })}
          </fieldset>
          {onChangeShowFileName ? (
            <>
              <span className="h-4 w-px bg-border" aria-hidden="true" />
              <label
                htmlFor="media-show-filename-switch"
                className="flex cursor-pointer items-center gap-1.5 text-xs font-medium select-none"
              >
                <Switch
                  id="media-show-filename-switch"
                  size="sm"
                  aria-label="显示文件名"
                  checked={showFileName}
                  onCheckedChange={(checked) => onChangeShowFileName(checked)}
                />
                <FileText
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>显示文件名</span>
              </label>
            </>
          ) : null}
          {onChangeShowSamples && kinds.includes("videos") ? (
            <>
              <span className="h-4 w-px bg-border" aria-hidden="true" />
              <label
                htmlFor="media-show-samples-switch"
                className="flex cursor-pointer items-center gap-1.5 text-xs font-medium select-none"
              >
                <Switch
                  id="media-show-samples-switch"
                  size="sm"
                  aria-label="显示样例文件"
                  checked={showSamples}
                  onCheckedChange={(checked) => onChangeShowSamples(checked)}
                />
                <LayoutGrid
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>显示样例文件</span>
              </label>
            </>
          ) : null}
        </div>
      )}
    </header>

    <div className="min-h-0 flex-1 overflow-hidden">
      {section === "thumbs" ? (
        <MediaThumbsPanel />
      ) : section === "samples" ? (
        <MediaSamplesPanel />
      ) : (
        <MediaLibraryPanel
          visibleKinds={kinds}
          showFileName={showFileName}
          showSamples={showSamples && kinds.includes("videos")}
          mode={section}
        />
      )}
    </div>
  </div>
)

export const MediaPage = () => {
  const { kinds, setKinds } = useMediaKinds()
  const { section, setSection } = useMediaSection()
  const [showFileName, setShowFileName] = useState(() =>
    readStoredFlag(SHOW_FILENAME_STORAGE_KEY)
  )
  const [showSamples, setShowSamples] = useState(() =>
    readStoredFlag(SHOW_SAMPLES_STORAGE_KEY)
  )

  const handleShowFileNameChange = (next: boolean) => {
    setShowFileName(next)
    try {
      window.localStorage.setItem(SHOW_FILENAME_STORAGE_KEY, next ? "1" : "0")
    } catch {
      // 忽略存储限制
    }
  }

  const handleShowSamplesChange = (next: boolean) => {
    setShowSamples(next)
    try {
      window.localStorage.setItem(SHOW_SAMPLES_STORAGE_KEY, next ? "1" : "0")
    } catch {
      // 忽略存储限制
    }
  }

  return (
    <MediaPageView
      kinds={kinds}
      onChangeKinds={setKinds}
      section={section}
      onChangeSection={setSection}
      showFileName={showFileName}
      onChangeShowFileName={handleShowFileNameChange}
      showSamples={showSamples}
      onChangeShowSamples={handleShowSamplesChange}
    />
  )
}
