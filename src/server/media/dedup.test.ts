import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { FileSyncStore } from "@server/file-sync/store"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import { LOCAL_HOST_ID } from "@shared/hosts"
import sharp from "sharp"
import { afterEach, describe, expect, it } from "vitest"
import {
  compareVideoFrameHashes,
  computeDHashFromGray9x8,
  findVisualPhotoPairs,
  getMediaDedupStatus,
  hammingDistanceHex64,
  listMediaDedupRoots,
  pickRecommendedKeep,
  resetMediaDedupStateForTest,
  startMediaDedupScan,
  type WorkingMediaFile,
} from "./dedup"
import { MediaStore } from "./store"

const tempDirs: string[] = []

const createTempDir = (prefix: string): string => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

const createStubFsIndex = (): FreewindFsIndexClient =>
  ({
    status: async () => ({
      ready: true,
      indexed_files: 0,
      indexed_dirs: 0,
    }),
    searchStream: async (params: {
      roots?: string[]
      ext?: string[]
      onItem: (item: {
        path: string
        name: string
        kind: string
        size: number
        mtime_ms: number
      }) => void
    }) => {
      const extSet = new Set(
        (params.ext ?? []).map((e) => e.toLowerCase().replace(/^\./, ""))
      )
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            walk(full)
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).slice(1).toLowerCase()
            if (extSet.size > 0 && !extSet.has(ext)) continue
            const st = statSync(full)
            params.onItem({
              path: full,
              name: entry.name,
              kind: "file",
              size: st.size,
              mtime_ms: st.mtimeMs,
            })
          }
        }
      }
      for (const root of params.roots ?? []) {
        walk(root)
      }
    },
  }) as unknown as FreewindFsIndexClient

const waitForDedupFinish = async (store: MediaStore, timeoutMs = 15_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const status = await getMediaDedupStatus(store)
    if (!status.running && status.stage !== "idle") return status
    await new Promise((r) => setTimeout(r, 30))
  }
  throw new Error("查重任务超时未完成")
}

const makePatternImageBuffer = async (
  width: number,
  height: number,
  variant: "a" | "b"
): Promise<Buffer> => {
  const raw = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3
      if (variant === "a") {
        // 明显的不对称渐变+块状纹理，确保 dHash 稳定且与 b 显著不同
        const v =
          x < width * 0.45 && y < height * 0.55
            ? 230
            : x > width * 0.7 && y > height * 0.3
              ? 35
              : Math.round(((x / width) * 180 + (y / height) * 60) % 256)
        raw[idx] = v
        raw[idx + 1] = Math.round(v * 0.8)
        raw[idx + 2] = Math.round((255 - v) * 0.5)
      } else {
        // 相反的斜向条纹结构
        const stripe = (Math.floor(x / 32) + Math.floor((height - y) / 28)) % 2
        const v = stripe === 0 ? 25 : 220
        raw[idx] = v
        raw[idx + 1] = 255 - v
        raw[idx + 2] = Math.round((x / width) * 200)
      }
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer()
}

