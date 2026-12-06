/**
 * 文件管理页面纯函数状态机（SSOT）。
 *
 * 按 `overlay.kind` 分表管理互斥弹窗，防止：
 * 1. 同时打开多个写操作弹窗或桌面端残留手机目录抽屉；
 * 2. 新建/重命名/删除/复制/移动提交中被取消关闭或重复提交；
 * 3. 部分失败的删除/移动错误清空用户选择；
 * 4. 改名后选中集合残留失效旧路径；
 * 5. 上传结果未知后被盲目重复上传。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  buildUploadKey,
  dirnameOf,
  isDescendantPath,
  parentPath,
  withName,
} from "./protocol"
import type { FilesEvent, FilesOverlay, FilesState } from "./types"

export const createInitialFilesState = (
  patch?: Partial<FilesState>
): FilesState => ({
  isDesktop: true,
  rootPath: "",
  currentPath: "",
  entries: [],
  loading: false,
  fetching: false,
  error: null,
  expanded: [],
  selected: [],
  sortKey: "name",
  sortDescending: false,
  search: {
    query: "",
    mode: "substring",
    caseSensitive: false,
    searchContent: true,
    scope: "current",
    active: false,
    loading: false,
    result: null,
    error: null,
  },
  mobileTreeOpen: false,
  overlay: { kind: "none" },
  activeUploads: [],
  unresolvedUploads: [],
  lastNotice: null,
  ...patch,
})

const isOverlaySubmitting = (
  overlay: FilesOverlay
): overlay is Exclude<FilesOverlay, { readonly kind: "none" }> =>
  overlay.kind !== "none" && overlay.submitting

const selectedEntriesOf = (state: FilesState) =>
  state.entries.filter((entry) => state.selected.includes(entry.path))

const expandLineage = (
  existing: readonly string[],
  rootPath: string,
  targetPath: string
): readonly string[] => {
  const ancestors: string[] = []
  let cursor = targetPath
  while (cursor !== rootPath && isDescendantPath(rootPath, cursor)) {
    ancestors.push(cursor)
    const index = cursor.lastIndexOf("/")
    if (index <= 0) break
    cursor = cursor.slice(0, index)
  }
  return Array.from(new Set([...existing, ...ancestors]))
}

const commonHandlers = {
  SET_VIEWPORT: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_VIEWPORT" }>
  ): FilesState => {
    if (state.isDesktop === event.isDesktop) return state
    return {
      ...state,
      isDesktop: event.isDesktop,
      mobileTreeOpen: event.isDesktop ? false : state.mobileTreeOpen,
    }
  },

  SYNC_DIRECTORY: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SYNC_DIRECTORY" }>
  ): FilesState => ({
    ...state,
    rootPath: event.rootPath,
    currentPath: event.currentPath,
    entries: event.entries,
    loading: event.loading ?? false,
    fetching: event.fetching ?? false,
    error: event.error ?? null,
  }),

  ENTER_DIRECTORY: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "ENTER_DIRECTORY" }>
  ): FilesState => {
    if (event.path === "" || event.path === state.currentPath) {
      return state.mobileTreeOpen ? { ...state, mobileTreeOpen: false } : state
    }
    return {
      ...state,
      currentPath: event.path,
      selected: [],
      expanded: state.rootPath
        ? expandLineage(state.expanded, state.rootPath, event.path)
        : state.expanded,
      mobileTreeOpen: false,
    }
  },

  GO_TO_PARENT: (state: FilesState): FilesState => {
    if (!state.rootPath) return state
    const parent = parentPath(state.rootPath, state.currentPath)
    if (parent === state.currentPath) return state
    return {
      ...state,
      currentPath: parent,
      selected: [],
      expanded: expandLineage(state.expanded, state.rootPath, parent),
      mobileTreeOpen: false,
    }
  },

  TOGGLE_EXPANDED: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "TOGGLE_EXPANDED" }>
  ): FilesState => {
    if (event.path === "" || event.path === state.rootPath) return state
    const exists = state.expanded.includes(event.path)
    return {
      ...state,
      expanded: exists
        ? state.expanded.filter((item) => item !== event.path)
        : [...state.expanded, event.path],
    }
  },

  COLLAPSE_ALL_TREE: (state: FilesState): FilesState =>
    state.expanded.length === 0 ? state : { ...state, expanded: [] },

  OPEN_MOBILE_TREE: (state: FilesState): FilesState => {
    if (
      state.isDesktop ||
      state.mobileTreeOpen ||
      state.overlay.kind !== "none"
    )
      return state
    return { ...state, mobileTreeOpen: true }
  },

  CLOSE_MOBILE_TREE: (state: FilesState): FilesState =>
    state.mobileTreeOpen ? { ...state, mobileTreeOpen: false } : state,

  SELECT_ONLY: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SELECT_ONLY" }>
  ): FilesState => {
    if (state.selected.length === 1 && state.selected[0] === event.path) {
      return state
    }
    return { ...state, selected: [event.path] }
  },

  TOGGLE_SELECTED: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "TOGGLE_SELECTED" }>
  ): FilesState => {
    const has = state.selected.includes(event.path)
    if (event.checked && has) return state
    if (!event.checked && !has) return state
    return {
      ...state,
      selected: event.checked
        ? [...state.selected, event.path]
        : state.selected.filter((item) => item !== event.path),
    }
  },

  SET_SELECTED_FOR_PATHS: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SELECTED_FOR_PATHS" }>
  ): FilesState => {
    const next = event.checked
      ? Array.from(new Set([...state.selected, ...event.paths]))
      : state.selected.filter((item) => !event.paths.includes(item))
    if (
      next.length === state.selected.length &&
      next.every((item, idx) => item === state.selected[idx])
    ) {
      return state
    }
    return { ...state, selected: next }
  },

  CLEAR_SELECTION: (state: FilesState): FilesState =>
    state.selected.length === 0 ? state : { ...state, selected: [] },

  TOGGLE_SORT: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "TOGGLE_SORT" }>
  ): FilesState =>
    event.key === state.sortKey
      ? { ...state, sortDescending: !state.sortDescending }
      : { ...state, sortKey: event.key, sortDescending: true },

  SET_SEARCH_QUERY: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SEARCH_QUERY" }>
  ): FilesState =>
    state.search.query === event.query
      ? state
      : { ...state, search: { ...state.search, query: event.query } },

  SET_SEARCH_MODE: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SEARCH_MODE" }>
  ): FilesState =>
    state.search.mode === event.mode
      ? state
      : { ...state, search: { ...state.search, mode: event.mode } },

  SET_SEARCH_CASE_SENSITIVE: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SEARCH_CASE_SENSITIVE" }>
  ): FilesState =>
    state.search.caseSensitive === event.value
      ? state
      : { ...state, search: { ...state.search, caseSensitive: event.value } },

  SET_SEARCH_CONTENT: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SEARCH_CONTENT" }>
  ): FilesState =>
    state.search.searchContent === event.value
      ? state
      : { ...state, search: { ...state.search, searchContent: event.value } },

  SET_SEARCH_SCOPE: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SET_SEARCH_SCOPE" }>
  ): FilesState =>
    state.search.scope === event.scope
      ? state
      : { ...state, search: { ...state.search, scope: event.scope } },

  SUBMIT_SEARCH: (state: FilesState): FilesState => {
    const trimmed = state.search.query.trim()
    if (trimmed.length === 0) return state
    return {
      ...state,
      selected: [],
      search: {
        ...state.search,
        active: true,
        loading: true,
        error: null,
      },
    }
  },

  SEARCH_OK: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SEARCH_OK" }>
  ): FilesState => {
    if (!state.search.active) return state
    return {
      ...state,
      search: {
        ...state.search,
        loading: false,
        result: event.result,
        error: null,
      },
    }
  },

  SEARCH_ERR: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "SEARCH_ERR" }>
  ): FilesState => {
    if (!state.search.active) return state
    return {
      ...state,
      search: {
        ...state.search,
        loading: false,
        error: event.message,
      },
    }
  },

  CLEAR_SEARCH: (state: FilesState): FilesState => {
    if (!state.search.active && state.search.query === "") return state
    return {
      ...state,
      search: {
        ...state.search,
        query: "",
        active: false,
        loading: false,
        result: null,
        error: null,
      },
    }
  },

  OPEN_SEARCH_RESULT: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "OPEN_SEARCH_RESULT" }>
  ): FilesState => {
    const dir = dirnameOf(event.entryPath)
    return {
      ...state,
      currentPath: dir,
      selected: [event.entryPath],
      expanded: state.rootPath
        ? expandLineage(state.expanded, state.rootPath, dir)
        : state.expanded,
      mobileTreeOpen: false,
      search: {
        ...state.search,
        query: "",
        active: false,
        loading: false,
        result: null,
        error: null,
      },
    }
  },

  START_UPLOAD: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "START_UPLOAD" }>
  ): FilesState => {
    const key = buildUploadKey(event.targetPath, event.relativePath)
    if (state.unresolvedUploads.includes(key)) {
      return {
        ...state,
        lastNotice: {
          kind: "warning",
          message: "上传结果未知，请读取目标目录核实，禁止盲目重传",
        },
      }
    }
    if (state.activeUploads.includes(key)) return state
    return {
      ...state,
      activeUploads: [...state.activeUploads, key],
    }
  },

  UPLOAD_OK: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "UPLOAD_OK" }>
  ): FilesState => {
    const key = buildUploadKey(event.targetPath, event.relativePath)
    if (!state.activeUploads.includes(key)) return state
    return {
      ...state,
      activeUploads: state.activeUploads.filter((item) => item !== key),
      lastNotice: {
        kind: "success",
        message: `文件已上传：${event.fileName}`,
      },
    }
  },

  UPLOAD_REJECTED: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "UPLOAD_REJECTED" }>
  ): FilesState => {
    const key = buildUploadKey(event.targetPath, event.relativePath)
    if (!state.activeUploads.includes(key)) return state
    return {
      ...state,
      activeUploads: state.activeUploads.filter((item) => item !== key),
      lastNotice: { kind: "error", message: event.message },
    }
  },

  UPLOAD_UNKNOWN: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "UPLOAD_UNKNOWN" }>
  ): FilesState => {
    const key = buildUploadKey(event.targetPath, event.relativePath)
    if (!state.activeUploads.includes(key)) return state
    return {
      ...state,
      activeUploads: state.activeUploads.filter((item) => item !== key),
      unresolvedUploads: state.unresolvedUploads.includes(key)
        ? state.unresolvedUploads
        : [...state.unresolvedUploads, key],
      lastNotice: {
        kind: "warning",
        message: "上传结果未知，请读取目标目录核实，禁止盲目重传",
      },
    }
  },

  RESOLVE_UNKNOWN_UPLOAD: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "RESOLVE_UNKNOWN_UPLOAD" }>
  ): FilesState => {
    const key = buildUploadKey(event.targetPath, event.relativePath)
    if (!state.unresolvedUploads.includes(key)) return state
    return {
      ...state,
      unresolvedUploads: state.unresolvedUploads.filter((item) => item !== key),
    }
  },

  OVERLAY_ACCEPTED: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "OVERLAY_ACCEPTED" }>
  ): FilesState => {
    if (!isOverlaySubmitting(state.overlay)) return state
    return {
      ...state,
      overlay: { kind: "none" },
      lastNotice: {
        kind: "success",
        message: `任务 ${event.taskId} 已转入后台执行`,
      },
    }
  },

  OVERLAY_ERR: (
    state: FilesState,
    event: Extract<FilesEvent, { readonly type: "OVERLAY_ERR" }>
  ): FilesState => {
    if (!isOverlaySubmitting(state.overlay)) return state
    return {
      ...state,
      overlay: { ...state.overlay, submitting: false },
      lastNotice: { kind: "error", message: event.message },
    }
  },
}

const closeOverlayIfIdle = (state: FilesState): FilesState => {
  if (state.overlay.kind === "none" || isOverlaySubmitting(state.overlay)) {
    return state
  }
  return { ...state, overlay: { kind: "none" } }
}

export const transitionFiles = createStateTable<
  FilesState,
  FilesEvent,
  FilesOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  onAny: commonHandlers,
  states: {
    none: {
      OPEN_CREATE_MODAL: (state, event) => ({
        ...state,
        mobileTreeOpen: false,
        overlay: {
          kind: "create",
          entryKind: event.entryKind,
          name: "",
          submitting: false,
        },
      }),
      OPEN_RENAME_MODAL: (state) => {
        const selectedEntries = selectedEntriesOf(state)
        if (selectedEntries.length !== 1) return state
        const target = selectedEntries[0]
        if (!target) return state
        return {
          ...state,
          mobileTreeOpen: false,
          overlay: {
            kind: "rename",
            target,
            name: target.name,
            submitting: false,
          },
        }
      },
      OPEN_DELETE_MODAL: (state) => {
        const selectedEntries = selectedEntriesOf(state)
        if (selectedEntries.length === 0) return state
        return {
          ...state,
          mobileTreeOpen: false,
          overlay: {
            kind: "confirmDelete",
            paths: selectedEntries.map((entry) => entry.path),
            names: selectedEntries.map((entry) => entry.name),
            submitting: false,
          },
        }
      },
      OPEN_TRANSFER_MODAL: (state, event) => {
        const selectedEntries = selectedEntriesOf(state)
        if (selectedEntries.length === 0) return state
        return {
          ...state,
          mobileTreeOpen: false,
          overlay: {
            kind: "transfer",
            mode: event.mode,
            paths: selectedEntries.map((entry) => entry.path),
            names: selectedEntries.map((entry) => entry.name),
            destPath: state.currentPath,
            destLoading: false,
            destError: null,
            submitting: false,
          },
        }
      },
    },

    create: {
      SET_ENTRY_NAME: (state, event) => {
        if (state.overlay.kind !== "create" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.name === event.name) return state
        return {
          ...state,
          overlay: { ...state.overlay, name: event.name },
        }
      },
      SUBMIT_OVERLAY: (state) => {
        if (state.overlay.kind !== "create" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.name.trim().length === 0) return state
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CREATE_OK: (state, event) => {
        if (state.overlay.kind !== "create" || !state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          overlay: { kind: "none" },
          lastNotice: { kind: "success", message: event.message },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },

    rename: {
      SET_ENTRY_NAME: (state, event) => {
        if (state.overlay.kind !== "rename" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.name === event.name) return state
        return {
          ...state,
          overlay: { ...state.overlay, name: event.name },
        }
      },
      SUBMIT_OVERLAY: (state) => {
        if (state.overlay.kind !== "rename" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.name.trim().length === 0) return state
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      RENAME_OK: (state, event) => {
        if (state.overlay.kind !== "rename" || !state.overlay.submitting) {
          return state
        }
        const renamedPath = withName(event.fromPath, event.newName)
        return {
          ...state,
          selected: state.selected.map((item) =>
            item === event.fromPath ? renamedPath : item
          ),
          overlay: { kind: "none" },
          lastNotice: { kind: "success", message: event.message },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },

    confirmDelete: {
      SUBMIT_OVERLAY: (state) => {
        if (
          state.overlay.kind !== "confirmDelete" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DELETE_OK: (state, event) => {
        if (
          state.overlay.kind !== "confirmDelete" ||
          !state.overlay.submitting
        ) {
          return state
        }
        const issueCount =
          event.result.failed.length + (event.result.partial?.length ?? 0)
        const allRemoved =
          issueCount === 0 &&
          event.result.completed.length === state.overlay.paths.length
        return {
          ...state,
          selected: allRemoved ? [] : state.selected,
          overlay: { kind: "none" },
          lastNotice:
            issueCount === 0
              ? {
                  kind: "success",
                  message: `已删除 ${event.result.completed.length} 项`,
                }
              : {
                  kind: "warning",
                  message: `已删除 ${event.result.completed.length} 项，${issueCount} 项需要核实`,
                },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },

    transfer: {
      SET_TRANSFER_DEST: (state, event) => {
        if (state.overlay.kind !== "transfer" || state.overlay.submitting) {
          return state
        }
        const nextLoading = event.loading ?? false
        const nextError = event.error ?? null
        if (
          state.overlay.destPath === event.destPath &&
          state.overlay.destLoading === nextLoading &&
          state.overlay.destError === nextError
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            destPath: event.destPath,
            destLoading: nextLoading,
            destError: nextError,
          },
        }
      },
      SUBMIT_OVERLAY: (state) => {
        if (state.overlay.kind !== "transfer" || state.overlay.submitting) {
          return state
        }
        if (
          state.overlay.destPath === state.currentPath ||
          state.overlay.destLoading ||
          state.overlay.destError !== null
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      TRANSFER_OK: (state, event) => {
        if (state.overlay.kind !== "transfer" || !state.overlay.submitting) {
          return state
        }
        const issueCount =
          event.result.failed.length + (event.result.partial?.length ?? 0)
        const verb = event.mode === "copy" ? "已复制" : "已移动"
        const shouldClearSelection = event.mode === "move" && issueCount === 0
        return {
          ...state,
          selected: shouldClearSelection ? [] : state.selected,
          overlay: { kind: "none" },
          lastNotice:
            issueCount === 0
              ? {
                  kind: "success",
                  message: `${verb} ${event.result.completed.length} 项`,
                }
              : {
                  kind: "warning",
                  message: `${verb} ${event.result.completed.length} 项，${issueCount} 项需要核实`,
                },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },
  },
})

export const createFilesStore = (patch?: Partial<FilesState>) =>
  createStore(createInitialFilesState(patch), transitionFiles)
