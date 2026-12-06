/**
 * 文件管理模块前后端边界协议与同构校验纯函数（SSOT）。
 *
 * 对应源码：
 * - `src/shared/api-path/index.ts`
 * - `src/shared/api-contract/schemas/files.ts`
 * - `src/shared/api-contract/routes/files.ts`
 * - `src/shared/client-api/files.ts`
 * - `src/server/files/service.ts` / `search.ts`
 * - `src/web/features/files/domain.ts`
 */

import {
  EDITABLE_TEXT_EXTENSIONS,
  EDITABLE_TEXT_NAMES,
  FILES_LIMITS,
  FILES_TEMP_SUFFIXES,
} from "./storage"

export type FileEntryKind = "dir" | "file"

export type FileEntry = {
  readonly name: string
  readonly path: string
  readonly kind: FileEntryKind
  /** 目录为 0，避免为每个子目录多打一次 stat。 */
  readonly size: number
  /** 修改时间，秒级时间戳。 */
  readonly modified: number
}

export type DirectoryResponse = {
  readonly path: string
  readonly entries: readonly FileEntry[]
}

export type FileContentResponse = {
  readonly path: string
  readonly content: string
  readonly size: number
  readonly modified: number
}

export type FileSearchMode = "exact" | "wildcard" | "substring"
export type FileSearchScope = "current" | "subtree"
export type FileSortKey = "name" | "size" | "modified"

export type FileSearchQuery = {
  readonly root: string
  readonly query: string
  readonly mode: FileSearchMode
  readonly caseSensitive: boolean
  readonly searchContent: boolean
  readonly maxDepth: number
  readonly limit: number
}

export type FileSearchMatch = {
  readonly path: string
  readonly name: string
  readonly kind: FileEntryKind
  readonly size: number
  readonly modified: number
  readonly source: "name" | "content"
  readonly snippet: string | null
  readonly lineNumber: number | null
}

export type FileSearchResponse = {
  readonly root: string
  readonly query: string
  readonly matches: readonly FileSearchMatch[]
  readonly scannedFiles: number
  readonly truncated: boolean
}

export type FileBatchFailure = {
  readonly path: string
  readonly message: string
}

export type FileBatchPartial = {
  readonly path: string
  readonly message: string
  readonly destination?: string
}

export type FileBatchResult = {
  readonly completed: readonly string[]
  readonly failed: readonly FileBatchFailure[]
  readonly partial?: readonly FileBatchPartial[]
  readonly skipped: readonly string[]
  readonly bytes: number | null
}

export type ActionResponse = {
  readonly message: string
}

export type UploadResponse = {
  readonly message: string
  readonly file: FileEntry
}

export type TaskAccepted = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: number
}

export type FilesExecutionResult<T> =
  | { readonly kind: "completed"; readonly body: T }
  | { readonly kind: "accepted"; readonly task: TaskAccepted }

export type FilesErrorCode =
  | "INVALID_NAME"
  | "PATH_OUT_OF_ROOT"
  | "SYMLINK_FORBIDDEN"
  | "NOT_A_DIRECTORY"
  | "NOT_A_FILE"
  | "UNSUPPORTED_TEXT_FILE"
  | "BINARY_FILE"
  | "FILE_TOO_LARGE"
  | "ALREADY_EXISTS"
  | "SAME_DIRECTORY_TRANSFER"
  | "DESCENDANT_TRANSFER"
  | "UPLOAD_TOO_LARGE"
  | "UPLOAD_IN_PROGRESS"
  | "UPLOAD_RESULT_UNKNOWN"
  | "TASK_CONFLICT"
  | "INTERNAL_ERROR"

export const FILES_API_ENDPOINTS = {
  listDirectory: { method: "GET", path: "/api/files/directory" },
  createDirectory: { method: "POST", path: "/api/files/directories" },
  createFile: { method: "POST", path: "/api/files/entries" },
  renameEntry: { method: "PUT", path: "/api/files/entries/name" },
  deleteEntries: { method: "DELETE", path: "/api/files/entries" },
  copyEntries: { method: "POST", path: "/api/files/entries/copy" },
  moveEntries: { method: "POST", path: "/api/files/entries/move" },
  readFileContent: { method: "GET", path: "/api/files/content" },
  writeFileContent: { method: "PUT", path: "/api/files/content" },
  searchFiles: { method: "GET", path: "/api/files/search" },
  downloadFile: { method: "GET", path: "/api/files/download" },
  uploadFile: {
    method: "POST",
    path: "/api/files/uploads",
    contentType: "application/octet-stream",
    transportException: true,
  },
} as const

