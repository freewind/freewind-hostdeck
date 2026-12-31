import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import {
  createReadStream,
  existsSync,
  lstatSync,
  realpathSync,
  rmSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import type { FileSyncStore } from "@server/file-sync/store"
import {
  type FreewindFsIndexClient,
  getFsIndexClient,
} from "@server/fs-index/client"
import type {
  MediaDedupGroup,
  MediaDedupItem,
  MediaDedupMatchKind,
  MediaDedupRoot,
  MediaDedupScanBody,
  MediaDedupStage,
  MediaDedupStatusResponse,
  MediaDedupSummary,
} from "@shared/api-contract"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { detectMediaKind, MEDIA_EXTENSIONS } from "@shared/media"
import type SharpModule from "sharp"
import { buildMediaItemPaths, mediaItemIdFor } from "./scanner"
import type { MediaDedupCacheRecord, MediaStore } from "./store"
import { computeVideoFingerprint } from "./video-samples"

const execFileAsync = promisify(execFile)

const SKIP_DIR_NAMES = [".git", "node_modules", ".Trash", "$RECYCLE.BIN"]
const MAX_SCAN_DEPTH = 16
const COPY_SUFFIX_RE =
  /(\(\d+\)|[-_\s](copy|dup|duplicate|副本|备份|压缩)|_compressed)$/i

const STAGE_LABELS: Record<MediaDedupStage, string> = {
  idle: "待开始",
  listing: "读取文件索引",
  exact_sample: "精确查重（头/中/尾抽样）",
  exact_full: "精确查重（全量 SHA-256 终审）",
  visual_photo: "视觉查重（计算照片指纹）",
  visual_video: "视觉查重（抽取视频帧指纹）",
  grouping: "相似度聚类与保留建议",
  done: "查重完成",
  cancelled: "已停止",
  failed: "查重失败",
}

type SharpFn = typeof SharpModule

let sharpLoaderPromise: Promise<SharpFn | null> | null = null

const loadSharp = (): Promise<SharpFn | null> => {
  if (!sharpLoaderPromise) {
    sharpLoaderPromise = import("sharp")
      .then((mod) => {
        const fn = mod.default
        fn.concurrency(1)
        return fn
      })
      .catch(() => null)
  }
  return sharpLoaderPromise
}

/** 收集本机可查重的全部根目录：媒体库目录 + 本机重要资料同步源/目标目录。 */
export const listMediaDedupRoots = (
  mediaStore: MediaStore,
  fileSyncStore?: FileSyncStore
): MediaDedupRoot[] => {
  const roots: MediaDedupRoot[] = []
  const seen = new Set<string>()

  const pushRoot = (item: MediaDedupRoot) => {
    const normalized = path.resolve(item.path)
    if (seen.has(normalized)) return
    seen.add(normalized)
    let exists = false
    try {
      const st = lstatSync(normalized)
      exists = st.isDirectory() && !st.isSymbolicLink()
    } catch {
      exists = false
    }
    roots.push({ ...item, path: normalized, exists })
  }

  for (const folder of mediaStore.listFolders()) {
    pushRoot({
      id: `media:${folder.id}`,
      path: folder.path,
      label: folder.label || path.basename(folder.path) || folder.path,
      source: "media",
      spaceName: null,
      exists: true,
    })
  }

  if (fileSyncStore) {
    for (const space of fileSyncStore.listSpaces()) {
      if (space.sourceHostId === LOCAL_HOST_ID) {
        for (const dir of space.sourceDirs) {
          pushRoot({
            id: `sync-src:${space.id}:${dir.id}`,
            path: dir.path,
            label: dir.name || path.basename(dir.path) || dir.path,
            source: "file_sync_source",
            spaceName: space.name,
            exists: true,
          })
        }
      }
      for (const target of space.targets) {
        if (target.hostId === LOCAL_HOST_ID) {
          pushRoot({
            id: `sync-dst:${space.id}:${target.id}`,
            path: target.path,
            label: path.basename(target.path) || target.path,
            source: "file_sync_target",
            spaceName: space.name,
            exists: true,
          })
        }
      }
    }
  }

  return roots
}

/** 获取本机重要资料同步目录的绝对路径列表，供媒体预览/删除鉴权复用。 */
export const listLocalFileSyncPaths = (
  fileSyncStore?: FileSyncStore
): string[] => {
  if (!fileSyncStore) return []
  const paths = new Set<string>()
  for (const space of fileSyncStore.listSpaces()) {
    if (space.sourceHostId === LOCAL_HOST_ID) {
      for (const dir of space.sourceDirs) {
        paths.add(path.resolve(dir.path))
      }
    }
    for (const target of space.targets) {
      if (target.hostId === LOCAL_HOST_ID) {
        paths.add(path.resolve(target.path))
      }
    }
  }
  return [...paths]
}

/** 从 9×8 灰度像素缓冲区计算 64-bit dHash（16 位小写 hex）。 */
export const computeDHashFromGray9x8 = (
  pixels: Uint8Array | Buffer
): string => {
  if (pixels.length < 72) {
    throw new Error(`dHash 输入像素不足：期望 72，实际 ${pixels.length}`)
  }
  let hi = 0
  let lo = 0
  for (let row = 0; row < 8; row += 1) {
    const rowOffset = row * 9
    for (let col = 0; col < 8; col += 1) {
      const bitIndex = row * 8 + col
      const isGreater =
        (pixels[rowOffset + col] ?? 0) > (pixels[rowOffset + col + 1] ?? 0)
      if (isGreater) {
        if (bitIndex < 32) {
          hi = (hi | (1 << (31 - bitIndex))) >>> 0
        } else {
          lo = (lo | (1 << (63 - bitIndex))) >>> 0
        }
      }
    }
  }
  return `${hi.toString(16).padStart(8, "0")}${lo.toString(16).padStart(8, "0")}`
}

const popcount32 = (x: number): number => {
  let v = x >>> 0
  v -= (v >>> 1) & 0x55555555
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  return ((((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24) & 0x3f
}

/** 计算两个 64-bit hex 指纹之间的汉明距离（0～64）。 */
export const hammingDistanceHex64 = (a: string, b: string): number => {
  if (a.length !== 16 || b.length !== 16) return 64
  const aHi = Number.parseInt(a.slice(0, 8), 16) >>> 0
  const aLo = Number.parseInt(a.slice(8, 16), 16) >>> 0
  const bHi = Number.parseInt(b.slice(0, 8), 16) >>> 0
  const bLo = Number.parseInt(b.slice(8, 16), 16) >>> 0
  return popcount32(aHi ^ bHi) + popcount32(aLo ^ bLo)
}

/** 解析 64-bit hex 指纹为 [hi, lo] 无符号 32 位整数对，用于高速批量比对。 */
const parseHashPair = (hex: string): [number, number] | null => {
  if (hex.length !== 16) return null
  const hi = Number.parseInt(hex.slice(0, 8), 16) >>> 0
  const lo = Number.parseInt(hex.slice(8, 16), 16) >>> 0
  if (Number.isNaN(hi) || Number.isNaN(lo)) return null
  return [hi, lo]
}

export type VideoFrameMatchResult = {
  matched: boolean
  medianDistance: number
  matchedFrames: number
}

/** 比对两段视频的相对位置抽帧 dHash 序列。 */
export const compareVideoFrameHashes = (
  hashesA: readonly string[],
  hashesB: readonly string[],
  maxDistance: number
): VideoFrameMatchResult => {
  const len = Math.min(hashesA.length, hashesB.length)
  if (len < 2) {
    return { matched: false, medianDistance: 64, matchedFrames: 0 }
  }
  const distances: number[] = []
  let matchedFrames = 0
  for (let i = 0; i < len; i += 1) {
    const d = hammingDistanceHex64(hashesA[i] ?? "", hashesB[i] ?? "")
    distances.push(d)
    if (d <= maxDistance) matchedFrames += 1
  }
  distances.sort((x, y) => x - y)
  const mid = Math.floor(distances.length / 2)
  const medianDistance =
    distances.length % 2 === 1
      ? (distances[mid] ?? 64)
      : Math.round(((distances[mid - 1] ?? 64) + (distances[mid] ?? 64)) / 2)
  const requiredMatches = Math.min(3, len)
  return {
    matched: medianDistance <= maxDistance && matchedFrames >= requiredMatches,
    medianDistance,
    matchedFrames,
  }
}

/** 从 JPEG/TIFF EXIF 缓冲区提取 DateTimeOriginal（或 DateTime），失败返回 null。 */
export const parseExifDateTimeMs = (
  exif: Buffer | undefined
): number | null => {
  if (!exif || exif.length < 14) return null
  let tiff = exif
  if (
    exif[0] === 0x45 &&
    exif[1] === 0x78 &&
    exif[2] === 0x69 &&
    exif[3] === 0x66 &&
    exif[4] === 0x00 &&
    exif[5] === 0x00
  ) {
    tiff = exif.subarray(6)
  }
  if (tiff.length < 8) return null
  const littleEndian =
    tiff[0] === 0x49 && tiff[1] === 0x49
      ? true
      : tiff[0] === 0x4d && tiff[1] === 0x4d
        ? false
        : null
  if (littleEndian === null) return null

  const readU16 = (pos: number): number =>
    littleEndian ? tiff.readUInt16LE(pos) : tiff.readUInt16BE(pos)
  const readU32 = (pos: number): number =>
    littleEndian ? tiff.readUInt32LE(pos) : tiff.readUInt32BE(pos)

  if (readU16(2) !== 42) return null
  const ifd0Offset = readU32(4)

  const readAsciiTag = (offset: number, targetTag: number): string | null => {
    if (offset === 0 || offset + 2 > tiff.length) return null
    const count = readU16(offset)
    for (let i = 0; i < count; i += 1) {
      const entry = offset + 2 + i * 12
      if (entry + 12 > tiff.length) return null
      const tag = readU16(entry)
      const type = readU16(entry + 2)
      const valueCount = readU32(entry + 4)
      if (
        tag === targetTag &&
        type === 2 &&
        valueCount >= 19 &&
        valueCount <= 32
      ) {
        const strOffset = valueCount <= 4 ? entry + 8 : readU32(entry + 8)
        if (strOffset + valueCount > tiff.length) return null
        return tiff
          .subarray(strOffset, strOffset + valueCount)
          .toString("ascii")
          .replace(/\0+$/, "")
      }
    }
    return null
  }

  const findSubIfdOffset = (offset: number, targetTag: number): number => {
    if (offset === 0 || offset + 2 > tiff.length) return 0
    const count = readU16(offset)
    for (let i = 0; i < count; i += 1) {
      const entry = offset + 2 + i * 12
      if (entry + 12 > tiff.length) return 0
      if (readU16(entry) === targetTag) {
        return readU32(entry + 8)
      }
    }
    return 0
  }

  const exifIfdOffset = findSubIfdOffset(ifd0Offset, 0x8769)
  const raw =
    readAsciiTag(exifIfdOffset, 0x9003) ?? // DateTimeOriginal
    readAsciiTag(exifIfdOffset, 0x9004) ?? // DateTimeDigitized
    readAsciiTag(ifd0Offset, 0x0132) // DateTime
  if (!raw) return null
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(
    raw.trim()
  )
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const min = Number(match[5])
  const sec = Number(match[6])
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const ts = new Date(year, month - 1, day, hour, min, sec).getTime()
  return Number.isFinite(ts) ? ts : null
}

type KeepCandidate = {
  path: string
  name: string
  size: number
  mtimeMs: number
  width: number | null
  height: number | null
  hasExif: boolean | null
  inPrimaryRoot: boolean
  bitrate: number | null
}

export const pickRecommendedKeep = (
  items: readonly KeepCandidate[],
  matchKind: MediaDedupMatchKind
): { keepIndex: number; reasonsByIndex: string[][] } => {
  const maxPixels = Math.max(
    0,
    ...items.map((item) => (item.width ?? 0) * (item.height ?? 0))
  )
  const maxSize = Math.max(0, ...items.map((item) => item.size))
  const maxBitrate = Math.max(0, ...items.map((item) => item.bitrate ?? 0))

  const scored = items.map((item, idx) => {
    const reasons: string[] = []
    let score = 0
    if (item.inPrimaryRoot) {
      score += 1000
      reasons.push("位于主目录")
    }
    const pixels = (item.width ?? 0) * (item.height ?? 0)
    if (matchKind !== "exact" && maxPixels > 0 && pixels === maxPixels) {
      const hasDiff = items.some(
        (other) => (other.width ?? 0) * (other.height ?? 0) < maxPixels
      )
      if (hasDiff) {
        score += 300
        reasons.push("分辨率更高")
      }
    }
    if (matchKind !== "exact" && maxSize > 0 && item.size === maxSize) {
      const hasDiff = items.some((other) => other.size < maxSize)
      if (hasDiff) {
        score += 120
        reasons.push("体积更大")
      }
    }
    if (
      matchKind !== "exact" &&
      maxBitrate > 0 &&
      (item.bitrate ?? 0) === maxBitrate &&
      items.some((other) => (other.bitrate ?? 0) < maxBitrate)
    ) {
      score += 80
      reasons.push("码率更高")
    }
    if (item.hasExif === true) {
      score += 60
      if (items.some((other) => other.hasExif !== true)) {
        reasons.push("保留了 EXIF")
      }
    }
    const baseName = path.basename(item.name, path.extname(item.name))
    const looksCopy = COPY_SUFFIX_RE.test(baseName)
    if (!looksCopy) {
      score += 25
    }
    if (item.name.length < 60 && !looksCopy) {
      score += 5
    }
    // 同分时优先保留修改时间更早的原文件
    return { idx, score, mtimeMs: item.mtimeMs, path: item.path, reasons }
  })

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs - b.mtimeMs
    return a.path.localeCompare(b.path)
  })

  const best = scored[0]
  if (best && best.reasons.length === 0) {
    best.reasons.push(
      matchKind === "exact" ? "时间更早/命名更规整" : "综合更优"
    )
  }
  const reasonsByIndex: string[][] = items.map(() => [])
  for (const row of scored) {
    reasonsByIndex[row.idx] = row.reasons
  }
  return { keepIndex: best?.idx ?? 0, reasonsByIndex }
}

const isPathUnderAnyRoot = (
  filePath: string,
  roots: readonly string[]
): boolean =>
  roots.some((root) => {
    const normalized = root.endsWith(path.sep) ? root.slice(0, -1) : root
    return (
      filePath === normalized || filePath.startsWith(`${normalized}${path.sep}`)
    )
  })

const computeFullSha256 = (
  filePath: string,
  signal: AbortSignal
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"))
      return
    }
    const hash = createHash("sha256")
    const stream = createReadStream(filePath)
    const onAbort = () => {
      stream.destroy()
      reject(new Error("aborted"))
    }
    signal.addEventListener("abort", onAbort, { once: true })
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("error", (err) => {
      signal.removeEventListener("abort", onAbort)
      reject(err)
    })
    stream.on("end", () => {
      signal.removeEventListener("abort", onAbort)
      resolve(hash.digest("hex"))
    })
  })

