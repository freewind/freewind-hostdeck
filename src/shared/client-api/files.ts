import type {
  ActionResponse,
  CrossHostTransferBody,
  DirectoryResponse,
  FileBatchResult,
  FileConflictPolicy,
  FileContentResponse,
  FileEntry,
  FileSearchQuery,
  FileSearchResponse,
  TrashedEntry,
} from "@shared/api-contract"
import { UploadResponseSchema } from "@shared/api-contract/schemas/files"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  assertWriteOnline,
  createDomainClient,
  reportRequestEvent,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"
import { resolveTargetApiPath } from "./host-target"
import { newTraceId } from "./logduck"
import { beginWrite } from "./write-activity"

const filesApi = createDomainClient<"files">()
const filesApiFor = (hostId?: string) =>
  hostId ? createDomainClient<"files">(hostId) : filesApi

export const fetchDirectory = async (
  path: string,
  hostId?: string
): Promise<DirectoryResponse> =>
  unwrapResponse<DirectoryResponse>(
    await filesApiFor(hostId).api.files.directory.$get({ query: { path } })
  )

/**
 * 目录内搜索。上限已由契约限定（深度 ≤ 8、条数 ≤ 500、查询串 ≤ 256），
 * 客户端还额外掐一道，避免从调用方绕过契约的默认值。
 * 只读请求，不做离线重试。
 */
export const searchFiles = async (
  input: FileSearchQuery
): Promise<FileSearchResponse> =>
  unwrapResponse<FileSearchResponse>(
    await filesApi.api.files.search.$get({
      query: {
        ...input,
        maxDepth: Math.min(Math.max(input.maxDepth ?? 3, 1), 32),
        limit: Math.min(Math.max(input.limit ?? 200, 1), 500),
      },
    })
  )

/**
 * 新建与改名也与批量任务共用同一把目标锁：请求标识由服务端用来复用任务，
 * 结果要么完成要么受理。
 */
export const createDirectory = async (
  requestId: string,
  parentPath: string,
  name: string,
  hostId?: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    filesApiFor(hostId).api.files.directories.$post({
      json: { parentPath, name },
      header: taskRequestHeaders(requestId),
    })
  )

export const createFile = async (
  requestId: string,
  parentPath: string,
  name: string,
  hostId?: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    filesApiFor(hostId).api.files.entries.$post({
      json: { parentPath, name },
      header: taskRequestHeaders(requestId),
    })
  )

export const renameEntry = async (
  requestId: string,
  path: string,
  name: string,
  hostId?: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    filesApiFor(hostId).api.files.entries.name.$put({
      json: { path, name },
      header: taskRequestHeaders(requestId),
    })
  )

/**
 * 三个批量操作都会走任务：请求标识由服务端用来复用任务，
 * 结果要么是逐项完成结果，要么是受理回执。
 */
export const deleteEntries = async (
  requestId: string,
  paths: string[],
  options?: { permanent?: boolean; hostId?: string }
): Promise<Execution<FileBatchResult>> =>
  runExecution<FileBatchResult>(() =>
    filesApiFor(options?.hostId).api.files.entries.$delete({
      query: {
        paths,
        ...(options?.permanent ? { permanent: true } : {}),
      },
      header: taskRequestHeaders(requestId),
    })
  )

export const copyEntries = async (
  requestId: string,
  paths: string[],
  destPath: string,
  options?: { conflictPolicy?: FileConflictPolicy; hostId?: string }
): Promise<Execution<FileBatchResult>> =>
  runExecution<FileBatchResult>(() =>
    filesApiFor(options?.hostId).api.files.entries.copy.$post({
      json: {
        paths,
        destPath,
        ...(options?.conflictPolicy
          ? { conflictPolicy: options.conflictPolicy }
          : {}),
      },
      header: taskRequestHeaders(requestId),
    })
  )

export const moveEntries = async (
  requestId: string,
  paths: string[],
  destPath: string,
  options?: { conflictPolicy?: FileConflictPolicy; hostId?: string }
): Promise<Execution<FileBatchResult>> =>
  runExecution<FileBatchResult>(() =>
    filesApiFor(options?.hostId).api.files.entries.move.$post({
      json: {
        paths,
        destPath,
        ...(options?.conflictPolicy
          ? { conflictPolicy: options.conflictPolicy }
          : {}),
      },
      header: taskRequestHeaders(requestId),
    })
  )

export const restoreEntries = async (
  entries: TrashedEntry[],
  hostId?: string
): Promise<FileBatchResult> =>
  unwrapResponse<FileBatchResult>(
    await filesApiFor(hostId).api.files.entries.restore.$post({
      json: { entries },
    })
  )