export const ERRNO_MESSAGES: Readonly<Record<string, string>> = {
  EACCES: "没有访问权限",
  EBUSY: "目标正被占用",
  EEXIST: "同名条目已存在",
  EISDIR: "目标是目录",
  EMFILE: "打开的文件过多，请稍后重试",
  ENOENT: "路径不存在",
  ENOSPC: "磁盘空间不足",
  ENOTDIR: "路径中有部分不是目录",
  ENOTEMPTY: "目录非空",
  EPERM: "没有权限",
  EROFS: "只读文件系统",
}

const TEXT_EXTENSION_SET = new Set(EDITABLE_TEXT_EXTENSIONS)
const TEXT_NAME_SET = new Set(EDITABLE_TEXT_NAMES)

/** 校验单个文件/目录名，拒绝路径分隔符与 `.` / `..`。 */
export const isSafeEntryName = (name: string): boolean =>
  name.length > 0 &&
  name !== "." &&
  name !== ".." &&
  !name.includes("/") &&
  !name.includes("\\")

/** 过滤目录列表中的上传/操作临时半成品文件。 */
export const isHiddenTempEntryName = (name: string): boolean =>
  name.endsWith(FILES_TEMP_SUFFIXES.uploadPart) ||
  name.endsWith(FILES_TEMP_SUFFIXES.operationPart)

export const isEditableTextFile = (fileName: string): boolean => {
  const lower = fileName.toLowerCase()
  if (TEXT_NAME_SET.has(lower)) return true
  const dot = lower.lastIndexOf(".")
  if (dot <= 0) return false
  return TEXT_EXTENSION_SET.has(lower.slice(dot + 1))
}

const SEPARATOR = "/"

export const basenameOf = (target: string): string =>
  target.split(SEPARATOR).filter(Boolean).pop() ?? target

export const dirnameOf = (target: string): string => {
  const index = target.lastIndexOf(SEPARATOR)
  return index <= 0 ? SEPARATOR : target.slice(0, index)
}

export const withName = (target: string, name: string): string => {
  const dir = dirnameOf(target)
  return `${dir}${dir === SEPARATOR ? "" : SEPARATOR}${name}`
}

export const isDescendantPath = (ancestor: string, target: string): boolean =>
  target === ancestor ||
  target.startsWith(
    ancestor.endsWith(SEPARATOR) ? ancestor : `${ancestor}${SEPARATOR}`
  )

export const parentPath = (rootPath: string, currentPath: string): string => {
  if (currentPath === "" || currentPath === rootPath) return rootPath
  const index = currentPath.lastIndexOf(SEPARATOR)
  if (index <= 0) return rootPath
  const parent = currentPath.slice(0, index)
  return parent.length < rootPath.length ? rootPath : parent
}

export type PathCrumb = {
  readonly name: string
  readonly path: string
}

export const buildCrumbs = (
  rootPath: string,
  currentPath: string
): readonly PathCrumb[] => {
  if (rootPath === "" && currentPath === "") return []
  const root: PathCrumb = { name: rootPath, path: rootPath }
  if (currentPath === "" || currentPath === rootPath) return [root]

  const relative = currentPath.startsWith(rootPath)
    ? currentPath.slice(rootPath.length)
    : currentPath
  const crumbs: PathCrumb[] = [root]
  let cursor = rootPath
  for (const segment of relative.split(SEPARATOR).filter(Boolean)) {
    cursor = cursor.endsWith(SEPARATOR)
      ? `${cursor}${segment}`
      : `${cursor}${SEPARATOR}${segment}`
    crumbs.push({ name: segment, path: cursor })
  }
  return crumbs
}

export const relativeToRoot = (root: string, target: string): string => {
  if (root === "") return target
  const prefix = root.endsWith(SEPARATOR) ? root : `${root}${SEPARATOR}`
  return target.startsWith(prefix) ? target.slice(prefix.length) : target
}