const execFileBuffer = async (
  bin: string,
  args: string[],
  timeoutMs: number,
  signal: AbortSignal
): Promise<Buffer | null> => {
  try {
    const result = await execFileAsync(bin, args, {
      encoding: "buffer",
      maxBuffer: 1024 * 1024,
      timeout: timeoutMs,
      signal,
    })
    return result.stdout as Buffer
  } catch (error) {
    if (signal.aborted) throw error
    return null
  }
}

type PhotoVisualResult = {
  visualHash: string | null
  width: number | null
  height: number | null
  takenAtMs: number | null
  hasExif: boolean | null
}

const computePhotoVisualInfo = async (
  filePath: string,
  signal: AbortSignal
): Promise<PhotoVisualResult> => {
  const sharpFn = await loadSharp()
  const extractWithSharp = async (
    targetPath: string
  ): Promise<PhotoVisualResult | null> => {
    if (!sharpFn) return null
    const img = sharpFn(targetPath, {
      failOn: "none",
      limitInputPixels: false,
    })
    const meta = await img.metadata()
    const orientation = meta.orientation ?? 1
    const swapped = orientation >= 5 && orientation <= 8
    const width =
      typeof meta.width === "number" && typeof meta.height === "number"
        ? swapped
          ? meta.height
          : meta.width
        : (meta.width ?? null)
    const height =
      typeof meta.width === "number" && typeof meta.height === "number"
        ? swapped
          ? meta.width
          : meta.height
        : (meta.height ?? null)
    const hasExif = Boolean(meta.exif && meta.exif.length > 8)
    const takenAtMs = parseExifDateTimeMs(meta.exif)
    const raw = await sharpFn(targetPath, {
      failOn: "none",
      limitInputPixels: false,
    })
      .rotate()
      .greyscale()
      .resize(9, 8, { fit: "fill", kernel: "linear" })
      .raw()
      .toBuffer()
    if (raw.length < 72) return null
    // 若是多通道（如带 alpha），取第一通道或每隔 channels 采样
    const channels = Math.max(1, Math.floor(raw.length / 72))
    let gray: Uint8Array
    if (channels === 1) {
      gray = raw
    } else {
      gray = new Uint8Array(72)
      for (let i = 0; i < 72; i += 1) {
        gray[i] = raw[i * channels] ?? 0
      }
    }
    return {
      visualHash: computeDHashFromGray9x8(gray),
      width,
      height,
      takenAtMs,
      hasExif,
    }
  }

  try {
    const res = await extractWithSharp(filePath)
    if (res?.visualHash) return res
  } catch (error) {
    if (signal.aborted) throw error
  }

  // macOS HEIC/特殊格式回落 sips → 临时 JPEG → sharp
  if (process.platform === "darwin" && sharpFn) {
    const tmpPath = path.join(
      os.tmpdir(),
      `hostdeck-dedup-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`
    )
    try {
      await execFileAsync(
        "/usr/bin/sips",
        ["-s", "format", "jpeg", "-Z", "512", filePath, "--out", tmpPath],
        { timeout: 10_000, signal }
      )
      if (existsSync(tmpPath)) {
        const res = await extractWithSharp(tmpPath)
        if (res?.visualHash) return res
      }
    } catch (error) {
      if (signal.aborted) throw error
    } finally {
      rmSync(tmpPath, { force: true })
    }
  }

  // 最终回落 ffmpeg 直出 9x8 灰度帧
  const ffmpegBin = findCliBin("ffmpeg")
  if (ffmpegBin) {
    const buf = await execFileBuffer(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        "1",
        "-i",
        filePath,
        "-vf",
        "scale=9:8:flags=bilinear,format=gray",
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      10_000,
      signal
    )
    if (buf && buf.length >= 72) {
      return {
        visualHash: computeDHashFromGray9x8(buf),
        width: null,
        height: null,
        takenAtMs: null,
        hasExif: null,
      }
    }
  }

  return {
    visualHash: null,
    width: null,
    height: null,
    takenAtMs: null,
    hasExif: null,
  }
}

