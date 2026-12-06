import { Button } from "@web/components/ui/button"
import { readDragPaths } from "@web/features/files/drag"
import type { FileFavoriteSpec } from "@web/features/files/finderWorkspace"
import { cn } from "@web/lib/utils"
import { FolderHeart, Home, Star, X } from "lucide-react"
import { useState } from "react"

type FinderFavoritesBarProps = {
  rootPath: string
  activePath: string
  favorites: readonly FileFavoriteSpec[]
  draggingPaths: readonly string[]
  onSelectFavorite: (path: string) => void
  onToggleFavorite: (path: string) => void
  onDropToPath: (
    destDir: string,
    sourcePaths: string[],
    altKeyCopy: boolean
  ) => void
}

export const FinderFavoritesBar = ({
  rootPath,
  activePath,
  favorites,
  draggingPaths,
  onSelectFavorite,
  onToggleFavorite,
  onDropToPath,
}: FinderFavoritesBarProps) => {
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null)
  const isCurrentPinned =
    Boolean(activePath) && favorites.some((fav) => fav.path === activePath)

  const renderDropChip = (
    targetPath: string,
    label: string,
    removable: boolean
  ) => {
    const active = activePath === targetPath
    const highlighted = dropTargetPath === targetPath
    return (
      <fieldset
        key={targetPath || "__root__"}
        aria-label={`收藏 ${label}`}
        className={cn(
          "m-0 inline-flex shrink-0 items-center gap-0.5 rounded-md border px-2 py-0.5 text-xs transition",
          active ? "border-primary/50 bg-primary/10 font-medium" : "bg-card",
          highlighted && "ring-2 ring-primary bg-primary/15"
        )}
        onDragOver={(event) => {
          if (!targetPath) return
          event.preventDefault()
          event.dataTransfer.dropEffect = event.altKey ? "copy" : "move"
          setDropTargetPath(targetPath)
        }}
        onDragLeave={() => {
          if (dropTargetPath === targetPath) setDropTargetPath(null)
        }}
        onDrop={(event) => {
          setDropTargetPath(null)
          if (!targetPath) return
          event.preventDefault()
          const sources = readDragPaths(event.dataTransfer, draggingPaths)
          onDropToPath(targetPath, sources, event.altKey)
        }}
      >
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1"
          onClick={() => onSelectFavorite(targetPath)}
        >
          {removable ? (
            <Star className="size-3 fill-amber-400 text-amber-500" />
          ) : (
            <Home className="size-3 text-muted-foreground" />
          )}
          <span className="max-w-32 truncate">{label}</span>
        </button>
        {removable ? (
          <button
            type="button"
            aria-label={`移除收藏 ${label}`}
            className="ml-0.5 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => onToggleFavorite(targetPath)}
          >
            <X className="size-3" />
          </button>
        ) : null}
      </fieldset>
    )
  }

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto border-b bg-muted/20 px-3 py-1.5">
      <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
        <FolderHeart className="size-3.5" />
        收藏
      </span>

      {rootPath ? renderDropChip(rootPath, "根目录", false) : null}
      {favorites.map((fav) => renderDropChip(fav.path, fav.label, true))}

      {activePath && activePath !== rootPath ? (
        <Button
          type="button"
          size="xs"
          variant={isCurrentPinned ? "secondary" : "ghost"}
          className="ml-auto shrink-0"
          onClick={() => onToggleFavorite(activePath)}
        >
          <Star
            className={cn(
              "size-3",
              isCurrentPinned && "fill-amber-400 text-amber-500"
            )}
          />
          {isCurrentPinned ? "已收藏" : "收藏当前目录"}
        </Button>
      ) : null}
    </div>
  )
}
