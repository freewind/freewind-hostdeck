import { createReadStream } from "node:fs"
import { readdir, rmdir } from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import { type Readable, Transform } from "node:stream"
import { PublicOperationError } from "@server/common/public-error"
import { getHostStore, type HostStore } from "@server/hosts/store"
import type {
  CrossHostTransferBody,
  FileBatchResult,
  FileConflictPolicy,
  TaskProgress,
  TransferManifestResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import { LOCAL_HOST_ID, PROXY_HOP_HEADER } from "@shared/hosts"
import { createSpeedMeter } from "@shared/transfer-speed"
import {
  buildTransferManifest,
  buildUniqueEntryName,
  cleanupTransferSources,
  ensureTransferDirectories,
  listDirectory,
  receiveTransferFile,
} from "./service"

type HostEndpoint =
  | { kind: "local"; id: string }
  | { kind: "remote"; id: string; name: string; host: string; port: number }

const resolveHostEndpoint = (
  hostId: string,
  store: HostStore
): HostEndpoint => {
  if (hostId === LOCAL_HOST_ID) {
    return { kind: "local", id: LOCAL_HOST_ID }
  }
  const remote = store.getRemoteHostById(hostId)
  if (!remote) {
    throw new PublicOperationError(404, `找不到目标主机：${hostId}`)
  }
  return {
    kind: "remote",
    id: remote.id,
    name: remote.name,
    host: remote.host,
    port: remote.port,
  }
}

const remoteBaseUrl = (endpoint: Extract<HostEndpoint, { kind: "remote" }>) =>
  `http://${endpoint.host}:${endpoint.port}`

const readJsonResponse = async <T>(
  url: string,
  init: RequestInit
): Promise<T> => {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      [PROXY_HOP_HEADER]: "1",
    },
  })
  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }
  if (!res.ok) {
    const msg =
      parsed &&
      typeof parsed === "object" &&
      "message" in parsed &&
      typeof parsed.message === "string"
        ? parsed.message
        : `远程主机请求失败（HTTP ${res.status}）`
    throw new Error(msg)
  }
  return parsed as T
}

const getManifest = async (
  endpoint: HostEndpoint,
  paths: string[],
  signal: AbortSignal
): Promise<TransferManifestResponse> => {
  if (endpoint.kind === "local") {
    return buildTransferManifest(paths)
  }
  return readJsonResponse<TransferManifestResponse>(
    `${remoteBaseUrl(endpoint)}${ApiPath.filesTransferManifest}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paths }),
      signal,
    }
  )
}

const listDestEntryNames = async (
  endpoint: HostEndpoint,
  destPath: string,
  signal: AbortSignal
): Promise<Set<string>> => {
  if (endpoint.kind === "local") {
    const dir = await listDirectory(destPath)
    return new Set(dir.entries.map((e) => e.name))
  }
  const url = `${remoteBaseUrl(endpoint)}${ApiPath.filesDirectory}?path=${encodeURIComponent(destPath)}`
  const dir = await readJsonResponse<{ entries: { name: string }[] }>(url, {
    method: "GET",
    signal,
  })
  return new Set(dir.entries.map((e) => e.name))
}

const ensureDestDirectoriesBatch = async (
  endpoint: HostEndpoint,
  targetPath: string,
  relativeDirs: string[],
  signal: AbortSignal
): Promise<void> => {
  if (relativeDirs.length === 0) return
  if (endpoint.kind === "local") {
    await ensureTransferDirectories(targetPath, relativeDirs)
    return
  }
  await readJsonResponse(
    `${remoteBaseUrl(endpoint)}${ApiPath.filesTransferMkdir}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetPath, dirs: relativeDirs }),
      signal,
    }
  )
}