type VideoProbeForDedup = {
  width: number | null
  height: number | null
  durationSec: number | null
  bitrate: number | null
  fps: number | null
  videoCodec: string | null
  takenAtMs: number | null
}

const parseFpsRatio = (raw: unknown): number | null => {
  if (typeof raw !== "string" || !raw.trim()) return null
  if (raw.includes("/")) {
    const [nStr, dStr] = raw.split("/")
    const n = Number(nStr)
    const d = Number(dStr)
    if (Number.isFinite(n) && Number.isFinite(d) && d > 0 && n > 0) {
      return Math.round((n / d) * 100) / 100
    }
    return null
  }
  const v = Number(raw)
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null
}

const probeVideoForDedup = async (
  filePath: string,
  signal: AbortSignal
): Promise<VideoProbeForDedup> => {
  const ffprobeBin = findCliBin("ffprobe")
  if (!ffprobeBin) {
    return {
      width: null,
      height: null,
      durationSec: null,
      bitrate: null,
      fps: null,
      videoCodec: null,
      takenAtMs: null,
    }
  }
  try {
    const { stdout } = await execFileAsync(
      ffprobeBin,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration,bit_rate:format_tags=creation_time:stream=width,height,codec_type,codec_name,avg_frame_rate,r_frame_rate:stream_tags=rotate:stream_side_data=rotation",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 8_000, signal }
    )
    const parsed = JSON.parse(stdout) as {
      format?: {
        duration?: string
        bit_rate?: string
        tags?: { creation_time?: string }
      }
      streams?: {
        width?: number
        height?: number
        codec_type?: string
        codec_name?: string
        avg_frame_rate?: string
        r_frame_rate?: string
        tags?: { rotate?: string }
        side_data_list?: { rotation?: number }[]
      }[]
    }
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video")
    let width =
      typeof videoStream?.width === "number" && videoStream.width > 0
        ? videoStream.width
        : null
    let height =
      typeof videoStream?.height === "number" && videoStream.height > 0
        ? videoStream.height
        : null
    const rotateTag = Number(videoStream?.tags?.rotate ?? 0)
    const sideRotation = videoStream?.side_data_list?.find(
      (d) => typeof d.rotation === "number"
    )?.rotation
    const rotation = Math.abs(
      Number.isFinite(sideRotation) ? (sideRotation ?? 0) : rotateTag
    )
    if (width && height && (rotation === 90 || rotation === 270)) {
      const tmp = width
      width = height
      height = tmp
    }
    const durationRaw = Number(parsed.format?.duration)
    const durationSec =
      Number.isFinite(durationRaw) && durationRaw > 0
        ? Math.round(durationRaw)
        : null
    const bitrateRaw = Number(parsed.format?.bit_rate)
    const bitrate =
      Number.isFinite(bitrateRaw) && bitrateRaw > 0
        ? Math.round(bitrateRaw)
        : null
    const fps =
      parseFpsRatio(videoStream?.avg_frame_rate) ??
      parseFpsRatio(videoStream?.r_frame_rate)
    const creationRaw = parsed.format?.tags?.creation_time
    const takenParsed = creationRaw ? Date.parse(creationRaw) : Number.NaN
    return {
      width,
      height,
      durationSec,
      bitrate,
      fps,
      videoCodec:
        typeof videoStream?.codec_name === "string"
          ? videoStream.codec_name
          : null,
      takenAtMs: Number.isFinite(takenParsed) ? takenParsed : null,
    }
  } catch (error) {
    if (signal.aborted) throw error
    return {
      width: null,
      height: null,
      durationSec: null,
      bitrate: null,
      fps: null,
      videoCodec: null,
      takenAtMs: null,
    }
  }
}

