import { createReadStream, existsSync } from "node:fs"
import { lstat, mkdir, readdir, rename, rmdir } from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import { type Readable, Transform } from "node:stream"
import { PublicOperationError } from "@server/common/public-error"
import {
  buildTransferManifest,
  ensureTransferDirectories,
  listDirectory,
  receiveTransferFile,
} from "@server/files/service"
import type { HostStore } from "@server/hosts/store"
import {
  type ArchiveExtrasResponse,
  FILE_SYNC_TRASH_DIR_NAME,
  type FileSyncCounts,
  type FileSyncPreviewResponse,
  type FileSyncPreviewSample,
  type FileSyncProgress,
  type FileSyncSourceDir,
  type FileSyncSpace,
  type FileSyncTarget,
  type FileSyncTargetPreview,
  type FileSyncTargetResult,
  type TransferManifestResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import { LOCAL_HOST_ID, PROXY_HOP_HEADER } from "@shared/hosts"
import { createSpeedMeter } from "@shared/transfer-speed"
import { emptySyncCounts } from "./store"

/** 兼容 FAT/exFAT/SMB 等文件系统 2 秒时间戳精度差异。 */
const MTIME_TOLERANCE_SECONDS = 2
const MAX_PREVIEW_SAMPLES = 40

const IGNORED_BASENAMES = new Set([".DS_Store"])
const IGNORED_SUFFIXES = [".uploading.part", ".operation.part"]

export type SyncManifestFile = {
  sourcePath: string
  relativePath: string
  size: number
  modified: number
}

export type SyncManifestData = {
  dirs: string[]
  files: SyncManifestFile[]
}

export type SyncDiffPlan = {
  toAdd: SyncManifestFile[]
  toUpdate: SyncManifestFile[]
  toArchive: SyncManifestFile[]
  dirsToEnsure: string[]
  skippedCount: number
  bytesPlanned: number
}

type HostEndpoint =
  | { kind: "local"; id: string; name: string }
  | { kind: "remote"; id: string; name: string; host: string; port: number }

export const shouldIgnoreSyncRelativePath = (relativePath: string): boolean => {
  const normalized = relativePath.replaceAll("\\", "/")
  if (!normalized) return true
  const segments = normalized.split("/").filter(Boolean)
  if (segments.length === 0) return true
  if (segments.includes(FILE_SYNC_TRASH_DIR_NAME)) return true
  const base = segments[segments.length - 1]
  if (IGNORED_BASENAMES.has(base)) return true
  return IGNORED_SUFFIXES.some((suffix) => base.endsWith(suffix))
}

export const resolveEffectiveSourceDirs = (
  space: FileSyncSpace,
  target: FileSyncTarget
): FileSyncSourceDir[] => {
  if (target.sourceDirIds.length === 0) return space.sourceDirs
  const wanted = new Set(target.sourceDirIds)
  return space.sourceDirs.filter((dir) => wanted.has(dir.id))
}

export const isTargetFlatMode = (
  target: FileSyncTarget,
  boundSources: readonly FileSyncSourceDir[]
): boolean => target.flat && boundSources.length === 1

export const planSourceToTargetDiff = (options: {
  source: SyncManifestData
  targetFiles: SyncManifestFile[]
  deleteExtra: boolean
}): SyncDiffPlan => {
  const targetByRel = new Map<string, SyncManifestFile>()
  for (const file of options.targetFiles) {
    if (shouldIgnoreSyncRelativePath(file.relativePath)) continue
    targetByRel.set(file.relativePath, file)
  }

  const sourceRels = new Set<string>()
  const toAdd: SyncManifestFile[] = []
  const toUpdate: SyncManifestFile[] = []
  let skippedCount = 0
  let bytesPlanned = 0

  for (const file of options.source.files) {
    if (shouldIgnoreSyncRelativePath(file.relativePath)) continue
    sourceRels.add(file.relativePath)
    const existing = targetByRel.get(file.relativePath)
    if (!existing) {
      toAdd.push(file)
      bytesPlanned += file.size
      continue
    }
    const sizeChanged = existing.size !== file.size
    const sourceNewer =
      file.modified > existing.modified + MTIME_TOLERANCE_SECONDS
    if (sizeChanged || sourceNewer) {
      toUpdate.push(file)
      bytesPlanned += file.size
      continue
    }
    skippedCount += 1
  }

  const toArchive: SyncManifestFile[] = []
  if (options.deleteExtra) {
    for (const [rel, file] of targetByRel) {
      if (!sourceRels.has(rel)) {
        toArchive.push(file)
      }
    }
  }

  return {
    toAdd,
    toUpdate,
    toArchive,
    dirsToEnsure: options.source.dirs.filter(
      (dir) => !shouldIgnoreSyncRelativePath(dir)
    ),
    skippedCount,
    bytesPlanned,
  }
}

export const makeArchiveStamp = (now = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

const isSafeRelativePath = (rel: string): boolean => {
  if (!rel || path.isAbsolute(rel) || rel.includes("\\")) return false
  const parts = rel.split("/")
  return parts.every((seg) => seg.length > 0 && seg !== "." && seg !== "..")
}

const removeEmptyParentDirs = async (
  rootAbs: string,
  fileAbs: string
): Promise<void> => {
  let current = path.dirname(fileAbs)
  while (current !== rootAbs && current.startsWith(`${rootAbs}${path.sep}`)) {
    try {
      const entries = await readdir(current)
      if (entries.length > 0) break
      await rmdir(current)
      current = path.dirname(current)
    } catch {
      break
    }
  }
}

/** 将目标目录内多余文件安全移入 `.hostdeck-deleted/<stamp>/<rel>`，绝不永久删除。 */
export const archiveLocalExtras = async (options: {
  targetPath: string
  relativePaths: string[]
  stamp: string
}): Promise<ArchiveExtrasResponse> => {
  const targetRoot = path.resolve(options.targetPath)
  if (!existsSync(targetRoot)) {
    throw new PublicOperationError(400, `目标目录不存在：${targetRoot}`)
  }
  const rootStat = await lstat(targetRoot)
  if (!rootStat.isDirectory()) {
    throw new PublicOperationError(400, `目标路径不是目录：${targetRoot}`)
  }

  const trashRoot = path.join(
    targetRoot,
    FILE_SYNC_TRASH_DIR_NAME,
    options.stamp
  )
  let archived = 0
  let skipped = 0
  const failed: { path: string; message: string }[] = []

  for (const rel of options.relativePaths) {
    if (!isSafeRelativePath(rel) || shouldIgnoreSyncRelativePath(rel)) {
      skipped += 1
      continue
    }
    const srcAbs = path.join(targetRoot, ...rel.split("/"))
    if (!srcAbs.startsWith(`${targetRoot}${path.sep}`)) {
      failed.push({ path: rel, message: "拒绝越界路径" })
      continue
    }
    try {
      if (!existsSync(srcAbs)) {
        skipped += 1
        continue
      }
      const st = await lstat(srcAbs)
      if (st.isSymbolicLink() || st.isDirectory()) {
        skipped += 1
        continue
      }
      const dstAbs = path.join(trashRoot, ...rel.split("/"))
      await mkdir(path.dirname(dstAbs), { recursive: true })
      await rename(srcAbs, dstAbs)
      archived += 1
      await removeEmptyParentDirs(targetRoot, srcAbs)
    } catch (error) {
      failed.push({ path: rel, message: describeError(error) })
    }
  }

  return { archived, skipped, failed, trashRoot }
}

const resolveHostEndpoint = (
  hostId: string,
  hostStore: HostStore
): HostEndpoint => {
  if (hostId === LOCAL_HOST_ID) {
    const local = hostStore.getLocalSettings()
    return {
      kind: "local",
      id: LOCAL_HOST_ID,
      name: local.displayName || "本机",
    }
  }
  const remote = hostStore.getRemoteHostById(hostId)
  if (!remote) {
    throw new PublicOperationError(404, `找不到主机：${hostId}`)
  }
  if (!remote.enabled) {
    throw new PublicOperationError(400, `主机「${remote.name}」已停用`)
  }
  return {
    kind: "remote",
    id: remote.id,
    name: remote.name,
    host: remote.host,
    port: remote.port,
  }
}

const resolveHostDisplayName = (
  hostId: string,
  hostStore: HostStore
): string => {
  if (hostId === LOCAL_HOST_ID) {
    return hostStore.getLocalSettings().displayName || "本机"
  }
  return hostStore.getRemoteHostById(hostId)?.name ?? hostId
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

const fetchDirectoryEntryNames = async (
  endpoint: HostEndpoint,
  dirPath: string,
  signal: AbortSignal
): Promise<Set<string>> => {
  if (endpoint.kind === "local") {
    const res = await listDirectory(dirPath)
    return new Set(res.entries.map((entry) => entry.name))
  }
  const url = `${remoteBaseUrl(endpoint)}${ApiPath.filesDirectory}?path=${encodeURIComponent(dirPath)}`
  const res = await readJsonResponse<{ entries: { name: string }[] }>(url, {
    method: "GET",
    signal,
  })
  return new Set(res.entries.map((entry) => entry.name))
}

const fetchSingleRootManifest = async (
  endpoint: HostEndpoint,
  dirPath: string,
  signal: AbortSignal
): Promise<SyncManifestData> => {
  const raw: TransferManifestResponse =
    endpoint.kind === "local"
      ? await buildTransferManifest([dirPath])
      : await readJsonResponse<TransferManifestResponse>(
          `${remoteBaseUrl(endpoint)}${ApiPath.filesTransferManifest}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ paths: [dirPath] }),
            signal,
          }
        )
  const root = raw.roots[0]
  if (root?.kind !== "dir") {
    throw new Error(`路径不是有效目录：${dirPath}`)
  }
  return {
    dirs: root.dirs.filter((dir) => !shouldIgnoreSyncRelativePath(dir)),
    files: root.files.filter(
      (file) => !shouldIgnoreSyncRelativePath(file.relativePath)
    ),
  }
}

const ensureDestDirs = async (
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

const archiveRemoteExtras = async (
  endpoint: HostEndpoint,
  targetPath: string,
  relativePaths: string[],
  stamp: string,
  signal: AbortSignal
): Promise<ArchiveExtrasResponse> => {
  if (relativePaths.length === 0) {
    return {
      archived: 0,
      skipped: 0,
      failed: [],
      trashRoot: path.posix.join(targetPath, FILE_SYNC_TRASH_DIR_NAME, stamp),
    }
  }
  if (endpoint.kind === "local") {
    return archiveLocalExtras({ targetPath, relativePaths, stamp })
  }
  return readJsonResponse<ArchiveExtrasResponse>(
    `${remoteBaseUrl(endpoint)}${ApiPath.fileSyncArchiveExtras}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetPath, relativePaths, stamp }),
      signal,
    }
  )
}

