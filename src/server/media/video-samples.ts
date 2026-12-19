import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import {
  type MediaSampleGroup,
  type MediaSamplesDeleteResponse,
  type MediaSamplesListResponse,
  type MediaSamplesMapResponse,
  type MediaSamplesRelinkResponse,
  type MediaVideoSamplesErrorItem,
  type MediaVideoSamplesResult,
  TASK_KINDS,
  type TaskProgress,
} from "@shared/api-contract"
import { MediaVideoSamplesBodySchema } from "@shared/api-contract/schemas/media"
import { listMediaItemsFromIndex } from "./scanner"
import { getMediaStore, type MediaSampleRecord, type MediaStore } from "./store"

export const MEDIA_VIDEO_SAMPLES_KIND = TASK_KINDS.mediaVideoSamples

export const MediaVideoSamplesPayloadSchema = MediaVideoSamplesBodySchema

const FINGERPRINT_CHUNK_BYTES = 1024 * 1024
const FINGERPRINT_HEX_LENGTH = 24
export const SAMPLE_META_FILE_NAME = "meta.json"
const SAFE_FINGERPRINT_RE = /^[0-9a-f]{24}$/
const SAFE_SAMPLE_FILE_RE = /^[A-Za-z0-9._-]+\.(png|jpe?g|webp)$/i

export const VIDEO_SAMPLE_EXTS = new Set([
  ".mp4",
  ".avi",
  ".wmv",
  ".mkv",
  ".mov",
  ".flv",
  ".rmvb",
  ".rm",
  ".mpg",
  ".mpeg",
  ".m4v",
  ".ts",
  ".m2ts",
  ".mts",
  ".webm",
  ".asf",
  ".vob",
  ".3gp",
  ".ogm",
  ".ogv",
  ".divx",
  ".xvid",
  ".f4v",
  ".dat",
])

export type VideoSampleMeta = {
  duration: number
  width: number
  height: number
  sarNum: number
  sarDen: number
}

export type VideoSampleMetaFile = {
  fingerprint: string
  videoPath: string
  size: number
  mtimeMs: number
  files: string[]
  totalBytes: number
  updatedAt: number
}

export type VideoSamplesExecFn = (
  bin: string,
  args: string[],
  timeoutMs: number
) => Promise<{ ok: boolean; stdout: string; stderr: string }>

export const resolveVideoSamplesDir = (): string =>
  path.resolve(
    process.env.HOSTDECK_VIDEO_SAMPLES_DIR ??
      path.join(DATA_DIR, "media-samples")
  )

export const isSafeSampleFingerprint = (value: string): boolean =>
  SAFE_FINGERPRINT_RE.test(value)

export const isSafeSampleFileName = (value: string): boolean =>
  value.length > 0 &&
  !value.includes("/") &&
  !value.includes("\\") &&
  !value.includes("..") &&
  SAFE_SAMPLE_FILE_RE.test(value)

/**
 * 计算视频内容抽样指纹：SHA-256("${size}:" + 头/中/尾各 1MB) 前 24 位 hex。
 * 小于等于 3MB 的文件直接哈希全文件。
 */
export const computeVideoFingerprint = (
  filePath: string,
  knownSize?: number
): string => {
  const size = knownSize ?? statSync(filePath).size
  const hash = createHash("sha256")
  hash.update(`${size}:`)
  const fd = openSync(filePath, "r")
  try {
    if (size <= FINGERPRINT_CHUNK_BYTES * 3) {
      if (size > 0) {
        const buf = Buffer.allocUnsafe(size)
        let offset = 0
        while (offset < size) {
          const read = readSync(fd, buf, offset, size - offset, offset)
          if (read === 0) break
          offset += read
        }
        hash.update(buf.subarray(0, offset))
      }
    } else {
      const buf = Buffer.allocUnsafe(FINGERPRINT_CHUNK_BYTES)
      const offsets = [
        0,
        Math.floor(size / 2) - Math.floor(FINGERPRINT_CHUNK_BYTES / 2),
        size - FINGERPRINT_CHUNK_BYTES,
      ]
      for (const baseOffset of offsets) {
        let readTotal = 0
        while (readTotal < FINGERPRINT_CHUNK_BYTES) {
          const read = readSync(
            fd,
            buf,
            readTotal,
            FINGERPRINT_CHUNK_BYTES - readTotal,
            baseOffset + readTotal
          )
          if (read === 0) break
          readTotal += read
        }
        hash.update(buf.subarray(0, readTotal))
      }
    }
  } finally {
    closeSync(fd)
  }
  return hash.digest("hex").slice(0, FINGERPRINT_HEX_LENGTH)
}

