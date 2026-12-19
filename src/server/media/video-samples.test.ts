import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { createApp } from "@server/app"
import sharp from "sharp"
import { afterEach, describe, expect, it } from "vitest"
import { extractJpegExifThumbnail } from "./fast-thumb"
import { MediaStore } from "./store"
import { computeSampleTimestamps } from "./transfer"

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

describe("media live video samples", () => {
  it("等分时间点保持稳定", () => {
    expect(computeSampleTimestamps(130, 12).map((n) => Math.round(n))).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
    ])
  })

  it("extractJpegExifThumbnail 正确提取 APP1 Exif 内嵌缩略图", () => {
    const dir = createTempDir("cm-exif-")
    const jpegPath = path.join(dir, "with-exif.jpg")
    const noExifPath = path.join(dir, "no-exif.jpg")
    // 构造一个最小的合法 JPEG 内嵌缩略图（>= 100 字节）
    const fakeThumb = Buffer.alloc(120, 0xaa)
    fakeThumb[0] = 0xff
    fakeThumb[1] = 0xd8
    fakeThumb[fakeThumb.length - 2] = 0xff
    fakeThumb[fakeThumb.length - 1] = 0xd9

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

  it("实时视频样图接口校验序号、固定按预设 320px 输出并支持 full=1 原分辨率与 304", async () => {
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
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/3?count=6&s=120`
    )
    expect(thumbRes.status).toBe(200)
    expect(thumbRes.headers.get("content-type")).toBe("image/jpeg")
    const etag = thumbRes.headers.get("etag")
    expect(etag).toBeTruthy()
    const thumbMeta = await sharp(
      Buffer.from(await thumbRes.arrayBuffer())
    ).metadata()
    // 忽略客户端 ?s=120，固定按服务端预设 320px 输出
    expect(thumbMeta.width).toBe(320)

    const res304 = await app.request(
      `http://127.0.0.1/api/media/samples/live/${encodeURIComponent(itemId)}/3?count=6`,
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

    const st = statSync(videoPath)
    expect(
      store.getMeta(videoPath, st.size, Math.floor(st.mtimeMs))?.durationSec
    ).toBeGreaterThan(0)

    // 关闭预生成开关时触发批量任务应返回 409 提示先开启
    const offRes = await app.request(
      "http://127.0.0.1/api/media/directories/video-samples",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-task-request-id": "req-sample-off-0001",
        },
        body: JSON.stringify({}),
      }
    )
    expect(offRes.status).toBe(409)

    // 样图管理接口仍可用
    expect(
      (await app.request("http://127.0.0.1/api/media/samples")).status
    ).toBe(200)
    expect(
      (await app.request("http://127.0.0.1/api/media/samples/map")).status
    ).toBe(200)

    store.close()
  })
})
