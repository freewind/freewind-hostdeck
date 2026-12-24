import {
  ActionRow,
  ActionRowAction,
  ActionRowActions,
  ActionRowContent,
  ActionRowGroup,
  ActionRowTrailing,
} from "@freewind-ui/components/action-row"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@freewind-ui/primitives/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  createDirectory,
  createFile,
  deleteEntries,
  downloadFileUrl,
  newRequestId,
  renameEntry,
  restoreEntries,
  uploadFile,
} from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useQueryClient } from "@tanstack/react-query"
import {
  RecycleContextMenuItems,
  RecycleDropdownMenuItems,
} from "@web/components/custom/RecycleActionButton"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import {
  createBatchUploadTracker,
  UploadProgressBar,
  type UploadProgressState,
} from "@web/components/custom/UploadProgressBar"
import { cn } from "@web/lib/utils"
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  FilePlus,
  FolderOpen,
  FolderPlus,
  Laptop,
  MoreHorizontal,
  Pencil,
  Scissors,
  Server,
  Upload,
  X,
} from "lucide-react"
import {
  type DragEvent,
  type MouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import { dirnameOf, normalizePath, sortFinderItems } from "./domain"
import { FileKindIcon } from "./FileKindIcon"
import {
  type DeleteDialogState,
  FilesDeleteDialog,
  FilesNameDialog,
} from "./FilesDialogs"
import {
  filesKeys,
  useFinderDirectoryQuery,
  useFinderHomeQuery,
} from "./queries"
import type {
  FinderClipboard,
  FinderDragPayload,
  FinderExtraPane,
  FinderItem,
} from "./types"

export const FINDER_DRAG_MIME = "application/x-hostdeck-finder-paths"

export type HostOptionItem = {
  id: string
  name: string
  subtitle: string
  isLocal: boolean
}

export const parseFinderDragPayload = (
  dt: DataTransfer,
  fallbackHostId: string,
  fallbackHostName: string
): FinderDragPayload | null => {
  const raw = dt.getData(FINDER_DRAG_MIME)
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const paths = parsed.filter((v): v is string => typeof v === "string")
      if (paths.length === 0) return null
      return {
        sourceHostId: fallbackHostId,
        sourceHostName: fallbackHostName,
        paths,
      }
    }
    if (parsed && typeof parsed === "object" && "paths" in parsed) {
      const obj = parsed as Partial<FinderDragPayload>
      const paths = Array.isArray(obj.paths)
        ? obj.paths.filter((v): v is string => typeof v === "string")
        : []
      if (paths.length === 0) return null
      return {
        sourceHostId:
          typeof obj.sourceHostId === "string"
            ? obj.sourceHostId
            : fallbackHostId,
        sourceHostName:
          typeof obj.sourceHostName === "string"
            ? obj.sourceHostName
            : fallbackHostName,
        paths,
      }
    }
    return null
  } catch {
    return null
  }
}

type FileHostPaneProps = {
  pane: FinderExtraPane
  hostOptions: HostOptionItem[]
  showHidden: boolean
  clipboard: FinderClipboard | null
  onChangeHost: (paneId: string, hostId: string) => void
  onInitHome: (paneId: string, homePath: string) => void
  onNavigate: (paneId: string, path: string) => void
  onGoBack: (paneId: string) => void
  onGoForward: (paneId: string) => void
  onClose: (paneId: string) => void
  onCopyToClipboard: (clipboard: FinderClipboard) => void
  onPasteIntoPane: (destHostId: string, destPath: string) => void
  onDropRequest: (
    payload: FinderDragPayload,
    destHostId: string,
    destHostName: string,
    destPath: string,
    pos: { x: number; y: number }
  ) => void
}

/**
 * 独立多主机文件窗格：可在文件管理页内同时打开多个不同 Host 的目录，
 * 支持浏览、新建、重命名、删除、上传、下载、复制/剪切/粘贴与跨主机拖拽。
 */