export const formatSampleFileName = (index: number, count: number): string => {
  const width = Math.max(2, String(count).length)
  return `${String(index).padStart(width, "0")}.jpg`
}

const findExistingSamplePath = (
  sampleDir: string,
  index: number,
  count: number
): string | null => {
  const width = Math.max(2, String(count).length)
  const stem = String(index).padStart(width, "0")
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const candidate = path.join(sampleDir, `${stem}${ext}`)
    try {
      if (existsSync(candidate) && statSync(candidate).size > 0) {
        return candidate
      }
    } catch {
      // 忽略异常条目
    }
  }
  return null
}

export const writeSampleMetaFile = (
  sampleDir: string,
  meta: VideoSampleMetaFile
): void => {
  const metaPath = path.join(sampleDir, SAMPLE_META_FILE_NAME)
  const tmpPath = `${metaPath}.${process.pid}.tmp`
  writeFileSync(tmpPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8")
  renameSync(tmpPath, metaPath)
}

const defaultRunExec: VideoSamplesExecFn = (bin, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      bin,
      args,
      { encoding: "utf8", maxBuffer: 10 * 1024 * 1024, timeout: timeoutMs },
      (err, stdout, stderr) => {
        resolve({ ok: !err, stdout: stdout ?? "", stderr: stderr ?? "" })
      }
    )
  })

/** 校验目标目录为已配置媒体库根目录或其子目录，并返回规范真实路径。 */
export const resolveMediaVideoSamplesDir = (
  store: MediaStore,
  rawDirPath: string
): string => {
  const trimmed = rawDirPath.trim()
  if (!trimmed || !path.isAbsolute(trimmed)) {
    throw new PublicOperationError(400, "目录路径必须为绝对路径")
  }
  if (!existsSync(trimmed)) {
    throw new PublicOperationError(404, `目录不存在：${trimmed}`)
  }
  const lst = lstatSync(trimmed)
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    throw new PublicOperationError(400, "只能对真实存在的普通目录生成视频样图")
  }
  const realTarget = realpathSync(trimmed)
  const folders = store.listFolders()
  const inside = folders.some((folder) => {
    try {
      const realRoot = realpathSync(folder.path)
      return (
        realTarget === realRoot ||
        realTarget.startsWith(`${realRoot}${path.sep}`)
      )
    } catch {
      return false
    }
  })
  if (!inside) {
    throw new PublicOperationError(403, "目录不在已配置的媒体库范围内")
  }
  return realTarget
}

const isVideoSampleFile = (fullPath: string, name: string): boolean => {
  if (name.startsWith(".") || name.endsWith(".part.mp4")) return false
  if (!VIDEO_SAMPLE_EXTS.has(path.extname(name).toLowerCase())) return false
  try {
    return statSync(fullPath).isFile()
  } catch {
    return false
  }
}

const walkVideoSampleDir = (dir: string, items: string[]): void => {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name, "zh-CN", { numeric: true })
  )
  const subdirs: string[] = []
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      subdirs.push(full)
      continue
    }
    if (
      (ent.isFile() || ent.isSymbolicLink()) &&
      isVideoSampleFile(full, ent.name)
    ) {
      items.push(full)
    }
  }
  for (const sub of subdirs) {
    walkVideoSampleDir(sub, items)
  }
}

export const collectVideoSampleInputs = (rootDir: string): string[] => {
  const items: string[] = []
  walkVideoSampleDir(rootDir, items)
  return items
}

