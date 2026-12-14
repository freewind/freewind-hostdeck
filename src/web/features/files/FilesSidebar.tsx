import { Badge } from "@web/components/ui/badge"
import { ScrollArea } from "@web/components/ui/scroll-area"
import { cn } from "@web/lib/utils"
import {
  Clock,
  Code2,
  Download,
  FileArchive,
  FileText,
  Film,
  FolderHeart,
  FolderKanban,
  HardDrive,
  Home,
  Image,
  Monitor,
  Music,
  PinOff,
  Scale,
  Sparkles,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import {
  buildDefaultMacPlaces,
  FINDER_TAGS,
  isSameLocation,
  joinPath,
  normalizePath,
  SMART_FOLDERS,
} from "./domain"
import type {
  FinderFavorite,
  FinderLocation,
  FinderTagColor,
  SmartFolderId,
} from "./types"

const SMART_ICON: Record<SmartFolderId, typeof Clock> = {
  recents: Clock,
  "large-files": Scale,
  images: Image,
  videos: Film,
  audio: Music,
  documents: FileText,
  code: Code2,
  archives: FileArchive,
}

const PLACE_ICON = {
  home: Home,
  desktop: Monitor,
  documents: FileText,
  downloads: Download,
  workspace: FolderKanban,
  disk: HardDrive,
} as const

type Props = {
  homePath: string
  trashPath?: string
  activeLocation: FinderLocation
  favorites: FinderFavorite[]
  tagsByPath: Record<string, FinderTagColor[]>
  indexReady: boolean
  onSelect: (location: FinderLocation) => void
  onOpenInNewTab: (location: FinderLocation) => void
  onRemoveFavorite: (path: string) => void
  onDropToPath: (destDir: string, paths: string[], copy: boolean) => void
}

const DRAG_MIME = "application/x-hostdeck-finder-paths"

const parseDraggedPaths = (dt: DataTransfer): string[] => {
  const raw = dt.getData(DRAG_MIME)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : []
  } catch {
    return []
  }
}

export const FinderSidebar = ({
  homePath,
  trashPath,
  activeLocation,
  favorites,
  tagsByPath,
  indexReady,
  onSelect,
  onOpenInNewTab,
  onRemoveFavorite,
  onDropToPath,
}: Props) => {
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const defaultPlaces = buildDefaultMacPlaces(homePath)
  const normalizedHome = normalizePath(homePath)
  const resolvedTrashPath =
    trashPath && trashPath.trim().length > 0
      ? normalizePath(trashPath)
      : normalizedHome !== "/"
        ? joinPath(normalizedHome, ".Trash")
        : null

  const tagCounts = new Map<FinderTagColor, number>()
  for (const colors of Object.values(tagsByPath)) {
    for (const color of colors) {
      tagCounts.set(color, (tagCounts.get(color) ?? 0) + 1)
    }
  }

  const renderDropRow = (
    path: string,
    label: string,
    Icon: typeof Home,
    removable = false
  ) => {
    const loc: FinderLocation = { type: "directory", path }
    const active = isSameLocation(activeLocation, loc)
    return (
      <fieldset
        key={path}
        aria-label={label}
        className={cn(
          "group m-0 flex items-center gap-2 rounded-md border-0 px-2 py-1.5 text-xs transition-colors",
          active
            ? "bg-primary/12 font-medium text-primary"
            : "text-foreground/85 hover:bg-muted/70",
          dropTarget === path && "bg-primary/15 ring-2 ring-primary"
        )}
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = event.altKey ? "copy" : "move"
          setDropTarget(path)
        }}
        onDragLeave={() => {
          if (dropTarget === path) setDropTarget(null)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDropTarget(null)
          const paths = parseDraggedPaths(event.dataTransfer)
          if (paths.length > 0) {
            onDropToPath(path, paths, event.altKey)
          }
        }}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
          onClick={() => onSelect(loc)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault()
              onOpenInNewTab(loc)
            }
          }}
          title={path}
        >
          <Icon
            className={cn(
              "size-3.5 shrink-0",
              active ? "text-primary" : "text-sky-500"
            )}
          />
          <span className="truncate">{label}</span>
        </button>
        {removable ? (
          <button
            type="button"
            aria-label={`取消收藏 ${label}`}
            className="opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
            onClick={() => onRemoveFavorite(path)}
            title="移出个人收藏"
          >
            <PinOff className="size-3" />
          </button>
        ) : null}
      </fieldset>
    )
  }

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-4 p-2.5 select-none">
        {/* 个人收藏 */}
        <div>
          <div className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground">
            个人收藏
          </div>
          <div className="flex flex-col gap-0.5">
            {defaultPlaces.map((place) =>
              renderDropRow(place.path, place.label, PLACE_ICON[place.icon])
            )}
            {favorites.map((fav) =>
              renderDropRow(fav.path, fav.label, FolderHeart, true)
            )}
          </div>
        </div>

        {/* 回收站（系统废纸篓） */}
        {resolvedTrashPath ? (
          <div>
            <div className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground">
              回收站
            </div>
            <div className="flex flex-col gap-0.5">
              {renderDropRow(resolvedTrashPath, "回收站", Trash2)}
            </div>
          </div>
        ) : null}

        {/* 智能文件夹（fs-index 毫秒级聚合） */}
        <div>
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">
              智能文件夹
            </span>
            {indexReady ? (
              <Badge
                variant="secondary"
                className="h-4 gap-0.5 px-1 text-[10px] font-normal"
              >
                <Sparkles className="size-2.5 text-amber-500" />
                索引
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-col gap-0.5">
            {SMART_FOLDERS.map((smart) => {
              const Icon = SMART_ICON[smart.id]
              const loc: FinderLocation = { type: "smart", smartId: smart.id }
              const active = isSameLocation(activeLocation, loc)
              return (
                <button
                  key={smart.id}
                  type="button"
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                    active
                      ? "bg-primary/12 font-medium text-primary"
                      : "text-foreground/85 hover:bg-muted/70"
                  )}
                  onClick={() => onSelect(loc)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault()
                      onOpenInNewTab(loc)
                    }
                  }}
                  title={smart.description}
                >
                  <Icon
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-primary" : "text-violet-500"
                    )}
                  />
                  <span className="truncate">{smart.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 彩色标签 */}
        <div>
          <div className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground">
            标签
          </div>
          <div className="flex flex-col gap-0.5">
            {FINDER_TAGS.map((tag) => {
              const loc: FinderLocation = { type: "tag", color: tag.color }
              const active = isSameLocation(activeLocation, loc)
              const count = tagCounts.get(tag.color) ?? 0
              return (
                <button
                  key={tag.color}
                  type="button"
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1 text-left text-xs transition-colors",
                    active
                      ? "bg-primary/12 font-medium text-primary"
                      : "text-foreground/85 hover:bg-muted/70"
                  )}
                  onClick={() => onSelect(loc)}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn("size-2.5 rounded-full", tag.dotClass)}
                    />
                    <span>{tag.label}</span>
                  </span>
                  {count > 0 ? (
                    <span className="text-[10px] text-muted-foreground">
                      {count}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </ScrollArea>
  )
}
