import type { FileEntry } from "@shared/api-contract"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@web/components/ui/resizable"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import type { EntryAction } from "@web/features/files/actions"
import { dirnameOf } from "@web/features/files/domain"
import {
  type PaneId,
  resolveDropAction,
  type SplitMode,
} from "@web/features/files/finderWorkspace"
import { useFilesLocalStore } from "@web/features/files/store"
import { type FilesModel, useFiles } from "@web/features/files/useFiles"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import {
  AlertTriangle,
  ClipboardCopy,
  ClipboardPaste,
  Columns2,
  Copy,
  Download,
  FilePlus,
  FolderInput,
  FolderPlus,
  FolderTree,
  Pencil,
  Rows2,
  Scissors,
  Square,
  Trash2,
} from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { DeleteDialog } from "./DeleteDialog"
import { DirectoryTree } from "./DirectoryTree"
import { EntryNameDialog } from "./EntryNameDialog"
import { FilesToolbar } from "./FilesToolbar"
import { FinderFavoritesBar } from "./FinderFavoritesBar"
import { FinderPane } from "./FinderPane"
import { MoveDialog } from "./MoveDialog"

type TransferState = {
  paneId: PaneId
  mode: "copy" | "move"
  paths: string[]
  names: string[]
}

type DeleteState = {
  paneId: PaneId
  paths: string[]
  names: string[]
}

type CreateState = {
  paneId: PaneId
  kind: "mkdir" | "newfile"
}

const createFinderShortcutListener =
  (activeModel: FilesModel, onPaste: (model: FilesModel) => Promise<void>) =>
  (event: KeyboardEvent): void => {
    if (!(event.metaKey || event.ctrlKey)) return
    const target = event.target as HTMLElement | null
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return
    }
    const key = event.key.toLowerCase()
    const currentSelected = activeModel.selectedEntries.map((e) => e.path)
    if (key === "c" && currentSelected.length > 0) {
      event.preventDefault()
      useFilesLocalStore
        .getState()
        .setClipboard("copy", currentSelected, activeModel.paneId)
      toast.success(`已复制 ${currentSelected.length} 项到剪贴板`)
    } else if (key === "x" && currentSelected.length > 0) {
      event.preventDefault()
      useFilesLocalStore
        .getState()
        .setClipboard("cut", currentSelected, activeModel.paneId)
      toast.success(`已剪切 ${currentSelected.length} 项到剪贴板`)
    } else if (key === "v") {
      const clip = useFilesLocalStore.getState().finder.clipboard
      if (clip && clip.paths.length > 0) {
        event.preventDefault()
        void onPaste(activeModel)
      }
    }
  }

