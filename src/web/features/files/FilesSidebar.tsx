import {
  ActionRow,
  ActionRowAction,
  ActionRowActions,
  ActionRowContent,
  ActionRowGroup,
} from "@freewind-ui/components/action-row"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@freewind-ui/primitives/context-menu"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { DiskActionBody, ManagedDiskVolume } from "@shared/api-contract"
import {
  ConfirmContextSubmenu,
  ConfirmMenu,
} from "@web/components/custom/ConfirmMenu"
import { cn } from "@web/lib/utils"
import {
  Clock,
  Code2,
  Copy,
  Download,
  Eject,
  FileArchive,
  FileText,
  Film,
  FolderHeart,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  Image,
  Monitor,
  Music,
  PinOff,
  RefreshCw,
  RotateCcw,
  Scale,
  Sparkles,
  Trash2,
  Unplug,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useDisks } from "./disksQueries"
import {
  basenameOf,
  buildDefaultMacPlaces,
  describeVolumeUsage,
  isSameLocation,
  joinPath,
  normalizePath,
  SMART_FOLDERS,
} from "./domain"
import type { FinderFavorite, FinderLocation, SmartFolderId } from "./types"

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
  indexReady: boolean
  onSelect: (location: FinderLocation) => void
  onOpenInNewTab: (location: FinderLocation) => void
  onAddFavorite: (favorite: FinderFavorite) => void
  onRemoveFavorite: (path: string) => void
  onDropToPath: (destDir: string, paths: string[], copy: boolean) => void
}

const DRAG_MIME = "application/x-hostdeck-finder-paths"

const DISK_ACTION_LABEL: Record<DiskActionBody["action"], string> = {
  mount: "挂载",
  unmount: "卸载",
  eject: "推出",
}

/** 已挂载卷优先，其次未挂载卷；同为已挂载时系统根卷排最后。 */
const sortVolumes = (
  volumes: readonly ManagedDiskVolume[]
): ManagedDiskVolume[] =>
  [...volumes].sort((a, b) => {
    const aMounted = a.mountPoint !== null
    const bMounted = b.mountPoint !== null
    if (aMounted !== bMounted) return aMounted ? -1 : 1
    if (a.mountPoint === "/" && b.mountPoint !== "/") return 1
    if (b.mountPoint === "/" && a.mountPoint !== "/") return -1
    return a.name.localeCompare(b.name, "zh-CN")
  })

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

const copyText = (text: string, label: string) => {
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success(`已复制${label}`))
    .catch(() => toast.error(`复制${label}失败`))
}