/** 目录恒在前，其次按所选列排序；同值按名称 zh-CN 稳定排序。 */
export const sortFileEntries = (
  entries: readonly FileEntry[],
  key: FileSortKey,
  descending: boolean
): readonly FileEntry[] => {
  const factor = descending ? -1 : 1
  return [...entries].sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === "dir" ? -1 : 1
    if (key === "name") {
      return left.name.localeCompare(right.name, "zh-CN") * factor
    }
    const leftValue = key === "size" ? left.size : left.modified
    const rightValue = key === "size" ? right.size : right.modified
    if (leftValue === rightValue) {
      return left.name.localeCompare(right.name, "zh-CN")
    }
    return (leftValue - rightValue) * factor
  })
}

/** 文件名匹配：通配模式仅认 `*` 与 `?`，其余正则元字符按字面处理。 */
export const matchFileName = (
  name: string,
  query: string,
  mode: FileSearchMode,
  caseSensitive: boolean
): boolean => {
  const haystack = caseSensitive ? name : name.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()

  if (mode === "exact") return haystack === needle
  if (mode === "substring") return haystack.includes(needle)
  const pattern = needle
    .split("")
    .map((char) => {
      if (char === "*") return ".*"
      if (char === "?") return "."
      return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    })
    .join("")
  return new RegExp(`^${pattern}$`).test(haystack)
}

/** 内容匹配：返回首个命中行（按 200 字符截断）与 1-based 行号。 */
export const findSnippet = (
  content: string,
  query: string,
  caseSensitive: boolean
): { readonly lineNumber: number; readonly text: string } | null => {
  const needle = caseSensitive ? query : query.toLowerCase()
  const lines = content.split("\n")
  for (const [index, line] of lines.entries()) {
    const haystack = caseSensitive ? line : line.toLowerCase()
    if (haystack.includes(needle)) {
      return {
        lineNumber: index + 1,
        text: line.slice(0, FILES_LIMITS.searchSnippetMaxChars),
      }
    }
  }
  return null
}

/** 客户端与服务端共用的搜索参数夹紧规则。 */
export const clampSearchQuery = (
  input: Partial<FileSearchQuery> & { readonly query: string }
): FileSearchQuery => ({
  root: input.root ?? "",
  query: input.query.slice(0, FILES_LIMITS.searchMaxQueryLength),
  mode: input.mode ?? "substring",
  caseSensitive: input.caseSensitive ?? false,
  searchContent: input.searchContent ?? false,
  maxDepth: Math.min(
    Math.max(input.maxDepth ?? FILES_LIMITS.searchSubtreeDepth, 1),
    FILES_LIMITS.searchMaxDepth
  ),
  limit: Math.min(
    Math.max(input.limit ?? FILES_LIMITS.searchDefaultLimit, 1),
    FILES_LIMITS.searchMaxLimit
  ),
})

/** 复制/移动目标路径静态边界校验（不触碰磁盘）。 */
export const validateTransferPaths = (
  sourcePaths: readonly string[],
  destPath: string
):
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly code: "DESCENDANT_TRANSFER" | "SAME_DIRECTORY_TRANSFER"
      readonly message: string
    } => {
  for (const source of sourcePaths) {
    if (isDescendantPath(source, destPath)) {
      return {
        ok: false,
        code: "DESCENDANT_TRANSFER",
        message: "不能把目录操作到自身或其子目录",
      }
    }
    if (dirnameOf(source) === destPath) {
      return {
        ok: false,
        code: "SAME_DIRECTORY_TRANSFER",
        message: "源与目标在同一目录",
      }
    }
  }
  return { ok: true }
}

/** 构造上传去重键（与 `src/shared/client-api/files.ts` 的 `uploadKey` 同构）。 */
export const buildUploadKey = (
  targetPath: string,
  relativePath: string
): string => JSON.stringify([targetPath.replace(/\/$/, ""), relativePath])

export const fileDirectoryTarget = (parent: string): string =>
  `files:dir:${encodeURIComponent(parent)}`

export const fileTaskTarget = (paths: readonly string[]): string =>
  `files:${[...paths].sort().map(encodeURIComponent).join("|")}`