export const FilesPage = () => {
  const local = useFilesLocalStore()
  const primaryModel = useFiles("primary")
  const secondaryModel = useFiles("secondary")
  const isSplit = local.finder.splitMode !== "single"
  const activePane: PaneId =
    isSplit && local.finder.activePane === "secondary" ? "secondary" : "primary"
  const activeModel = activePane === "secondary" ? secondaryModel : primaryModel

  const isDesktop = useIsDesktop()
  const [createState, setCreateState] = useState<CreateState | null>(null)
  const [renameTarget, setRenameTarget] = useState<{
    paneId: PaneId
    entry: FileEntry
  } | null>(null)
  const [deleteState, setDeleteState] = useState<DeleteState | null>(null)
  const [transfer, setTransfer] = useState<TransferState | null>(null)
  // 手机上的目录抽屉；桌面不用它（两套不同时挂载）
  const [treeOpen, setTreeOpen] = useState(false)

  useHistoryOverlay(
    createState !== null ||
      renameTarget !== null ||
      deleteState !== null ||
      transfer !== null,
    () => {
      setCreateState(null)
      setRenameTarget(null)
      setDeleteState(null)
      setTransfer(null)
    }
  )

  // 抽屉也是浮层：系统返回先关抽屉，不直接回退页面
  useHistoryOverlay(treeOpen, () => setTreeOpen(false))

  const navigateFromTree = (path: string): void => {
    activeModel.enterDirectory(path)
    setTreeOpen(false)
  }

  const handlePasteToPane = useCallback(
    async (targetModel: FilesModel) => {
      const clip = useFilesLocalStore.getState().finder.clipboard
      if (!clip || clip.paths.length === 0 || !targetModel.currentPath) return
      const check = resolveDropAction({
        sourcePaths: clip.paths,
        destDir: targetModel.currentPath,
        altKeyCopy: clip.mode === "copy",
      })
      if (!check.allowed) {
        toast.error(check.reason ?? "无法粘贴到当前目录")
        return
      }
      const ok = await targetModel.transferEntries(
        check.mode,
        [...clip.paths],
        targetModel.currentPath
      )
      if (ok && clip.mode === "cut") {
        local.clearClipboard()
      }
    },
    [local]
  )

  const handleDropToPath = useCallback(
    (destDir: string, sourcePaths: string[], altKeyCopy: boolean): void => {
      const check = resolveDropAction({ sourcePaths, destDir, altKeyCopy })
      if (!check.allowed) {
        toast.error(check.reason ?? "无法拖放到此处")
        return
      }
      const effectiveSources =
        check.mode === "move"
          ? sourcePaths.filter((src) => dirnameOf(src) !== destDir)
          : sourcePaths
      if (effectiveSources.length === 0) return
      void activeModel.transferEntries(check.mode, effectiveSources, destDir)
    },
    [activeModel]
  )

  useEffect(() => {
    const onKeyDown = createFinderShortcutListener(
      activeModel,
      handlePasteToPane
    )
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [activeModel, handlePasteToPane])

  const buildActions = (paneModel: FilesModel): EntryAction[] => {
    const selectedPaths = paneModel.selectedEntries.map((entry) => entry.path)
    const selectedNames = paneModel.selectedEntries.map((entry) => entry.name)
    const singleEntry =
      paneModel.selectedEntries.length === 1
        ? paneModel.selectedEntries[0]
        : null
    const downloadable = singleEntry?.kind === "file" ? singleEntry : null
    const busy = paneModel.isMutating
    const noSelection = selectedPaths.length === 0
    const clip = local.finder.clipboard

    return [
      {
        key: "mkdir",
        label: "新建文件夹",
        icon: FolderPlus,
        disabled: busy,
        run: () => setCreateState({ paneId: paneModel.paneId, kind: "mkdir" }),
      },
      {
        key: "newfile",
        label: "新建文件",
        icon: FilePlus,
        disabled: busy,
        run: () =>
          setCreateState({ paneId: paneModel.paneId, kind: "newfile" }),
      },
      {
        key: "cut-clip",
        label: "剪切",
        icon: Scissors,
        disabled: busy || noSelection,
        run: () => {
          local.setClipboard("cut", selectedPaths, paneModel.paneId)
          toast.success(`已剪切 ${selectedPaths.length} 项到剪贴板`)
        },
      },
      {
        key: "copy-clip",
        label: "复制到剪贴板",
        icon: ClipboardCopy,
        disabled: busy || noSelection,
        run: () => {
          local.setClipboard("copy", selectedPaths, paneModel.paneId)
          toast.success(`已复制 ${selectedPaths.length} 项到剪贴板`)
        },
      },
      {
        key: "paste-clip",
        label: clip ? `粘贴 (${clip.paths.length})` : "粘贴",
        icon: ClipboardPaste,
        disabled: busy || !clip || clip.paths.length === 0,
        run: () => void handlePasteToPane(paneModel),
      },
      {
        key: "rename",
        label: "重命名",
        icon: Pencil,
        disabled: busy || singleEntry === null,
        run: () => {
          if (singleEntry) {
            setRenameTarget({ paneId: paneModel.paneId, entry: singleEntry })
          }
        },
      },
      {
        key: "copy",
        label: "复制到…",
        icon: Copy,
        disabled: busy || noSelection,
        run: () =>
          setTransfer({
            paneId: paneModel.paneId,
            mode: "copy",
            paths: selectedPaths,
            names: selectedNames,
          }),
      },
      {
        key: "move",
        label: "移动到…",
        icon: FolderInput,
        disabled: busy || noSelection,
        run: () =>
          setTransfer({
            paneId: paneModel.paneId,
            mode: "move",
            paths: selectedPaths,
            names: selectedNames,
          }),
      },
      {
        key: "download",
        label: "下载",
        icon: Download,
        disabled: downloadable === null,
        run: () => {
          if (downloadable !== null) paneModel.downloadEntry(downloadable)
        },
      },
      {
        key: "delete",
        label: "删除",
        icon: Trash2,
        destructive: true,
        disabled: busy || noSelection,
        run: () =>
          setDeleteState({
            paneId: paneModel.paneId,
            paths: selectedPaths,
            names: selectedNames,
          }),
      },
    ]
  }

  const activeActions = buildActions(activeModel)
  const [newFolderAction, newFileAction, ...activeRowActions] = activeActions
  const primaryRowActions = buildActions(primaryModel).slice(2)
  const secondaryRowActions = buildActions(secondaryModel).slice(2)

  const busy = primaryModel.isMutating || secondaryModel.isMutating
  const clipboard = local.finder.clipboard
  const activeSelectedPaths = activeModel.selectedEntries.map(
    (entry) => entry.path
  )

  const nameDialog =
    createState !== null
      ? {
          title: createState.kind === "mkdir" ? "新建文件夹" : "新建文件",
          description: `将在 ${(createState.paneId === "secondary" ? secondaryModel : primaryModel).currentPath} 下创建`,
          confirmText: "创建",
          initialValue: "",
          run: (name: string) =>
            (createState.paneId === "secondary"
              ? secondaryModel
              : primaryModel
            ).createEntry(createState.kind, name),
        }
      : renameTarget !== null
        ? {
            title: "重命名",
            description: `当前名称：${renameTarget.entry.name}`,
            confirmText: "重命名",
            initialValue: renameTarget.entry.name,
            run: (name: string) =>
              (renameTarget.paneId === "secondary"
                ? secondaryModel
                : primaryModel
              ).renameEntry(renameTarget.entry.path, name),
          }
        : null

  const renderSplitPanes = () => {
    const primaryEl = (
      <FinderPane
        paneId="primary"
        paneSpec={local.finder.panes.primary}
        model={primaryModel}
        isSplit={isSplit}
        isActive={activePane === "primary"}
        favorites={local.finder.favorites}
        draggingPaths={local.draggingPaths}
        rowActions={primaryRowActions}
        onActivate={() => local.setActivePane("primary")}
        onSwitchTab={(tabId) => local.switchTab("primary", tabId)}
        onOpenTab={() => local.openTab("primary", primaryModel.currentPath)}
        onCloseTab={(tabId) => local.closeTab("primary", tabId)}
        onToggleFavorite={(path) => local.toggleFavorite(path)}
        onDragStartPaths={(paths) => local.setDraggingPaths(paths)}
        onDragEndPaths={() => local.setDraggingPaths([])}
        onDropToPath={handleDropToPath}
      />
    )

    if (!isSplit) return primaryEl

    const secondaryEl = (
      <FinderPane
        paneId="secondary"
        paneSpec={local.finder.panes.secondary}
        model={secondaryModel}
        isSplit
        isActive={activePane === "secondary"}
        favorites={local.finder.favorites}
        draggingPaths={local.draggingPaths}
        rowActions={secondaryRowActions}
        onActivate={() => local.setActivePane("secondary")}
        onSwitchTab={(tabId) => local.switchTab("secondary", tabId)}
        onOpenTab={() => local.openTab("secondary", secondaryModel.currentPath)}
        onCloseTab={(tabId) => local.closeTab("secondary", tabId)}
        onToggleFavorite={(path) => local.toggleFavorite(path)}
        onDragStartPaths={(paths) => local.setDraggingPaths(paths)}
        onDragEndPaths={() => local.setDraggingPaths([])}
        onDropToPath={handleDropToPath}
      />
    )

    if (!isDesktop) {
      return (
        <div className="flex min-h-0 flex-1 flex-col divide-y overflow-y-auto">
          <div className="min-h-72 flex-1">{primaryEl}</div>
          <div className="min-h-72 flex-1">{secondaryEl}</div>
        </div>
      )
    }

    return (
      <ResizablePanelGroup
        orientation={
          local.finder.splitMode === "vertical" ? "vertical" : "horizontal"
        }
        className="min-h-0 flex-1"
      >
        <ResizablePanel defaultSize="50" minSize="25" className="min-h-0">
          {primaryEl}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="50" minSize="25" className="min-h-0">
          {secondaryEl}
        </ResizablePanel>
      </ResizablePanelGroup>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <FolderTree className="size-4" />
          <PageHeader
            title="文件管理"
            loading={primaryModel.isLoading || secondaryModel.isLoading}
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <ToggleGroup
              value={[local.finder.splitMode]}
              onValueChange={(values) => {
                const next = values[0]
                if (
                  next === "single" ||
                  next === "horizontal" ||
                  next === "vertical"
                ) {
                  local.setSplitMode(next satisfies SplitMode)
                }
              }}
              variant="outline"
              aria-label="分栏模式"
            >
              <ToggleGroupItem value="single" aria-label="单栏">
                <Square className="size-3.5" />
                <span className="hidden sm:inline">单栏</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="horizontal" aria-label="左右双屏">
                <Columns2 className="size-3.5" />
                <span className="hidden sm:inline">左右双屏</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="vertical" aria-label="上下双屏">
                <Rows2 className="size-3.5" />
                <span className="hidden sm:inline">上下双屏</span>
              </ToggleGroupItem>
            </ToggleGroup>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || activeSelectedPaths.length === 0}
                onClick={() => {
                  local.setClipboard(
                    "cut",
                    activeSelectedPaths,
                    activeModel.paneId
                  )
                  toast.success(`已剪切 ${activeSelectedPaths.length} 项`)
                }}
              >
                <Scissors className="size-3.5" />
                剪切
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || activeSelectedPaths.length === 0}
                onClick={() => {
                  local.setClipboard(
                    "copy",
                    activeSelectedPaths,
                    activeModel.paneId
                  )
                  toast.success(`已复制 ${activeSelectedPaths.length} 项`)
                }}
              >
                <ClipboardCopy className="size-3.5" />
                复制
              </Button>
              <Button
                type="button"
                size="sm"
                variant={clipboard ? "secondary" : "outline"}
                disabled={busy || !clipboard || clipboard.paths.length === 0}
                onClick={() => void handlePasteToPane(activeModel)}
              >
                <ClipboardPaste className="size-3.5" />
                粘贴
                {clipboard ? (
                  <Badge variant="outline" className="ml-0.5 text-[10px]">
                    {clipboard.mode === "cut" ? "剪" : "复"}{" "}
                    {clipboard.paths.length}
                  </Badge>
                ) : null}
              </Button>
            </div>
          </div>

          <div className="ml-auto">
            <FilesToolbar
              model={activeModel}
              onOpenTree={isDesktop ? undefined : () => setTreeOpen(true)}
              primaryActions={
                newFolderAction && newFileAction
                  ? [newFolderAction, newFileAction]
                  : []
              }
              menuActions={activeRowActions}
            />
          </div>
        </div>
      </header>

      <FinderFavoritesBar
        rootPath={activeModel.rootPath}
        activePath={activeModel.currentPath}
        favorites={local.finder.favorites}
        draggingPaths={local.draggingPaths}
        onSelectFavorite={(path) => activeModel.enterDirectory(path)}
        onToggleFavorite={(path) => local.toggleFavorite(path)}
        onDropToPath={handleDropToPath}
      />

      {activeModel.error ? (
        <div className="px-4 py-3">
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>读取目录失败</AlertTitle>
            <AlertDescription>
              {activeModel.error instanceof Error
                ? activeModel.error.message
                : String(activeModel.error)}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      {isDesktop ? (
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
        >
          <ResizablePanel
            defaultSize="20"
            minSize="12"
            maxSize="40"
            className="min-h-0"
          >
            <DirectoryTree model={activeModel} onNavigate={navigateFromTree} />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel className="min-h-0">
            {renderSplitPanes()}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {renderSplitPanes()}
        </div>
      )}

      {isDesktop ? null : (
        <Sheet open={treeOpen} onOpenChange={setTreeOpen}>
          <SheetContent side="left" className="w-80 max-w-[85vw] p-0">
            <SheetHeader className="border-b">
              <SheetTitle className="sr-only">目录</SheetTitle>
            </SheetHeader>
            <DirectoryTree model={activeModel} onNavigate={navigateFromTree} />
          </SheetContent>
        </Sheet>
      )}

      <EntryNameDialog
        open={nameDialog !== null}
        title={nameDialog?.title ?? ""}
        description={nameDialog?.description ?? ""}
        confirmText={nameDialog?.confirmText ?? ""}
        initialValue={nameDialog?.initialValue ?? ""}
        onOpenChange={(open) => {
          if (!open) {
            setCreateState(null)
            setRenameTarget(null)
          }
        }}
        busy={busy}
        onSubmit={(name) => nameDialog?.run(name) ?? Promise.resolve(false)}
      />

      <DeleteDialog
        open={deleteState !== null}
        names={deleteState?.names ?? []}
        onOpenChange={(open) => {
          if (!open) setDeleteState(null)
        }}
        busy={busy}
        onConfirm={() =>
          deleteState !== null
            ? (deleteState.paneId === "secondary"
                ? secondaryModel
                : primaryModel
              ).deleteEntries(deleteState.paths)
            : Promise.resolve(false)
        }
      />

      <MoveDialog
        open={transfer !== null}
        mode={transfer?.mode ?? "copy"}
        rootPath={activeModel.rootPath}
        startPath={
          (transfer?.paneId === "secondary" ? secondaryModel : primaryModel)
            .currentPath
        }
        names={transfer?.names ?? []}
        onOpenChange={(open) => {
          if (!open) setTransfer(null)
        }}
        busy={busy}
        onSubmit={(destPath) =>
          transfer !== null
            ? (transfer.paneId === "secondary"
                ? secondaryModel
                : primaryModel
              ).transferEntries(transfer.mode, transfer.paths, destPath)
            : Promise.resolve(false)
        }
      />
    </div>
  )
}