const computeVideoVisualHashes = async (
  filePath: string,
  durationSec: number,
  signal: AbortSignal
): Promise<string[] | null> => {
  const ffmpegBin = findCliBin("ffmpeg")
  if (!ffmpegBin || durationSec <= 0) return null
  const ratios = durationSec < 6 ? [0.2, 0.5, 0.8] : [0.1, 0.3, 0.5, 0.7, 0.9]
  const hashes: string[] = []
  for (const ratio of ratios) {
    if (signal.aborted) throw new Error("aborted")
    const seekSec = Math.max(0.1, durationSec * ratio).toFixed(2)
    const buf = await execFileBuffer(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        "1",
        "-ss",
        seekSec,
        "-i",
        filePath,
        "-map",
        "0:v:0",
        "-frames:v",
        "1",
        "-an",
        "-sn",
        "-dn",
        "-vf",
        "scale=9:8:flags=bilinear,format=gray",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      10_000,
      signal
    )
    if (buf && buf.length >= 72) {
      hashes.push(computeDHashFromGray9x8(buf))
    }
  }
  return hashes.length >= 2 ? hashes : null
}

class UnionFind {
  private readonly parent: number[]
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i)
  }
  find(x: number): number {
    let root = x
    while (this.parent[root] !== root) {
      root = this.parent[root] ?? root
    }
    let cur = x
    while (this.parent[cur] !== root) {
      const next = this.parent[cur] ?? root
      this.parent[cur] = root
      cur = next
    }
    return root
  }
  union(a: number, b: number): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent[rb] = ra
  }
}

export type WorkingMediaFile = {
  path: string
  dirPath: string
  name: string
  ext: string
  kind: "photos" | "videos"
  size: number
  mtimeMs: number
  sampleHash: string | null
  fullHash: string | null
  visualHash: string | null
  videoHashes: string[] | null
  width: number | null
  height: number | null
  durationSec: number | null
  bitrate: number | null
  fps: number | null
  videoCodec: string | null
  takenAtMs: number | null
  hasExif: boolean | null
}

const getAspectRatio = (item: {
  width: number | null
  height: number | null
}): number | null => {
  if (!item.width || !item.height || item.width <= 0 || item.height <= 0) {
    return null
  }
  return item.width / item.height
}

const isAspectCompatible = (
  a: number | null,
  b: number | null,
  tolerance = 0.08
): boolean => {
  if (a === null || b === null) return true
  const ratio = a / b
  return ratio >= 1 - tolerance && ratio <= 1 + tolerance
}

/** 找出视觉相似的照片对（支持 Multi-Index Hashing / 宽高比分桶加速）。 */
export const findVisualPhotoPairs = (
  items: readonly WorkingMediaFile[],
  maxDistance: number
): { i: number; j: number; distance: number }[] => {
  const valid: {
    idx: number
    hi: number
    lo: number
    aspect: number | null
  }[] = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (!item?.visualHash) continue
    const pair = parseHashPair(item.visualHash)
    if (!pair) continue
    valid.push({
      idx: i,
      hi: pair[0],
      lo: pair[1],
      aspect: getAspectRatio(item),
    })
  }
  const pairs: { i: number; j: number; distance: number }[] = []
  if (valid.length < 2) return pairs

  // 小中规模直接 32-bit SWAR popcount（V8 下 300 万次约 15ms），零漏判。
  if (valid.length <= 3000) {
    for (let a = 0; a < valid.length; a += 1) {
      const va = valid[a]
      if (!va) continue
      for (let b = a + 1; b < valid.length; b += 1) {
        const vb = valid[b]
        if (!vb) continue
        if (!isAspectCompatible(va.aspect, vb.aspect)) continue
        const d = popcount32(va.hi ^ vb.hi) + popcount32(va.lo ^ vb.lo)
        if (d <= maxDistance) {
          pairs.push({ i: va.idx, j: vb.idx, distance: d })
        }
      }
    }
    return pairs
  }

  // 大规模且阈值 <= 7 时用 8x8-bit Multi-Index Hashing（鸽巢原理保证零漏判）。
  if (maxDistance <= 7) {
    const buckets = Array.from({ length: 8 }, () => new Map<number, number[]>())
    const seenPairs = new Set<string>()
    for (let pos = 0; pos < valid.length; pos += 1) {
      const va = valid[pos]
      if (!va) continue
      for (let chunk = 0; chunk < 8; chunk += 1) {
        const byteVal =
          chunk < 4
            ? (va.hi >>> ((3 - chunk) * 8)) & 0xff
            : (va.lo >>> ((7 - chunk) * 8)) & 0xff
        const map = buckets[chunk]
        if (!map) continue
        const candidates = map.get(byteVal)
        if (candidates) {
          for (const otherPos of candidates) {
            const vb = valid[otherPos]
            if (!vb) continue
            const key = `${otherPos}:${pos}`
            if (seenPairs.has(key)) continue
            if (!isAspectCompatible(va.aspect, vb.aspect)) continue
            const d = popcount32(va.hi ^ vb.hi) + popcount32(va.lo ^ vb.lo)
            if (d <= maxDistance) {
              seenPairs.add(key)
              pairs.push({ i: vb.idx, j: va.idx, distance: d })
            }
          }
          candidates.push(pos)
        } else {
          map.set(byteVal, [pos])
        }
      }
    }
    return pairs
  }

  // 大规模且阈值 > 7：按宽高比 0.1 分桶，仅比较相邻桶，大幅减少候选数。
  const aspectBuckets = new Map<number, number[]>()
  const noAspect: number[] = []
  for (let pos = 0; pos < valid.length; pos += 1) {
    const va = valid[pos]
    if (!va) continue
    if (va.aspect === null) {
      noAspect.push(pos)
    } else {
      const bucket = Math.round(va.aspect * 10)
      const list = aspectBuckets.get(bucket)
      if (list) list.push(pos)
      else aspectBuckets.set(bucket, [pos])
    }
  }
  const checkAgainst = (pos: number, list: readonly number[]) => {
    const va = valid[pos]
    if (!va) return
    for (const otherPos of list) {
      if (otherPos <= pos) continue
      const vb = valid[otherPos]
      if (!vb) continue
      if (!isAspectCompatible(va.aspect, vb.aspect)) continue
      const d = popcount32(va.hi ^ vb.hi) + popcount32(va.lo ^ vb.lo)
      if (d <= maxDistance) {
        pairs.push({ i: va.idx, j: vb.idx, distance: d })
      }
    }
  }
  for (let pos = 0; pos < valid.length; pos += 1) {
    const va = valid[pos]
    if (!va) continue
    if (va.aspect === null) {
      for (let otherPos = pos + 1; otherPos < valid.length; otherPos += 1) {
        const vb = valid[otherPos]
        if (!vb) continue
        const d = popcount32(va.hi ^ vb.hi) + popcount32(va.lo ^ vb.lo)
        if (d <= maxDistance) {
          pairs.push({ i: va.idx, j: vb.idx, distance: d })
        }
      }
    } else {
      const b = Math.round(va.aspect * 10)
      for (const delta of [-1, 0, 1]) {
        const list = aspectBuckets.get(b + delta)
        if (list) checkAgainst(pos, list)
      }
      checkAgainst(pos, noAspect)
    }
  }
  return pairs
}