export const FinderSidebar = ({
  homePath,
  trashPath,
  activeLocation,
  favorites,
  indexReady,
  onSelect,
  onOpenInNewTab,
  onAddFavorite,
  onRemoveFavorite,
  onDropToPath,
}: Props) => {
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const {
    query: disksQuery,
    action: diskAction,
    refresh: refreshDisks,
  } = useDisks()
  const [pendingDisk, setPendingDisk] = useState<{
    action: DiskActionBody["action"]
    volume: ManagedDiskVolume
  } | null>(null)
  const diskVolumes = disksQuery.data?.volumes ?? []
  // 磁盘区已列出挂载于 / 的真实卷时，个人收藏不再重复渲染根目录入口。
  const hasRootVolume = diskVolumes.some(
    (volume) =>
      volume.mountPoint !== null && normalizePath(volume.mountPoint) === "/"
  )
  const defaultPlaces = buildDefaultMacPlaces(homePath, {
    includeRoot: !hasRootVolume,
  }).filter((place) => place.icon !== "home")
  const sortedVolumes = sortVolumes(diskVolumes)
  const normalizedHome = normalizePath(homePath)
  const homeLabel = normalizedHome === "/" ? "/" : basenameOf(normalizedHome)
  const resolvedTrashPath =
    trashPath && trashPath.trim().length > 0
      ? normalizePath(trashPath)
      : normalizedHome !== "/"
        ? joinPath(normalizedHome, ".Trash")
        : null

  const renderDropRow = (
    path: string,
    label: string,
    Icon: typeof Home,
    removable = false
  ) => {
    const loc: FinderLocation = { type: "directory", path }
    const active = isSameLocation(activeLocation, loc)
    return (
      <ActionRow
        key={path}
        rowId={`place:${path}`}
        surface="sidebar"
        selected={active}
        aria-label={label}
        className={cn(
          "m-0 text-xs",
          active ? "font-medium text-primary" : "text-foreground/85",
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
        <ActionRowContent className="px-2 py-1.5">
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
        </ActionRowContent>
        {removable ? (
          <ActionRowActions>
            <ActionRowAction
              icon={<PinOff />}
              label="取消收藏"
              tone="destructive"
              aria-label={`取消收藏 ${label}`}
              title="移出个人收藏"
              onClick={() => onRemoveFavorite(path)}
            />
          </ActionRowActions>
        ) : null}
      </ActionRow>
    )
  }

  const renderVolumeRow = (volume: ManagedDiskVolume) => {
    const busyVars = diskAction.isPending ? diskAction.variables : undefined
    const isBusyMount =
      busyVars?.id === volume.id && busyVars.action === "mount"
    const isBusyUnmount =
      busyVars?.id === volume.id && busyVars.action === "unmount"
    const isBusyEject =
      busyVars?.id === volume.id && busyVars.action === "eject"
    const mountPoint = volume.mountPoint
      ? normalizePath(volume.mountPoint)
      : null
    const loc: FinderLocation = mountPoint
      ? { type: "directory", path: mountPoint }
      : { type: "disks" }
    const active = isSameLocation(activeLocation, loc)
    const percent = volume.capacityPercent ?? 0
    const actionCount =
      (volume.canMount ? 1 : 0) +
      (volume.canUnmount ? 1 : 0) +
      (volume.canEject ? 1 : 0)
    const actionPaddingClass =
      actionCount >= 3
        ? "pr-17"
        : actionCount === 2
          ? "pr-11"
          : actionCount === 1
            ? "pr-5.5"
            : undefined
    const isFavorite =
      mountPoint !== null &&
      favorites.some((fav) => normalizePath(fav.path) === mountPoint)
    const hasDiskActions =
      volume.canMount || volume.canUnmount || volume.canEject
    return (
      <ContextMenu key={volume.id}>
        <ContextMenuTrigger
          render={
            <fieldset
              aria-label={volume.name}
              className={cn(
                "relative m-0 flex min-w-0 flex-1 rounded-md border-0 p-0 text-xs transition-colors",
                active
                  ? "bg-primary/12 font-medium text-primary"
                  : "text-foreground/85 hover:bg-muted/70",
                mountPoint !== null &&
                  dropTarget === mountPoint &&
                  "bg-primary/15 ring-2 ring-primary"
              )}
              onDragOver={
                mountPoint
                  ? (event) => {
                      event.preventDefault()
                      event.dataTransfer.dropEffect = event.altKey
                        ? "copy"
                        : "move"
                      setDropTarget(mountPoint)
                    }
                  : undefined
              }
              onDragLeave={
                mountPoint
                  ? () => {
                      if (dropTarget === mountPoint) setDropTarget(null)
                    }
                  : undefined
              }
              onDrop={
                mountPoint
                  ? (event) => {
                      event.preventDefault()
                      setDropTarget(null)
                      const paths = parseDraggedPaths(event.dataTransfer)
                      if (paths.length > 0) {
                        onDropToPath(mountPoint, paths, event.altKey)
                      }
                    }
                  : undefined
              }
            >
              {/* 整张卷卡片作为单个导航按钮，操作按钮独立绝对定位避免嵌套按钮 */}
              <button
                type="button"
                aria-label={volume.name}
                className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5 text-left"
                onClick={() => onSelect(loc)}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault()
                    onOpenInNewTab(loc)
                  }
                }}
                title={mountPoint ?? "查看磁盘与卷"}
              >
                <div
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2",
                    actionPaddingClass
                  )}
                >
                  <HardDrive
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-primary" : "text-sky-500"
                    )}
                  />
                  <span className="truncate">{volume.name}</span>
                </div>
                {mountPoint ? (
                  <div className="flex w-full flex-col gap-0.5">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          percent >= 90
                            ? "bg-red-500"
                            : percent >= 75
                              ? "bg-amber-500"
                              : "bg-emerald-500"
                        )}
                        style={{
                          width: `${Math.min(100, Math.max(0, percent))}%`,
                        }}
                      />
                    </div>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {describeVolumeUsage(volume)}
                    </span>
                  </div>
                ) : (
                  <span className="pl-5.5 text-[10px] text-muted-foreground">
                    未挂载
                  </span>
                )}
              </button>
              {actionCount > 0 ? (
                <div className="absolute top-1.5 right-2 flex items-center gap-1.5">
                  {volume.canMount ? (
                    <button
                      type="button"
                      aria-label={`挂载 ${volume.name}`}
                      title={`挂载 ${volume.name}`}
                      disabled={diskAction.isPending}
                      className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                      onClick={() =>
                        setPendingDisk({ action: "mount", volume })
                      }
                    >
                      <RotateCcw
                        className={isBusyMount ? "hidden" : "size-3"}
                      />
                      {isBusyMount ? (
                        <Spinner decorative className="size-3" />
                      ) : null}
                    </button>
                  ) : null}
                  {volume.canUnmount ? (
                    <button
                      type="button"
                      aria-label={`卸载 ${volume.name}`}
                      title={`卸载 ${volume.name}`}
                      disabled={diskAction.isPending}
                      className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                      onClick={() =>
                        setPendingDisk({ action: "unmount", volume })
                      }
                    >
                      {isBusyUnmount ? (
                        <Spinner decorative className="size-3" />
                      ) : (
                        <Unplug className="size-3" />
                      )}
                    </button>
                  ) : null}
                  {volume.canEject ? (
                    <button
                      type="button"
                      aria-label={`推出 ${volume.name}`}
                      title={`推出 ${volume.name}`}
                      disabled={diskAction.isPending}
                      className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                      onClick={() =>
                        setPendingDisk({ action: "eject", volume })
                      }
                    >
                      {isBusyEject ? (
                        <Spinner decorative className="size-3" />
                      ) : (
                        <Eject className="size-3" />
                      )}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {pendingDisk?.volume.id === volume.id ? (
                <ConfirmMenu
                  open
                  onOpenChange={(open) => {
                    if (!open) setPendingDisk(null)
                  }}
                  actionText={DISK_ACTION_LABEL[pendingDisk.action]}
                  title={`${DISK_ACTION_LABEL[pendingDisk.action]}「${pendingDisk.volume.name}」？`}
                  variant={
                    pendingDisk.action === "mount" ? "default" : "destructive"
                  }
                  busy={diskAction.isPending}
                  onConfirm={() => {
                    diskAction.mutate({
                      action: pendingDisk.action,
                      id: pendingDisk.volume.id,
                    })
                    setPendingDisk(null)
                  }}
                />
              ) : null}
            </fieldset>
          }
        />
        <ContextMenuContent className="w-48">
          {mountPoint ? (
            <>
              <ContextMenuItem onClick={() => onSelect(loc)}>
                <FolderOpen />
                打开
              </ContextMenuItem>
              <ContextMenuItem onClick={() => onOpenInNewTab(loc)}>
                <FolderPlus />
                在新标签页中打开
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem onClick={() => copyText(mountPoint, "挂载路径")}>
                <Copy />
                复制挂载路径
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() => copyText(volume.device, "设备路径")}
              >
                <Copy />
                复制设备路径
              </ContextMenuItem>
              {isFavorite ? (
                <ContextMenuItem onClick={() => onRemoveFavorite(mountPoint)}>
                  <PinOff />
                  移出个人收藏
                </ContextMenuItem>
              ) : (
                <ContextMenuItem
                  onClick={() =>
                    onAddFavorite({ path: mountPoint, label: volume.name })
                  }
                >
                  <FolderHeart />
                  添加到个人收藏
                </ContextMenuItem>
              )}
              <ContextMenuSeparator />
            </>
          ) : (
            <>
              <ContextMenuItem
                onClick={() => copyText(volume.device, "设备路径")}
              >
                <Copy />
                复制设备路径
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem onClick={() => onSelect({ type: "disks" })}>
            <HardDrive />
            管理磁盘与卷
          </ContextMenuItem>
          <ContextMenuItem onClick={refreshDisks}>
            <RefreshCw />
            刷新磁盘列表
          </ContextMenuItem>
          {hasDiskActions ? (
            <>
              <ContextMenuSeparator />
              {volume.canMount ? (
                <ConfirmContextSubmenu
                  actionText="挂载"
                  title={`挂载「${volume.name}」？`}
                  busy={diskAction.isPending}
                  disabled={diskAction.isPending}
                  onConfirm={() => {
                    diskAction.mutate({ action: "mount", id: volume.id })
                  }}
                >
                  <RotateCcw />
                  挂载
                </ConfirmContextSubmenu>
              ) : null}
              {volume.canUnmount ? (
                <ConfirmContextSubmenu
                  actionText="卸载"
                  title={`卸载「${volume.name}」？`}
                  variant="destructive"
                  busy={diskAction.isPending}
                  disabled={diskAction.isPending}
                  onConfirm={() => {
                    diskAction.mutate({ action: "unmount", id: volume.id })
                  }}
                >
                  <Unplug />
                  卸载
                </ConfirmContextSubmenu>
              ) : null}
              {volume.canEject ? (
                <ConfirmContextSubmenu
                  actionText="推出"
                  title={`推出「${volume.name}」？`}
                  variant="destructive"
                  busy={diskAction.isPending}
                  disabled={diskAction.isPending}
                  onConfirm={() => {
                    diskAction.mutate({ action: "eject", id: volume.id })
                  }}
                >
                  <Eject />
                  推出
                </ConfirmContextSubmenu>
              ) : null}
            </>
          ) : null}
        </ContextMenuContent>
      </ContextMenu>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col select-none">
      {/* 固定在侧栏顶部的用户目录，不随下方列表滚动 */}
      <div className="shrink-0 border-b px-2.5 py-2">
        <div className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground">
          用户目录
        </div>
        {renderDropRow(normalizedHome, homeLabel, Home)}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-2.5">
          {/* 个人收藏 */}
          <div>
            <div className="mb-1 px-2 text-[11px] font-semibold tracking-wide text-muted-foreground">
              个人收藏
            </div>
            <ActionRowGroup className="gap-0.5">
              {defaultPlaces.map((place) =>
                renderDropRow(place.path, place.label, PLACE_ICON[place.icon])
              )}
              {favorites.map((fav) =>
                renderDropRow(fav.path, fav.label, FolderHeart, true)
              )}
            </ActionRowGroup>
          </div>

          {/* 磁盘与卷（挂载卷直达目录，未挂载卷径至管理视图） */}
          <div>
            <div className="mb-1 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">
                磁盘与卷
              </span>
              <button
                type="button"
                aria-label="管理磁盘与卷"
                title="管理磁盘与卷"
                className={cn(
                  "cursor-pointer rounded px-1 text-[11px] transition-colors hover:text-foreground",
                  isSameLocation(activeLocation, { type: "disks" })
                    ? "font-medium text-primary"
                    : "text-muted-foreground"
                )}
                onClick={() => onSelect({ type: "disks" })}
              >
                管理
              </button>
            </div>
            {disksQuery.isError ? (
              <div className="flex items-center gap-1.5 px-2 text-[11px] text-muted-foreground">
                <span>读取磁盘失败</span>
                <button
                  type="button"
                  className="cursor-pointer underline hover:text-foreground"
                  onClick={() => void disksQuery.refetch()}
                >
                  重试
                </button>
              </div>
            ) : sortedVolumes.length === 0 ? (
              <div className="px-2 text-[11px] text-muted-foreground">
                {disksQuery.isLoading ? "正在读取磁盘…" : "未读取到磁盘卷"}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {sortedVolumes.map(renderVolumeRow)}
              </div>
            )}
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
        </div>
      </ScrollArea>
    </div>
  )
}
