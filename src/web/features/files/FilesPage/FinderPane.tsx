import { Button } from "@web/components/ui/button"
import type { EntryAction } from "@web/features/files/actions"
import { readDragPaths } from "@web/features/files/drag"
import type { FilePaneSpec, PaneId } from "@web/features/files/finderWorkspace"
import type { FilesModel } from "@web/features/files/useFiles"
import { cn } from "@web/lib/utils"
import { Plus, Star, X } from "lucide-react"
import { useState } from "react"
import { FileTable } from "./FileTable"
import { PathBreadcrumb } from "./PathBreadcrumb"

type FinderPaneProps = {
  paneId: PaneId
  paneSpec: FilePaneSpec
  model: FilesModel
  isSplit: boolean
  isActive: boolean
  favorites: readonly { path: string }[]
  draggingPaths: readonly string[]
  rowActions: EntryAction[]
  onActivate: () => void
  onSwitchTab: (tabId: string) => void
  onOpenTab: () => void
  onCloseTab: (tabId: string) => void
  onToggleFavorite: (path: string) => void
  onDragStartPaths: (paths: string[]) => void
  onDragEndPaths: () => void
  onDropToPath: (
    destDir: string,
    sourcePaths: string[],
    altKeyCopy: boolean
  ) => void
}

export const FinderPane = ({
  paneId,
  paneSpec,
  model,
  isSplit,
  isActive,
  favorites,
  draggingPaths,
  rowActions,
  onActivate,
  onSwitchTab,
  onOpenTab,
  onCloseTab,
  onToggleFavorite,
  onDragStartPaths,
  onDragEndPaths,
  onDropToPath,
}: FinderPaneProps) => {
  const [dropTabId, setDropTabId] = useState<string | null>(null)
  const canCloseTabs = paneSpec.tabs.length > 1
  const isCurrentPinned =
    Boolean(model.currentPath) &&
    favorites.some((item) => item.path === model.currentPath)

  return (
    <section
      aria-label={paneId === "primary" ? "主文件栏" : "副文件栏"}
      onMouseDown={onActivate}
      onFocus={onActivate}
      className={cn(
        "flex h-full min-h-0 min-w-0 flex-col bg-background",
        isSplit && isActive && "ring-2 ring-inset ring-primary/40"
      )}
    >
      {/* 标签页栏 */}
      <div className="flex items-center gap-1 overflow-x-auto border-b bg-muted/30 px-2 py-1">
        {isSplit ? (
          <span
            className={cn(
              "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
              isActive
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            )}
          >
            {paneId === "primary" ? "主栏" : "副栏"}
          </span>
        ) : null}

        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {paneSpec.tabs.map((tab) => {
            const tabActive = tab.id === paneSpec.activeTabId
            const targetDir = tab.path || model.rootPath
            return (
              <fieldset
                key={tab.id}
                aria-label={`标签页 ${tab.title || "根目录"}`}
                className={cn(
                  "m-0 flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-xs transition",
                  tabActive
                    ? "border-border bg-background font-medium shadow-2xs"
                    : "border-transparent text-muted-foreground hover:bg-background/60",
                  dropTabId === tab.id && "ring-2 ring-primary bg-primary/10"
                )}
                onDragOver={(event) => {
                  if (!targetDir) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = event.altKey ? "copy" : "move"
                  setDropTabId(tab.id)
                }}
                onDragLeave={() => {
                  if (dropTabId === tab.id) setDropTabId(null)
                }}
                onDrop={(event) => {
                  setDropTabId(null)
                  if (!targetDir) return
                  event.preventDefault()
                  const sources = readDragPaths(
                    event.dataTransfer,
                    draggingPaths
                  )
                  onDropToPath(targetDir, sources, event.altKey)
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tabActive}
                  className="max-w-28 cursor-pointer truncate"
                  onClick={() => onSwitchTab(tab.id)}
                >
                  {tab.title || "根目录"}
                </button>
                {canCloseTabs ? (
                  <button
                    type="button"
                    aria-label={`关闭标签页 ${tab.title}`}
                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={(event) => {
                      event.stopPropagation()
                      onCloseTab(tab.id)
                    }}
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </fieldset>
            )
          })}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={
            paneId === "primary" ? "主栏新建标签页" : "副栏新建标签页"
          }
          title="新建标签页"
          onClick={onOpenTab}
        >
          <Plus className="size-3.5" />
        </Button>

        {model.currentPath ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="切换当前目录收藏"
            title={isCurrentPinned ? "取消收藏" : "收藏当前目录"}
            onClick={() => onToggleFavorite(model.currentPath)}
          >
            <Star
              className={cn(
                "size-3.5",
                isCurrentPinned && "fill-amber-400 text-amber-500"
              )}
            />
          </Button>
        ) : null}
      </div>

      {/* 本栏面包屑 */}
      <div className="border-b px-3 py-1.5">
        <PathBreadcrumb
          crumbs={model.crumbs}
          onNavigate={model.enterDirectory}
        />
      </div>

      {/* 本栏文件表格 */}
      <div className="min-h-0 flex-1">
        <FileTable
          model={model}
          rowActions={rowActions}
          showSearchResults={isActive}
          draggingPaths={draggingPaths}
          onDragStartPaths={onDragStartPaths}
          onDragEndPaths={onDragEndPaths}
          onDropToPath={onDropToPath}
        />
      </div>
    </section>
  )
}
