import {
  type DirectoryEntry,
  FileBrowser,
  type FileBrowserAction,
  type FileBrowserDragDrop,
  type FileBrowserHandle,
} from "@freewind-ui/components/file-browser"
import { Button } from "@freewind-ui/primitives/button"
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
  fetchDirectory,
  newRequestId,
  renameEntry,
  restoreEntries,
  uploadFile,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useQueryClient } from "@tanstack/react-query"
import {
  createBatchUploadTracker,
  UploadProgressBar,
  type UploadProgressState,
} from "@web/components/custom/UploadProgressBar"
import {
  HostDisplay,
  useHostDisplayMeta,
} from "@web/features/hosts/HostDisplay"
import {
  ClipboardPaste,
  Copy,
  Download,
  FolderOpen,
  Pencil,
  RotateCw,
  Scissors,
  Trash2,
  WifiOff,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { mergeDirectoryItems, normalizePath } from "./domain"
import {
  type DeleteDialogState,
  FilesDeleteDialog,
  FilesNameDialog,
} from "./FilesDialogs"
import { filesKeys, useFinderHomeQuery } from "./queries"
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
  refreshToken?: number
  onChangeHost: (paneId: string, hostId: string) => void
  onInitHome: (paneId: string, homePath: string) => void
  onNavigate: (paneId: string, path: string) => void
  onGoBack?: (paneId: string) => void
  onGoForward?: (paneId: string) => void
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

const toDirectoryEntry = (item: FinderItem): DirectoryEntry => ({
  name: item.name,
  path: item.path,
  type: item.kind === "dir" ? "directory" : "file",
  size: item.size > 0 || item.kind === "file" ? item.size : undefined,
  modifiedAt: item.modified > 0 ? item.modified * 1000 : undefined,
  meta:
    item.size > 0 || item.kind === "file" ? formatBytes(item.size) : undefined,
})

const toFinderItem = (entry: DirectoryEntry): FinderItem => ({
  name: entry.name,
  path: entry.path,
  kind: entry.type === "directory" ? "dir" : "file",
  size: entry.size ?? 0,
  allocatedSize: 0,
  modified:
    typeof entry.modifiedAt === "number"
      ? Math.floor(entry.modifiedAt / 1000)
      : 0,
  hidden: entry.name.startsWith("."),
  folded: false,
  fileCount: 0,
  dirCount: 0,
  indexed: false,
})

/**
 * 独立多主机文件窗格：基于 `@freewind-ui/components/file-browser` 的 `FileBrowser`，
 * 选择态（多选/Shift 连选）与拖放高亮均由底层组件托管，这里只挂载主机业务操作。
 */
export const FileHostPane = ({
  pane,
  hostOptions,
  showHidden,
  clipboard,
  refreshToken,
  onChangeHost,
  onInitHome,
  onNavigate,
  onClose,
  onCopyToClipboard,
  onPasteIntoPane,
  onDropRequest,
}: FileHostPaneProps) => {
  const queryClient = useQueryClient()
  const browserRef = useRef<FileBrowserHandle>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const uploadDirRef = useRef(pane.path)
  const itemsByPathRef = useRef<Map<string, FinderItem>>(new Map())
  const prevRefreshTokenRef = useRef(refreshToken)
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const [nameDialog, setNameDialog] = useState<
    | { mode: "create-dir"; dirPath: string }
    | { mode: "create-file"; dirPath: string }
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

  const hostDisplayMeta = useHostDisplayMeta(pane.hostId)
  const isKnownOffline = !hostMeta.isLocal && hostDisplayMeta.offline
  const homeQuery = useFinderHomeQuery(
    pane.hostId,
    !pane.initialized && !isKnownOffline
  )

  useEffect(() => {
    if (!pane.initialized && !isKnownOffline && homeQuery.data) {
      onInitHome(pane.id, homeQuery.data)
    }
  }, [pane.id, pane.initialized, isKnownOffline, homeQuery.data, onInitHome])

  useEffect(() => {
    if (prevRefreshTokenRef.current === refreshToken) return
    prevRefreshTokenRef.current = refreshToken
    browserRef.current?.refresh()
  }, [refreshToken])

  const refreshPane = useCallback(() => {
    browserRef.current?.refresh()
    void queryClient.invalidateQueries({
      queryKey: filesKeys.hostAll(pane.hostId),
    })
  }, [pane.hostId, queryClient])

  const loadEntries = useCallback(
    async (dirPath: string): Promise<DirectoryEntry[]> => {
      const normalized = normalizePath(dirPath)
      const live = await fetchDirectory(normalized, pane.hostId)
      const merged = mergeDirectoryItems(live.entries, null)
      const visible = showHidden
        ? merged
        : merged.filter((item) => !item.hidden)
      const map = new Map<string, FinderItem>()
      for (const item of visible) map.set(item.path, item)
      itemsByPathRef.current = map
      return visible.map(toDirectoryEntry)
    },
    [pane.hostId, showHidden]
  )

  const targetItemsFor = useCallback(
    (entry: DirectoryEntry): FinderItem[] => {
      if (selectedPaths.includes(entry.path) && selectedPaths.length > 1) {
        return selectedPaths
          .map((p) => itemsByPathRef.current.get(p))
          .filter((item): item is FinderItem => Boolean(item))
      }
      return [itemsByPathRef.current.get(entry.path) ?? toFinderItem(entry)]
    },
    [selectedPaths]
  )

  const dragDrop = useMemo<FileBrowserDragDrop>(
    () => ({
      getDragData: (dragEntries, dataTransfer) => {
        const payload: FinderDragPayload = {
          sourceHostId: pane.hostId,
          sourceHostName: hostMeta.name,
          paths: dragEntries.map((entry) => entry.path),
        }
        dataTransfer.setData(FINDER_DRAG_MIME, JSON.stringify(payload))
        dataTransfer.effectAllowed = "copyMove"
      },
      canDrop: (_targetDir, dataTransfer) =>
        dataTransfer.types.includes(FINDER_DRAG_MIME),
      onDrop: (targetDirPath, dataTransfer, pos) => {
        const payload = parseFinderDragPayload(
          dataTransfer,
          pane.hostId,
          hostMeta.name
        )
        if (!payload) return
        onDropRequest(payload, pane.hostId, hostMeta.name, targetDirPath, pos)
      },
    }),
    [hostMeta.name, onDropRequest, pane.hostId]
  )

  const handleConfirmName = async (value: string) => {
    if (!nameDialog) return
    setBusy(true)
    try {
      const reqId = newRequestId()
      if (nameDialog.mode === "create-dir") {
        await createDirectory(reqId, nameDialog.dirPath, value, pane.hostId)
        toast.success(`已在 ${hostMeta.name} 创建文件夹「${value}」`)
      } else if (nameDialog.mode === "create-file") {
        await createFile(reqId, nameDialog.dirPath, value, pane.hostId)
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
      browserRef.current?.clearSelection()
      refreshPane()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  const moveToTrash = useCallback(
    async (targets: FinderItem[]) => {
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
                        toast.success(`已恢复 ${restored.completed.length} 项`)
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
        browserRef.current?.clearSelection()
        refreshPane()
      } catch (error) {
        toast.error(describeError(error))
      } finally {
        setBusy(false)
      }
    },
    [pane.hostId, refreshPane]
  )

  const openPermanentDelete = useCallback(
    (targets: FinderItem[]) => {
      setDeleteDialog({
        title: `在「${hostMeta.name}」永久删除 ${targets.length} 项？`,
        description: "此操作将从目标主机磁盘永久删除以下项目，无法撤销：",
        confirmLabel:
          targets.length === 1
            ? `永久删除「${targets[0].name}」`
            : `永久删除这 ${targets.length} 项`,
        permanent: true,
        paths: targets.map((t) => t.path),
        displayItems: targets.map((t) => ({ path: t.path, kind: t.kind })),
      })
    },
    [hostMeta.name]
  )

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
        await uploadFile(uploadDirRef.current, file, {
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

  const getEntryActions = useCallback(
    (entry: DirectoryEntry): FileBrowserAction[] => {
      const actions: FileBrowserAction[] = []
      if (entry.type === "directory") {
        actions.push({
          key: "open",
          label: "打开目录",
          icon: <FolderOpen className="size-3.5" />,
          onSelect: (target) => browserRef.current?.navigate(target.path),
        })
      } else {
        actions.push({
          key: "download",
          label: "下载",
          icon: <Download className="size-3.5" />,
          onSelect: (target) => {
            window.open(downloadFileUrl(target.path, pane.hostId), "_blank")
          },
        })
      }
      actions.push(
        {
          key: "copy",
          label: "复制",
          icon: <Copy className="size-3.5" />,
          separatorBefore: true,
          onSelect: (target) => {
            const targets = targetItemsFor(target)
            onCopyToClipboard({
              mode: "copy",
              hostId: pane.hostId,
              hostName: hostMeta.name,
              paths: targets.map((t) => t.path),
            })
            toast.info(`已拷贝 ${targets.length} 项（${hostMeta.name}）`)
          },
        },
        {
          key: "cut",
          label: "剪切",
          icon: <Scissors className="size-3.5" />,
          onSelect: (target) => {
            const targets = targetItemsFor(target)
            onCopyToClipboard({
              mode: "cut",
              hostId: pane.hostId,
              hostName: hostMeta.name,
              paths: targets.map((t) => t.path),
            })
            toast.info(`已剪切 ${targets.length} 项（${hostMeta.name}）`)
          },
        }
      )
      if (clipboard) {
        actions.push({
          key: "paste",
          label: `粘贴到此${entry.type === "directory" ? "文件夹" : "目录"}`,
          icon: <ClipboardPaste className="size-3.5" />,
          onSelect: (target) => {
            onPasteIntoPane(
              pane.hostId,
              target.type === "directory" ? target.path : pane.path
            )
          },
        })
      }
      actions.push(
        {
          key: "rename",
          label: "重命名",
          icon: <Pencil className="size-3.5" />,
          separatorBefore: true,
          onSelect: (target) => {
            setNameDialog({
              mode: "rename",
              item:
                itemsByPathRef.current.get(target.path) ?? toFinderItem(target),
            })
          },
        },
        {
          key: "trash",
          label: "移入废纸篓",
          icon: <Trash2 className="size-3.5" />,
          disabled: busy,
          onSelect: (target) => void moveToTrash(targetItemsFor(target)),
        },
        {
          key: "delete-permanent",
          label: "永久删除",
          icon: <Trash2 className="size-3.5" />,
          variant: "destructive",
          disabled: busy,
          onSelect: (target) => openPermanentDelete(targetItemsFor(target)),
        }
      )
      return actions
    },
    [
      busy,
      clipboard,
      hostMeta.name,
      moveToTrash,
      onCopyToClipboard,
      onPasteIntoPane,
      openPermanentDelete,
      pane.hostId,
      pane.path,
      targetItemsFor,
    ]
  )

  const hostSelector =
    hostOptions.length <= 1 ? (
      <div className="flex min-w-0 items-center gap-1.5 px-1.5 text-xs font-medium">
        <HostDisplay
          hostId={hostMeta.id}
          name={hostMeta.name}
          isLocal={hostMeta.isLocal}
          iconClassName="size-3 shrink-0"
        />
      </div>
    ) : (
      <div className="w-36 min-w-0">
        <Select
          value={pane.hostId}
          onValueChange={(value) => {
            if (typeof value === "string" && value) {
              browserRef.current?.clearSelection()
              onChangeHost(pane.id, value)
            }
          }}
        >
          <SelectTrigger aria-label="选择窗格主机" className="w-full text-xs">
            <SelectValue>
              <HostDisplay
                hostId={hostMeta.id}
                name={hostMeta.name}
                isLocal={hostMeta.isLocal}
                className="flex min-w-0 items-center gap-1.5"
                iconClassName="size-3 shrink-0"
              />
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {hostOptions.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                <HostDisplay
                  hostId={item.id}
                  name={item.name}
                  isLocal={item.isLocal}
                  className="flex items-center gap-1.5"
                  iconClassName="size-3 shrink-0"
                />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )

  const toolbarActions = (
    <>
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
        aria-label="关闭分屏窗格"
        title="关闭窗格"
        onClick={() => onClose(pane.id)}
      >
        <X className="size-3.5" />
      </Button>
    </>
  )

  const ready = pane.initialized

  return (
    <div
      data-slot="file-host-pane"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      {uploadProgress ? <UploadProgressBar progress={uploadProgress} /> : null}

      {ready ? (
        <FileBrowser
          ref={browserRef}
          key={pane.hostId}
          rootPath="/"
          initialPath={pane.path}
          loadEntries={loadEntries}
          mode="browser"
          selectionMode="multiple"
          selectedPaths={selectedPaths}
          onSelectionChange={setSelectedPaths}
          fileTypeIcons
          maxHeight="100%"
          className="min-h-0 flex-1"
          showBuiltInActions={false}
          toolbarStart={hostSelector}
          toolbarActions={toolbarActions}
          onPathChange={(nextPath) => {
            uploadDirRef.current = nextPath
            onNavigate(pane.id, nextPath)
          }}
          onCreateFolder={(dirPath) =>
            setNameDialog({ mode: "create-dir", dirPath })
          }
          onCreateFile={(dirPath) =>
            setNameDialog({ mode: "create-file", dirPath })
          }
          onUpload={(dirPath) => {
            uploadDirRef.current = dirPath
            uploadInputRef.current?.click()
          }}
          getEntryActions={getEntryActions}
          dragDrop={dragDrop}
          emptyText="目录为空（可将文件拖放到此处）"
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b px-2 py-1.5">
            <div className="flex min-w-0 items-center gap-1">
              {hostSelector}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {toolbarActions}
            </div>
          </div>
          {isKnownOffline ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
              <WifiOff className="size-4" />
              <p>{hostMeta.name} 当前不在线，已跳过目录读取</p>
            </div>
          ) : homeQuery.isError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
              <p>
                读取 {hostMeta.name} 目录失败：{describeError(homeQuery.error)}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void homeQuery.refetch()}
              >
                <RotateCw className="size-3.5" />
                重试
              </Button>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Spinner decorative className="size-4" />
              正在读取 {hostMeta.name} 目录…
            </div>
          )}
        </div>
      )}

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
            : `目标目录：${nameDialog?.dirPath ?? pane.path}`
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
