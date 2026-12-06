/**
 * 文件管理页面纯函数视图投影 `deriveFilesView(state)`（SSOT）。
 */

import { buildCrumbs, sortFileEntries } from "./protocol"
import type { FilesState } from "./types"

export type FilesView = {
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly MobileTreeDrawerTrigger: {
    readonly visible: boolean
  }
  readonly DesktopDirectoryTreePanel: {
    readonly visible: boolean
  }
  readonly MobileDirectoryTreeSheet: {
    readonly open: boolean
  }
  readonly PathBreadcrumbBar: {
    readonly visible: boolean
    readonly crumbCount: number
  }
  readonly DirectoryErrorBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly ToolbarActions: {
    readonly busy: boolean
    readonly canCreate: boolean
    readonly canRename: boolean
    readonly canCopy: boolean
    readonly canMove: boolean
    readonly canDownload: boolean
    readonly canDelete: boolean
    readonly selectionLabel: string
  }
  readonly SearchInputBar: {
    readonly canSubmit: boolean
    readonly scopeLabel: string
  }
  readonly SearchResultsPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly matchCount: number
    readonly truncated: boolean
    readonly error: string | null
  }
  readonly FileTableRegion: {
    readonly rowCount: number
    readonly selectedCount: number
    readonly allChecked: boolean
    readonly someChecked: boolean
    readonly canGoUp: boolean
    readonly showSizeColumn: boolean
    readonly orderedPaths: readonly string[]
  }
  readonly EntryNameModal: {
    readonly open: boolean
    readonly mode: "mkdir" | "newfile" | "rename" | null
    readonly submitting: boolean
    readonly canSubmit: boolean
    readonly canDismiss: boolean
  }
  readonly DeleteEntriesConfirmModal: {
    readonly open: boolean
    readonly count: number
    readonly names: readonly string[]
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
  readonly TransferEntriesModal: {
    readonly open: boolean
    readonly mode: "copy" | "move" | null
    readonly destPath: string | null
    readonly count: number
    readonly submitting: boolean
    readonly canSubmit: boolean
    readonly canDismiss: boolean
  }
  readonly UploadGuard: {
    readonly activeCount: number
    readonly unresolvedCount: number
  }
}

export const deriveFilesView = (state: FilesState): FilesView => {
  const ordered = sortFileEntries(
    state.entries,
    state.sortKey,
    state.sortDescending
  )
  const selectedEntries = state.entries.filter((entry) =>
    state.selected.includes(entry.path)
  )
  const singleEntry = selectedEntries.length === 1 ? selectedEntries[0] : null
  const downloadable = singleEntry?.kind === "file" ? singleEntry : null
  const busy = state.overlay.kind !== "none" && state.overlay.submitting
  const noSelection = selectedEntries.length === 0

  const selectionLabel =
    selectedEntries.length === 1
      ? `对 ${selectedEntries[0]?.name ?? ""} 的操作`
      : selectedEntries.length > 1
        ? `对选中的 ${selectedEntries.length} 个条目的操作`
        : "操作"

  const crumbs = state.currentPath
    ? buildCrumbs(state.rootPath, state.currentPath)
    : []

  const allPaths = ordered.map((entry) => entry.path)
  const selectedInDirCount = allPaths.filter((item) =>
    state.selected.includes(item)
  ).length
  const allChecked =
    allPaths.length > 0 && selectedInDirCount === allPaths.length
  const someChecked = selectedInDirCount > 0 && !allChecked

  const isCreate = state.overlay.kind === "create"
  const isRename = state.overlay.kind === "rename"
  const isDelete = state.overlay.kind === "confirmDelete"
  const isTransfer = state.overlay.kind === "transfer"

  return {
    PageHeaderRegion: {
      loading: state.loading,
    },
    MobileTreeDrawerTrigger: {
      visible: !state.isDesktop,
    },
    DesktopDirectoryTreePanel: {
      visible: state.isDesktop,
    },
    MobileDirectoryTreeSheet: {
      open: !state.isDesktop && state.mobileTreeOpen,
    },
    PathBreadcrumbBar: {
      visible: crumbs.length > 0,
      crumbCount: crumbs.length,
    },
    DirectoryErrorBanner: {
      visible: state.error !== null,
      message: state.error,
    },
    ToolbarActions: {
      busy,
      canCreate: !busy,
      canRename: !busy && singleEntry !== null,
      canCopy: !busy && !noSelection,
      canMove: !busy && !noSelection,
      canDownload: downloadable !== null,
      canDelete: !busy && !noSelection,
      selectionLabel,
    },
    SearchInputBar: {
      canSubmit: state.search.query.trim().length > 0,
      scopeLabel: state.search.scope === "current" ? "仅当前目录" : "含子目录",
    },
    SearchResultsPanel: {
      visible: state.search.active,
      loading: state.search.loading,
      matchCount: state.search.result?.matches.length ?? 0,
      truncated: state.search.result?.truncated ?? false,
      error: state.search.error,
    },
    FileTableRegion: {
      rowCount: ordered.length,
      selectedCount: selectedInDirCount,
      allChecked,
      someChecked,
      canGoUp:
        state.rootPath.length > 0 && state.currentPath !== state.rootPath,
      showSizeColumn: state.isDesktop,
      orderedPaths: allPaths,
    },
    EntryNameModal: {
      open: isCreate || isRename,
      mode: isCreate ? state.overlay.entryKind : isRename ? "rename" : null,
      submitting: (isCreate || isRename) && state.overlay.submitting,
      canSubmit:
        (isCreate || isRename) &&
        !state.overlay.submitting &&
        state.overlay.name.trim().length > 0,
      canDismiss: (isCreate || isRename) && !state.overlay.submitting,
    },
    DeleteEntriesConfirmModal: {
      open: isDelete,
      count: isDelete ? state.overlay.names.length : 0,
      names: isDelete ? state.overlay.names : [],
      submitting: isDelete && state.overlay.submitting,
      canDismiss: isDelete && !state.overlay.submitting,
    },
    TransferEntriesModal: {
      open: isTransfer,
      mode: isTransfer ? state.overlay.mode : null,
      destPath: isTransfer ? state.overlay.destPath : null,
      count: isTransfer ? state.overlay.names.length : 0,
      submitting: isTransfer && state.overlay.submitting,
      canSubmit:
        isTransfer &&
        !state.overlay.submitting &&
        !state.overlay.destLoading &&
        state.overlay.destError === null &&
        state.overlay.destPath !== state.currentPath,
      canDismiss: isTransfer && !state.overlay.submitting,
    },
    UploadGuard: {
      activeCount: state.activeUploads.length,
      unresolvedCount: state.unresolvedUploads.length,
    },
  }
}