afterEach(() => {
  resetMediaDedupStateForTest()
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("media dedup pure algorithms", () => {
  it("dHash 与汉明距离计算准确", () => {
    const asc = new Uint8Array(72)
    const desc = new Uint8Array(72)
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 9; col += 1) {
        asc[row * 9 + col] = col * 20
        desc[row * 9 + col] = (8 - col) * 20
      }
    }
    const hAsc = computeDHashFromGray9x8(asc)
    const hDesc = computeDHashFromGray9x8(desc)
    expect(hAsc).toBe("0000000000000000")
    expect(hDesc).toBe("ffffffffffffffff")
    expect(hammingDistanceHex64(hAsc, hAsc)).toBe(0)
    expect(hammingDistanceHex64(hAsc, hDesc)).toBe(64)
    expect(hammingDistanceHex64("0000000000000000", "0000000000000003")).toBe(2)
  })

  it("视频多帧哈希比对能识别相似序列并拒绝不同视频", () => {
    const base = [
      "1234567890abcdef",
      "fedcba0987654321",
      "0f0f0f0f0f0f0f0f",
      "a5a5a5a5a5a5a5a5",
      "0011223344556677",
    ]
    const compressed = [
      "1234567890abcdee", // distance 1
      "fedcba0987654323", // distance 1
      "0f0f0f0f0f0f0f0d", // distance 1
      "a5a5a5a5a5a5a5a4", // distance 1
      "0011223344556676", // distance 1
    ]
    const different = [
      "edcba98765432100",
      "0123456789abcdef",
      "f0f0f0f0f0f0f0f0",
      "5a5a5a5a5a5a5a5a",
      "ffeeddccbbaa9988",
    ]
    expect(compareVideoFrameHashes(base, compressed, 8).matched).toBe(true)
    expect(compareVideoFrameHashes(base, different, 8).matched).toBe(false)
  })

  it("findVisualPhotoPairs 跳过宽高比差异过大的图片", () => {
    const makeItem = (
      visualHash: string,
      width: number,
      height: number
    ): WorkingMediaFile => ({
      path: `/tmp/${width}x${height}.jpg`,
      dirPath: "/tmp",
      name: `${width}x${height}.jpg`,
      ext: "jpg",
      kind: "photos",
      size: 1000,
      mtimeMs: 1,
      sampleHash: null,
      fullHash: null,
      visualHash,
      videoHashes: null,
      width,
      height,
      durationSec: null,
      bitrate: null,
      fps: null,
      videoCodec: null,
      takenAtMs: null,
      hasExif: null,
    })
    const pairs = findVisualPhotoPairs(
      [
        makeItem("1234567890abcdef", 1600, 900),
        makeItem("1234567890abcdef", 800, 450),
        makeItem("1234567890abcdef", 900, 1600),
      ],
      6
    )
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ i: 0, j: 1, distance: 0 })
  })

  it("pickRecommendedKeep 优先保留主目录、高分辨率与带 EXIF 的文件", () => {
    const res = pickRecommendedKeep(
      [
        {
          path: "/backup/photo (1).jpg",
          name: "photo (1).jpg",
          size: 500_000,
          mtimeMs: 200,
          width: 1200,
          height: 900,
          hasExif: false,
          inPrimaryRoot: false,
          bitrate: null,
        },
        {
          path: "/primary/photo.jpg",
          name: "photo.jpg",
          size: 1_500_000,
          mtimeMs: 100,
          width: 4000,
          height: 3000,
          hasExif: true,
          inPrimaryRoot: true,
          bitrate: null,
        },
      ],
      "visual_high"
    )
    expect(res.keepIndex).toBe(1)
    expect(res.reasonsByIndex[1]).toContain("位于主目录")
    expect(res.reasonsByIndex[1]).toContain("分辨率更高")
  })
})

