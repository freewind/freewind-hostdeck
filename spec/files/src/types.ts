/**
 * 文件管理页面纯函数状态机 State / Overlay / Event 类型定义（SSOT）。
 */

import type {
  FileBatchResult,
  FileEntry,
  FileSearchMode,
  FileSearchResponse,
  FileSearchScope,
  FileSortKey,
} from "./protocol"

export type FilesSearchState = {
  readonly query: string
  readonly mode: FileSearchMode
  readonly caseSensitive: boolean
  readonly searchContent: boolean
  readonly scope: FileSearchScope
  readonly active: boolean
  readonly loading: boolean
  readonly result: FileSearchResponse | null
  readonly error: string | null
}

export type FilesOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "create"
      readonly entryKind: "mkdir" | "newfile"
      readonly name: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "rename"
      readonly target: FileEntry
      readonly name: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmDelete"
      readonly paths: readonly string[]
      readonly names: readonly string[]
      readonly submitting: boolean
    }
  | {
      readonly kind: "transfer"
      readonly mode: "copy" | "move"
      readonly paths: readonly string[]
      readonly names: readonly string[]
      readonly destPath: string
      readonly destLoading: boolean
      readonly destError: string | null
      readonly submitting: boolean
    }

export type FilesNotice = {
  readonly kind: "success" | "warning" | "error"
  readonly message: string
}

export type FilesState = {
  readonly isDesktop: boolean
  readonly rootPath: string
  readonly currentPath: string
  readonly entries: readonly FileEntry[]
  readonly loading: boolean
  readonly fetching: boolean
  readonly error: string | null
  readonly expanded: readonly string[]
  readonly selected: readonly string[]
  readonly sortKey: FileSortKey
  readonly sortDescending: boolean
  readonly search: FilesSearchState
  readonly mobileTreeOpen: boolean
  readonly overlay: FilesOverlay
  readonly activeUploads: readonly string[]
  readonly unresolvedUploads: readonly string[]
  readonly lastNotice: FilesNotice | null
}

export type FilesEvent =
  | { readonly type: "SET_VIEWPORT"; readonly isDesktop: boolean }
  | {
      readonly type: "SYNC_DIRECTORY"
      readonly rootPath: string
      readonly currentPath: string
      readonly entries: readonly FileEntry[]
      readonly loading?: boolean
      readonly fetching?: boolean
      readonly error?: string | null
    }
  | { readonly type: "ENTER_DIRECTORY"; readonly path: string }
  | { readonly type: "GO_TO_PARENT" }
  | { readonly type: "TOGGLE_EXPANDED"; readonly path: string }
  | { readonly type: "COLLAPSE_ALL_TREE" }
  | { readonly type: "OPEN_MOBILE_TREE" }
  | { readonly type: "CLOSE_MOBILE_TREE" }
  | { readonly type: "SELECT_ONLY"; readonly path: string }
  | {
      readonly type: "TOGGLE_SELECTED"
      readonly path: string
      readonly checked: boolean
    }
  | {
      readonly type: "SET_SELECTED_FOR_PATHS"
      readonly checked: boolean
      readonly paths: readonly string[]
    }
  | { readonly type: "CLEAR_SELECTION" }
  | { readonly type: "TOGGLE_SORT"; readonly key: FileSortKey }
  | { readonly type: "SET_SEARCH_QUERY"; readonly query: string }
  | { readonly type: "SET_SEARCH_MODE"; readonly mode: FileSearchMode }
  | { readonly type: "SET_SEARCH_CASE_SENSITIVE"; readonly value: boolean }
  | { readonly type: "SET_SEARCH_CONTENT"; readonly value: boolean }
  | { readonly type: "SET_SEARCH_SCOPE"; readonly scope: FileSearchScope }
  | { readonly type: "SUBMIT_SEARCH" }
  | { readonly type: "SEARCH_OK"; readonly result: FileSearchResponse }
  | { readonly type: "SEARCH_ERR"; readonly message: string }
  | { readonly type: "CLEAR_SEARCH" }
  | { readonly type: "OPEN_SEARCH_RESULT"; readonly entryPath: string }
  | {
      readonly type: "OPEN_CREATE_MODAL"
      readonly entryKind: "mkdir" | "newfile"
    }
  | { readonly type: "OPEN_RENAME_MODAL" }
  | { readonly type: "OPEN_DELETE_MODAL" }
  | { readonly type: "OPEN_TRANSFER_MODAL"; readonly mode: "copy" | "move" }
  | { readonly type: "SET_ENTRY_NAME"; readonly name: string }
  | {
      readonly type: "SET_TRANSFER_DEST"
      readonly destPath: string
      readonly loading?: boolean
      readonly error?: string | null
    }
  | { readonly type: "SUBMIT_OVERLAY" }
  | { readonly type: "OVERLAY_ACCEPTED"; readonly taskId: string }
  | {
      readonly type: "CREATE_OK"
      readonly message: string
    }
  | {
      readonly type: "RENAME_OK"
      readonly fromPath: string
      readonly newName: string
      readonly message: string
    }
  | {
      readonly type: "DELETE_OK"
      readonly result: FileBatchResult
    }
  | {
      readonly type: "TRANSFER_OK"
      readonly mode: "copy" | "move"
      readonly result: FileBatchResult
    }
  | { readonly type: "OVERLAY_ERR"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
  | {
      readonly type: "START_UPLOAD"
      readonly targetPath: string
      readonly relativePath: string
    }
  | {
      readonly type: "UPLOAD_OK"
      readonly targetPath: string
      readonly relativePath: string
      readonly fileName: string
    }
  | {
      readonly type: "UPLOAD_REJECTED"
      readonly targetPath: string
      readonly relativePath: string
      readonly message: string
    }
  | {
      readonly type: "UPLOAD_UNKNOWN"
      readonly targetPath: string
      readonly relativePath: string
    }
  | {
      readonly type: "RESOLVE_UNKNOWN_UPLOAD"
      readonly targetPath: string
      readonly relativePath: string
    }