export const buildVideoSampleFilter = (
  meta: VideoSampleMeta,
  maxWidth: number | null
): string | null => {
  const filters: string[] = []
  const hasNonSquareSar = meta.sarNum !== meta.sarDen
  const dispW =
    hasNonSquareSar && meta.width > 0
      ? Math.round((meta.width * meta.sarNum) / meta.sarDen)
      : meta.width

  if (hasNonSquareSar) {
    filters.push("scale=trunc(iw*sar/2)*2:ih,setsar=1")
  }
  if (maxWidth && dispW > maxWidth) {
    filters.push(`scale=${maxWidth}:-2`)
  }
  return filters.length > 0 ? filters.join(",") : null
}

export const computeSampleTimestamps = (
  duration: number,
  count: number
): number[] => {
  const result: number[] = []
  for (let i = 1; i <= count; i += 1) {
    const t = (duration * i) / (count + 1)
    result.push(Math.min(Math.max(0, t), Math.max(0, duration - 0.05)))
  }
  return result
}

const probeVideoMeta = async (
  ffprobe: string,
  filePath: string,
  runExec: VideoSamplesExecFn
): Promise<[VideoSampleMeta | null, string | null]> => {
  const res = await runExec(
    ffprobe,
    [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-select_streams",
      "v:0",
      "-of",
      "json",
      filePath,
    ],
    30_000
  )
  if (!res.ok) {
    return [null, res.stderr.trim() || "ffprobe 读取失败"]
  }
  let data: {
    format?: { duration?: string }
    streams?: {
      width?: number
      height?: number
      duration?: string
      sample_aspect_ratio?: string
    }[]
  }
  try {
    data = JSON.parse(res.stdout) as typeof data
  } catch {
    return [null, "ffprobe 输出 JSON 解析失败"]
  }
  const stream = data.streams?.[0]
  if (!stream) return [null, "未找到视频流"]
  const durRaw = Number(data.format?.duration ?? stream.duration ?? 0)
  if (!Number.isFinite(durRaw) || durRaw <= 0) {
    return [null, "无法获取有效视频时长"]
  }
  let sarNum = 1
  let sarDen = 1
  if (stream.sample_aspect_ratio?.includes(":")) {
    const [a, b] = stream.sample_aspect_ratio.split(":").map(Number)
    if (
      a !== undefined &&
      b !== undefined &&
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      a > 0 &&
      b > 0
    ) {
      sarNum = a
      sarDen = b
    }
  }
  return [
    {
      duration: durRaw,
      width: stream.width ?? 0,
      height: stream.height ?? 0,
      sarNum,
      sarDen,
    },
    null,
  ]
}

const captureSampleFrame = async (
  ffmpeg: string,
  src: string,
  timestamp: number,
  outJpg: string,
  vfilter: string | null,
  runExec: VideoSamplesExecFn
): Promise<{ ok: boolean; err?: string }> => {
  const tmpJpg = `${outJpg}.part.jpg`
  const vfArgs = vfilter ? ["-vf", vfilter] : []

  const tryCapture = async (
    ss: number,
    fastSeek: boolean
  ): Promise<{ ok: boolean; err?: string }> => {
    rmSync(tmpJpg, { force: true })
    const args = fastSeek
      ? [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-ss",
          ss.toFixed(3),
          "-i",
          src,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          ...vfArgs,
          "-q:v",
          "3",
          tmpJpg,
        ]
      : [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-ss",
          Math.max(0, ss - 1.5).toFixed(3),
          "-noaccurate_seek",
          "-i",
          src,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          ...vfArgs,
          "-q:v",
          "3",
          tmpJpg,
        ]
    const res = await runExec(ffmpeg, args, 60_000)
    if (res.ok && existsSync(tmpJpg) && statSync(tmpJpg).size > 0) {
      renameSync(tmpJpg, outJpg)
      return { ok: true }
    }
    rmSync(tmpJpg, { force: true })
    return { ok: false, err: res.stderr.trim() || "未输出有效帧" }
  }

  const first = await tryCapture(timestamp, true)
  if (first.ok) return first
  return tryCapture(timestamp, false)
}