const createEmptySummary = (): MediaDedupSummary => ({
  scannedFiles: 0,
  photoCount: 0,
  videoCount: 0,
  exactGroupCount: 0,
  visualGroupCount: 0,
  duplicateFilesCount: 0,
  reclaimableBytes: 0,
  cacheHits: 0,
  hashComputed: 0,
  failedFiles: 0,
})

const getCapabilities = async () => ({
  sharp: (await loadSharp()) !== null,
  ffmpeg: findCliBin("ffmpeg") !== null,
  ffprobe: findCliBin("ffprobe") !== null,
})

let activeController: AbortController | null = null
let currentStatus: MediaDedupStatusResponse = {
  running: false,
  stage: "idle",
  stageLabel: STAGE_LABELS.idle,
  progressDone: 0,
  progressTotal: 0,
  currentFile: null,
  startedAt: null,
  finishedAt: null,
  error: null,
  roots: [],
  primaryRoots: [],
  summary: createEmptySummary(),
  groups: [],
  capabilities: { sharp: false, ffmpeg: false, ffprobe: false },
}

const setStage = (
  stage: MediaDedupStage,
  progressDone = 0,
  progressTotal = 0,
  currentFile: string | null = null
) => {
  currentStatus = {
    ...currentStatus,
    stage,
    stageLabel: STAGE_LABELS[stage],
    progressDone,
    progressTotal,
    currentFile,
  }
}

export const getMediaDedupStatus = async (
  store: MediaStore
): Promise<MediaDedupStatusResponse> => {
  const capabilities = await getCapabilities()
  const trashPaths = store.listTrashPaths()
  // 动态同步回收状态并过滤掉已被永久删除的文件，避免删完仍显示陈旧条目。
  const groups: MediaDedupGroup[] = []
  let exactGroupCount = 0
  let visualGroupCount = 0
  let duplicateFilesCount = 0
  let reclaimableBytes = 0

  for (const group of currentStatus.groups) {
    const aliveItems = group.items
      .filter((item) => existsSync(item.path))
      .map((item) => ({
        ...item,
        trashed: trashPaths.has(item.path),
      }))
    if (aliveItems.length < 2) continue
    const keepItem =
      aliveItems.find((item) => item.recommendedKeep) ?? aliveItems[0]
    const groupReclaim = aliveItems.reduce(
      (sum, item) => (item.id === keepItem?.id ? sum : sum + item.size),
      0
    )
    groups.push({
      ...group,
      reclaimableBytes: groupReclaim,
      items: aliveItems.map((item) => ({
        ...item,
        recommendedKeep: item.id === keepItem?.id,
      })),
    })
    if (group.matchKind === "exact") exactGroupCount += 1
    else visualGroupCount += 1
    duplicateFilesCount += aliveItems.length - 1
    reclaimableBytes += groupReclaim
  }

  return {
    ...currentStatus,
    capabilities,
    groups: currentStatus.running ? currentStatus.groups : groups,
    summary: currentStatus.running
      ? currentStatus.summary
      : {
          ...currentStatus.summary,
          exactGroupCount,
          visualGroupCount,
          duplicateFilesCount,
          reclaimableBytes,
        },
  }
}

export const stopMediaDedupScan = async (
  store: MediaStore
): Promise<MediaDedupStatusResponse> => {
  if (activeController) {
    activeController.abort()
    activeController = null
    currentStatus = {
      ...currentStatus,
      running: false,
      stage: "cancelled",
      stageLabel: STAGE_LABELS.cancelled,
      currentFile: null,
      finishedAt: Date.now(),
    }
  }
  return getMediaDedupStatus(store)
}

const toDedupItem = (
  file: WorkingMediaFile,
  primaryRoots: readonly string[],
  trashPaths: ReadonlySet<string>,
  recommendedKeep: boolean,
  keepReasons: string[],
  hammingDistance: number | null
): MediaDedupItem => {
  const id = mediaItemIdFor(file.kind, file.path)
  const { streamPath, thumbPath } = buildMediaItemPaths(id)
  return {
    id,
    kind: file.kind,
    path: file.path,
    dirPath: file.dirPath,
    name: file.name,
    ext: file.ext,
    size: file.size,
    mtimeMs: file.mtimeMs,
    width: file.width,
    height: file.height,
    durationSec: file.durationSec,
    bitrate: file.bitrate,
    fps: file.fps,
    videoCodec: file.videoCodec,
    takenAtMs: file.takenAtMs,
    hasExif: file.hasExif,
    inPrimaryRoot: isPathUnderAnyRoot(file.path, primaryRoots),
    trashed: trashPaths.has(file.path),
    recommendedKeep,
    keepReasons,
    thumbPath,
    streamPath,
    hammingDistance,
  }
}

const buildGroup = (
  groupId: string,
  kind: "photos" | "videos",
  matchKind: MediaDedupMatchKind,
  label: string,
  files: readonly WorkingMediaFile[],
  distances: readonly (number | null)[],
  primaryRoots: readonly string[],
  trashPaths: ReadonlySet<string>
): MediaDedupGroup => {
  const { keepIndex, reasonsByIndex } = pickRecommendedKeep(
    files.map((file) => ({
      path: file.path,
      name: file.name,
      size: file.size,
      mtimeMs: file.mtimeMs,
      width: file.width,
      height: file.height,
      hasExif: file.hasExif,
      inPrimaryRoot: isPathUnderAnyRoot(file.path, primaryRoots),
      bitrate: file.bitrate,
    })),
    matchKind
  )
  const items = files.map((file, idx) =>
    toDedupItem(
      file,
      primaryRoots,
      trashPaths,
      idx === keepIndex,
      reasonsByIndex[idx] ?? [],
      distances[idx] ?? null
    )
  )
  // 推荐保留的排在最前面
  items.sort((a, b) => Number(b.recommendedKeep) - Number(a.recommendedKeep))
  const reclaimableBytes = items.reduce(
    (sum, item) => (item.recommendedKeep ? sum : sum + item.size),
    0
  )
  const numericDistances = distances.filter((d): d is number => d !== null)
  return {
    id: groupId,
    kind,
    matchKind,
    label,
    reclaimableBytes,
    maxDistance:
      numericDistances.length > 0 ? Math.max(...numericDistances) : null,
    items,
  }
}