/** 跨主机流式文件复制/移动（固定由主控端编排后台任务，支持进度与手动停止）。 */
export const crossHostTransferEntries = async (
  requestId: string,
  body: CrossHostTransferBody
): Promise<Execution<FileBatchResult>> =>
  runExecution<FileBatchResult>(() =>
    filesApi.api.files["cross-host-transfer"].$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

export const fetchFileContent = async (
  path: string,
  hostId?: string
): Promise<FileContentResponse> =>
  unwrapResponse<FileContentResponse>(
    await filesApiFor(hostId).api.files.content.$get({ query: { path } })
  )

export const saveFileContent = async (
  requestId: string,
  path: string,
  content: string,
  hostId?: string
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    filesApiFor(hostId).api.files.content.$put({
      json: { path, content },
      header: taskRequestHeaders(requestId),
    })
  )

/** 下载走浏览器原生请求，由 <a download> 或 window.open 触发，不经过 Hono client。 */
export const downloadFileUrl = (path: string, hostId?: string): string =>
  resolveTargetApiPath(
    `${ApiPath.filesDownload}?path=${encodeURIComponent(path)}`,
    hostId
  )

/** 内联预览流 URL（图片/视频/音频/PDF，支持 Range）。 */
export const previewFileUrl = (path: string, hostId?: string): string =>
  resolveTargetApiPath(
    `${ApiPath.filesPreview}?path=${encodeURIComponent(path)}`,
    hostId
  )

export type UploadProgress = {
  loaded: number
  total: number
}

const unresolvedUploads = new Map<string, UploadResultUnknownError>()
const activeUploads = new Set<string>()
const uploadKey = (target: string, relative: string) =>
  JSON.stringify([target.replace(/\/$/, ""), relative])

export class UploadResultUnknownError extends ApiRequestError {
  constructor(
    readonly targetPath: string,
    readonly relativePath: string,
    readonly size: number,
    requestUrl: string | null = null
  ) {
    super(
      "上传结果未知，请读取目标目录核实，禁止盲目重传",
      null,
      undefined,
      undefined,
      true,
      null,
      requestUrl,
      requestUrl ? "POST" : null
    )
  }
}

/** 只观察目标是否存在及大小；存在不等于已确认该上传的内容与完成状态。 */
export const inspectUploadTarget = async (
  error: UploadResultUnknownError
): Promise<FileEntry | null> => {
  const segments = error.relativePath.split("/")
  const name = segments.pop()
  const directory = [error.targetPath.replace(/\/$/, ""), ...segments].join("/")
  const listing = await fetchDirectory(directory)
  return listing.entries.find((entry) => entry.name === name) ?? null
}

/**
 * 上传单个文件：裸 octet-stream，元数据走 query。
 * 走 XMLHttpRequest 而不是 fetch，因为只有它能拿到上传进度。
 */
export const uploadFile = (
  targetPath: string,
  file: File,
  options?: {
    relativePath?: string
    signal?: AbortSignal
    onProgress?: (progress: UploadProgress) => void
    hostId?: string
  }
): Promise<FileEntry> =>
  new Promise((resolve, reject) => {
    assertWriteOnline()
    if (options?.signal?.aborted) {
      reject(new ApiRequestError("上传未发送：已取消", 0))
      return
    }
    const relativePath = options?.relativePath ?? file.name
    const key = uploadKey(targetPath, relativePath)
    const unresolved = unresolvedUploads.get(key)
    if (unresolved) {
      reject(unresolved)
      return
    }
    if (activeUploads.has(key)) {
      reject(new ApiRequestError("该目标正在上传，禁止重复提交", 0))
      return
    }
    activeUploads.add(key)
    const endWrite = beginWrite()
    const query = new URLSearchParams({
      targetPath,
      relativePath,
    })
    const request = new XMLHttpRequest()
    const uploadPath = `${ApiPath.filesUploads}?${query}`
    const targetUrl = resolveTargetApiPath(uploadPath, options?.hostId)
    request.open("POST", targetUrl)
    request.setRequestHeader("content-type", "application/octet-stream")
    request.timeout = 10 * 60 * 1000
    const abort = () => request.abort()
    const finish = () => {
      activeUploads.delete(key)
      endWrite()
      options?.signal?.removeEventListener("abort", abort)
    }
    const unknown = () => {
      finish()
      const error = new UploadResultUnknownError(
        targetPath,
        relativePath,
        file.size,
        targetUrl
      )
      unresolvedUploads.set(key, error)
      reject(error)
    }

    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        options?.onProgress?.({ loaded: event.loaded, total: event.total })
      }
    })
    request.addEventListener("load", () => {
      let body: unknown
      try {
        body = JSON.parse(request.responseText)
      } catch {
        body = null
      }
      const parsed = UploadResponseSchema.safeParse(body)
      if (request.status >= 200 && request.status < 300 && parsed.success) {
        finish()
        resolve(parsed.data.file)
        return
      }
      if (
        request.status >= 400 &&
        request.status < 500 &&
        request.status !== 408
      ) {
        finish()
        reportRequestEvent(
          "warn",
          `POST ${ApiPath.filesUploads} 返回 HTTP ${request.status}`,
          newTraceId(),
          0,
          { status: request.status, method: "POST", budget_ms: 0 }
        )
        reject(
          new ApiRequestError(
            `上传被拒绝（HTTP ${request.status}）`,
            request.status,
            body,
            undefined,
            false,
            null,
            targetUrl,
            "POST"
          )
        )
        return
      }
      reportRequestEvent(
        request.status >= 500 ? "error" : "warn",
        `POST ${ApiPath.filesUploads} 上传结果未知（HTTP ${request.status}）`,
        newTraceId(),
        0,
        { status: request.status, method: "POST", budget_ms: 0 }
      )
      unknown()
    })
    request.addEventListener("error", () => {
      reportRequestEvent(
        "warn",
        `POST ${ApiPath.filesUploads} 上传连接中断`,
        newTraceId(),
        0,
        { status: 0, method: "POST", budget_ms: 0 }
      )
      unknown()
    })
    request.addEventListener("abort", unknown)
    request.addEventListener("timeout", () => {
      reportRequestEvent(
        "warn",
        `POST ${ApiPath.filesUploads} 上传超时`,
        newTraceId(),
        0,
        { status: 0, method: "POST", budget_ms: 0 }
      )
      unknown()
    })
    options?.signal?.addEventListener("abort", abort, { once: true })
    try {
      request.send(file)
    } catch (error) {
      finish()
      reject(
        new ApiRequestError(
          "上传未发送",
          0,
          undefined,
          error,
          false,
          null,
          targetUrl,
          "POST"
        )
      )
    }
  })
