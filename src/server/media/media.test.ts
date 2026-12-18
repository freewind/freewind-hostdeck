import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { getRequestListener } from "@hono/node-server"
import { createApp } from "@server/app"
import { FreewindFsIndexClient } from "@server/fs-index/client"
import sharp from "sharp"
import { afterEach, describe, expect, it } from "vitest"
import { resolveMediaFolderPath } from "./handlers"
import { MediaStore } from "./store"
import { LifoAbortableQueue } from "./thumb-queue"
import {
  DEFAULT_THUMB_MAX_EDGE,
  isThumbQueueBusy,
  resolveThumbConcurrency,
  waitThumbQueueIdle,
} from "./transfer"

const tempDirs: string[] = []
const servers: http.Server[] = []
const originalTrashDir = process.env.HOSTDECK_TRASH_DIR
const originalThumbCacheDir = process.env.HOSTDECK_THUMB_CACHE_DIR

const createTempDir = (prefix: string): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const listenApp = (app: ReturnType<typeof createApp>): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = http.createServer(getRequestListener(app.fetch))
    servers.push(server)
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port)
    })
    server.on("error", reject)
  })

afterEach(async () => {
  if (originalTrashDir === undefined) {
    delete process.env.HOSTDECK_TRASH_DIR
  } else {
    process.env.HOSTDECK_TRASH_DIR = originalTrashDir
  }
  if (originalThumbCacheDir === undefined) {
    delete process.env.HOSTDECK_THUMB_CACHE_DIR
  } else {
    process.env.HOSTDECK_THUMB_CACHE_DIR = originalThumbCacheDir
  }
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )
  )
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("media library endpoints", () => {
  it("支持统一配置目录并同时扫描图片/视频/音乐、Range 流式读取、上传与删除", async () => {
    const dbDir = createTempDir("cm-media-db-")
    const mediaDir = realpathSync(createTempDir("cm-media-files-"))
    mkdirSync(path.join(mediaDir, "sub"), { recursive: true })
    writeFileSync(path.join(mediaDir, "song.mp3"), "0123456789abcdef")
    writeFileSync(path.join(mediaDir, "sub", "nested.flac"), "nested-audio")
    writeFileSync(path.join(mediaDir, "movie.mp4"), "video-bytes")
    writeFileSync(
      path.join(mediaDir, "icon.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    )

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    const fsIndex = new FreewindFsIndexClient({
      dataDir: createTempDir("cm-media-fsidx-"),
    })
    const app = createApp({ initializeBusiness: false, media: store, fsIndex })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const headers = {
      "Content-Type": "application/json",
    }

    // 1. 统一添加媒体目录
    const addFolder = await fetch(`${base}/api/media/folders`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: mediaDir, label: "测试媒体库" }),
    })
    expect(addFolder.status).toBe(201)
    const folder = (await addFolder.json()) as { id: string }

    // 索引未建立时应拒绝直接扫盘并提示先重建索引
    const unreadyScanRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers,
    })
    expect(unreadyScanRes.status).toBe(400)

    // 建立 freewind-fs-index 索引后，扫描一次找出三种媒体文件
    await fsIndex.updateConfig({
      roots: [mediaDir],
      exclude: "",
      respect_gitignore: false,
      workers: 2,
      default_search_limit: 50,
    })
    await fsIndex.update({ full: true })

    const scanRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers,
    })
    expect(scanRes.status).toBe(200)
    const scanBody = (await scanRes.json()) as {
      counts: { photos: number; videos: number; music: number }
      items: { id: string; name: string; kind: string }[]
    }
    expect(scanBody.counts).toEqual({ photos: 1, videos: 1, music: 2 })
    expect(scanBody.items.map((i) => i.name).sort()).toEqual([
      "icon.svg",
      "movie.mp4",
      "nested.flac",
      "song.mp3",
    ])

    // 1.5 验证「扫描全部」直接从 fs-index 返回目录树，且不修改已添加目录
    const discoverRes = await fetch(`${base}/api/media/discover`, {
      headers,
    })
    expect(discoverRes.status).toBe(200)
    const discoverBody = (await discoverRes.json()) as {
      totalFiles: number
      dirs: { path: string; totalCount: number; alreadyAdded: boolean }[]
    }
    expect(discoverBody.totalFiles).toBe(4)
    expect(
      discoverBody.dirs.some((d) => d.alreadyAdded && d.totalCount === 4)
    ).toBe(true)

    // 1.6 验证流式扫描 SSE 端点：先推送 batch 再推送 result，且流式落库
    const streamRes = await fetch(`${base}/api/media/scan/stream`, {
      method: "POST",
      headers: { Accept: "text/event-stream" },
    })
    expect(streamRes.status).toBe(200)
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream")
    const rawSse = await streamRes.text()
    const sseEvents = rawSse
      .split("\n\n")
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => {
        let event = "message"
        const dataLines: string[] = []
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim()
          else if (line.startsWith("data:"))
            dataLines.push(line.slice(5).trimStart())
        }
        return {
          event,
          data: JSON.parse(dataLines.join("\n")) as Record<string, unknown>,
        }
      })
    const batchEvents = sseEvents.filter((e) => e.event === "batch")
    const resultEvent = sseEvents.find((e) => e.event === "result")
    expect(batchEvents.length).toBeGreaterThan(0)
    const streamedNames = batchEvents
      .flatMap((e) => (e.data.items as { name: string }[]).map((i) => i.name))
      .sort()
    expect(streamedNames).toEqual([
      "icon.svg",
      "movie.mp4",
      "nested.flac",
      "song.mp3",
    ])

    // 1.7 媒体目录新增文件后不手动 update，直接触发 /api/media/scan 应自动更新目录索引并扫出新文件
    writeFileSync(path.join(mediaDir, "fresh.svg"), "<svg/>")
    const rescanRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers,
    })
    expect(rescanRes.status).toBe(200)
    const rescanBody = (await rescanRes.json()) as {
      counts: Record<string, number>
      items: { name: string }[]
    }
    expect(rescanBody.counts.photos).toBe(2)
    expect(rescanBody.items.some((i) => i.name === "fresh.svg")).toBe(true)
    // 1.8 指定子目录 dirPath + forceProbe 局部更新索引并仅返回该子目录条目
    const subDir = path.join(mediaDir, "sub")
    writeFileSync(path.join(subDir, "sub-fresh.svg"), "<svg/>")
    const subScanRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ dirPath: subDir, forceProbe: true }),
    })
    expect(subScanRes.status).toBe(200)
    const subScanBody = (await subScanRes.json()) as {
      items: { name: string }[]
    }
    expect(subScanBody.items.map((i) => i.name).sort()).toEqual([
      "nested.flac",
      "sub-fresh.svg",
    ])
    const invalidDirRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ dirPath: "/tmp/not-in-media-lib" }),
    })
    expect(invalidDirRes.status).toBe(400)

    // 清理新增文件并同步索引，避免影响后续断言
    rmSync(path.join(mediaDir, "fresh.svg"))
    rmSync(path.join(subDir, "sub-fresh.svg"))
    await fetch(`${base}/api/media/scan`, { method: "POST", headers })
    expect(resultEvent?.data.scannedCount).toBe(4)
    expect(resultEvent?.data.counts).toEqual({ photos: 1, videos: 1, music: 2 })

    // 2. 验证 Range 分段流式响应（206 Partial Content）
    const songId = scanBody.items.find((i) => i.name === "song.mp3")?.id ?? ""
    const rangeRes = await fetch(`${base}/api/media/stream/${songId}`, {
      headers: {
        Range: "bytes=2-5",
      },
    })
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get("content-range")).toBe("bytes 2-5/16")
    expect(await rangeRes.text()).toBe("2345")

    // 3. 上传一首新歌并删除
    const uploadRes = await fetch(
      `${base}/api/media/upload?folderId=${folder.id}&fileName=new.mp3`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
        },
        body: "new-audio-data",
      }
    )
    expect(uploadRes.status).toBe(201)
    const uploaded = (await uploadRes.json()) as {
      id: string
      name: string
      kind: string
    }
    expect(uploaded.name).toBe("new.mp3")
    expect(uploaded.kind).toBe("music")

    const delRes = await fetch(`${base}/api/media/items/delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: [uploaded.id] }),
    })
    expect(delRes.status).toBe(200)
    const delBody = (await delRes.json()) as {
      deletedIds: string[]
      message: string
    }
    expect(delBody.deletedIds).toEqual([uploaded.id])
    expect(delBody.message).toContain("已回收")
    // 默认回收：仅打「回收」标记，文件仍保留在原目录
    expect(existsSync(path.join(mediaDir, "new.mp3"))).toBe(true)

    // 显式 permanent=true 走真实永久删除（从磁盘移除）
    const permUploadRes = await fetch(
      `${base}/api/media/upload?folderId=${folder.id}&fileName=perm.mp3`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: "perm-audio",
      }
    )
    expect(permUploadRes.status).toBe(201)
    const permUploaded = (await permUploadRes.json()) as { id: string }
    const permDelRes = await fetch(`${base}/api/media/items/delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: [permUploaded.id], permanent: true }),
    })
    expect(permDelRes.status).toBe(200)
    const permDelBody = (await permDelRes.json()) as {
      deletedIds: string[]
      message: string
    }
    expect(permDelBody.deletedIds).toEqual([permUploaded.id])
    expect(permDelBody.message).toContain("已永久删除")
    expect(existsSync(path.join(mediaDir, "perm.mp3"))).toBe(false)

    // 4. 删除子目录：拒绝删除已配置根目录，默认仅将目录下媒体标记为回收，permanent=true 才从磁盘删除
    const delRootRes = await fetch(`${base}/api/media/directories/delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dirPath: mediaDir }),
    })
    expect(delRootRes.status).toBe(403)

    const subDirPath = path.join(mediaDir, "sub")
    const delDirRes = await fetch(`${base}/api/media/directories/delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ dirPath: subDirPath }),
    })
    expect(delDirRes.status).toBe(200)
    const delDirBody = (await delDirRes.json()) as {
      deletedDirPath: string
      removedItemCount: number
    }
    expect(delDirBody.deletedDirPath).toBe(subDirPath)
    expect(delDirBody.removedItemCount).toBe(1)
    expect(existsSync(subDirPath)).toBe(true)

    await fsIndex.update({ full: true })
    const libRes = await fetch(`${base}/api/media`, { headers })
    expect(libRes.status).toBe(200)
    const libBody = (await libRes.json()) as {
      items: { name: string; trashed: boolean }[]
    }
    expect(libBody.items.find((i) => i.name === "nested.flac")?.trashed).toBe(
      true
    )

    store.close()
  })

  it("resolveMediaFolderPath 正确展开 ~ 开头的目录路径", () => {
    expect(resolveMediaFolderPath("~", "/Users/tester")).toBe("/Users/tester")
    expect(resolveMediaFolderPath("~/Downloads/云下载", "/Users/tester")).toBe(
      "/Users/tester/Downloads/云下载"
    )
    expect(resolveMediaFolderPath("  ~/Pictures/  ", "/Users/tester")).toBe(
      "/Users/tester/Pictures"
    )
    expect(resolveMediaFolderPath("/Volumes/Media", "/Users/tester")).toBe(
      "/Volumes/Media"
    )
  })

  it("支持 capabilities、folders 统计、directories 浏览、items/query 分页排序与单条详情", async () => {
    const dbDir = createTempDir("cm-media-v2-db-")
    const mediaDir = realpathSync(createTempDir("cm-media-v2-files-"))
    const moviesDir = path.join(mediaDir, "movies")
    const nestedMoviesDir = path.join(moviesDir, "series")
    const photosDir = path.join(mediaDir, "photos")
    mkdirSync(nestedMoviesDir, { recursive: true })
    mkdirSync(photosDir, { recursive: true })

    writeFileSync(path.join(moviesDir, "alpha.mp4"), "a".repeat(100))
    writeFileSync(path.join(nestedMoviesDir, "beta.mkv"), "b".repeat(300))
    writeFileSync(path.join(nestedMoviesDir, "gamma.mp4"), "c".repeat(200))
    writeFileSync(path.join(photosDir, "cover.svg"), "<svg/>")
    writeFileSync(path.join(mediaDir, "track.mp3"), "m".repeat(50))

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    const fsIndex = new FreewindFsIndexClient({
      dataDir: createTempDir("cm-media-v2-fsidx-"),
    })
    const app = createApp({ initializeBusiness: false, media: store, fsIndex })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const jsonHeaders = { "Content-Type": "application/json" }

    // 1. 索引未就绪时 capabilities 正常返回 fsIndexReady=false
    const capUnready = await fetch(`${base}/api/media/capabilities`)
    expect(capUnready.status).toBe(200)
    const capUnreadyBody = (await capUnready.json()) as {
      apiVersion: number
      fsIndexReady: boolean
      folderCount: number
      capabilities: {
        rangeStream: boolean
        thumbResize: boolean
        ffprobe: boolean
      }
    }
    expect(capUnreadyBody.apiVersion).toBe(1)
    expect(capUnreadyBody.fsIndexReady).toBe(false)
    expect(capUnreadyBody.folderCount).toBe(0)
    expect(capUnreadyBody.capabilities.rangeStream).toBe(true)
    expect(capUnreadyBody.capabilities.thumbResize).toBe(true)

    // 添加媒体根目录并建索引
    const addRes = await fetch(`${base}/api/media/folders`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ path: mediaDir, label: "片库" }),
    })
    expect(addRes.status).toBe(201)
    const folder = (await addRes.json()) as { id: string }

    await fsIndex.updateConfig({
      roots: [mediaDir],
      exclude: "",
      respect_gitignore: false,
      workers: 2,
      default_search_limit: 50,
    })
    await fsIndex.update({ full: true })

    // 写入部分媒体派生元数据缓存，验证详情与 duration 排序复用本地 media_meta 表
    const alphaPath = path.join(moviesDir, "alpha.mp4")
    const betaPath = path.join(nestedMoviesDir, "beta.mkv")
    const alphaStat = statSync(alphaPath)
    const betaStat = statSync(betaPath)
    store.upsertMetaBatch([
      {
        path: alphaPath,
        size: alphaStat.size,
        mtimeMs: Math.floor(alphaStat.mtimeMs),
        width: 1920,
        height: 1080,
        durationSec: 120,
        detailProbed: true,
        probe: {
          videoCodec: "h264",
          audioCodec: "aac",
          container: "mov,mp4",
          bitrate: 2_500_000,
          fps: 30,
          hasAudio: true,
        },
      },
      {
        path: betaPath,
        size: betaStat.size,
        mtimeMs: Math.floor(betaStat.mtimeMs),
        width: null,
        height: null,
        durationSec: 300,
      },
    ])
    // 指纹不匹配时自动视为过期，不返回旧元数据
    expect(
      store.getMeta(alphaPath, alphaStat.size + 1, alphaStat.mtimeMs)
    ).toBeNull()

    // 2. capabilities 反映就绪状态
    const capReady = await fetch(`${base}/api/media/capabilities`)
    expect(capReady.status).toBe(200)
    const capReadyBody = (await capReady.json()) as {
      fsIndexReady: boolean
      folderCount: number
      lastScannedAt: number | null
    }
    expect(capReadyBody.fsIndexReady).toBe(true)
    expect(capReadyBody.folderCount).toBe(1)
    expect(capReadyBody.lastScannedAt).not.toBeNull()

    // 3. GET /api/media/folders 返回分类计数与总大小
    const foldersRes = await fetch(`${base}/api/media/folders`)
    expect(foldersRes.status).toBe(200)
    const foldersBody = (await foldersRes.json()) as {
      folders: {
        id: string
        counts: { videos: number; photos: number; audio: number }
        totalSize: number
      }[]
    }
    expect(foldersBody.folders).toHaveLength(1)
    expect(foldersBody.folders[0]?.id).toBe(folder.id)
    expect(foldersBody.folders[0]?.counts).toEqual({
      videos: 3,
      photos: 1,
      audio: 1,
    })
    expect(foldersBody.folders[0]?.totalSize).toBe(100 + 300 + 200 + 6 + 50)

    // 4. GET /api/media/directories 支持 kind=videos、flat 与 parentPath 过滤
    const flatVideoDirsRes = await fetch(
      `${base}/api/media/directories?kind=videos&flat=true`
    )
    expect(flatVideoDirsRes.status).toBe(200)
    const flatVideoDirs = (await flatVideoDirsRes.json()) as {
      directories: {
        path: string
        directCount: number
        totalCount: number
        coverItemId: string | null
      }[]
    }
    expect(flatVideoDirs.directories.map((d) => d.path)).toEqual([
      moviesDir,
      nestedMoviesDir,
    ])
    expect(flatVideoDirs.directories[0]?.directCount).toBe(1)
    expect(flatVideoDirs.directories[0]?.totalCount).toBe(3)
    expect(flatVideoDirs.directories[0]?.coverItemId).not.toBeNull()
    expect(flatVideoDirs.directories[1]?.directCount).toBe(2)

    const childDirsRes = await fetch(
      `${base}/api/media/directories?kind=videos&parentPath=${encodeURIComponent(moviesDir)}`
    )
    expect(childDirsRes.status).toBe(200)
    const childDirs = (await childDirsRes.json()) as {
      directories: { path: string }[]
    }
    expect(childDirs.directories.map((d) => d.path)).toEqual([nestedMoviesDir])

    const invalidParentRes = await fetch(
      `${base}/api/media/directories?parentPath=${encodeURIComponent("/tmp/outside-dir")}`
    )
    expect(invalidParentRes.status).toBe(400)

    const missingFolderRes = await fetch(
      `${base}/api/media/directories?folderId=non-existent`
    )
    expect(missingFolderRes.status).toBe(404)

    // 5. POST /api/media/items/basic（轻量全量列表）+ POST /api/media/items/batch（批量属性）
    const basicRes = await fetch(`${base}/api/media/items/basic`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        kinds: ["videos"],
        dirs: [moviesDir],
        recursive: true,
      }),
    })
    expect(basicRes.status).toBe(200)
    const basicBody = (await basicRes.json()) as {
      items: {
        id: string
        name: string
        dirPath: string
        size: number
        mtimeMs: number
        streamPath: string
        thumbPath: string
      }[]
      total: number
    }
    expect(basicBody.total).toBe(3)
    const betaBasic = basicBody.items.find((i) => i.name === "beta.mkv")
    expect(betaBasic?.dirPath).toBe(nestedMoviesDir)
    expect(betaBasic?.streamPath).toMatch(/^\/api\/media\/stream\//)
    expect(betaBasic?.thumbPath).toMatch(/^\/api\/media\/thumb\//)

    // recursive=false 只返回 moviesDir 直接子文件
    const nonRecursiveRes = await fetch(`${base}/api/media/items/basic`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        kinds: ["videos"],
        dirs: [moviesDir],
        recursive: false,
      }),
    })
    expect(nonRecursiveRes.status).toBe(200)
    const nonRecursive = (await nonRecursiveRes.json()) as {
      items: { name: string }[]
      total: number
    }
    expect(nonRecursive.total).toBe(1)
    expect(nonRecursive.items.map((i) => i.name)).toEqual(["alpha.mp4"])

    // POST /api/media/items/batch 一次批量查询宽高、时长与收藏
    const batchRes = await fetch(`${base}/api/media/items/batch`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        items: basicBody.items.map((i) => ({
          id: i.id,
          size: i.size,
          mtimeMs: i.mtimeMs,
        })),
      }),
    })
    expect(batchRes.status).toBe(200)
    const batchBody = (await batchRes.json()) as {
      items: {
        id: string
        width: number | null
        height: number | null
        durationSec: number | null
        favorite: boolean
      }[]
    }
    const batchById = new Map(batchBody.items.map((i) => [i.id, i]))
    const alphaBasic = basicBody.items.find((i) => i.name === "alpha.mp4")
    const gammaBasic = basicBody.items.find((i) => i.name === "gamma.mp4")
    expect(batchById.get(betaBasic?.id ?? "")?.durationSec).toBe(300)
    expect(batchById.get(alphaBasic?.id ?? "")?.durationSec).toBe(120)
    expect(batchById.get(gammaBasic?.id ?? "")?.durationSec).toBeNull()

    // 越界目录拒绝查询
    const outsideQueryRes = await fetch(`${base}/api/media/items/basic`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ dirs: ["/tmp/outside-root"] }),
    })
    expect(outsideQueryRes.status).toBe(400)

    // 6. GET /api/media/items/:itemId 详情与缓存的 probe 元信息
    const alphaItem = alphaBasic
    expect(alphaItem).toBeDefined()
    const detailRes = await fetch(
      `${base}/api/media/items/${encodeURIComponent(alphaItem?.id ?? "")}`
    )
    expect(detailRes.status).toBe(200)
    const detailBody = (await detailRes.json()) as {
      item: { id: string; name: string; width: number | null }
      probe: {
        videoCodec: string | null
        audioCodec: string | null
        fps: number | null
        hasAudio: boolean
      } | null
    }
    expect(detailBody.item.name).toBe("alpha.mp4")
    expect(detailBody.item.width).toBe(1920)
    expect(detailBody.probe).toEqual({
      videoCodec: "h264",
      audioCodec: "aac",
      container: "mov,mp4",
      bitrate: 2_500_000,
      fps: 30,
      hasAudio: true,
    })

    const missingDetailRes = await fetch(
      `${base}/api/media/items/${encodeURIComponent(Buffer.from("/tmp/not-allowed.mp4").toString("base64url"))}`
    )
    expect(missingDetailRes.status).toBe(404)

    // 7. HEAD / GET stream（ETag / Last-Modified / Range / suffix Range / 416 / 304）
    const alphaStreamUrl = `${base}/api/media/stream/${encodeURIComponent(alphaItem?.id ?? "")}`
    const headRes = await fetch(alphaStreamUrl, { method: "HEAD" })
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("accept-ranges")).toBe("bytes")
    expect(headRes.headers.get("content-length")).toBe("100")
    expect(headRes.headers.get("content-type")).toBe("video/mp4")
    expect(headRes.headers.get("cache-control")).toBe("private, max-age=86400")
    const etag = headRes.headers.get("etag")
    expect(etag).toBeTruthy()
    expect(headRes.headers.get("last-modified")).toBeTruthy()
    expect(await headRes.text()).toBe("")

    const notModifiedRes = await fetch(alphaStreamUrl, {
      headers: { "If-None-Match": etag ?? "" },
    })
    expect(notModifiedRes.status).toBe(304)

    const headRangeRes = await fetch(alphaStreamUrl, {
      method: "HEAD",
      headers: { Range: "bytes=0-9" },
    })
    expect(headRangeRes.status).toBe(206)
    expect(headRangeRes.headers.get("content-range")).toBe("bytes 0-9/100")
    expect(headRangeRes.headers.get("content-length")).toBe("10")
    expect(await headRangeRes.text()).toBe("")

    const suffixRangeRes = await fetch(alphaStreamUrl, {
      headers: { Range: "bytes=-10" },
    })
    expect(suffixRangeRes.status).toBe(206)
    expect(suffixRangeRes.headers.get("content-range")).toBe("bytes 90-99/100")
    expect((await suffixRangeRes.text()).length).toBe(10)

    const invalidRangeRes = await fetch(alphaStreamUrl, {
      headers: { Range: "bytes=500-600" },
    })
    expect(invalidRangeRes.status).toBe(416)
    expect(invalidRangeRes.headers.get("content-range")).toBe("bytes */100")

    const fullStreamRes = await fetch(alphaStreamUrl)
    expect(fullStreamRes.status).toBe(200)
    expect(fullStreamRes.headers.get("cache-control")).toBe(
      "private, max-age=86400"
    )
    expect((await fullStreamRes.text()).length).toBe(100)

    expect(suffixRangeRes.headers.get("cache-control")).toBe(
      "private, max-age=86400"
    )

    // 附件下载不带长缓存头，避免下载链接被浏览器长期缓存
    const downloadRes = await fetch(`${alphaStreamUrl}?download=1`)
    expect(downloadRes.status).toBe(200)
    expect(downloadRes.headers.get("content-disposition")).toContain(
      "attachment"
    )
    expect(downloadRes.headers.get("cache-control")).toBeNull()
    expect((await downloadRes.text()).length).toBe(100)

    // 8. thumb ETag / Cache-Control / 304
    const svgItemId = Buffer.from(path.join(photosDir, "cover.svg")).toString(
      "base64url"
    )
    const thumbRes = await fetch(
      `${base}/api/media/thumb/${encodeURIComponent(svgItemId)}`
    )
    expect(thumbRes.status).toBe(200)
    expect(thumbRes.headers.get("cache-control")).toBe("private, max-age=86400")
    const thumbEtag = thumbRes.headers.get("etag")
    expect(thumbEtag).toBeTruthy()
    const thumb304 = await fetch(
      `${base}/api/media/thumb/${encodeURIComponent(svgItemId)}`,
      { headers: { "If-None-Match": thumbEtag ?? "" } }
    )
    expect(thumb304.status).toBe(304)

    // 9. sharp 默认按 320px 最大边长生成保持比例的 JPEG 缩略图，且支持配置修改与缓存清理
    process.env.HOSTDECK_THUMB_CACHE_DIR = createTempDir("cm-media-thumbs-")
    const settingsInitRes = await fetch(`${base}/api/media/settings`)
    expect(settingsInitRes.status).toBe(200)
    const settingsInit = (await settingsInitRes.json()) as {
      thumbSize: number
      thumbCache: { dir: string; fileCount: number; totalBytes: number }
    }
    expect(settingsInit.thumbSize).toBe(DEFAULT_THUMB_MAX_EDGE)

    const widePngPath = path.join(photosDir, "wide-sample.png")
    await sharp({
      create: {
        width: 640,
        height: 320,
        channels: 3,
        background: { r: 64, g: 128, b: 220 },
      },
    })
      .png()
      .toFile(widePngPath)
    const wideItemId = Buffer.from(widePngPath).toString("base64url")
    const wideThumbRes = await fetch(
      `${base}/api/media/thumb/${encodeURIComponent(wideItemId)}`
    )
    expect(wideThumbRes.status).toBe(200)
    expect(wideThumbRes.headers.get("content-type")).toBe("image/jpeg")
    const wideThumbBuf = Buffer.from(await wideThumbRes.arrayBuffer())
    const wideMeta = await sharp(wideThumbBuf).metadata()
    expect(wideMeta.width).toBe(320)
    expect(wideMeta.height).toBe(160)

    // 修改缩略图边长为 200 后按新尺寸生成
    const patchRes = await fetch(`${base}/api/media/settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ thumbSize: 200 }),
    })
    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as {
      thumbSize: number
      thumbCache: { fileCount: number; totalBytes: number }
    }
    expect(patched.thumbSize).toBe(200)
    expect(patched.thumbCache.fileCount).toBeGreaterThanOrEqual(1)

    const resizedThumbRes = await fetch(
      `${base}/api/media/thumb/${encodeURIComponent(wideItemId)}`
    )
    expect(resizedThumbRes.status).toBe(200)
    const resizedMeta = await sharp(
      Buffer.from(await resizedThumbRes.arrayBuffer())
    ).metadata()
    expect(resizedMeta.width).toBe(200)
    expect(resizedMeta.height).toBe(100)

    // 查看缩略图缓存列表、直接读取单张缓存文件并删除单张
    const listThumbsRes = await fetch(`${base}/api/media/thumbs`)
    expect(listThumbsRes.status).toBe(200)
    const thumbList = (await listThumbsRes.json()) as {
      fileCount: number
      totalBytes: number
      items: Array<{
        name: string
        kind: string
        edge: number | null
        size: number
      }>
    }
    expect(thumbList.fileCount).toBe(2)
    expect(
      thumbList.items
        .map((item) => item.edge)
        .sort((a, b) => (a ?? 0) - (b ?? 0))
    ).toEqual([200, 320])
    const firstThumbName = thumbList.items[0]?.name ?? ""
    const rawThumbRes = await fetch(
      `${base}/api/media/thumbs/file/${encodeURIComponent(firstThumbName)}`
    )
    expect(rawThumbRes.status).toBe(200)
    expect(rawThumbRes.headers.get("content-type")).toBe("image/jpeg")

    const delOneRes = await fetch(
      `${base}/api/media/thumbs/${encodeURIComponent(firstThumbName)}`,
      { method: "DELETE" }
    )
    expect(delOneRes.status).toBe(200)
    const delOne = (await delOneRes.json()) as { deletedCount: number }
    expect(delOne.deletedCount).toBe(1)

    // 清空剩余缩略图缓存
    const clearRes = await fetch(`${base}/api/media/thumbs`, {
      method: "DELETE",
    })
    expect(clearRes.status).toBe(200)
    const cleared = (await clearRes.json()) as {
      deletedCount: number
      freedBytes: number
    }
    expect(cleared.deletedCount).toBe(1)
    expect(cleared.freedBytes).toBeGreaterThan(0)

    store.close()
  })

  it("缩略图并发数按核数动态计算，队列支持 LIFO 优先、去重与取消", async () => {
    expect(resolveThumbConcurrency(1)).toBe(1)
    expect(resolveThumbConcurrency(4)).toBe(2)
    expect(resolveThumbConcurrency(8)).toBe(4)
    expect(resolveThumbConcurrency(16)).toBe(6)

    const queue = new LifoAbortableQueue<string>(1)
    const started: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const p1 = queue.enqueue("k1", async () => {
      started.push("k1")
      await firstGate
      return "v1"
    })
    const p2 = queue.enqueue("k2", async () => {
      started.push("k2")
      return "v2"
    })
    const p3 = queue.enqueue("k3", async () => {
      started.push("k3")
      return "v3"
    })

    // 排队中的任务取消后应直接丢弃，不进入执行
    const cancelCtrl = new AbortController()
    const pCanceled = queue.enqueue(
      "k-canceled",
      async () => {
        started.push("k-canceled")
        return "never"
      },
      cancelCtrl.signal
    )
    cancelCtrl.abort()
    await expect(pCanceled).rejects.toThrow("缩略图生成已取消")

    // k1 释放后，栈顶 k3 应先于 k2 执行（LIFO）
    releaseFirst()
    expect(await Promise.all([p1, p2, p3])).toEqual(["v1", "v2", "v3"])
    expect(started).toEqual(["k1", "k3", "k2"])

    // 同 key 去重：只有一个等待者取消时不应中断底层任务；全部取消才中断
    let activeAborted = false
    const ctrlA = new AbortController()
    const ctrlB = new AbortController()
    const runA = queue.enqueue(
      "shared",
      async (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            activeAborted = true
            reject(new Error("aborted"))
          })
        }),
      ctrlA.signal
    )
    const runB = queue.enqueue(
      "shared",
      async () => "should-reuse",
      ctrlB.signal
    )
    ctrlA.abort()
    await expect(runA).rejects.toThrow("缩略图生成已取消")
    expect(activeAborted).toBe(false)

    ctrlB.abort()
    await expect(runB).rejects.toThrow("缩略图生成已取消")
    expect(activeAborted).toBe(true)

    // suspend 期间暂停派发新任务并保持 isBusy，resume 后立即恢复派发与空闲通知
    queue.suspend()
    expect(queue.isSuspended).toBe(true)
    expect(queue.isBusy).toBe(true)
    let suspendedStarted = false
    const pSuspended = queue.enqueue("after-suspend", async () => {
      suspendedStarted = true
      return "ok"
    })
    let idleResolved = false
    const idlePromise = queue.waitUntilIdle().then(() => {
      idleResolved = true
    })
    await Promise.resolve()
    expect(suspendedStarted).toBe(false)
    expect(idleResolved).toBe(false)

    queue.resume()
    expect(await pSuspended).toBe("ok")
    await idlePromise
    expect(queue.isSuspended).toBe(false)
    expect(queue.isBusy).toBe(false)
    expect(idleResolved).toBe(true)
  })

  it("原图流式传输期间暂停缩略图队列，流结束或客户端断开后恢复", async () => {
    const dbDir = createTempDir("cm-media-stream-db-")
    const mediaDir = realpathSync(createTempDir("cm-media-stream-files-"))
    // 足够大以在客户端不读取响应体时触发背压，让流式响应保持活跃
    writeFileSync(
      path.join(mediaDir, "big.mp4"),
      Buffer.alloc(32 * 1024 * 1024, 1)
    )

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    const fsIndex = new FreewindFsIndexClient({
      dataDir: createTempDir("cm-media-stream-fsidx-"),
    })
    await fsIndex.updateConfig({
      roots: [mediaDir],
      exclude: "",
      respect_gitignore: false,
      workers: 2,
      default_search_limit: 50,
    })
    await fsIndex.update({ full: true })

    const app = createApp({ initializeBusiness: false, media: store, fsIndex })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const headers = { "Content-Type": "application/json" }
    const addFolderRes = await fetch(`${base}/api/media/folders`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: mediaDir, label: "流式测试" }),
    })
    expect(addFolderRes.status).toBe(201)
    const scanRes = await fetch(`${base}/api/media/scan`, {
      method: "POST",
      headers,
    })
    expect(scanRes.status).toBe(200)
    const scanBody = (await scanRes.json()) as {
      items: { id: string; name: string }[]
    }
    const bigItem = scanBody.items.find((item) => item.name === "big.mp4")
    expect(bigItem).toBeDefined()
    const streamUrl = `${base}/api/media/stream/${encodeURIComponent(bigItem?.id ?? "")}`

    await waitThumbQueueIdle(AbortSignal.timeout(5000))
    expect(isThumbQueueBusy()).toBe(false)

    // 响应体尚未消费期间队列保持暂停，后台缩略图预热会礼让等待
    const activeRes = await fetch(streamUrl)
    expect(activeRes.status).toBe(200)
    expect(activeRes.headers.get("cache-control")).toBe(
      "private, max-age=86400"
    )
    expect(isThumbQueueBusy()).toBe(true)

    // 客户端断开时通过 cleanup 精确恢复队列
    await activeRes.body?.cancel()
    await waitThumbQueueIdle(AbortSignal.timeout(5000))
    expect(isThumbQueueBusy()).toBe(false)

    // Range 流正常读完后也恢复队列
    const rangeRes = await fetch(streamUrl, {
      headers: { Range: "bytes=0-1023" },
    })
    expect(rangeRes.status).toBe(206)
    expect((await rangeRes.arrayBuffer()).byteLength).toBe(1024)
    await waitThumbQueueIdle(AbortSignal.timeout(5000))
    expect(isThumbQueueBusy()).toBe(false)

    store.close()
  })

  it("支持通过「回收」标记查看媒体回收站、取消标记恢复并永久删除文件", async () => {
    const dbDir = createTempDir("cm-media-trash-db-")
    const mediaDir = realpathSync(createTempDir("cm-media-trash-view-"))
    const photoPath = path.join(mediaDir, "deleted.jpg")
    const videoPath = path.join(mediaDir, "deleted.mp4")
    writeFileSync(photoPath, "fake-jpg-bytes")
    writeFileSync(videoPath, "fake-mp4-bytes")

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    store.addFolder(mediaDir, "媒体目录")
    const fsIndex = new FreewindFsIndexClient({
      dataDir: createTempDir("cm-media-trash-fsidx-"),
    })
    await fsIndex.updateConfig({
      roots: [mediaDir],
      exclude: "",
      respect_gitignore: false,
      workers: 2,
      default_search_limit: 50,
    })
    await fsIndex.update({ full: true })

    const app = createApp({ initializeBusiness: false, media: store, fsIndex })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`

    const libRes = await fetch(`${base}/api/media`)
    const libBody = (await libRes.json()) as {
      items: { id: string; name: string; trashed: boolean }[]
    }
    const photoItem = libBody.items.find((item) => item.name === "deleted.jpg")
    const videoItem = libBody.items.find((item) => item.name === "deleted.mp4")
    expect(photoItem).toBeDefined()
    expect(videoItem).toBeDefined()

    // 打「回收」标记（文件保留在原目录）
    const markRes = await fetch(`${base}/api/media/items/trash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ids: [photoItem?.id, videoItem?.id],
        trashed: true,
      }),
    })
    expect(markRes.status).toBe(200)
    expect(existsSync(photoPath)).toBe(true)

    const trashRes = await fetch(`${base}/api/media/trash`)
    expect(trashRes.status).toBe(200)
    const trashBody = (await trashRes.json()) as {
      items: {
        id: string
        name: string
        streamPath: string
        trashed: boolean
      }[]
    }
    expect(trashBody.items.map((item) => item.name).sort()).toEqual([
      "deleted.jpg",
      "deleted.mp4",
    ])
    expect(trashBody.items.every((item) => item.trashed)).toBe(true)

    // 取消回收标记（恢复）
    const restoreRes = await fetch(`${base}/api/media/items/trash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [videoItem?.id], trashed: false }),
    })
    expect(restoreRes.status).toBe(200)

    const trashAfterRestore = (await (
      await fetch(`${base}/api/media/trash`)
    ).json()) as { items: { name: string }[] }
    expect(trashAfterRestore.items.map((item) => item.name)).toEqual([
      "deleted.jpg",
    ])

    // 回收站中的媒体文件仍可直接通过 stream 接口读取
    const streamRes = await fetch(
      `${base}${trashBody.items.find((item) => item.name === "deleted.jpg")?.streamPath}`
    )
    expect(streamRes.status).toBe(200)
    expect(await streamRes.text()).toBe("fake-jpg-bytes")

    // 显式 permanent=true 永久删除文件并同步清除回收标记
    const permRes = await fetch(`${base}/api/media/items/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [photoItem?.id], permanent: true }),
    })
    expect(permRes.status).toBe(200)
    const permBody = (await permRes.json()) as {
      deletedIds: string[]
      failed: { id: string; reason: string }[]
    }
    expect(permBody.deletedIds).toEqual([photoItem?.id])
    expect(permBody.failed).toEqual([])
    expect(existsSync(photoPath)).toBe(false)
    expect(store.isTrashed(photoPath)).toBe(false)

    store.close()
  })
})