const mapConcurrent = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, idx: number) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (true) {
        const cur = next
        next += 1
        if (cur >= items.length) break
        const item = items[cur]
        if (item === undefined) break
        results[cur] = await fn(item, cur)
      }
    }
  )
  await Promise.all(workers)
  return results
}

const scanSampleDirFiles = (
  sampleDir: string
): {
  files: string[]
  totalBytes: number
} => {
  if (!existsSync(sampleDir)) return { files: [], totalBytes: 0 }
  const files: string[] = []
  let totalBytes = 0
  for (const ent of readdirSync(sampleDir, { withFileTypes: true })) {
    if (!ent.isFile() || !isSafeSampleFileName(ent.name)) continue
    try {
      const st = statSync(path.join(sampleDir, ent.name))
      if (st.size > 0) {
        files.push(ent.name)
        totalBytes += st.size
      }
    } catch {
      // 忽略异常条目
    }
  }
  files.sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
  return { files, totalBytes }
}

const measureDirFiles = (dir: string): { fileCount: number; bytes: number } => {
  if (!existsSync(dir)) return { fileCount: 0, bytes: 0 }
  let fileCount = 0
  let bytes = 0
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isFile()) continue
    try {
      bytes += statSync(path.join(dir, ent.name)).size
      fileCount += 1
    } catch {
      // 忽略
    }
  }
  return { fileCount, bytes }
}

export type MediaVideoSamplesOutcome = {
  result: MediaVideoSamplesResult
  message: string
  partial: boolean
}

