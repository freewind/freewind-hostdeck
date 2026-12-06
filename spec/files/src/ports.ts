/**
 * 文件管理模块外部能力与系统边界 Ports（SSOT）。
 *
 * 将文件系统 IO、`/usr/bin/find` 只读搜索、任务执行器互斥提交、
 * 流式上传进度与防盲重传护栏、浏览器原生下载与审计埋点抽象为纯签名。
 */

import type {
  ActionResponse,
  DirectoryResponse,
  FileBatchResult,
  FileContentResponse,
  FileEntry,
  FileSearchQuery,
  FileSearchResponse,
  FilesExecutionResult,
} from "./protocol"

export type FileOperationProgress = {
  readonly done: number
  readonly total: number | null
  readonly bytesDone: number
  readonly stage: string
  readonly currentTarget: string | null
}

export type FileSystemPort = {
  readonly listDirectory: (targetPath: string) => Promise<DirectoryResponse>
  readonly createDirectory: (parentPath: string, name: string) => Promise<void>
  readonly createFile: (parentPath: string, name: string) => Promise<void>
  readonly renameEntry: (targetPath: string, name: string) => Promise<void>
  readonly deleteEntries: (
    paths: readonly string[],
    onProgress?: (progress: FileOperationProgress) => void
  ) => Promise<FileBatchResult>
  readonly copyEntries: (
    paths: readonly string[],
    destPath: string,
    onProgress?: (progress: FileOperationProgress) => void
  ) => Promise<FileBatchResult>
  readonly moveEntries: (
    paths: readonly string[],
    destPath: string,
    onProgress?: (progress: FileOperationProgress) => void
  ) => Promise<FileBatchResult>
  readonly readFileContent: (targetPath: string) => Promise<FileContentResponse>
  readonly writeFileContent: (
    targetPath: string,
    content: string
  ) => Promise<void>
}

export type FileSearchPort = {
  /** 通过 `/usr/bin/find` 参数数组执行有界只读扫描（禁拼 shell 文本）。 */
  readonly listCandidateFiles: (
    directory: string,
    maxDepth: number
  ) => Promise<readonly string[]>
  readonly searchFiles: (input: FileSearchQuery) => Promise<FileSearchResponse>
}

export type FileTaskPort = {
  readonly submitEntryAction: (options: {
    readonly kind: "file.create" | "file.rename" | "file.write-content"
    readonly target: string
    readonly lockTarget: "files:mutations"
    readonly requestId: string
    readonly payload: Readonly<Record<string, unknown>>
  }) => Promise<FilesExecutionResult<ActionResponse>>
  readonly submitBatchAction: (options: {
    readonly kind: "file.delete" | "file.copy" | "file.move"
    readonly target: string
    readonly lockTarget: "files:mutations"
    readonly requestId: string
    readonly payload: Readonly<Record<string, unknown>>
  }) => Promise<FilesExecutionResult<FileBatchResult>>
}

export type UploadProgress = {
  readonly loaded: number
  readonly total: number
}

export type UploadTransportPort = {
  /**
   * POST `/api/files/uploads?targetPath=...&relativePath=...`（`application/octet-stream`）。
   * 若网络断开/超时/中止，必须返回结果未知，并锁住该 `uploadKey` 禁止盲目重传。
   */
  readonly uploadFile: (options: {
    readonly targetPath: string
    readonly relativePath: string
    readonly size: number
    readonly onProgress?: (progress: UploadProgress) => void
  }) => Promise<
    | { readonly kind: "uploaded"; readonly file: FileEntry }
    | {
        readonly kind: "rejected"
        readonly status: number
        readonly message: string
      }
    | { readonly kind: "unknown"; readonly uploadKey: string }
  >
  /** 结果未知后只读观察目标目录；存在不等于已确认内容完整。 */
  readonly inspectUploadTarget: (
    targetPath: string,
    relativePath: string
  ) => Promise<FileEntry | null>
  /** 触发浏览器原生文件下载（仅普通文件，目录拒绝）。 */
  readonly triggerDownload: (filePath: string) => void
}

export type FilesAuditEvent =
  | {
      readonly type: "FILES_MUTATION_SUBMITTED"
      readonly kind: string
      readonly requestId: string
      readonly target: string
    }
  | {
      readonly type: "FILES_BATCH_PARTIAL"
      readonly kind: "file.delete" | "file.copy" | "file.move"
      readonly completedCount: number
      readonly failedCount: number
      readonly partialCount: number
    }
  | {
      readonly type: "FILES_UPLOAD_UNKNOWN"
      readonly targetPath: string
      readonly relativePath: string
    }