const yieldLoop = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve)
  })

/** 启动后台异步查重任务（同时支持精确查重 + 照片/视频视觉查重）。 */
export const startMediaDedupScan = async (
  store: MediaStore,
  body: MediaDedupScanBody,
  options?: {
    fsIndex?: FreewindFsIndexClient
    fileSyncStore?: FileSyncStore
  }
): Promise<MediaDedupStatusResponse> => {
  if (currentStatus.running) {
    throw new PublicOperationError(
      409,
      "已有查重任务正在运行，请先等待完成或停止"
    )
  }
  const availableRoots = listMediaDedupRoots(store, options?.fileSyncStore)
  const allowedRootSet = new Set(
    availableRoots.map((r) => path.resolve(r.path))
  )
  const selectedRoots: string[] = []
  for (const raw of body.roots) {
    const resolved = path.resolve(raw)
    if (!allowedRootSet.has(resolved)) {
      throw new PublicOperationError(400, `目录不在可查重列表中：${resolved}`)
    }
    if (!selectedRoots.includes(resolved)) {
      selectedRoots.push(resolved)
    }
  }
  if (selectedRoots.length === 0) {
    throw new PublicOperationError(400, "请至少选择一个扫描目录")
  }
  const primaryRoots = (body.primaryRoots ?? []).map((r) => path.resolve(r))
  const includePhotos = body.includePhotos ?? true
  const includeVideos = body.includeVideos ?? true
  const enableExact = body.enableExact ?? true
  const enableVisual = body.enableVisual ?? true
  const photoMaxDistance = body.photoMaxDistance ?? 8
  const videoMaxDistance = body.videoMaxDistance ?? 10
  const forceRehash = body.forceRehash ?? false

  const controller = new AbortController()
  activeController = controller
  const capabilities = await getCapabilities()

  currentStatus = {
    running: true,
    stage: "listing",
    stageLabel: STAGE_LABELS.listing,
    progressDone: 0,
    progressTotal: 0,
    currentFile: null,
    startedAt: Date.now(),
    finishedAt: null,
    error: null,
    roots: selectedRoots,
    primaryRoots,
    summary: createEmptySummary(),
    groups: [],
    capabilities,
  }

  void runDedupTask(
    store,
    {
      roots: selectedRoots,
      primaryRoots,
      includePhotos,
      includeVideos,
      enableExact,
      enableVisual,
      photoMaxDistance,
      videoMaxDistance,
      forceRehash,
    },
    controller,
    options?.fsIndex
  )

  return currentStatus
}