export const runMediaVideoSamplesTask = async (options: {
  dirPath?: string | null
  count?: number
  maxWidth?: number | null
  jobs?: number
  overwrite?: boolean
  report: (progress: TaskProgress) => void
  store?: MediaStore
  samplesDir?: string
  ffmpegBin?: string
  ffprobeBin?: string
  runExec?: VideoSamplesExecFn
}): Promise<MediaVideoSamplesOutcome> => {
  const ffmpeg = options.ffmpegBin ?? findCliBin("ffmpeg")
  const ffprobe = options.ffprobeBin ?? findCliBin("ffprobe")
  if (!ffmpeg || !ffprobe) {
    throw new PublicOperationError(
      500,
      "未找到 ffmpeg 或 ffprobe，无法生成视频样图"
    )
  }

  const store = options.store ?? getMediaStore()
  const samplesRoot = options.samplesDir ?? resolveVideoSamplesDir()
  const runExec = options.runExec ?? defaultRunExec
  const dirPath = options.dirPath?.trim() || ""
  const displayTarget = dirPath || "全部目录"
  const count = options.count ?? 12
  const maxWidth = options.maxWidth ?? null
  const jobs = options.jobs ?? 4
  const overwrite = options.overwrite ?? false

  options.report({
    done: 0,
    total: null,
    bytesDone: null,
    bytesTotal: null,
    stage: "扫描视频文件",
    currentTarget: displayTarget,
  })

  let videoPaths: string[]
  if (dirPath) {
    if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
      throw new PublicOperationError(404, `目录不存在：${dirPath}`)
    }
    videoPaths = collectVideoSampleInputs(dirPath)
  } else {
    const folders = store.listFolders()
    const seen = new Set<string>()
    videoPaths = []
    for (const folder of folders) {
      if (!existsSync(folder.path) || !statSync(folder.path).isDirectory()) {
        continue
      }
      for (const found of collectVideoSampleInputs(folder.path)) {
        if (!seen.has(found)) {
          seen.add(found)
          videoPaths.push(found)
        }
      }
    }
  }
  if (videoPaths.length === 0) {
    const message = dirPath
      ? "该目录下未找到可处理的视频文件"
      : "已配置媒体库下未找到可处理的视频文件"
    return {
      result: {
        dirPath: displayTarget,
        totalVideos: 0,
        okVideos: 0,
        failVideos: 0,
        createdImages: 0,
        skippedImages: 0,
        failedImages: 0,
        errors: [],
        message,
      },
      message,
      partial: false,
    }
  }

  mkdirSync(samplesRoot, { recursive: true })

  let okVideos = 0
  let failVideos = 0
  let createdImages = 0
  let skippedImages = 0
  let failedImages = 0
  const errors: MediaVideoSamplesErrorItem[] = []

  for (let idx = 0; idx < videoPaths.length; idx += 1) {
    const src = videoPaths[idx]
    if (!src) continue
    const label =
      (dirPath ? path.relative(dirPath, src) : src) || path.basename(src)

    options.report({
      done: idx,
      total: videoPaths.length,
      bytesDone: null,
      bytesTotal: null,
      stage: "生成视频样图",
      currentTarget: label,
    })

    let stat: ReturnType<typeof statSync>
    let fingerprint: string
    try {
      stat = statSync(src)
      fingerprint = computeVideoFingerprint(src, stat.size)
    } catch (error) {
      failVideos += 1
      errors.push({
        videoPath: label,
        message: error instanceof Error ? error.message : "读取视频文件失败",
      })
      continue
    }

    const sampleDir = path.join(samplesRoot, fingerprint)
    const [meta, probeErr] = await probeVideoMeta(ffprobe, src, runExec)
    if (!meta) {
      failVideos += 1
      errors.push({
        videoPath: label,
        message: probeErr ?? "ffprobe 读取失败",
      })
      continue
    }

    mkdirSync(sampleDir, { recursive: true })
    const timestamps = computeSampleTimestamps(meta.duration, count)
    const targets = timestamps.map((ts, i) => ({
      index: i + 1,
      ts,
      fileName: formatSampleFileName(i + 1, count),
      outPath: path.join(sampleDir, formatSampleFileName(i + 1, count)),
    }))

    const pending = overwrite
      ? targets
      : targets.filter(
          (t) => findExistingSamplePath(sampleDir, t.index, count) === null
        )
    const already = targets.length - pending.length

    let okCount = 0
    let failList: { index: number }[] = []

    if (pending.length > 0) {
      const vfilter = buildVideoSampleFilter(meta, maxWidth)
      const results = await mapConcurrent(pending, jobs, async (t) => {
        const res = await captureSampleFrame(
          ffmpeg,
          src,
          t.ts,
          t.outPath,
          vfilter,
          runExec
        )
        return { ...t, ...res }
      })
      okCount = results.filter((r) => r.ok).length
      failList = results.filter((r) => !r.ok)
    }

    const scanned = scanSampleDirFiles(sampleDir)
    if (scanned.files.length > 0) {
      const now = Date.now()
      const record: MediaSampleRecord = {
        fingerprint,
        videoPath: src,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
        count: scanned.files.length,
        totalBytes: scanned.totalBytes,
        files: scanned.files,
        updatedAt: now,
      }
      writeSampleMetaFile(sampleDir, {
        fingerprint: record.fingerprint,
        videoPath: record.videoPath,
        size: record.size,
        mtimeMs: record.mtimeMs,
        files: record.files,
        totalBytes: record.totalBytes,
        updatedAt: record.updatedAt,
      })
      store.upsertMediaSample(record)
    }

    createdImages += okCount
    skippedImages += already
    failedImages += failList.length

    if (failList.length === 0) {
      okVideos += 1
    } else {
      failVideos += 1
      const failedIndices = failList.map((f) => `#${f.index}`).join(",")
      errors.push({
        videoPath: label,
        message: `部分帧截取失败（${failedIndices}）`,
      })
    }
  }

  options.report({
    done: videoPaths.length,
    total: videoPaths.length,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: displayTarget,
  })

  const parts = [
    `处理 ${videoPaths.length} 个视频（成功 ${okVideos}${failVideos > 0 ? `，异常 ${failVideos}` : ""}）`,
    `新生成 ${createdImages} 张样图`,
  ]
  if (skippedImages > 0) parts.push(`跳过已有 ${skippedImages} 张`)
  if (failedImages > 0) parts.push(`失败 ${failedImages} 张`)
  const message = parts.join("，")

  return {
    result: {
      dirPath: displayTarget,
      totalVideos: videoPaths.length,
      okVideos,
      failVideos,
      createdImages,
      skippedImages,
      failedImages,
      errors,
      message,
    },
    message,
    partial: failVideos > 0,
  }
}

