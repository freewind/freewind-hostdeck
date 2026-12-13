import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { getRequestListener } from "@hono/node-server"
import { createApp } from "@server/app"
import { FreewindFsIndexClient } from "@server/fs-index/client"
import { afterEach, describe, expect, it } from "vitest"
import { resolveMediaFolderPath } from "./handlers"
import { MediaStore } from "./store"

const tempDirs: string[] = []
const servers: http.Server[] = []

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
      fold: [],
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
    const delBody = (await delRes.json()) as { deletedIds: string[] }
    expect(delBody.deletedIds).toEqual([uploaded.id])

    // 4. 删除子目录：拒绝删除已配置根目录，允许删除内部子目录并同步清理缓存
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
    expect(existsSync(subDirPath)).toBe(false)

    // 验证 GET /api/media 直接从 fs-index 返回最新列表，已删目录内容已消失
    const libRes = await fetch(`${base}/api/media`, { headers })
    expect(libRes.status).toBe(200)
    const libBody = (await libRes.json()) as { items: { name: string }[] }
    expect(libBody.items.some((i) => i.name === "nested.flac")).toBe(false)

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
})
