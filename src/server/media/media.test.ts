import {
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
import { defaultScanConfig, scanWithNodeWalk } from "@server/fs-index/scanner"
import { FsIndexStore } from "@server/fs-index/store"
import { afterEach, describe, expect, it } from "vitest"
import { MediaStore } from "./store"

const tempDirs: string[] = []
const servers: http.Server[] = []
const originalPassword = process.env.HOSTDECK_PASSWORD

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
  process.env.HOSTDECK_PASSWORD = originalPassword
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
  it("支持配置目录、扫描、HTTP Range 流式读取、上传与删除", async () => {
    process.env.HOSTDECK_PASSWORD = "media-test-password"
    const dbDir = createTempDir("cm-media-db-")
    const mediaDir = realpathSync(createTempDir("cm-media-files-"))
    mkdirSync(path.join(mediaDir, "sub"), { recursive: true })
    writeFileSync(path.join(mediaDir, "song.mp3"), "0123456789abcdef")
    writeFileSync(path.join(mediaDir, "sub", "nested.flac"), "nested-audio")
    writeFileSync(
      path.join(mediaDir, "icon.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    )

    const store = new MediaStore(
      path.join(dbDir, "settings.sqlite3"),
      path.join(dbDir, "cache.sqlite3")
    )
    const fsIndex = new FsIndexStore(createTempDir("cm-media-fsidx-"))
    const app = createApp({ initializeBusiness: false, media: store, fsIndex })
    const port = await listenApp(app)
    const base = `http://127.0.0.1:${port}`
    const headers = {
      Authorization: "Bearer media-test-password",
      "Content-Type": "application/json",
    }

    // 1. 添加音乐目录并扫描
    const addMusicFolder = await fetch(`${base}/api/media/music/folders`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: mediaDir, label: "测试音乐" }),
    })
    expect(addMusicFolder.status).toBe(201)
    const folder = (await addMusicFolder.json()) as { id: string }

    // 索引未建立时应拒绝直接扫盘并提示先重建索引
    const unreadyScanRes = await fetch(`${base}/api/media/music/scan`, {
      method: "POST",
      headers,
    })
    expect(unreadyScanRes.status).toBe(400)

    // 建立 fs-index 快照后，扫描直接从索引递归读取（含子目录）
    const cfg = defaultScanConfig({ root: mediaDir })
    const snap = scanWithNodeWalk(cfg, mediaDir, () => {})
    fsIndex.saveSubtreePatch(snap, { startedAt: 100, builtAt: 101 })

    const scanRes = await fetch(`${base}/api/media/music/scan`, {
      method: "POST",
      headers,
    })
    if (scanRes.status !== 200) console.error(await scanRes.clone().text())
    expect(scanRes.status).toBe(200)
    const scanBody = (await scanRes.json()) as {
      items: { id: string; name: string }[]
    }
    expect(scanBody.items.map((i) => i.name).sort()).toEqual([
      "nested.flac",
      "song.mp3",
    ])

    // 1.5 验证「扫描全部」直接从 fs-index 返回目录树，且不修改已添加目录
    const discoverRes = await fetch(`${base}/api/media/music/discover`, {
      headers,
    })
    expect(discoverRes.status).toBe(200)
    const discoverBody = (await discoverRes.json()) as {
      totalFiles: number
      dirs: { path: string; totalCount: number; alreadyAdded: boolean }[]
    }
    expect(discoverBody.totalFiles).toBeGreaterThanOrEqual(1)
    expect(
      discoverBody.dirs.some((d) => d.alreadyAdded && d.totalCount >= 1)
    ).toBe(true)

    // 2. 验证 Range 分段流式响应（206 Partial Content）
    const songId = scanBody.items.find((i) => i.name === "song.mp3")?.id ?? ""
    const rangeRes = await fetch(`${base}/api/media/music/stream/${songId}`, {
      headers: {
        Authorization: "Bearer media-test-password",
        Range: "bytes=2-5",
      },
    })
    expect(rangeRes.status).toBe(206)
    expect(rangeRes.headers.get("content-range")).toBe("bytes 2-5/16")
    expect(await rangeRes.text()).toBe("2345")

    // 3. 上传一首新歌并删除
    const uploadRes = await fetch(
      `${base}/api/media/music/upload?folderId=${folder.id}&fileName=new.mp3`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer media-test-password",
          "Content-Type": "application/octet-stream",
        },
        body: "new-audio-data",
      }
    )
    expect(uploadRes.status).toBe(201)
    const uploaded = (await uploadRes.json()) as { id: string; name: string }
    expect(uploaded.name).toBe("new.mp3")

    const delRes = await fetch(`${base}/api/media/music/items/delete`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ids: [uploaded.id] }),
    })
    expect(delRes.status).toBe(200)
    const delBody = (await delRes.json()) as { deletedIds: string[] }
    expect(delBody.deletedIds).toEqual([uploaded.id])

    store.close()
  })
})