const isVideoPathPresent = (filePath: string): boolean => {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

const toSampleGroup = (record: MediaSampleRecord): MediaSampleGroup => ({
  fingerprint: record.fingerprint,
  videoPath: record.videoPath,
  videoName: path.basename(record.videoPath),
  size: record.size,
  mtimeMs: record.mtimeMs,
  count: record.count,
  totalBytes: record.totalBytes,
  files: record.files,
  updatedAt: record.updatedAt,
  orphan: !isVideoPathPresent(record.videoPath),
})

export const listMediaSamplesSummary = (
  store: MediaStore,
  samplesDir: string = resolveVideoSamplesDir()
): MediaSamplesListResponse => {
  const items = store.listMediaSamples().map(toSampleGroup)
  let orphanCount = 0
  let fileCount = 0
  let totalBytes = 0
  for (const item of items) {
    if (item.orphan) orphanCount += 1
    fileCount += item.count
    totalBytes += item.totalBytes
  }
  return {
    dir: samplesDir,
    groupCount: items.length,
    orphanCount,
    fileCount,
    totalBytes,
    items,
  }
}

export const getMediaSamplesMap = (
  store: MediaStore
): MediaSamplesMapResponse => ({
  items: store.listMediaSamples().map((record) => ({
    videoPath: record.videoPath,
    fingerprint: record.fingerprint,
    files: record.files,
  })),
})

/**
 * 重新关联移动/重命名后的视频样图：
 * 先按精确 size 粗筛出候选视频，只对撞上 size 的视频计算头/中/尾 1MB 指纹。
 */
export const relinkMediaSamples = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    samplesDir?: string
  }
): Promise<MediaSamplesRelinkResponse> => {
  const samplesDir = options?.samplesDir ?? resolveVideoSamplesDir()
  const records = store.listMediaSamples()
  const orphans = records.filter((r) => !isVideoPathPresent(r.videoPath))
  if (orphans.length === 0) {
    return {
      checkedOrphans: 0,
      candidateVideos: 0,
      relinkedCount: 0,
      remainingOrphans: 0,
      message: "没有需要重新关联的失联样图",
    }
  }

  const orphanByFp = new Map(orphans.map((r) => [r.fingerprint, r]))
  const wantedSizes = new Set(orphans.map((r) => r.size))
  const { items } = await listMediaItemsFromIndex(store, {
    fsIndex: options?.fsIndex,
  })
  const candidates = items.filter(
    (item) => item.kind === "videos" && wantedSizes.has(item.size)
  )

  let relinkedCount = 0
  const now = Date.now()

  for (const video of candidates) {
    if (orphanByFp.size === 0) break
    let fp: string
    try {
      fp = computeVideoFingerprint(video.path, video.size)
    } catch {
      continue
    }
    const matched = orphanByFp.get(fp)
    if (!matched) continue
    orphanByFp.delete(fp)
    store.updateMediaSampleLocation(fp, video.path, video.mtimeMs, now)
    const sampleDir = path.join(samplesDir, fp)
    if (existsSync(sampleDir)) {
      writeSampleMetaFile(sampleDir, {
        fingerprint: matched.fingerprint,
        videoPath: video.path,
        size: matched.size,
        mtimeMs: Math.floor(video.mtimeMs),
        files: matched.files,
        totalBytes: matched.totalBytes,
        updatedAt: now,
      })
    }
    relinkedCount += 1
  }

  const remainingOrphans = orphanByFp.size
  return {
    checkedOrphans: orphans.length,
    candidateVideos: candidates.length,
    relinkedCount,
    remainingOrphans,
    message:
      relinkedCount > 0
        ? `已重新关联 ${relinkedCount} 个视频样图${remainingOrphans > 0 ? `，仍有 ${remainingOrphans} 个未找到原视频` : ""}`
        : `未找到匹配的视频（已检查 ${orphans.length} 个失联样图、${candidates.length} 个同大小候选视频）`,
  }
}