const runDedupTask = async (
  store: MediaStore,
  config: {
    roots: string[]
    primaryRoots: string[]
    includePhotos: boolean
    includeVideos: boolean
    enableExact: boolean
    enableVisual: boolean
    photoMaxDistance: number
    videoMaxDistance: number
    forceRehash: boolean
  },
  controller: AbortController,
  fsIndex?: FreewindFsIndexClient
): Promise<void> => {
  const signal = controller.signal
  const summary = createEmptySummary()

  try {
    const client = fsIndex ?? getFsIndexClient()
    const status = await client.status(signal)
    if (!status.ready) {
      throw new Error(
        "freewind-fs-index 索引服务未就绪，请先启动或重建文件索引"
      )
    }

    const allowedExts: string[] = []
    if (config.includePhotos) allowedExts.push(...MEDIA_EXTENSIONS.photos)
    if (config.includeVideos) allowedExts.push(...MEDIA_EXTENSIONS.videos)
    if (allowedExts.length === 0) {
      throw new Error("请至少勾选图片或视频之一")
    }

    const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)
    const filesMap = new Map<string, WorkingMediaFile>()

    for (const rootPath of config.roots) {
      if (signal.aborted) break
      await client.searchStream({
        roots: [rootPath],
        kind: "file",
        noHidden: true,
        ext: allowedExts,
        exclude: excludeRules,
        maxDepth: MAX_SCAN_DEPTH,
        limit: 0,
        signal,
        onItem: (file) => {
          const kind = detectMediaKind(file.name)
          if (kind !== "photos" && kind !== "videos") return
          if (kind === "photos" && !config.includePhotos) return
          if (kind === "videos" && !config.includeVideos) return
          let canonical = file.path
          try {
            const lst = lstatSync(file.path)
            if (lst.isSymbolicLink() || !lst.isFile()) return
            canonical = realpathSync(file.path)
          } catch {
            return
          }
          if (filesMap.has(canonical)) return
          filesMap.set(canonical, {
            path: canonical,
            dirPath: path.dirname(canonical),
            name: path.basename(canonical),
            ext: path.extname(canonical).slice(1).toLowerCase(),
            kind,
            size: file.size,
            mtimeMs: Math.floor(file.mtime_ms),
            sampleHash: null,
            fullHash: null,
            visualHash: null,
            videoHashes: null,
            width: null,
            height: null,
            durationSec: null,
            bitrate: null,
            fps: null,
            videoCodec: null,
            takenAtMs: null,
            hasExif: null,
          })
          currentStatus = {
            ...currentStatus,
            progressDone: filesMap.size,
            currentFile: file.name,
          }
        },
      })
    }

    if (signal.aborted) return

    const files = [...filesMap.values()]
    summary.scannedFiles = files.length
    summary.photoCount = files.filter((f) => f.kind === "photos").length
    summary.videoCount = files.filter((f) => f.kind === "videos").length
    currentStatus = { ...currentStatus, summary: { ...summary } }

    // 预加载现有 media_meta 与 dedup_cache，避免重复计算。
    const metaMap = store.getMetaBatch(files)
    const cacheMap = config.forceRehash
      ? new Map<string, MediaDedupCacheRecord>()
      : store.getDedupCacheBatch(files)

    for (const file of files) {
      const meta = metaMap.get(file.path)
      if (meta) {
        file.width = meta.width
        file.height = meta.height
        file.durationSec = meta.durationSec
        file.bitrate = meta.probe?.bitrate ?? null
        file.fps = meta.probe?.fps ?? null
        file.videoCodec = meta.probe?.videoCodec ?? null
      }
      const cached = cacheMap.get(file.path)
      if (cached) {
        file.sampleHash = cached.sampleHash
        file.fullHash = cached.fullHash
        file.visualHash = cached.visualHash
        file.videoHashes = cached.videoHashes
        file.width = cached.width ?? file.width
        file.height = cached.height ?? file.height
        file.durationSec = cached.durationSec ?? file.durationSec
        file.bitrate = cached.bitrate ?? file.bitrate
        file.fps = cached.fps ?? file.fps
        file.videoCodec = cached.videoCodec ?? file.videoCodec
        file.takenAtMs = cached.takenAtMs
        file.hasExif = cached.hasExif
      }
    }

    const persistCache = (file: WorkingMediaFile) => {
      store.upsertDedupCache({
        path: file.path,
        size: file.size,
        mtimeMs: file.mtimeMs,
        sampleHash: file.sampleHash,
        fullHash: file.fullHash,
        visualHash: file.visualHash,
        videoHashes: file.videoHashes,
        width: file.width,
        height: file.height,
        durationSec: file.durationSec,
        bitrate: file.bitrate,
        fps: file.fps,
        videoCodec: file.videoCodec,
        takenAtMs: file.takenAtMs,
        hasExif: file.hasExif,
        updatedAt: Date.now(),
      })
    }

    const trashPaths = store.listTrashPaths()
    const exactGroups: MediaDedupGroup[] = []
    const exactMembers = new Set<string>()
    const exactReps = new Set<string>()

    // === 阶段 1：精确查重（size 分组 -> 抽样哈希 -> 全文件 SHA-256） ===
    if (config.enableExact && files.length > 1) {
      const bySize = new Map<number, WorkingMediaFile[]>()
      for (const file of files) {
        if (file.size <= 0) continue
        const list = bySize.get(file.size)
        if (list) list.push(file)
        else bySize.set(file.size, [file])
      }
      const sizeCandidates = [...bySize.values()]
        .filter((list) => list.length > 1)
        .flat()

      setStage("exact_sample", 0, sizeCandidates.length)
      let sampleDone = 0
      for (const file of sizeCandidates) {
        if (signal.aborted) return
        if (file.sampleHash) {
          summary.cacheHits += 1
        } else {
          try {
            file.sampleHash = computeVideoFingerprint(file.path, file.size)
            summary.hashComputed += 1
            persistCache(file)
          } catch {
            summary.failedFiles += 1
          }
        }
        sampleDone += 1
        if (sampleDone % 10 === 0 || sampleDone === sizeCandidates.length) {
          setStage("exact_sample", sampleDone, sizeCandidates.length, file.name)
          await yieldLoop()
        }
      }

      const bySample = new Map<string, WorkingMediaFile[]>()
      for (const file of sizeCandidates) {
        if (!file.sampleHash) continue
        const key = `${file.size}:${file.sampleHash}`
        const list = bySample.get(key)
        if (list) list.push(file)
        else bySample.set(key, [file])
      }
      const fullCandidates = [...bySample.values()]
        .filter((list) => list.length > 1)
        .flat()

      setStage("exact_full", 0, fullCandidates.length)
      let fullDone = 0
      for (const file of fullCandidates) {
        if (signal.aborted) return
        if (file.fullHash) {
          summary.cacheHits += 1
        } else {
          try {
            file.fullHash = await computeFullSha256(file.path, signal)
            summary.hashComputed += 1
            persistCache(file)
          } catch (error) {
            if (signal.aborted) return
            summary.failedFiles += 1
            void error
          }
        }
        fullDone += 1
        setStage("exact_full", fullDone, fullCandidates.length, file.name)
      }

      const byFullHash = new Map<string, WorkingMediaFile[]>()
      for (const file of fullCandidates) {
        if (!file.fullHash) continue
        const list = byFullHash.get(file.fullHash)
        if (list) list.push(file)
        else byFullHash.set(file.fullHash, [file])
      }

      for (const [hash, groupFiles] of byFullHash) {
        if (groupFiles.length < 2) continue
        const kind = groupFiles[0]?.kind ?? "photos"
        const group = buildGroup(
          `exact:${hash.slice(0, 16)}`,
          kind,
          "exact",
          "完全一致",
          groupFiles,
          groupFiles.map(() => 0),
          config.primaryRoots,
          trashPaths
        )
        exactGroups.push(group)
        for (const f of groupFiles) exactMembers.add(f.path)
        const rep = group.items.find((i) => i.recommendedKeep) ?? group.items[0]
        if (rep) exactReps.add(rep.path)
      }
    }

    const visualGroups: MediaDedupGroup[] = []

    // === 阶段 2：视觉查重（仅对非精确重复文件 + 每组精确重复的代表执行） ===
    if (config.enableVisual) {
      const candidates = files.filter(
        (f) => !exactMembers.has(f.path) || exactReps.has(f.path)
      )

      // 2a. 照片视觉指纹
      if (config.includePhotos) {
        const photos = candidates.filter((f) => f.kind === "photos")
        setStage("visual_photo", 0, photos.length)
        let done = 0
        for (const photo of photos) {
          if (signal.aborted) return
          if (photo.visualHash) {
            summary.cacheHits += 1
          } else {
            try {
              const info = await computePhotoVisualInfo(photo.path, signal)
              photo.visualHash = info.visualHash
              photo.width = info.width ?? photo.width
              photo.height = info.height ?? photo.height
              photo.takenAtMs = info.takenAtMs ?? photo.takenAtMs
              photo.hasExif = info.hasExif ?? photo.hasExif
              if (info.visualHash) {
                summary.hashComputed += 1
                persistCache(photo)
              } else {
                summary.failedFiles += 1
              }
            } catch (error) {
              if (signal.aborted) return
              summary.failedFiles += 1
              void error
            }
          }
          done += 1
          if (done % 5 === 0 || done === photos.length) {
            setStage("visual_photo", done, photos.length, photo.name)
            await yieldLoop()
          }
        }

        const pairs = findVisualPhotoPairs(photos, config.photoMaxDistance)
        const uf = new UnionFind(photos.length)
        const pairDist = new Map<string, number>()
        for (const pair of pairs) {
          uf.union(pair.i, pair.j)
          pairDist.set(`${pair.i}:${pair.j}`, pair.distance)
          pairDist.set(`${pair.j}:${pair.i}`, pair.distance)
        }
        const clusters = new Map<number, number[]>()
        for (let i = 0; i < photos.length; i += 1) {
          const root = uf.find(i)
          const list = clusters.get(root)
          if (list) list.push(i)
          else clusters.set(root, [i])
        }
        let clusterSeq = 0
        for (const indices of clusters.values()) {
          if (indices.length < 2) continue
          const groupFiles = indices
            .map((idx) => photos[idx])
            .filter((x): x is WorkingMediaFile => Boolean(x))
          const anchorIdx = indices[0] ?? 0
          const distances = indices.map((idx) => {
            if (idx === anchorIdx) return 0
            return pairDist.get(`${anchorIdx}:${idx}`) ?? null
          })
          // 若任两张之间距离极小（<=4）或距离<=6且拍摄时间在 10 分钟内，标高置信
          const validDists = distances.filter(
            (d): d is number => d !== null && d > 0
          )
          const maxD = validDists.length > 0 ? Math.max(...validDists) : 0
          const anchor = photos[anchorIdx]
          const closeShotTime =
            anchor?.takenAtMs !== null &&
            anchor?.takenAtMs !== undefined &&
            groupFiles.every(
              (f) =>
                f.takenAtMs !== null &&
                Math.abs(f.takenAtMs - (anchor.takenAtMs ?? 0)) <= 600_000
            )
          const matchKind: MediaDedupMatchKind =
            maxD <= 4 || (maxD <= 6 && closeShotTime)
              ? "visual_high"
              : "visual_medium"
          const label =
            matchKind === "visual_high"
              ? "高置信相似（疑似压缩）"
              : "中置信相似（请核对连拍/构图）"
          clusterSeq += 1
          visualGroups.push(
            buildGroup(
              `visual-photo:${clusterSeq}:${groupFiles[0]?.visualHash?.slice(0, 8) ?? "g"}`,
              "photos",
              matchKind,
              label,
              groupFiles,
              distances,
              config.primaryRoots,
              trashPaths
            )
          )
        }
      }

      // 2b. 视频时长粗筛 + 多帧 dHash
      if (config.includeVideos) {
        const videos = candidates.filter((f) => f.kind === "videos")
        setStage("visual_video", 0, videos.length)
        // 先为缺失时长的视频跑一次 ffprobe
        let probeDone = 0
        for (const video of videos) {
          if (signal.aborted) return
          if (video.durationSec === null || video.bitrate === null) {
            try {
              const info = await probeVideoForDedup(video.path, signal)
              video.width = info.width ?? video.width
              video.height = info.height ?? video.height
              video.durationSec = info.durationSec ?? video.durationSec
              video.bitrate = info.bitrate ?? video.bitrate
              video.fps = info.fps ?? video.fps
              video.videoCodec = info.videoCodec ?? video.videoCodec
              video.takenAtMs = info.takenAtMs ?? video.takenAtMs
              if (video.durationSec !== null) {
                persistCache(video)
              }
            } catch (error) {
              if (signal.aborted) return
              void error
            }
          }
          probeDone += 1
          if (probeDone % 5 === 0) {
            setStage("visual_video", probeDone, videos.length, video.name)
            await yieldLoop()
          }
        }

        // 只对“时长相近（±2 秒）且宽高比兼容”的视频抽取多帧 dHash，避免浪费解码时间。
        const needFrames = new Set<number>()
        for (let i = 0; i < videos.length; i += 1) {
          const vi = videos[i]
          if (!vi || vi.durationSec === null || vi.durationSec <= 0) continue
          for (let j = i + 1; j < videos.length; j += 1) {
            const vj = videos[j]
            if (!vj || vj.durationSec === null || vj.durationSec <= 0) continue
            if (Math.abs(vi.durationSec - vj.durationSec) > 2) continue
            if (
              !isAspectCompatible(getAspectRatio(vi), getAspectRatio(vj), 0.1)
            ) {
              continue
            }
            needFrames.add(i)
            needFrames.add(j)
          }
        }

        const frameTargets = [...needFrames]
        setStage("visual_video", 0, frameTargets.length)
        let frameDone = 0
        for (const idx of frameTargets) {
          if (signal.aborted) return
          const video = videos[idx]
          if (!video || video.durationSec === null) continue
          if (video.videoHashes && video.videoHashes.length >= 2) {
            summary.cacheHits += 1
          } else {
            try {
              const hashes = await computeVideoVisualHashes(
                video.path,
                video.durationSec,
                signal
              )
              if (hashes) {
                video.videoHashes = hashes
                summary.hashComputed += 1
                persistCache(video)
              } else {
                summary.failedFiles += 1
              }
            } catch (error) {
              if (signal.aborted) return
              summary.failedFiles += 1
              void error
            }
          }
          frameDone += 1
          setStage("visual_video", frameDone, frameTargets.length, video.name)
          await yieldLoop()
        }

        const uf = new UnionFind(videos.length)
        const pairDist = new Map<string, number>()
        for (let a = 0; a < frameTargets.length; a += 1) {
          const i = frameTargets[a]
          if (i === undefined) continue
          const vi = videos[i]
          if (!vi?.videoHashes || vi.durationSec === null) continue
          for (let b = a + 1; b < frameTargets.length; b += 1) {
            const j = frameTargets[b]
            if (j === undefined) continue
            const vj = videos[j]
            if (!vj?.videoHashes || vj.durationSec === null) continue
            if (Math.abs(vi.durationSec - vj.durationSec) > 2) continue
            if (
              !isAspectCompatible(getAspectRatio(vi), getAspectRatio(vj), 0.1)
            ) {
              continue
            }
            const res = compareVideoFrameHashes(
              vi.videoHashes,
              vj.videoHashes,
              config.videoMaxDistance
            )
            if (res.matched) {
              uf.union(i, j)
              pairDist.set(`${i}:${j}`, res.medianDistance)
              pairDist.set(`${j}:${i}`, res.medianDistance)
            }
          }
        }
        const clusters = new Map<number, number[]>()
        for (const idx of frameTargets) {
          const root = uf.find(idx)
          const list = clusters.get(root)
          if (list) list.push(idx)
          else clusters.set(root, [idx])
        }
        let vClusterSeq = 0
        for (const indices of clusters.values()) {
          if (indices.length < 2) continue
          const groupFiles = indices
            .map((idx) => videos[idx])
            .filter((x): x is WorkingMediaFile => Boolean(x))
          const anchorIdx = indices[0] ?? 0
          const distances = indices.map((idx) =>
            idx === anchorIdx
              ? 0
              : (pairDist.get(`${anchorIdx}:${idx}`) ?? null)
          )
          const validDists = distances.filter(
            (d): d is number => d !== null && d > 0
          )
          const maxD = validDists.length > 0 ? Math.max(...validDists) : 0
          const matchKind: MediaDedupMatchKind =
            maxD <= 5 ? "visual_high" : "visual_medium"
          const label =
            matchKind === "visual_high"
              ? "高置信相似（疑似压缩视频）"
              : "中置信相似（请核对画面）"
          vClusterSeq += 1
          visualGroups.push(
            buildGroup(
              `visual-video:${vClusterSeq}:${groupFiles[0]?.videoHashes?.[0]?.slice(0, 8) ?? "v"}`,
              "videos",
              matchKind,
              label,
              groupFiles,
              distances,
              config.primaryRoots,
              trashPaths
            )
          )
        }
      }
    }

    setStage("grouping", 0, 1)
    const groups = [...exactGroups, ...visualGroups].sort(
      (a, b) => b.reclaimableBytes - a.reclaimableBytes
    )
    summary.exactGroupCount = exactGroups.length
    summary.visualGroupCount = visualGroups.length
    summary.duplicateFilesCount = groups.reduce(
      (sum, g) => sum + Math.max(0, g.items.length - 1),
      0
    )
    summary.reclaimableBytes = groups.reduce(
      (sum, g) => sum + g.reclaimableBytes,
      0
    )

    if (!signal.aborted) {
      activeController = null
      currentStatus = {
        ...currentStatus,
        running: false,
        stage: "done",
        stageLabel: STAGE_LABELS.done,
        progressDone: summary.scannedFiles,
        progressTotal: summary.scannedFiles,
        currentFile: null,
        finishedAt: Date.now(),
        error: null,
        summary,
        groups,
      }
    }
  } catch (error) {
    if (signal.aborted) return
    activeController = null
    currentStatus = {
      ...currentStatus,
      running: false,
      stage: "failed",
      stageLabel: STAGE_LABELS.failed,
      currentFile: null,
      finishedAt: Date.now(),
      error: error instanceof Error ? error.message : "查重扫描失败",
      summary,
    }
  }
}

/** 仅测试使用：检查 ffmpeg/ffprobe 是否可用并重置内存任务状态。 */
export const resetMediaDedupStateForTest = (): void => {
  if (activeController) {
    activeController.abort()
    activeController = null
  }
  currentStatus = {
    running: false,
    stage: "idle",
    stageLabel: STAGE_LABELS.idle,
    progressDone: 0,
    progressTotal: 0,
    currentFile: null,
    startedAt: null,
    finishedAt: null,
    error: null,
    roots: [],
    primaryRoots: [],
    summary: createEmptySummary(),
    groups: [],
    capabilities: { sharp: false, ffmpeg: false, ffprobe: false },
  }
}