export const FileHostPane = ({
  pane,
  hostOptions,
  showHidden,
  clipboard,
  onChangeHost,
  onInitHome,
  onNavigate,
  onGoBack,
  onGoForward,
  onClose,
  onCopyToClipboard,
  onPasteIntoPane,
  onDropRequest,
}: FileHostPaneProps) => {
  const queryClient = useQueryClient()
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null)
  const [dropContainerActive, setDropContainerActive] = useState(false)
  const [busy, setBusy] = useState(false)

  const [nameDialog, setNameDialog] = useState<
    | { mode: "create-dir" }
    | { mode: "create-file" }
    | { mode: "rename"; item: FinderItem }
    | null
  >(null)
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState | null>(
    null
  )

  const hostMeta = hostOptions.find((item) => item.id === pane.hostId) ??
    hostOptions[0] ?? {
      id: pane.hostId,
      name: pane.hostId === LOCAL_HOST_ID ? "本机" : pane.hostId,
      subtitle: "",
      isLocal: pane.hostId === LOCAL_HOST_ID,
    }

  const homeQuery = useFinderHomeQuery(pane.hostId)

  useEffect(() => {
    if (!pane.initialized && homeQuery.data) {
      onInitHome(pane.id, homeQuery.data)
    }
  }, [pane.id, pane.initialized, homeQuery.data, onInitHome])

  const dirQuery = useFinderDirectoryQuery(pane.path, true, pane.hostId)

  const items = useMemo(() => {
    const raw = dirQuery.data?.items ?? []
    const visible = showHidden ? raw : raw.filter((item) => !item.hidden)
    return sortFinderItems(visible, "name", "asc", true)
  }, [dirQuery.data?.items, showHidden])

  const refreshPane = () => {
    void queryClient.invalidateQueries({
      queryKey: filesKeys.hostAll(pane.hostId),
    })
  }

  const handleSelectItem = (item: FinderItem, event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev)
        if (next.has(item.path)) next.delete(item.path)
        else next.add(item.path)
        return next
      })
    } else {
      setSelectedPaths(new Set([item.path]))
    }
  }

  const targetItemsFor = (item: FinderItem): FinderItem[] => {
    if (selectedPaths.has(item.path) && selectedPaths.size > 1) {
      return items.filter((entry) => selectedPaths.has(entry.path))
    }
    return [item]
  }

  const startDrag = (event: DragEvent, item: FinderItem) => {
    const paths = selectedPaths.has(item.path)
      ? Array.from(selectedPaths)
      : [item.path]
    const payload: FinderDragPayload = {
      sourceHostId: pane.hostId,
      sourceHostName: hostMeta.name,
      paths,
    }
    event.dataTransfer.setData(FINDER_DRAG_MIME, JSON.stringify(payload))
    event.dataTransfer.effectAllowed = "copyMove"
  }

  const handleFolderDrop = (event: DragEvent, folderPath: string) => {
    event.preventDefault()
    event.stopPropagation()
    setDropTargetPath(null)
    setDropContainerActive(false)
    const payload = parseFinderDragPayload(
      event.dataTransfer,
      pane.hostId,
      hostMeta.name
    )
    if (!payload) return
    onDropRequest(payload, pane.hostId, hostMeta.name, folderPath, {
      x: event.clientX,
      y: event.clientY,
    })
  }

  const handleContainerDrop = (event: DragEvent) => {
    event.preventDefault()
    setDropTargetPath(null)
    setDropContainerActive(false)
    const payload = parseFinderDragPayload(
      event.dataTransfer,
      pane.hostId,
      hostMeta.name
    )
    if (!payload) return
    onDropRequest(payload, pane.hostId, hostMeta.name, pane.path, {
      x: event.clientX,
      y: event.clientY,
    })
  }

  const handleConfirmName = async (value: string) => {
    if (!nameDialog) return
    setBusy(true)
    try {
      const reqId = newRequestId()
      if (nameDialog.mode === "create-dir") {
        await createDirectory(reqId, pane.path, value, pane.hostId)
        toast.success(`已在 ${hostMeta.name} 创建文件夹「${value}」`)
      } else if (nameDialog.mode === "create-file") {
        await createFile(reqId, pane.path, value, pane.hostId)
        toast.success(`已在 ${hostMeta.name} 创建文件「${value}」`)
      } else {
        await renameEntry(reqId, nameDialog.item.path, value, pane.hostId)
        toast.success(`已重命名为「${value}」`)
      }
      setNameDialog(null)
      refreshPane()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteDialog) return
    setBusy(true)
    try {
      const reqId = newRequestId()
      await deleteEntries(reqId, deleteDialog.paths, {
        permanent: deleteDialog.permanent,
        hostId: pane.hostId,
      })
      toast.success(
        `${deleteDialog.permanent ? "已永久删除" : "已移入废纸篓"} ${deleteDialog.paths.length} 项`
      )
      setDeleteDialog(null)
      setSelectedPaths(new Set())
      refreshPane()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  const deletePermanentNow = async (targets: FinderItem[]) => {
    setBusy(true)
    try {
      const reqId = newRequestId()
      await deleteEntries(
        reqId,
        targets.map((t) => t.path),
        { permanent: true, hostId: pane.hostId }
      )
      toast.success(`已永久删除 ${targets.length} 项`)
      setSelectedPaths(new Set())
      refreshPane()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const files = Array.from(fileList)
    setBusy(true)
    const tracker = createBatchUploadTracker(files, setUploadProgress, {
      label: hostMeta.name,
    })
    let uploaded = 0
    try {
      for (const [index, file] of files.entries()) {
        const entry = tracker.startFile(file, index)
        await uploadFile(pane.path, file, {
          hostId: pane.hostId,
          onProgress: entry.onProgress,
        })
        entry.finishFile()
        uploaded += 1
      }
      toast.success(`已上传 ${uploaded} 个文件到 ${hostMeta.name}`)
      refreshPane()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusy(false)
      setUploadProgress(null)
      if (uploadInputRef.current) uploadInputRef.current.value = ""
    }
  }

  const openDeleteFor = (targets: FinderItem[], permanent: boolean) => {
    if (!permanent) {
      void (async () => {
        setBusy(true)
        try {
          const reqId = newRequestId()
          const exec = await deleteEntries(
            reqId,
            targets.map((t) => t.path),
            {
              permanent: false,
              hostId: pane.hostId,
            }
          )
          const trashedEntries =
            exec.kind === "completed" ? (exec.body.trashed ?? []) : []
          const undoAction =
            trashedEntries.length > 0
              ? {
                  label: "撤销",
                  onClick: () => {
                    void (async () => {
                      try {
                        const restored = await restoreEntries(
                          trashedEntries,
                          pane.hostId
                        )
                        if (restored.failed.length > 0) {
                          toast.warning(
                            `已恢复 ${restored.completed.length} 项，失败 ${restored.failed.length} 项`
                          )
                        } else {
                          toast.success(
                            `已恢复 ${restored.completed.length} 项`
                          )
                        }
                        refreshPane()
                      } catch (error) {
                        toast.error(`恢复失败：${describeError(error)}`)
                      }
                    })()
                  },
                }
              : undefined
          toast.success(`已移入废纸篓 ${targets.length} 项`, {
            ...(undoAction ? { action: undoAction, duration: 8000 } : {}),
          })
          setSelectedPaths(new Set())
          refreshPane()
        } catch (error) {
          toast.error(describeError(error))
        } finally {
          setBusy(false)
        }
      })()
      return
    }
    const verb = "永久删除"
    setDeleteDialog({
      title: `在「${hostMeta.name}」${verb} ${targets.length} 项？`,
      description: "此操作将从目标主机磁盘永久删除以下项目，无法撤销：",
      confirmLabel:
        targets.length === 1
          ? `${verb}「${targets[0].name}」`
          : `${verb}这 ${targets.length} 项`,
      permanent: true,
      paths: targets.map((t) => t.path),
      displayItems: targets.map((t) => ({ path: t.path, kind: t.kind })),
    })
  }

  const canGoBack = pane.historyIndex > 0
  const canGoForward = pane.historyIndex < pane.history.length - 1
  const canGoParent = normalizePath(pane.path) !== "/"

  return (
    <div
      data-slot="file-host-pane"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      {/* 窗格顶部：主机选择 + 导航 + 常用操作 */}
      <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/30 px-2 py-1.5">
        {hostOptions.length <= 1 ? (
          <div className="flex min-w-0 items-center gap-1.5 px-1.5 text-xs font-medium">
            {hostMeta.isLocal ? (
              <Laptop className="size-3 shrink-0 text-muted-foreground" />
            ) : (
              <Server className="size-3 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{hostMeta.name}</span>
          </div>
        ) : (
          <div className="w-40 min-w-0">
            <Select
              value={pane.hostId}
              onValueChange={(value) => {
                if (typeof value === "string" && value) {
                  setSelectedPaths(new Set())
                  onChangeHost(pane.id, value)
                }
              }}
            >
              <SelectTrigger
                aria-label="选择窗格主机"
                className="h-7 w-full text-xs"
              >
                <SelectValue>
                  <span className="flex min-w-0 items-center gap-1.5">
                    {hostMeta.isLocal ? (
                      <Laptop className="size-3 shrink-0" />
                    ) : (
                      <Server className="size-3 shrink-0" />
                    )}
                    <span className="truncate">{hostMeta.name}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {hostOptions.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    <span className="flex items-center gap-1.5">
                      {item.isLocal ? (
                        <Laptop className="size-3 shrink-0" />
                      ) : (
                        <Server className="size-3 shrink-0" />
                      )}
                      <span className="truncate">{item.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={!canGoBack}
            aria-label="后退"
            onClick={() => onGoBack(pane.id)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={!canGoForward}
            aria-label="前进"
            onClick={() => onGoForward(pane.id)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={!canGoParent}
            aria-label="上级目录"
            onClick={() => onNavigate(pane.id, dirnameOf(pane.path))}
          >
            <ArrowUp className="size-3.5" />
          </Button>
        </div>

        <div className="ml-auto flex items-center gap-1">
          {clipboard ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onPasteIntoPane(pane.hostId, pane.path)}
              title={`从 ${clipboard.hostName ?? "当前主机"} 粘贴 ${clipboard.paths.length} 项`}
            >
              <ClipboardPaste className="size-3" />
              粘贴({clipboard.paths.length})
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="新建文件夹"
            title="新建文件夹"
            onClick={() => setNameDialog({ mode: "create-dir" })}
          >
            <FolderPlus className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="新建文件"
            title="新建文件"
            onClick={() => setNameDialog({ mode: "create-file" })}
          >
            <FilePlus className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="上传文件"
            title="上传文件"
            onClick={() => uploadInputRef.current?.click()}
          >
            <Upload className="size-3.5" />
          </Button>
          <RefreshButton
            size="icon-sm"
            variant="ghost"
            aria-label="刷新窗格"
            title="刷新"
            onRefresh={refreshPane}
            refreshing={dirQuery.isFetching}
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="关闭分屏窗格"
            title="关闭窗格"
            onClick={() => onClose(pane.id)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* 路径栏 */}
      <div className="flex items-center justify-between gap-2 border-b bg-muted/15 px-2.5 py-1 text-[11px] text-muted-foreground">
        <span className="truncate font-mono" title={pane.path}>
          {pane.path}
        </span>
        <Badge variant="outline" className="shrink-0 text-[10px]">
          {items.length} 项
        </Badge>
      </div>

      {uploadProgress ? <UploadProgressBar progress={uploadProgress} /> : null}

      {/* 文件列表（支持拖入当前目录或任意子文件夹） */}
      <div
        role="listbox"
        aria-label={`${hostMeta.name} 文件列表`}
        className={cn(
          "min-h-0 flex-1 overflow-auto p-1.5 transition-colors",
          dropContainerActive &&
            "bg-primary/5 ring-1 ring-primary/40 ring-inset"
        )}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(FINDER_DRAG_MIME)) {
            e.preventDefault()
            setDropContainerActive(true)
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) {
            setDropContainerActive(false)
          }
        }}
        onDrop={handleContainerDrop}
      >
        {dirQuery.isLoading ? (
          <div className="flex h-32 items-center justify-center gap-2 text-xs text-muted-foreground">
            <Spinner decorative className="size-4" />
            正在读取 {hostMeta.name} 目录…
          </div>
        ) : dirQuery.isError ? (
          <div className="p-3 text-xs text-destructive">
            {describeError(dirQuery.error)}
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col">
            {canGoParent ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedPaths(new Set())
                  onNavigate(pane.id, dirnameOf(pane.path))
                }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                title="返回上一级目录"
              >
                <ArrowUp className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">..（上一级）</span>
              </button>
            ) : null}
            <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">
              目录为空（可将文件拖放到此处）
            </div>
          </div>
        ) : (
          <ActionRowGroup className="gap-0.5">
            {items.map((item) => {
              const selected = selectedPaths.has(item.path)
              const isDropFolder =
                item.kind === "dir" && dropTargetPath === item.path
              return (
                <ContextMenu key={item.path}>
                  <ContextMenuTrigger
                    render={
                      <ActionRow
                        rowId={item.path}
                        surface="background"
                        selected={selected}
                        role="option"
                        aria-selected={selected}
                        tabIndex={0}
                        draggable
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && item.kind === "dir") {
                            setSelectedPaths(new Set())
                            onNavigate(pane.id, item.path)
                          } else if (e.key === " ") {
                            e.preventDefault()
                            setSelectedPaths(new Set([item.path]))
                          }
                        }}
                        onDragStart={(e) => startDrag(e, item)}
                        onDragOver={
                          item.kind === "dir"
                            ? (e) => {
                                if (
                                  e.dataTransfer.types.includes(
                                    FINDER_DRAG_MIME
                                  )
                                ) {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  setDropTargetPath(item.path)
                                  setDropContainerActive(false)
                                }
                              }
                            : undefined
                        }
                        onDragLeave={
                          item.kind === "dir"
                            ? () => {
                                setDropTargetPath((prev) =>
                                  prev === item.path ? null : prev
                                )
                              }
                            : undefined
                        }
                        onDrop={
                          item.kind === "dir"
                            ? (e) => handleFolderDrop(e, item.path)
                            : undefined
                        }
                        onDoubleClick={() => {
                          if (item.kind === "dir") {
                            setSelectedPaths(new Set())
                            onNavigate(pane.id, item.path)
                          }
                        }}
                        className={cn(
                          "cursor-pointer text-xs select-none",
                          isDropFolder && "bg-primary/20 ring-1 ring-primary"
                        )}
                      />
                    }
                  >
                    <ActionRowContent
                      className="gap-2 px-2 py-1"
                      onClick={(e) => handleSelectItem(item, e)}
                    >
                      <FileKindIcon item={item} className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        {item.name}
                      </span>
                      <ActionRowTrailing className="gap-2">
                        <span className="hidden shrink-0 text-[11px] text-muted-foreground tabular-nums sm:inline">
                          {item.size > 0 || item.kind === "file"
                            ? formatBytes(item.size)
                            : "—"}
                        </span>
                        <span className="hidden shrink-0 text-[11px] text-muted-foreground tabular-nums lg:inline">
                          {formatTimestamp(item.modified)}
                        </span>
                      </ActionRowTrailing>
                    </ActionRowContent>
                    <ActionRowActions onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <ActionRowAction
                              icon={<MoreHorizontal />}
                              label="更多"
                              aria-label={`更多操作：${item.name}`}
                              onClick={(e) => e.stopPropagation()}
                            />
                          }
                        />
                        <DropdownMenuContent align="end">
                          {item.kind === "dir" ? (
                            <DropdownMenuItem
                              onClick={() => onNavigate(pane.id, item.path)}
                            >
                              <FolderOpen className="size-3.5" />
                              打开目录
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onClick={() =>
                                window.open(
                                  downloadFileUrl(item.path, pane.hostId),
                                  "_blank"
                                )
                              }
                            >
                              <Download className="size-3.5" />
                              下载
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => {
                              const targets = targetItemsFor(item)
                              onCopyToClipboard({
                                mode: "copy",
                                hostId: pane.hostId,
                                hostName: hostMeta.name,
                                paths: targets.map((t) => t.path),
                              })
                              toast.info(
                                `已拷贝 ${targets.length} 项（${hostMeta.name}）`
                              )
                            }}
                          >
                            <Copy className="size-3.5" />
                            复制
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              const targets = targetItemsFor(item)
                              onCopyToClipboard({
                                mode: "cut",
                                hostId: pane.hostId,
                                hostName: hostMeta.name,
                                paths: targets.map((t) => t.path),
                              })
                              toast.info(
                                `已剪切 ${targets.length} 项（${hostMeta.name}）`
                              )
                            }}
                          >
                            <Scissors className="size-3.5" />
                            剪切
                          </DropdownMenuItem>
                          {clipboard ? (
                            <DropdownMenuItem
                              onClick={() =>
                                onPasteIntoPane(
                                  pane.hostId,
                                  item.kind === "dir" ? item.path : pane.path
                                )
                              }
                            >
                              <ClipboardPaste className="size-3.5" />
                              粘贴到此{item.kind === "dir" ? "文件夹" : "目录"}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() =>
                              setNameDialog({ mode: "rename", item })
                            }
                          >
                            <Pencil className="size-3.5" />
                            重命名
                          </DropdownMenuItem>
                          <RecycleDropdownMenuItems
                            disabled={busy}
                            onRecycle={() =>
                              openDeleteFor(targetItemsFor(item), false)
                            }
                            onPermanentDelete={() =>
                              void deletePermanentNow(targetItemsFor(item))
                            }
                            permanentConfirm={{
                              title: `永久删除所选的 ${targetItemsFor(item).length} 项？`,
                              description:
                                "此操作将从目标主机磁盘永久删除以下项目，无法撤销。",
                            }}
                          />
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </ActionRowActions>
                  </ContextMenuTrigger>

                  <ContextMenuContent>
                    {item.kind === "dir" ? (
                      <ContextMenuItem
                        onClick={() => onNavigate(pane.id, item.path)}
                      >
                        <FolderOpen className="size-3.5" />
                        打开目录
                      </ContextMenuItem>
                    ) : (
                      <ContextMenuItem
                        onClick={() =>
                          window.open(
                            downloadFileUrl(item.path, pane.hostId),
                            "_blank"
                          )
                        }
                      >
                        <Download className="size-3.5" />
                        下载
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onClick={() => {
                        const targets = targetItemsFor(item)
                        onCopyToClipboard({
                          mode: "copy",
                          hostId: pane.hostId,
                          hostName: hostMeta.name,
                          paths: targets.map((t) => t.path),
                        })
                        toast.info(
                          `已拷贝 ${targets.length} 项（${hostMeta.name}）`
                        )
                      }}
                    >
                      <Copy className="size-3.5" />
                      复制
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() => {
                        const targets = targetItemsFor(item)
                        onCopyToClipboard({
                          mode: "cut",
                          hostId: pane.hostId,
                          hostName: hostMeta.name,
                          paths: targets.map((t) => t.path),
                        })
                        toast.info(
                          `已剪切 ${targets.length} 项（${hostMeta.name}）`
                        )
                      }}
                    >
                      <Scissors className="size-3.5" />
                      剪切
                    </ContextMenuItem>
                    {clipboard ? (
                      <ContextMenuItem
                        onClick={() =>
                          onPasteIntoPane(
                            pane.hostId,
                            item.kind === "dir" ? item.path : pane.path
                          )
                        }
                      >
                        <ClipboardPaste className="size-3.5" />
                        粘贴到此{item.kind === "dir" ? "文件夹" : "目录"}
                      </ContextMenuItem>
                    ) : null}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onClick={() => setNameDialog({ mode: "rename", item })}
                    >
                      <Pencil className="size-3.5" />
                      重命名
                    </ContextMenuItem>
                    <RecycleContextMenuItems
                      disabled={busy}
                      onRecycle={() =>
                        openDeleteFor(targetItemsFor(item), false)
                      }
                      onPermanentDelete={() =>
                        void deletePermanentNow(targetItemsFor(item))
                      }
                      permanentConfirm={{
                        title: `永久删除所选的 ${targetItemsFor(item).length} 项？`,
                        description:
                          "此操作将从目标主机磁盘永久删除以下项目，无法撤销。",
                      }}
                    />
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </ActionRowGroup>
        )}
      </div>

      <input
        ref={uploadInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadFiles(e.target.files)}
      />

      <FilesNameDialog
        open={Boolean(nameDialog)}
        title={
          nameDialog?.mode === "create-dir"
            ? `在 ${hostMeta.name} 新建文件夹`
            : nameDialog?.mode === "create-file"
              ? `在 ${hostMeta.name} 新建文件`
              : "重命名"
        }
        description={
          nameDialog?.mode === "rename"
            ? `输入「${nameDialog.item.name}」的新名称`
            : `目标目录：${pane.path}`
        }
        initialValue={nameDialog?.mode === "rename" ? nameDialog.item.name : ""}
        confirmLabel={nameDialog?.mode === "rename" ? "重命名" : "创建"}
        busy={busy}
        onClose={() => setNameDialog(null)}
        onConfirm={(val) => void handleConfirmName(val)}
      />

      <FilesDeleteDialog
        state={deleteDialog}
        busy={busy}
        onClose={() => setDeleteDialog(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  )
}