export const deleteMediaSampleGroup = (
  store: MediaStore,
  fingerprint: string,
  samplesDir: string = resolveVideoSamplesDir()
): MediaSamplesDeleteResponse => {
  if (!isSafeSampleFingerprint(fingerprint)) {
    throw new PublicOperationError(400, "非法视频指纹")
  }
  const existing = store.getMediaSample(fingerprint)
  const dir = path.join(samplesDir, fingerprint)
  const dirExists = existsSync(dir)
  if (!existing && !dirExists) {
    throw new PublicOperationError(404, "样图组不存在")
  }
  const measured = measureDirFiles(dir)
  rmSync(dir, { recursive: true, force: true })
  store.deleteMediaSample(fingerprint)
  return {
    deletedGroups: 1,
    deletedFiles: measured.fileCount,
    freedBytes: measured.bytes,
    message: "已删除该视频的全部样图",
  }
}

export const cleanupOrphanMediaSamples = (
  store: MediaStore,
  samplesDir: string = resolveVideoSamplesDir()
): MediaSamplesDeleteResponse => {
  const orphans = store
    .listMediaSamples()
    .filter((r) => !isVideoPathPresent(r.videoPath))
  let deletedFiles = 0
  let freedBytes = 0
  for (const orphan of orphans) {
    const dir = path.join(samplesDir, orphan.fingerprint)
    const measured = measureDirFiles(dir)
    deletedFiles += measured.fileCount
    freedBytes += measured.bytes
    rmSync(dir, { recursive: true, force: true })
    store.deleteMediaSample(orphan.fingerprint)
  }
  return {
    deletedGroups: orphans.length,
    deletedFiles,
    freedBytes,
    message:
      orphans.length > 0
        ? `已清理 ${orphans.length} 个孤儿样图组（共 ${deletedFiles} 张）`
        : "没有可清理的孤儿样图",
  }
}

export const clearAllMediaSamples = (
  store: MediaStore,
  samplesDir: string = resolveVideoSamplesDir()
): MediaSamplesDeleteResponse => {
  const records = store.listMediaSamples()
  let deletedGroups = 0
  let deletedFiles = 0
  let freedBytes = 0
  if (existsSync(samplesDir)) {
    for (const ent of readdirSync(samplesDir, { withFileTypes: true })) {
      const full = path.join(samplesDir, ent.name)
      if (ent.isDirectory()) {
        const measured = measureDirFiles(full)
        deletedFiles += measured.fileCount
        freedBytes += measured.bytes
        deletedGroups += 1
      }
      rmSync(full, { recursive: true, force: true })
    }
  }
  store.deleteAllMediaSamples()
  return {
    deletedGroups: Math.max(deletedGroups, records.length),
    deletedFiles,
    freedBytes,
    message:
      deletedFiles > 0 ? `已清空 ${deletedFiles} 张视频样图` : "样图目录已为空",
  }
}

export const resolveSampleFilePath = (
  fingerprint: string,
  fileName: string,
  samplesDir: string = resolveVideoSamplesDir()
): string | null => {
  if (
    !isSafeSampleFingerprint(fingerprint) ||
    !isSafeSampleFileName(fileName)
  ) {
    return null
  }
  const fullPath = path.join(samplesDir, fingerprint, fileName)
  if (!existsSync(fullPath)) return null
  const lst = lstatSync(fullPath)
  if (lst.isSymbolicLink() || !lst.isFile()) return null
  return fullPath
}

export const sampleFileMimeType = (fileName: string): string => {
  const ext = path.extname(fileName).toLowerCase()
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg"
  if (ext === ".webp") return "image/webp"
  return "image/png"
}

export const reconstructSampleMeta = (
  sampleDir: string
): VideoSampleMetaFile | null => {
  const metaPath = path.join(sampleDir, SAMPLE_META_FILE_NAME)
  if (!existsSync(metaPath)) return null
  try {
    return JSON.parse(readFileSync(metaPath, "utf8")) as VideoSampleMetaFile
  } catch {
    return null
  }
}