const removeSourcePaths = async (
  endpoint: HostEndpoint,
  paths: string[],
  signal: AbortSignal
): Promise<void> => {
  if (paths.length === 0) return
  if (endpoint.kind === "local") {
    await cleanupTransferSources(paths)
    return
  }
  await readJsonResponse(
    `${remoteBaseUrl(endpoint)}${ApiPath.filesTransferCleanup}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paths }),
      signal,
    }
  )
}

/** 尝试在本地自底向上清理空目录（非空目录静默保留，确保未传文件安全）。 */
const removeLocalEmptyDirTree = async (
  rootAbs: string,
  relDirs: string[]
): Promise<void> => {
  const sorted = [...relDirs].sort((a, b) => b.length - a.length)
  for (const rel of sorted) {
    const dirAbs = path.join(rootAbs, rel)
    try {
      const entries = await readdir(dirAbs)
      if (entries.length === 0) {
        await rmdir(dirAbs)
      }
    } catch {
      // 忽略已删或非空目录
    }
  }
  try {
    const entries = await readdir(rootAbs)
    if (entries.length === 0) {
      await rmdir(rootAbs)
    }
  } catch {
    // 忽略
  }
}

const openRemoteDownloadStream = (
  endpoint: Extract<HostEndpoint, { kind: "remote" }>,
  filePath: string,
  signal: AbortSignal
): Promise<Readable> =>
  new Promise<Readable>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("任务已停止"))
      return
    }
    const reqPath = `${ApiPath.filesDownload}?path=${encodeURIComponent(filePath)}`
    const req = http.request(
      {
        hostname: endpoint.host,
        port: endpoint.port,
        path: reqPath,
        method: "GET",
        headers: { [PROXY_HOP_HEADER]: "1" },
      },
      (res) => {
        if ((res.statusCode ?? 500) >= 400) {
          const chunks: Buffer[] = []
          res.on("data", (c) => chunks.push(Buffer.from(c)))
          res.on("end", () => {
            reject(
              new Error(
                `读取源文件失败（HTTP ${res.statusCode}）：${Buffer.concat(chunks).toString("utf8")}`
              )
            )
          })
          return
        }
        resolve(res)
      }
    )
    const onAbort = () => {
      req.destroy(new Error("任务已停止"))
    }
    signal.addEventListener("abort", onAbort, { once: true })
    req.on("close", () => signal.removeEventListener("abort", onAbort))
    req.on("error", reject)
    req.end()
  })

const streamToRemoteReceive = (
  endpoint: Extract<HostEndpoint, { kind: "remote" }>,
  targetPath: string,
  relativePath: string,
  source: Readable,
  options: {
    overwrite: boolean
    mtime: number
    size: number
    signal: AbortSignal
  }
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (options.signal.aborted) {
      source.destroy()
      reject(new Error("任务已停止"))
      return
    }
    const params = new URLSearchParams({
      targetPath,
      relativePath,
      overwrite: options.overwrite ? "1" : "0",
      mtime: String(options.mtime),
    })
    const req = http.request(
      {
        hostname: endpoint.host,
        port: endpoint.port,
        path: `${ApiPath.filesTransferReceive}?${params.toString()}`,
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(options.size),
          [PROXY_HOP_HEADER]: "1",
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (c) => chunks.push(Buffer.from(c)))
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 400) {
            const text = Buffer.concat(chunks).toString("utf8")
            let message = `写入目标文件失败（HTTP ${res.statusCode}）`
            try {
              const parsed = JSON.parse(text) as { message?: string }
              if (parsed.message) message = parsed.message
            } catch {
              if (text) message = `${message}：${text}`
            }
            reject(new Error(message))
            return
          }
          resolve()
        })
      }
    )

    const onAbort = () => {
      source.destroy()
      req.destroy(new Error("任务已停止"))
    }
    options.signal.addEventListener("abort", onAbort, { once: true })
    req.on("close", () => options.signal.removeEventListener("abort", onAbort))
    req.on("error", (err) => {
      source.destroy()
      reject(err)
    })
    source.on("error", (err) => {
      req.destroy(err)
      reject(err)
    })
    source.pipe(req)
  })

const transferSingleFile = async (options: {
  sourceEndpoint: HostEndpoint
  destEndpoint: HostEndpoint
  sourceFilePath: string
  destRootPath: string
  destRelativePath: string
  size: number
  mtime: number
  overwrite: boolean
  signal: AbortSignal
  onChunk: (bytes: number) => void
}): Promise<void> => {
  const {
    sourceEndpoint,
    destEndpoint,
    sourceFilePath,
    destRootPath,
    destRelativePath,
    size,
    mtime,
    overwrite,
    signal,
    onChunk,
  } = options

  const rawSource: Readable =
    sourceEndpoint.kind === "local"
      ? createReadStream(sourceFilePath)
      : await openRemoteDownloadStream(sourceEndpoint, sourceFilePath, signal)

  const onAbort = () => {
    rawSource.destroy(new Error("任务已停止"))
  }
  signal.addEventListener("abort", onAbort, { once: true })

  const meter = new Transform({
    transform(chunk: unknown, _encoding, callback) {
      if (signal.aborted) {
        callback(new Error("任务已停止"))
        return
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      onChunk(buf.length)
      callback(null, buf)
    },
  })

  const meteredSource = rawSource.pipe(meter)

  try {
    if (destEndpoint.kind === "local") {
      await receiveTransferFile(destRootPath, destRelativePath, meteredSource, {
        overwrite,
        mtime,
      })
    } else {
      await streamToRemoteReceive(
        destEndpoint,
        destRootPath,
        destRelativePath,
        meteredSource,
        {
          overwrite,
          mtime,
          size,
          signal,
        }
      )
    }
  } finally {
    signal.removeEventListener("abort", onAbort)
  }
}

export const runCrossHostTransferTask = async (options: {
  payload: CrossHostTransferBody
  report: (progress: TaskProgress) => void
  hostStore?: HostStore
  signal?: AbortSignal
}): Promise<{
  result: FileBatchResult
  message: string
  partial: boolean
}> => {
  const { payload, report } = options
  const hostStore = options.hostStore ?? getHostStore()
  const controller = new AbortController()
  const externalSignal = options.signal

  const onTerm = () => controller.abort()
  process.once("SIGTERM", onTerm)
  externalSignal?.addEventListener("abort", onTerm, { once: true })

  const signal = controller.signal
  const verb = payload.mode === "move" ? "移动" : "复制"

  try {
    const sourceEndpoint = resolveHostEndpoint(payload.sourceHostId, hostStore)
    const destEndpoint = resolveHostEndpoint(payload.destHostId, hostStore)

    report({
      done: 0,
      total: null,
      bytesDone: 0,
      bytesTotal: null,
      stage: "清点文件",
      currentTarget: null,
    })

    const manifest = await getManifest(sourceEndpoint, payload.paths, signal)
    const existingNames = await listDestEntryNames(
      destEndpoint,
      payload.destPath,
      signal
    )

    const totalFiles = manifest.totalFiles
    const totalBytes = manifest.totalBytes
    let doneFiles = 0
    let bytesDone = 0
    let transferredBytes = 0
    const speedMeter = createSpeedMeter()
    let lastSpeed: number | null = null

    const completed: string[] = []
    const failed: { path: string; message: string }[] = []
    const partial: { path: string; destination?: string; message: string }[] =
      []
    const skipped: string[] = []

    const emitProgress = (
      stage: string,
      currentTarget: string | null,
      bytesPerSecond: number | null = lastSpeed
    ) => {
      report({
        done: doneFiles,
        total: totalFiles,
        bytesDone,
        bytesTotal: totalBytes,
        bytesPerSecond,
        stage,
        currentTarget,
      })
    }

    const recordTransferred = (bytes: number, currentTarget: string) => {
      bytesDone += bytes
      transferredBytes += bytes
      const measured = speedMeter.record(transferredBytes)
      if (measured !== null) lastSpeed = measured
      emitProgress(`${verb}中`, currentTarget, lastSpeed)
    }

    emitProgress(`${verb}中`, null, null)

    const policy: FileConflictPolicy = payload.conflictPolicy

    for (const root of manifest.roots) {
      if (signal.aborted) {
        throw new Error("任务已停止")
      }

      let destRootName = root.name
      const hasConflict = existingNames.has(destRootName)
      let allowOverwrite = false
      let skipExistingFiles = false

      if (hasConflict) {
        if (policy === "skip") {
          if (root.kind === "file") {
            skipped.push(root.sourcePath)
            doneFiles += 1
            bytesDone += root.files[0]?.size ?? 0
            emitProgress(`${verb}中`, root.sourcePath)
            continue
          }
          // 目录在「跳过已存在」模式下进入合并续传：跳过目标端已存在的同名文件，继续传未传完的文件
          skipExistingFiles = true
        } else if (policy === "rename") {
          destRootName = buildUniqueEntryName(root.name, (candidate) =>
            existingNames.has(candidate)
          )
        } else if (policy === "overwrite") {
          allowOverwrite = true
        } else {
          failed.push({
            path: root.sourcePath,
            message: `目标已存在同名条目：${root.name}`,
          })
          continue
        }
      }
      existingNames.add(destRootName)

      if (root.kind === "file") {
        const file = root.files[0]
        if (!file) continue
        try {
          emitProgress(`${verb}中`, file.sourcePath)
          await transferSingleFile({
            sourceEndpoint,
            destEndpoint,
            sourceFilePath: file.sourcePath,
            destRootPath: payload.destPath,
            destRelativePath: destRootName,
            size: file.size,
            mtime: file.modified,
            overwrite: allowOverwrite,
            signal,
            onChunk: (n) => {
              recordTransferred(n, file.sourcePath)
            },
          })
          doneFiles += 1
          emitProgress(`${verb}中`, file.sourcePath)

          // 移动模式：单文件确认写入目标后立即删除源文件
          if (payload.mode === "move") {
            try {
              await removeSourcePaths(sourceEndpoint, [file.sourcePath], signal)
            } catch (delError) {
              partial.push({
                path: root.sourcePath,
                destination: path.posix.join(payload.destPath, destRootName),
                message: `已复制到目标，但源文件删除失败：${describeError(delError)}`,
              })
              continue
            }
          }
          completed.push(root.sourcePath)
        } catch (error) {
          if (signal.aborted) throw new Error("任务已停止")
          failed.push({
            path: root.sourcePath,
            message: describeError(error),
          })
        }
        continue
      }

      // 目录传输：先创建顶层目录与子目录结构
      const targetDirPath = path.posix.join(payload.destPath, destRootName)
      let dirFailed = false
      let anyTransferred = false
      let anyFailedInDir = false
      const failedInDirMessages: string[] = []

      try {
        const allRelDirs = [
          destRootName,
          ...root.dirs.map((relDir) => `${destRootName}/${relDir}`),
        ]
        await ensureDestDirectoriesBatch(
          destEndpoint,
          payload.destPath,
          allRelDirs,
          signal
        )
      } catch (error) {
        if (signal.aborted) throw new Error("任务已停止")
        dirFailed = true
        failed.push({
          path: root.sourcePath,
          message: `创建目标目录失败：${describeError(error)}`,
        })
      }

      if (dirFailed) continue

      // 逐个文件流式传输；移动模式下每传完一批/每个文件立刻删除源端已成功文件
      const pendingDeleteBatch: string[] = []
      const DELETE_BATCH_SIZE = 16

      const flushSourceDeletes = async () => {
        if (pendingDeleteBatch.length === 0) return
        const batch = pendingDeleteBatch.splice(0, pendingDeleteBatch.length)
        await removeSourcePaths(sourceEndpoint, batch, signal)
      }

      for (const file of root.files) {
        if (signal.aborted) {
          throw new Error("任务已停止")
        }
        try {
          emitProgress(`${verb}中`, file.sourcePath)
          const destRel = `${destRootName}/${file.relativePath}`
          await transferSingleFile({
            sourceEndpoint,
            destEndpoint,
            sourceFilePath: file.sourcePath,
            destRootPath: payload.destPath,
            destRelativePath: destRel,
            size: file.size,
            mtime: file.modified,
            overwrite: allowOverwrite,
            signal,
            onChunk: (n) => {
              recordTransferred(n, file.sourcePath)
            },
          })
          doneFiles += 1
          anyTransferred = true
          emitProgress(`${verb}中`, file.sourcePath)

          if (payload.mode === "move") {
            pendingDeleteBatch.push(file.sourcePath)
            // 大文件（>= 4MB）传完即删，小文件按批尽早删，兼顾空间释放与远程删除吞吐
            if (
              file.size >= 4 * 1024 * 1024 ||
              pendingDeleteBatch.length >= DELETE_BATCH_SIZE
            ) {
              try {
                await flushSourceDeletes()
              } catch (delError) {
                anyFailedInDir = true
                failedInDirMessages.push(
                  `源端删除失败：${describeError(delError)}`
                )
              }
            }
          }
        } catch (error) {
          if (signal.aborted) throw new Error("任务已停止")
          const msg = describeError(error)
          if (skipExistingFiles && msg.includes("已存在同名文件")) {
            doneFiles += 1
            bytesDone += file.size
            emitProgress(`${verb}中`, file.sourcePath)
            continue
          }
          anyFailedInDir = true
          failedInDirMessages.push(`${file.relativePath}: ${msg}`)
        }
      }

      // 收尾删除该目录剩余已传文件与空目录
      if (payload.mode === "move") {
        try {
          await flushSourceDeletes()
        } catch (delError) {
          anyFailedInDir = true
          failedInDirMessages.push(`源端删除失败：${describeError(delError)}`)
        }
        if (!anyFailedInDir) {
          try {
            if (sourceEndpoint.kind === "local") {
              await removeLocalEmptyDirTree(root.sourcePath, root.dirs)
            } else {
              await removeSourcePaths(sourceEndpoint, [root.sourcePath], signal)
            }
          } catch (delError) {
            anyFailedInDir = true
            failedInDirMessages.push(
              `源目录清理失败：${describeError(delError)}`
            )
          }
        }
      }

      if (anyFailedInDir) {
        if (anyTransferred) {
          partial.push({
            path: root.sourcePath,
            destination: targetDirPath,
            message: failedInDirMessages.slice(0, 3).join("；"),
          })
        } else {
          failed.push({
            path: root.sourcePath,
            message: failedInDirMessages.slice(0, 3).join("；"),
          })
        }
      } else {
        completed.push(root.sourcePath)
      }
    }

    emitProgress("完成", null, null)

    const hasIssues = failed.length > 0 || partial.length > 0
    const result: FileBatchResult = {
      completed,
      failed,
      partial,
      skipped,
      bytes: bytesDone,
    }
    const summaryParts = [`已${verb} ${completed.length} 项`]
    if (skipped.length > 0) summaryParts.push(`跳过 ${skipped.length} 项`)
    if (hasIssues) {
      summaryParts.push(`${failed.length + partial.length} 项需要核实`)
    }
    return {
      result,
      message: summaryParts.join("，"),
      partial: hasIssues,
    }
  } finally {
    process.removeListener("SIGTERM", onTerm)
    externalSignal?.removeEventListener("abort", onTerm)
  }
}
