import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import { TaskStore } from "@server/common/tasks/store"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import { createExecutorRegistry, taskExecutors } from "@server/tasks/executors"
import { createTaskRuntime } from "@server/tasks/runtime"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { afterEach, describe, expect, it } from "vitest"
import { extractJpegExifThumbnail } from "./fast-thumb"
import { MediaStore } from "./store"
import {
  buildVideoSampleFilter,
  cleanupOrphanMediaSamples,
  clearAllMediaSamples,
  collectVideoSampleInputs,
  computeSampleTimestamps,
  computeVideoFingerprint,
  deleteMediaSampleGroup,
  getMediaSamplesMap,
  listMediaSamplesSummary,
  relinkMediaSamples,
  resolveMediaVideoSamplesDir,
  resolveSampleFilePath,
  runMediaVideoSamplesTask,
  type VideoSamplesExecFn,
} from "./video-samples"

const tempDirs: string[] = []

const createTempDir = (prefix: string): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("media video samples helpers", () => {
  it("等分时间点与滤镜构造保持稳定", () => {
    expect(computeSampleTimestamps(130, 12).map((n) => Math.round(n))).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
    ])
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 1920, height: 1080, sarNum: 1, sarDen: 1 },
        null
      )
    ).toBeNull()
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 1920, height: 1080, sarNum: 1, sarDen: 1 },
        1280
      )
    ).toBe("scale=1280:-2")
    expect(
      buildVideoSampleFilter(
        { duration: 60, width: 720, height: 480, sarNum: 4, sarDen: 3 },
        800
      )
    ).toBe("scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=800:-2")
  })

  it("内容抽样指纹对大小和头中尾内容敏感，且跨路径稳定", () => {
    const dir = createTempDir("cm-vs-fp-")
    const fileA = path.join(dir, "a.mp4")
    const fileB = path.join(dir, "b.mp4")
    const fileBig = path.join(dir, "big.mp4")

    writeFileSync(fileA, "hello-video-content")
    writeFileSync(fileB, "hello-video-content")
    expect(computeVideoFingerprint(fileA)).toBe(computeVideoFingerprint(fileB))

    // 大于 3MB 的文件只抽样头/中/尾各 1MB，并把总 size 纳入哈希
    const size = 4 * 1024 * 1024
    const buf = Buffer.alloc(size, 1)
    buf[0] = 2
    buf[Math.floor(size / 2)] = 3
    buf[size - 1] = 4
    writeFileSync(fileBig, buf)
    const fp1 = computeVideoFingerprint(fileBig)
    expect(fp1).toMatch(/^[0-9a-f]{24}$/)

    // 改中间字节指纹必须改变
    buf[Math.floor(size / 2)] = 9
    writeFileSync(fileBig, buf)
    expect(computeVideoFingerprint(fileBig)).not.toBe(fp1)
  })

  it("原地截帧写入媒体库托管目录，不移动原视频也不写原目录", async () => {
    const dbDir = createTempDir("cm-vs-db-")
    const samplesDir = createTempDir("cm-vs-samples-")
    const root = realpathSync(createTempDir("cm-vs-run-"))
    const singleDir = path.join(root, "single")
    const multiDir = path.join(root, "multi")
    mkdirSync(singleDir, { recursive: true })
    mkdirSync(multiDir, { recursive: true })

    const soloPath = path.join(singleDir, "solo.mp4")
    const aPath = path.join(multiDir, "a.mp4")
    const bPath = path.join(multiDir, "b.mkv")
    writeFileSync(soloPath, "solo-bytes")
    writeFileSync(aPath, "video-a-bytes")
    writeFileSync(bPath, "video-b-bytes")
    writeFileSync(path.join(multiDir, ".hidden.mp4"), "ignored")
    writeFileSync(path.join(multiDir, "temp.part.mp4"), "ignored")

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(root, "测试库")

    const collected = collectVideoSampleInputs(root)
    expect(collected).toHaveLength(3)

    const mockExec: VideoSamplesExecFn = async (bin, args) => {
      if (bin === "ffprobe") {
        return {
          ok: true,
          stdout: JSON.stringify({
            format: { duration: "100" },
            streams: [{ width: 1280, height: 720, sample_aspect_ratio: "1:1" }],
          }),
          stderr: "",
        }
      }
      const outPath = args[args.length - 1]
      if (outPath) {
        writeFileSync(outPath, "fake-png-bytes")
      }
      return { ok: true, stdout: "", stderr: "" }
    }

    const outcome = await runMediaVideoSamplesTask({
      dirPath: root,
      count: 3,
      jobs: 2,
      overwrite: false,
      report: () => {},
      store,
      samplesDir,
      ffmpegBin: "ffmpeg",
      ffprobeBin: "ffprobe",
      runExec: mockExec,
    })

    expect(outcome.partial).toBe(false)
    expect(outcome.result.totalVideos).toBe(3)
    expect(outcome.result.okVideos).toBe(3)
    expect(outcome.result.createdImages).toBe(9)

    // 原视频保持原位，原目录下没有生成任何 Sample-*.png
    expect(existsSync(soloPath)).toBe(true)
    expect(existsSync(aPath)).toBe(true)
    expect(existsSync(bPath)).toBe(true)
    expect(existsSync(path.join(singleDir, "Sample-1.png"))).toBe(false)
    expect(existsSync(path.join(multiDir, "a"))).toBe(false)

    // 托管目录中按指纹存放 JPEG 样图和 meta.json
    const soloFp = computeVideoFingerprint(soloPath)
    expect(existsSync(path.join(samplesDir, soloFp, "01.jpg"))).toBe(true)
    expect(existsSync(path.join(samplesDir, soloFp, "03.jpg"))).toBe(true)
    expect(existsSync(path.join(samplesDir, soloFp, "meta.json"))).toBe(true)

    const summary = listMediaSamplesSummary(store, samplesDir)
    expect(summary.groupCount).toBe(3)
    expect(summary.orphanCount).toBe(0)
    expect(summary.fileCount).toBe(9)

    const map = getMediaSamplesMap(store)
    expect(map.items.map((x) => x.videoPath).sort()).toEqual(
      [aPath, bPath, soloPath].sort()
    )

    // 安全路径校验
    expect(resolveSampleFilePath(soloFp, "01.jpg", samplesDir)).not.toBeNull()
    expect(resolveSampleFilePath(soloFp, "../01.jpg", samplesDir)).toBeNull()
    expect(resolveSampleFilePath("invalid", "01.jpg", samplesDir)).toBeNull()

    // 手动移动视频后标记为孤儿，并可通过 relink 自动找回
    const movedDir = path.join(root, "moved")
    mkdirSync(movedDir, { recursive: true })
    const movedSolo = path.join(movedDir, "solo-renamed.mp4")
    renameSync(soloPath, movedSolo)

    expect(listMediaSamplesSummary(store, samplesDir).orphanCount).toBe(1)

    const movedStat = statSync(movedSolo)
    const mockFsIndex = {
      status: async () => ({ ready: true, updated_at: Date.now() }),
      searchStream: async ({
        onItem,
      }: {
        onItem: (item: {
          path: string
          name: string
          size: number
          mtime_ms: number
        }) => void
      }) => {
        onItem({
          path: movedSolo,
          name: "solo-renamed.mp4",
          size: movedStat.size,
          mtime_ms: movedStat.mtimeMs,
        })
      },
    } as unknown as FreewindFsIndexClient

    const relinkRes = await relinkMediaSamples(store, {
      fsIndex: mockFsIndex,
      samplesDir,
    })
    expect(relinkRes.relinkedCount).toBe(1)
    expect(relinkRes.remainingOrphans).toBe(0)
    expect(store.getMediaSample(soloFp)?.videoPath).toBe(movedSolo)

    // 单组删除 + 孤儿清理 + 清空
    const delRes = deleteMediaSampleGroup(store, soloFp, samplesDir)
    expect(delRes.deletedGroups).toBe(1)
    expect(delRes.deletedFiles).toBeGreaterThanOrEqual(3)
    expect(existsSync(path.join(samplesDir, soloFp))).toBe(false)

    rmSync(aPath)
    const cleanupRes = cleanupOrphanMediaSamples(store, samplesDir)
    expect(cleanupRes.deletedGroups).toBe(1)

    const clearRes = clearAllMediaSamples(store, samplesDir)
    expect(clearRes.deletedGroups).toBe(1)
    expect(listMediaSamplesSummary(store, samplesDir).groupCount).toBe(0)
  })

  it("resolveMediaVideoSamplesDir 拒绝越权路径并允许已配置根目录与子目录", () => {
    const dbDir = createTempDir("cm-vs-db-")
    const mediaRoot = realpathSync(createTempDir("cm-vs-root-"))
    const subDir = path.join(mediaRoot, "sub")
    const outsideDir = realpathSync(createTempDir("cm-vs-out-"))
    mkdirSync(subDir, { recursive: true })

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaRoot, "测试库")

    expect(resolveMediaVideoSamplesDir(store, mediaRoot)).toBe(mediaRoot)
    expect(resolveMediaVideoSamplesDir(store, subDir)).toBe(subDir)
    expect(() => resolveMediaVideoSamplesDir(store, outsideDir)).toThrow(
      /不在已配置的媒体库范围内/
    )
  })

  it("HTTP 端点校验目录范围并在空目录时直接返回 200 结果", async () => {
    const dbDir = createTempDir("cm-vs-http-db-")
    const mediaRoot = realpathSync(createTempDir("cm-vs-http-root-"))
    const outsideDir = realpathSync(createTempDir("cm-vs-http-out-"))

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaRoot, "测试库")

    const registry = createExecutorRegistry(taskExecutors)
    const taskRuntime = createTaskRuntime({
      store: new TaskStore(path.join(dbDir, "tasks.sqlite3")),
      recoverInterrupted: false,
      host: {
        execute: async (task, context) => {
          const executor = registry.get(task.kind)
          if (!executor) throw new Error(`未登记的任务种类：${task.kind}`)
          const outcome = await executor.run(task.payload, {
            report: context.onProgress,
          })
          return {
            status: outcome.status ?? "done",
            result: outcome.result,
            message: outcome.message ?? null,
            error: outcome.error ?? null,
          }
        },
      },
    })

    const app = createApp({
      initializeBusiness: false,
      media: store,
      tasks: taskRuntime,
    })

    const forbidden = await app.request(
      "/api/media/directories/video-samples",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TASK_REQUEST_ID_HEADER]: "req-forbidden-0001",
        },
        body: JSON.stringify({ dirPath: outsideDir }),
      }
    )
    expect(forbidden.status).toBe(403)

    const okRes = await app.request("/api/media/directories/video-samples", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TASK_REQUEST_ID_HEADER]: "req-empty-dir-0001",
      },
      body: JSON.stringify({ dirPath: mediaRoot, count: 6 }),
    })
    expect(okRes.status).toBe(200)
    const body = (await okRes.json()) as {
      totalVideos: number
      dirPath: string
    }
    expect(body.dirPath).toBe(mediaRoot)
    expect(body.totalVideos).toBe(0)

    const listRes = await app.request("/api/media/samples")
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as { groupCount: number }
    expect(listBody.groupCount).toBe(0)
  })

  it("extractJpegExifThumbnail 能直接读取 APP1 Exif 内嵌 JPEG 缩略图", () => {
    const dir = createTempDir("cm-vs-exif-")
    const jpegPath = path.join(dir, "photo.jpg")
    const noExifPath = path.join(dir, "plain.jpg")

    // 构造一个最小的合法 JPEG 内嵌缩略图（>= 100 字节）
    const fakeThumb = Buffer.alloc(120, 0xaa)
    fakeThumb[0] = 0xff
    fakeThumb[1] = 0xd8
    fakeThumb[fakeThumb.length - 2] = 0xff
    fakeThumb[fakeThumb.length - 1] = 0xd9

    // 构造 little-endian TIFF（IFD0 -> IFD1 包含 compression=6 / offset / length）
    const ifd0Offset = 8
    const ifd0Len = 2 + 12 + 4
    const ifd1Offset = ifd0Offset + ifd0Len
    const ifd1Len = 2 + 3 * 12 + 4
    const thumbOffset = ifd1Offset + ifd1Len
    const tiff = Buffer.alloc(thumbOffset + fakeThumb.length)
    tiff.write("II", 0, "ascii")
    tiff.writeUInt16LE(42, 2)
    tiff.writeUInt32LE(ifd0Offset, 4)
    tiff.writeUInt16LE(1, ifd0Offset)
    tiff.writeUInt32LE(ifd1Offset, ifd0Offset + 2 + 12)
    tiff.writeUInt16LE(3, ifd1Offset)
    const e0 = ifd1Offset + 2
    tiff.writeUInt16LE(0x0103, e0)
    tiff.writeUInt16LE(3, e0 + 2)
    tiff.writeUInt32LE(1, e0 + 4)
    tiff.writeUInt16LE(6, e0 + 8)
    const e1 = e0 + 12
    tiff.writeUInt16LE(0x0201, e1)
    tiff.writeUInt16LE(4, e1 + 2)
    tiff.writeUInt32LE(1, e1 + 4)
    tiff.writeUInt32LE(thumbOffset, e1 + 8)
    const e2 = e1 + 12
    tiff.writeUInt16LE(0x0202, e2)
    tiff.writeUInt16LE(4, e2 + 2)
    tiff.writeUInt32LE(1, e2 + 4)
    tiff.writeUInt32LE(fakeThumb.length, e2 + 8)
    fakeThumb.copy(tiff, thumbOffset)

    const exifHeader = Buffer.from("Exif\0\0", "ascii")
    const app1Payload = Buffer.concat([exifHeader, tiff])
    const app1Len = Buffer.alloc(2)
    app1Len.writeUInt16BE(app1Payload.length + 2, 0)
    const fullJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
      app1Len,
      app1Payload,
      Buffer.from([0xff, 0xd9]),
    ])
    writeFileSync(jpegPath, fullJpeg)
    writeFileSync(noExifPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))

    const extracted = extractJpegExifThumbnail(jpegPath)
    expect(extracted).not.toBeNull()
    expect(extracted?.equals(fakeThumb)).toBe(true)
    expect(extractJpegExifThumbnail(noExifPath)).toBeNull()
  })

  it("实时视频样图接口校验序号并支持缩略图与原分辨率 JPEG 输出及 304", async () => {
    const { execFileSync } = await import("node:child_process")
    const { default: sharp } = await import("sharp")
    const dbDir = createTempDir("cm-live-sample-db-")
    const mediaDir = realpathSync(createTempDir("cm-live-sample-media-"))
    const videoPath = path.join(mediaDir, "tiny.mp4")
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=640x360:rate=10",
      "-t",
      "3",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      videoPath,
    ])

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaDir, "测试视频")
    const app = createApp({ initializeBusiness: false, media: store })
    const itemId = Buffer.from(videoPath).toString("base64url")

    const badIdx = await app.request(
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/99?count=12`
    )
    expect(badIdx.status).toBe(400)

    const thumbRes = await app.request(
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/3?count=6&s=200`
    )
    expect(thumbRes.status).toBe(200)
    expect(thumbRes.headers.get("content-type")).toBe("image/jpeg")
    const etag = thumbRes.headers.get("etag")
    expect(etag).toBeTruthy()
    const thumbMeta = await sharp(
      Buffer.from(await thumbRes.arrayBuffer())
    ).metadata()
    expect(thumbMeta.width).toBe(200)

    const res304 = await app.request(
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/3?count=6&s=200`,
      { headers: { "If-None-Match": etag ?? "" } }
    )
    expect(res304.status).toBe(304)

    const fullRes = await app.request(
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/3?count=6&full=1`
    )
    expect(fullRes.status).toBe(200)
    const fullMeta = await sharp(
      Buffer.from(await fullRes.arrayBuffer())
    ).metadata()
    expect(fullMeta.width).toBe(640)
    expect(fullMeta.height).toBe(360)

    // 探测得到的时长应回写缓存表，后续请求无需再 ffprobe
    const st = statSync(videoPath)
    expect(
      store.getMeta(videoPath, st.size, Math.floor(st.mtimeMs))?.durationSec
    ).toBeGreaterThan(0)

    store.close()
  })
})