describe("media dedup integration", () => {
  it("跨媒体库与重要资料目录识别精确重复和压缩后视觉相似照片并命中缓存", async () => {
    const dbDir = createTempDir("hd-dedup-db-")
    const mediaDir = createTempDir("hd-dedup-media-")
    const syncDir = createTempDir("hd-dedup-sync-")
    mkdirSync(mediaDir, { recursive: true })
    mkdirSync(syncDir, { recursive: true })

    const settingsDb = path.join(dbDir, "settings.sqlite3")
    const cacheDb = path.join(dbDir, "cache.sqlite3")
    const mediaStore = new MediaStore(settingsDb, cacheDb)
    const fileSyncStore = new FileSyncStore(settingsDb)

    mediaStore.addFolder(mediaDir, "主相册")
    fileSyncStore.createSpace({
      name: "重要资料",
      note: "",
      sourceHostId: LOCAL_HOST_ID,
      sourceDirs: [{ id: "d1", name: "手机备份", path: syncDir }],
      targets: [],
      autoEnabled: false,
      intervalMinutes: 60,
    })

    const roots = listMediaDedupRoots(mediaStore, fileSyncStore)
    expect(roots.map((r) => r.source).sort()).toEqual([
      "file_sync_source",
      "media",
    ])

    const photoAOriginal = path.join(mediaDir, "IMG_001.jpg")
    const photoAExactCopy = path.join(syncDir, "IMG_001_copy.jpg")
    const photoACompressed = path.join(syncDir, "IMG_001_gphotos.jpg")
    const photoB = path.join(mediaDir, "IMG_002.jpg")

    const bufA = await makePatternImageBuffer(640, 480, "a")
    const bufB = await makePatternImageBuffer(640, 480, "b")
    await sharp(bufA).toFile(photoAOriginal)
    copyFileSync(photoAOriginal, photoAExactCopy)
    // 模拟谷歌相册缩放 + 较低质量 JPEG 压缩
    await sharp(bufA)
      .resize(320, 240)
      .jpeg({ quality: 45 })
      .toFile(photoACompressed)
    await sharp(bufB).toFile(photoB)

    const fsIndex = createStubFsIndex()
    await startMediaDedupScan(
      mediaStore,
      {
        roots: [mediaDir, syncDir],
        primaryRoots: [mediaDir],
        includePhotos: true,
        includeVideos: false,
        enableExact: true,
        enableVisual: true,
        photoMaxDistance: 8,
      },
      { fsIndex, fileSyncStore }
    )
    const first = await waitForDedupFinish(mediaStore)
    expect(first.stage).toBe("done")
    expect(first.summary.exactGroupCount).toBe(1)
    expect(first.summary.visualGroupCount).toBe(1)

    const exactGroup = first.groups.find((g) => g.matchKind === "exact")
    expect(exactGroup?.items.map((i) => i.name).sort()).toEqual([
      "IMG_001.jpg",
      "IMG_001_copy.jpg",
    ])
    expect(
      exactGroup?.items.find((i) => i.name === "IMG_001.jpg")?.recommendedKeep
    ).toBe(true)

    const visualGroup = first.groups.find((g) => g.matchKind !== "exact")
    expect(visualGroup?.items.map((i) => i.name).sort()).toEqual([
      "IMG_001.jpg",
      "IMG_001_gphotos.jpg",
    ])
    expect(
      visualGroup?.items.find((i) => i.name === "IMG_001.jpg")?.recommendedKeep
    ).toBe(true)

    // 删除精确副本后，getMediaDedupStatus 应动态剔除该组
    unlinkSync(photoAExactCopy)
    const afterDelete = await getMediaDedupStatus(mediaStore)
    expect(afterDelete.summary.exactGroupCount).toBe(0)
    expect(afterDelete.summary.visualGroupCount).toBe(1)

    // 再次扫描应命中指纹缓存
    await startMediaDedupScan(
      mediaStore,
      {
        roots: [mediaDir, syncDir],
        primaryRoots: [mediaDir],
        includePhotos: true,
        includeVideos: false,
        enableExact: true,
        enableVisual: true,
        photoMaxDistance: 8,
      },
      { fsIndex, fileSyncStore }
    )
    const second = await waitForDedupFinish(mediaStore)
    expect(second.summary.cacheHits).toBeGreaterThan(0)

    mediaStore.close()
    fileSyncStore.close()
  })

  it("视频时长粗筛 + 多帧 dHash 能识别重编码压缩后的视频", async () => {
    if (!findCliBin("ffmpeg") || !findCliBin("ffprobe")) return
    const dbDir = createTempDir("hd-dedup-vdb-")
    const mediaDir = createTempDir("hd-dedup-vmedia-")
    const settingsDb = path.join(dbDir, "settings.sqlite3")
    const cacheDb = path.join(dbDir, "cache.sqlite3")
    const mediaStore = new MediaStore(settingsDb, cacheDb)
    mediaStore.addFolder(mediaDir, "视频库")

    const origVideo = path.join(mediaDir, "clip_orig.mp4")
    const compressedVideo = path.join(mediaDir, "clip_compressed.mp4")
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=15",
      "-t",
      "4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      origVideo,
    ])
    // 缩小分辨率 + 强压缩模拟云相册转码
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      origVideo,
      "-vf",
      "scale=320:180",
      "-crf",
      "35",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      compressedVideo,
    ])

    await startMediaDedupScan(
      mediaStore,
      {
        roots: [mediaDir],
        primaryRoots: [mediaDir],
        includePhotos: false,
        includeVideos: true,
        enableExact: true,
        enableVisual: true,
        videoMaxDistance: 10,
      },
      { fsIndex: createStubFsIndex() }
    )
    const status = await waitForDedupFinish(mediaStore, 25_000)
    expect(status.stage).toBe("done")
    expect(status.summary.exactGroupCount).toBe(0)
    expect(status.summary.visualGroupCount).toBe(1)
    expect(status.groups[0]?.items.map((i) => i.name).sort()).toEqual([
      "clip_compressed.mp4",
      "clip_orig.mp4",
    ])
    expect(
      status.groups[0]?.items.find((i) => i.name === "clip_orig.mp4")
        ?.recommendedKeep
    ).toBe(true)

    mediaStore.close()
  })
})
