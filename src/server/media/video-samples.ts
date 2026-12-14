import { execFile } from "node:child_process"
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import {
  type MediaVideoSamplesErrorItem,
  type MediaVideoSamplesResult,
  TASK_KINDS,
  type TaskProgress,
} from "@shared/api-contract"
import { MediaVideoSamplesBodySchema } from "@shared/api-contract/schemas/media"
import type { MediaStore } from "./store"

export const MEDIA_VIDEO_SAMPLES_KIND = TASK_KINDS.mediaVideoSamples

export const MediaVideoSamplesPayloadSchema = MediaVideoSamplesBodySchema

const VIDEO_SAMPLE_EXTS = new Set([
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

export type VideoSampleInputItem = {
  src: string
  needsOwnDir: boolean
}

export type VideoSampleMeta = {
  duration: number
  width: number
  height: number
  sarNum: number
  sarDen: number
}

export type VideoSamplesExecFn = (
  bin: string,
  args: string[],
  timeoutMs: number
) => Promise<{ ok: boolean; stdout: string; stderr: string }>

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

export const resolveUniqueSampleDir = (
  parentDir: string,
  stem: string
): string => {
  const base = path.join(parentDir, stem)
  if (!existsSync(base)) return base
  for (let n = 2; ; n += 1) {
    const candidate = path.join(parentDir, `${stem} (${n})`)
    if (!existsSync(candidate)) return candidate
  }
}

const walkVideoSampleDir = (
  dir: string,
  items: VideoSampleInputItem[]
): void => {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name, "zh-CN", { numeric: true })
  )
  const subdirs: string[] = []
  const videosInDir: { name: string; full: string }[] = []

  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) {
      if (ent.name.endsWith(".samples")) continue
      subdirs.push(full)
      continue
    }
    if (
      (ent.isFile() || ent.isSymbolicLink()) &&
      isVideoSampleFile(full, ent.name)
    ) {
      videosInDir.push({ name: ent.name, full })
    }
  }

  const needsOwnDir = videosInDir.length > 1
  videosInDir.sort(
    (a, b) =>
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name, "zh-CN", { numeric: true })
  )
  for (const video of videosInDir) {
    items.push({ src: video.full, needsOwnDir })
  }
  for (const sub of subdirs) {
    walkVideoSampleDir(sub, items)
  }
}

export const collectVideoSampleInputs = (
  rootDir: string
): VideoSampleInputItem[] => {
  const items: VideoSampleInputItem[] = []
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
  outPng: string,
  vfilter: string | null,
  runExec: VideoSamplesExecFn
): Promise<{ ok: boolean; err?: string }> => {
  const tmpPng = `${outPng}.part.png`
  const vfArgs = vfilter ? ["-vf", vfilter] : []

  const tryCapture = async (
    ss: number,
    fastSeek: boolean
  ): Promise<{ ok: boolean; err?: string }> => {
    rmSync(tmpPng, { force: true })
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
          "-f",
          "image2",
          "-vcodec",
          "png",
          tmpPng,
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
          "-f",
          "image2",
          "-vcodec",
          "png",
          tmpPng,
        ]
    const res = await runExec(ffmpeg, args, 60_000)
    if (res.ok && existsSync(tmpPng) && statSync(tmpPng).size > 0) {
      renameSync(tmpPng, outPng)
      return { ok: true }
    }
    rmSync(tmpPng, { force: true })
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

export type MediaVideoSamplesOutcome = {
  result: MediaVideoSamplesResult
  message: string
  partial: boolean
}

export const runMediaVideoSamplesTask = async (options: {
  dirPath: string
  count?: number
  maxWidth?: number | null
  jobs?: number
  overwrite?: boolean
  report: (progress: TaskProgress) => void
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

  const runExec = options.runExec ?? defaultRunExec
  const dirPath = options.dirPath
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
    currentTarget: dirPath,
  })

  if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
    throw new PublicOperationError(404, `目录不存在：${dirPath}`)
  }

  const items = collectVideoSampleInputs(dirPath)
  if (items.length === 0) {
    const message = "该目录下未找到可处理的视频文件"
    return {
      result: {
        dirPath,
        totalVideos: 0,
        okVideos: 0,
        failVideos: 0,
        movedVideos: 0,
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

  let okVideos = 0
  let failVideos = 0
  let movedVideos = 0
  let createdImages = 0
  let skippedImages = 0
  let failedImages = 0
  const errors: MediaVideoSamplesErrorItem[] = []

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx]
    if (!item) continue
    const { src, needsOwnDir } = item
    const label = path.relative(dirPath, src) || path.basename(src)

    options.report({
      done: idx,
      total: items.length,
      bytesDone: null,
      bytesTotal: null,
      stage: "生成视频样图",
      currentTarget: label,
    })

    const [meta, probeErr] = await probeVideoMeta(ffprobe, src, runExec)
    if (!meta) {
      failVideos += 1
      errors.push({
        videoPath: label,
        message: probeErr ?? "ffprobe 读取失败",
      })
      continue
    }

    const timestamps = computeSampleTimestamps(meta.duration, count)
    const dir = path.dirname(src)
    const baseName = path.basename(src)
    const stem = path.basename(src, path.extname(src))
    const targetDir = needsOwnDir ? resolveUniqueSampleDir(dir, stem) : dir
    const targetVideoPath = needsOwnDir ? path.join(targetDir, baseName) : src

    const targets = timestamps.map((ts, i) => ({
      index: i + 1,
      ts,
      outPath: path.join(targetDir, `Sample-${i + 1}.png`),
    }))

    const pending =
      overwrite || needsOwnDir
        ? targets
        : targets.filter(
            (t) => !(existsSync(t.outPath) && statSync(t.outPath).size > 0)
          )
    const already = targets.length - pending.length

    if (!needsOwnDir && pending.length === 0) {
      skippedImages += already
      okVideos += 1
      continue
    }

    if (needsOwnDir) {
      mkdirSync(targetDir, { recursive: true })
      renameSync(src, targetVideoPath)
      movedVideos += 1
    }

    const vfilter = buildVideoSampleFilter(meta, maxWidth)
    const results = await mapConcurrent(pending, jobs, async (t) => {
      const res = await captureSampleFrame(
        ffmpeg,
        targetVideoPath,
        t.ts,
        t.outPath,
        vfilter,
        runExec
      )
      return { ...t, ...res }
    })

    const okCount = results.filter((r) => r.ok).length
    const failList = results.filter((r) => !r.ok)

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
    done: items.length,
    total: items.length,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: dirPath,
  })

  const parts = [
    `处理 ${items.length} 个视频（成功 ${okVideos}${failVideos > 0 ? `，异常 ${failVideos}` : ""}）`,
    `新生成 ${createdImages} 张样图`,
  ]
  if (skippedImages > 0) parts.push(`跳过已有 ${skippedImages} 张`)
  if (movedVideos > 0) parts.push(`归档 ${movedVideos} 个视频到独立目录`)
  if (failedImages > 0) parts.push(`失败 ${failedImages} 张`)
  const message = parts.join("，")

  return {
    result: {
      dirPath,
      totalVideos: items.length,
      okVideos,
      failVideos,
      movedVideos,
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