const openRemoteDownloadStream = (
  endpoint: Extract<HostEndpoint, { kind: "remote" }>,
  filePath: string,
  signal: AbortSignal
): Promise<Readable> =>
  new Promise<Readable>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("同步已停止"))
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
          res.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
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
      req.destroy(new Error("同步已停止"))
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
    mtime: number
    size: number
    signal: AbortSignal
  }
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (options.signal.aborted) {
      source.destroy()
      reject(new Error("同步已停止"))
      return
    }
    const params = new URLSearchParams({
      targetPath,
      relativePath,
      overwrite: "1",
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
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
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
      req.destroy(new Error("同步已停止"))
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

const transferFileOverwrite = async (options: {
  sourceEndpoint: HostEndpoint
  destEndpoint: HostEndpoint
  sourceFilePath: string
  destRootPath: string
  destRelativePath: string
  size: number
  mtime: number
  signal: AbortSignal
  onChunk: (bytes: number) => void
}): Promise<void> => {
  const rawSource: Readable =
    options.sourceEndpoint.kind === "local"
      ? createReadStream(options.sourceFilePath)
      : await openRemoteDownloadStream(
          options.sourceEndpoint,
          options.sourceFilePath,
          options.signal
        )

  const onAbort = () => {
    rawSource.destroy(new Error("同步已停止"))
  }
  options.signal.addEventListener("abort", onAbort, { once: true })

  const meter = new Transform({
    transform(chunk: unknown, _encoding, callback) {
      if (options.signal.aborted) {
        callback(new Error("同步已停止"))
        return
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      options.onChunk(buf.length)
      callback(null, buf)
    },
  })

  const meteredSource = rawSource.pipe(meter)

  try {
    if (options.destEndpoint.kind === "local") {
      await receiveTransferFile(
        options.destRootPath,
        options.destRelativePath,
        meteredSource,
        { overwrite: true, mtime: options.mtime }
      )
    } else {
      await streamToRemoteReceive(
        options.destEndpoint,
        options.destRootPath,
        options.destRelativePath,
        meteredSource,
        {
          mtime: options.mtime,
          size: options.size,
          signal: options.signal,
        }
      )
    }
  } finally {
    options.signal.removeEventListener("abort", onAbort)
  }
}

const addCounts = (target: FileSyncCounts, delta: FileSyncCounts): void => {
  target.added += delta.added
  target.updated += delta.updated
  target.skipped += delta.skipped
  target.archived += delta.archived
  target.failed += delta.failed
  target.bytesTransferred += delta.bytesTransferred
  target.bytesPlanned += delta.bytesPlanned
}

const pickTargets = (
  space: FileSyncSpace,
  targetId?: string
): FileSyncTarget[] => {
  if (!targetId) return space.targets
  const found = space.targets.find((item) => item.id === targetId)
  if (!found) {
    throw new PublicOperationError(404, "未找到指定的目标目录")
  }
  return [found]
}

const joinDestPath = (rootPath: string, name: string): string =>
  path.posix.join(rootPath, name)

const pushSamples = (
  samples: FileSyncPreviewSample[],
  action: FileSyncPreviewSample["action"],
  sourceName: string,
  files: SyncManifestFile[]
): void => {
  for (const file of files) {
    if (samples.length >= MAX_PREVIEW_SAMPLES) return
    samples.push({
      action,
      sourceName,
      relativePath: file.relativePath,
      size: file.size,
    })
  }
}

export const previewFileSyncSpace = async (options: {
  hostStore: HostStore
  space: FileSyncSpace
  targetId?: string
  signal?: AbortSignal
}): Promise<FileSyncPreviewResponse> => {
  const signal = options.signal ?? AbortSignal.timeout(120_000)
  const selectedTargets = pickTargets(options.space, options.targetId)
  const sourceHostName = resolveHostDisplayName(
    options.space.sourceHostId,
    options.hostStore
  )
  let sourceEndpoint: HostEndpoint | null = null
  let sourceEndpointError: string | null = null
  try {
    sourceEndpoint = resolveHostEndpoint(
      options.space.sourceHostId,
      options.hostStore
    )
  } catch (error) {
    sourceEndpointError = describeError(error)
  }

  const sourceManifests = new Map<string, SyncManifestData>()
  const sourceErrors = new Map<string, string>()

  if (sourceEndpoint) {
    for (const src of options.space.sourceDirs) {
      try {
        sourceManifests.set(
          src.id,
          await fetchSingleRootManifest(sourceEndpoint, src.path, signal)
        )
      } catch (error) {
        sourceErrors.set(
          src.id,
          `源目录「${src.name}」无法读取：${describeError(error)}`
        )
      }
    }
  } else if (sourceEndpointError) {
    for (const src of options.space.sourceDirs) {
      sourceErrors.set(src.id, `主电脑不可用：${sourceEndpointError}`)
    }
  }

  const targetPreviews: FileSyncTargetPreview[] = []
  const totals = emptySyncCounts()

  for (const target of selectedTargets) {
    const counts = emptySyncCounts()
    const samples: FileSyncPreviewSample[] = []
    const errors: string[] = []
    const boundSources = resolveEffectiveSourceDirs(options.space, target)
    const flat = isTargetFlatMode(target, boundSources)
    const hostName = resolveHostDisplayName(target.hostId, options.hostStore)

    let destEndpoint: HostEndpoint | null = null
    let destEntries: Set<string> | null = null
    try {
      destEndpoint = resolveHostEndpoint(target.hostId, options.hostStore)
      destEntries = await fetchDirectoryEntryNames(
        destEndpoint,
        target.path,
        signal
      )
    } catch (error) {
      errors.push(`目标目录无法访问：${describeError(error)}`)
    }

    if (destEndpoint && destEntries) {
      for (const src of boundSources) {
        const srcErr = sourceErrors.get(src.id)
        const srcManifest = sourceManifests.get(src.id)
        if (srcErr || !srcManifest) {
          errors.push(srcErr ?? `源目录「${src.name}」未完成扫描`)
          continue
        }
        try {
          const targetFiles: SyncManifestFile[] = flat
            ? (await fetchSingleRootManifest(destEndpoint, target.path, signal))
                .files
            : destEntries.has(src.name)
              ? (
                  await fetchSingleRootManifest(
                    destEndpoint,
                    joinDestPath(target.path, src.name),
                    signal
                  )
                ).files
              : []

          const diff = planSourceToTargetDiff({
            source: srcManifest,
            targetFiles,
            deleteExtra: target.deleteExtra,
          })
          counts.added += diff.toAdd.length
          counts.updated += diff.toUpdate.length
          counts.skipped += diff.skippedCount
          counts.archived += diff.toArchive.length
          counts.bytesPlanned += diff.bytesPlanned
          pushSamples(samples, "add", src.name, diff.toAdd)
          pushSamples(samples, "update", src.name, diff.toUpdate)
          pushSamples(samples, "archive", src.name, diff.toArchive)
        } catch (error) {
          errors.push(`对比源目录「${src.name}」失败：${describeError(error)}`)
        }
      }
    }

    counts.failed = errors.length
    addCounts(totals, counts)
    const status: FileSyncTargetPreview["status"] =
      errors.length === 0
        ? "ready"
        : counts.added + counts.updated + counts.skipped + counts.archived > 0
          ? "partial"
          : "error"

    targetPreviews.push({
      targetId: target.id,
      hostId: target.hostId,
      hostName,
      targetPath: target.path,
      deleteExtra: target.deleteExtra,
      flat,
      status,
      counts,
      samples,
      errors,
    })
  }

  return {
    spaceId: options.space.id,
    spaceName: options.space.name,
    sourceHostName,
    checkedAt: Date.now(),
    targets: targetPreviews,
    totals,
  }
}

export const executeFileSyncSpace = async (options: {
  hostStore: HostStore
  space: FileSyncSpace
  targetId?: string
  signal: AbortSignal
  onProgress: (counts: FileSyncCounts, progress: FileSyncProgress) => void
}): Promise<{
  status: "done" | "partial" | "failed" | "cancelled" | "unknown"
  counts: FileSyncCounts
  targetResults: FileSyncTargetResult[]
  message: string
  error: string | null
}> => {
  const { hostStore, space, signal, onProgress } = options
  const selectedTargets = pickTargets(space, options.targetId)
  const totalCounts = emptySyncCounts()
  const targetResults: FileSyncTargetResult[] = []
  const speedMeter = createSpeedMeter()
  const stamp = makeArchiveStamp()

  let lastSpeed: number | null = null
  let totalFilesPlanned: number | null = null
  let doneFilesGlobal = 0
  let bytesDoneGlobal = 0
  let bytesTotalPlanned: number | null = null
  let lastEmitAt = 0

  const emit = (
    stage: string,
    hostName: string | null,
    targetPath: string | null,
    currentFile: string | null,
    force = false
  ) => {
    const now = Date.now()
    if (!force && now - lastEmitAt < 250) return
    lastEmitAt = now
    onProgress(
      { ...totalCounts },
      {
        stage,
        currentHostName: hostName,
        currentTargetPath: targetPath,
        currentFile,
        doneFiles: doneFilesGlobal,
        totalFiles: totalFilesPlanned,
        bytesDone: bytesDoneGlobal,
        bytesTotal: bytesTotalPlanned,
        bytesPerSecond: lastSpeed,
      }
    )
  }

  emit("扫描主电脑源目录", null, null, null, true)

  let sourceEndpoint: HostEndpoint
  try {
    sourceEndpoint = resolveHostEndpoint(space.sourceHostId, hostStore)
  } catch (error) {
    const msg = `主电脑不可用：${describeError(error)}`
    return {
      status: "failed",
      counts: totalCounts,
      targetResults: [],
      message: msg,
      error: msg,
    }
  }

  const sourceManifests = new Map<string, SyncManifestData>()
  const sourceErrors = new Map<string, string>()

  for (const src of space.sourceDirs) {
    if (signal.aborted) break
    emit("扫描源目录", sourceEndpoint.name, src.path, src.name, true)
    try {
      sourceManifests.set(
        src.id,
        await fetchSingleRootManifest(sourceEndpoint, src.path, signal)
      )
    } catch (error) {
      sourceErrors.set(
        src.id,
        `源目录「${src.name}」无法读取（已保护目标备份，不执行回收）：${describeError(error)}`
      )
    }
  }

  if (signal.aborted) {
    return {
      status: "cancelled",
      counts: totalCounts,
      targetResults,
      message: "同步已手动停止",
      error: null,
    }
  }

  // 第一遍先计算每个目标的差异计划，得到真实的总文件数与总字节数。
  type PreparedPlan = {
    target: FileSyncTarget
    hostName: string
    destEndpoint: HostEndpoint | null
    flat: boolean
    errors: string[]
    items: {
      src: FileSyncSourceDir
      destSubRoot: string
      diff: SyncDiffPlan
    }[]
  }

  const prepared: PreparedPlan[] = []
  let plannedFiles = 0
  let plannedBytes = 0

  for (const target of selectedTargets) {
    if (signal.aborted) break
    const hostName = resolveHostDisplayName(target.hostId, hostStore)
    const boundSources = resolveEffectiveSourceDirs(space, target)
    const flat = isTargetFlatMode(target, boundSources)
    const errors: string[] = []
    const items: PreparedPlan["items"] = []

    emit("对比目标目录", hostName, target.path, null, true)

    let destEndpoint: HostEndpoint | null = null
    let destEntries: Set<string> | null = null
    try {
      destEndpoint = resolveHostEndpoint(target.hostId, hostStore)
      destEntries = await fetchDirectoryEntryNames(
        destEndpoint,
        target.path,
        signal
      )
    } catch (error) {
      errors.push(`目标目录无法访问：${describeError(error)}`)
    }

    if (destEndpoint && destEntries) {
      for (const src of boundSources) {
        const srcErr = sourceErrors.get(src.id)
        const srcManifest = sourceManifests.get(src.id)
        if (srcErr || !srcManifest) {
          errors.push(srcErr ?? `源目录「${src.name}」扫描失败`)
          continue
        }
        try {
          const destSubRoot = flat
            ? target.path
            : joinDestPath(target.path, src.name)
          const targetFiles: SyncManifestFile[] = flat
            ? (await fetchSingleRootManifest(destEndpoint, target.path, signal))
                .files
            : destEntries.has(src.name)
              ? (
                  await fetchSingleRootManifest(
                    destEndpoint,
                    destSubRoot,
                    signal
                  )
                ).files
              : []

          const diff = planSourceToTargetDiff({
            source: srcManifest,
            targetFiles,
            deleteExtra: target.deleteExtra,
          })
          items.push({ src, destSubRoot, diff })
          plannedFiles += diff.toAdd.length + diff.toUpdate.length
          plannedBytes += diff.bytesPlanned
          totalCounts.bytesPlanned += diff.bytesPlanned
        } catch (error) {
          errors.push(`对比源目录「${src.name}」失败：${describeError(error)}`)
        }
      }
    }

    prepared.push({
      target,
      hostName,
      destEndpoint,
      flat,
      errors,
      items,
    })
  }

  totalFilesPlanned = plannedFiles
  bytesTotalPlanned = plannedBytes

  // 第二遍执行单向推送与可选回收。
  for (const plan of prepared) {
    const tCounts = emptySyncCounts()
    const tErrors = [...plan.errors]
    let hadUnknownError = false

    if (signal.aborted) {
      targetResults.push({
        targetId: plan.target.id,
        hostId: plan.target.hostId,
        hostName: plan.hostName,
        targetPath: plan.target.path,
        status: "cancelled",
        counts: tCounts,
        message: "已停止",
        errors: tErrors,
      })
      continue
    }

    if (plan.destEndpoint) {
      for (const item of plan.items) {
        tCounts.skipped += item.diff.skippedCount
        tCounts.bytesPlanned += item.diff.bytesPlanned

        if (signal.aborted) break

        // 仅在需要写入新文件或创建目录时准备目录树
        const dirsToCreate = plan.flat
          ? item.diff.dirsToEnsure
          : item.diff.toAdd.length +
                item.diff.toUpdate.length +
                item.diff.dirsToEnsure.length >
              0
            ? [
                item.src.name,
                ...item.diff.dirsToEnsure.map((d) =>
                  path.posix.join(item.src.name, d)
                ),
              ]
            : []

        if (dirsToCreate.length > 0) {
          emit(
            "创建目标目录",
            plan.hostName,
            plan.target.path,
            item.src.name,
            true
          )
          try {
            await ensureDestDirs(
              plan.destEndpoint,
              plan.target.path,
              dirsToCreate,
              signal
            )
          } catch (error) {
            tErrors.push(
              `创建目录「${item.src.name}」失败：${describeError(error)}`
            )
            tCounts.failed += 1
            continue
          }
        }

        const queue: { action: "add" | "update"; file: SyncManifestFile }[] = [
          ...item.diff.toAdd.map((file) => ({ action: "add" as const, file })),
          ...item.diff.toUpdate.map((file) => ({
            action: "update" as const,
            file,
          })),
        ]

        for (const entry of queue) {
          if (signal.aborted) break
          const destRel = plan.flat
            ? entry.file.relativePath
            : path.posix.join(item.src.name, entry.file.relativePath)

          emit(
            entry.action === "add" ? "新增备份" : "更新备份",
            plan.hostName,
            plan.target.path,
            destRel,
            false
          )

          try {
            await transferFileOverwrite({
              sourceEndpoint,
              destEndpoint: plan.destEndpoint,
              sourceFilePath: entry.file.sourcePath,
              destRootPath: plan.target.path,
              destRelativePath: destRel,
              size: entry.file.size,
              mtime: entry.file.modified,
              signal,
              onChunk: (bytes) => {
                bytesDoneGlobal += bytes
                tCounts.bytesTransferred += bytes
                totalCounts.bytesTransferred += bytes
                const measured = speedMeter.record(bytesDoneGlobal)
                if (measured !== null) lastSpeed = measured
                emit(
                  entry.action === "add" ? "新增备份" : "更新备份",
                  plan.hostName,
                  plan.target.path,
                  destRel,
                  false
                )
              },
            })
            if (entry.action === "add") {
              tCounts.added += 1
              totalCounts.added += 1
            } else {
              tCounts.updated += 1
              totalCounts.updated += 1
            }
          } catch (error) {
            if (signal.aborted) break
            const errMsg = describeError(error)
            if (/timeout|abort|ECONNRESET|socket hang up/i.test(errMsg)) {
              hadUnknownError = true
            }
            tCounts.failed += 1
            totalCounts.failed += 1
            tErrors.push(`${destRel}：${errMsg}`)
          } finally {
            doneFilesGlobal += 1
          }
        }

        totalCounts.skipped += item.diff.skippedCount

        // 仅在源目录扫描成功、且开启 deleteExtra、且未停止时，才将多余文件移入回收区。
        if (
          !signal.aborted &&
          plan.target.deleteExtra &&
          item.diff.toArchive.length > 0
        ) {
          emit(
            "回收多余文件",
            plan.hostName,
            plan.target.path,
            item.src.name,
            true
          )
          try {
            const archiveRes = await archiveRemoteExtras(
              plan.destEndpoint,
              item.destSubRoot,
              item.diff.toArchive.map((f) => f.relativePath),
              stamp,
              signal
            )
            tCounts.archived += archiveRes.archived
            totalCounts.archived += archiveRes.archived
            if (archiveRes.failed.length > 0) {
              tCounts.failed += archiveRes.failed.length
              totalCounts.failed += archiveRes.failed.length
              for (const fail of archiveRes.failed.slice(0, 10)) {
                tErrors.push(`回收 ${fail.path} 失败：${fail.message}`)
              }
            }
          } catch (error) {
            tCounts.failed += item.diff.toArchive.length
            totalCounts.failed += item.diff.toArchive.length
            tErrors.push(`回收多余文件失败：${describeError(error)}`)
          }
        }
      }
    }

    tCounts.failed = Math.max(tCounts.failed, plan.errors.length)
    if (plan.errors.length > 0) {
      totalCounts.failed += plan.errors.length
    }

    const tStatus: FileSyncTargetResult["status"] = signal.aborted
      ? "cancelled"
      : hadUnknownError
        ? "unknown"
        : tErrors.length === 0
          ? "done"
          : tCounts.added +
                tCounts.updated +
                tCounts.skipped +
                tCounts.archived >
              0
            ? "partial"
            : "failed"

    const tMessage =
      tStatus === "cancelled"
        ? "已停止"
        : tErrors.length === 0
          ? `新增 ${tCounts.added}，更新 ${tCounts.updated}，跳过 ${tCounts.skipped}${tCounts.archived > 0 ? `，回收 ${tCounts.archived}` : ""}`
          : `完成部分操作（失败 ${tErrors.length} 项）`

    targetResults.push({
      targetId: plan.target.id,
      hostId: plan.target.hostId,
      hostName: plan.hostName,
      targetPath: plan.target.path,
      status: tStatus,
      counts: tCounts,
      message: tMessage,
      errors: tErrors.slice(0, 50),
    })
  }

  emit("同步结束", null, null, null, true)

  const statuses = targetResults.map((r) => r.status)
  let overall: "done" | "partial" | "failed" | "cancelled" | "unknown" = "done"
  if (signal.aborted || statuses.some((s) => s === "cancelled")) {
    overall = "cancelled"
  } else if (statuses.some((s) => s === "unknown")) {
    overall = "unknown"
  } else if (statuses.length > 0 && statuses.every((s) => s === "failed")) {
    overall = "failed"
  } else if (statuses.some((s) => s === "failed" || s === "partial")) {
    overall = "partial"
  }

  const message =
    overall === "cancelled"
      ? "同步已停止"
      : overall === "unknown"
        ? "部分传输中断或超时，请预览差异核实结果"
        : `新增 ${totalCounts.added}，更新 ${totalCounts.updated}，跳过 ${totalCounts.skipped}${totalCounts.archived > 0 ? `，回收 ${totalCounts.archived}` : ""}${totalCounts.failed > 0 ? `，失败 ${totalCounts.failed}` : ""}`

  const firstError = targetResults.flatMap((r) => r.errors)[0] ?? null

  return {
    status: overall,
    counts: totalCounts,
    targetResults,
    message,
    error: overall === "failed" ? firstError : null,
  }
}
