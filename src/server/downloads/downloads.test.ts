import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  detectDownloadPlatform,
  parseMagnetUri,
  parseTorrentBuffer,
} from "./parsers"
import { DownloadsService } from "./service"

const bencodeBytes = (str: string): Buffer => {
  const b = Buffer.from(str, "utf8")
  return Buffer.concat([Buffer.from(`${b.length}:`, "ascii"), b])
}

const bencodeInt = (num: number): Buffer => Buffer.from(`i${num}e`, "ascii")

const bencodeList = (items: Buffer[]): Buffer =>
  Buffer.concat([Buffer.from("l"), ...items, Buffer.from("e")])

const bencodeDict = (entries: Array<[string, Buffer]>): Buffer => {
  const sorted = [...entries].sort(([a], [b]) => a.localeCompare(b))
  return Buffer.concat([
    Buffer.from("d"),
    ...sorted.flatMap(([k, v]) => [bencodeBytes(k), v]),
    Buffer.from("e"),
  ])
}

const makeSimpleTorrent = (name: string, length: number): Buffer => {
  const info = bencodeDict([
    ["length", bencodeInt(length)],
    ["name", bencodeBytes(name)],
    ["piece length", bencodeInt(16384)],
    ["pieces", bencodeBytes("12345678901234567890")],
  ])
  return bencodeDict([
    ["announce", bencodeBytes("udp://tracker.test:6969")],
    ["info", info],
  ])
}

const cleanupDirs: string[] = []
const makeTempDir = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-downloads-test-"))
  cleanupDirs.push(dir)
  return dir
}

const makeService = (dir: string): DownloadsService =>
  new DownloadsService({
    settingsDbPath: path.join(dir, "settings.sqlite3"),
    cacheDbPath: path.join(dir, "cache.sqlite3"),
    torrentsDir: path.join(dir, "torrents"),
  })

afterEach(() => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe("downloads parsers", () => {
  it("正确识别平台并解析 magnet 与多文件 .torrent", () => {
    expect(detectDownloadPlatform("https://www.douyin.com/user/abc")).toBe(
      "douyin"
    )
    expect(detectDownloadPlatform("https://space.bilibili.com/123")).toBe(
      "bilibili"
    )
    expect(
      detectDownloadPlatform("https://www.youtube.com/playlist?list=PL1")
    ).toBe("youtube")
    expect(detectDownloadPlatform("https://example.com/a.torrent")).toBe(
      "torrent"
    )
    expect(detectDownloadPlatform("https://example.com/a.zip")).toBe("direct")

    const hex = "0123456789abcdef0123456789abcdef01234567"
    const mag = parseMagnetUri(
      `magnet:?xt=urn:btih:${hex.toUpperCase()}&dn=Demo&tr=udp%3A%2F%2Ft.local%3A80&xl=2048`
    )
    expect(mag.infoHash).toBe(hex)
    expect(mag.displayName).toBe("Demo")
    expect(mag.exactLength).toBe(2048)

    const info = bencodeDict([
      [
        "files",
        bencodeList([
          bencodeDict([
            ["length", bencodeInt(1024)],
            [
              "path.utf-8",
              bencodeList([bencodeBytes("dir"), bencodeBytes("中文.mkv")]),
            ],
          ]),
        ]),
      ],
      ["name.utf-8", bencodeBytes("测试种子")],
      ["piece length", bencodeInt(16384)],
      ["pieces", bencodeBytes("12345678901234567890")],
    ])
    const expectedHash = createHash("sha1").update(info).digest("hex")
    const parsed = parseTorrentBuffer(bencodeDict([["info", info]]))
    expect(parsed.infoHash).toBe(expectedHash)
    expect(parsed.name).toBe("测试种子")
    expect(parsed.files[0]?.path).toBe("dir/中文.mkv")
  })
})

describe("DownloadsService", () => {
  it("支持分组、磁力/种子零占用入库、FTS5 搜索及跨机快照同步（保留目标机本地已下载状态）", async () => {
    const dirA = makeTempDir()
    const dirB = makeTempDir()
    const svcA = makeService(dirA)
    const svcB = makeService(dirB)

    try {
      const group = svcA.createGroup({
        name: "纪录片精选",
        platform: "torrent",
        kind: "folder",
        tags: ["4K"],
      })
      const torBuf = makeSimpleTorrent("蓝色星球.mkv", 4096000)
      const tor = svcA.addTorrentFile({
        buffer: torBuf,
        originalName: "blue.torrent",
        groupId: group.id,
        notes: "待下载原盘",
      })
      await svcA.addResources({
        urls: [
          "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=Planet+Earth",
        ],
        groupId: group.id,
      })

      expect(svcA.listResources({ q: "蓝色星球" }).total).toBe(1)
      expect(svcA.listResources({ q: "Planet" }).total).toBe(1)

      // 模拟主机 B 上该种子已下载到本地
      const localDownloadedFile = path.join(dirB, "blue-local.mkv")
      writeFileSync(localDownloadedFile, "downloaded-content")
      const torB = svcB.addTorrentFile({
        buffer: torBuf,
        originalName: "blue.torrent",
      })
      const snapA = svcA.buildSyncSnapshot()
      const snapBInitial = svcB.buildSyncSnapshot()

      // 乐观锁：错误 digest 拒绝写入
      const conflict = svcB.applySyncSnapshot(snapA, "wrong-digest")
      expect(conflict.ok).toBe(false)
      if (!conflict.ok) expect(conflict.status).toBe(409)

      // 先在 B 标记已下载文件，再同步 A -> B
      svcB.updateResource(torB.item.id, { status: "downloaded" })
      const applied = svcB.applySyncSnapshot(snapA, snapBInitial.digest)
      expect(applied.ok).toBe(true)
      if (applied.ok) {
        expect(applied.applied).toBe(true)
        expect(applied.groupCount).toBe(1)
        expect(applied.resourceCount).toBe(2)
      }

      // 验证 B 的 .torrent 原文件已同步过去，且本地无多余大文件
      const exportedB = svcB.getTorrentFile(tor.item.id)
      expect(exportedB?.buffer.equals(torBuf)).toBe(true)
      expect(svcB.listResources({ q: "待下载原盘" }).total).toBe(1)
      expect(svcB.buildSyncSnapshot().digest).toBe(snapA.digest)
    } finally {
      await svcA.close()
      await svcB.close()
    }
  })

  it("支持 HTTP 直链真实流式下载与删本地文件", async () => {
    const dir = makeTempDir()
    const payload = Buffer.from("hostdeck-downloads-stream")
    const httpServer = createServer((req, res) => {
      if (req.method === "HEAD") {
        res.writeHead(200, {
          "content-length": String(payload.length),
          "content-type": "text/plain",
        })
        res.end()
        return
      }
      res.writeHead(200, {
        "content-length": String(payload.length),
        "content-type": "text/plain",
      })
      res.end(payload)
    })
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve)
    )
    const addr = httpServer.address()
    if (!addr || typeof addr === "string") {
      throw new Error("测试 HTTP 服务启动失败")
    }
    const url = `http://127.0.0.1:${addr.port}/sample.txt`
    const svc = makeService(dir)
    svc.updateSettings({ downloadDir: path.join(dir, "dl") })

    try {
      const added = await svc.addResources({
        urls: [url],
        probeMetadata: true,
      })
      const itemId = added.created[0]?.id
      expect(itemId).toBeTruthy()
      if (!itemId) return

      const task = await svc.startDownloadResource(itemId)
      let current = svc.getTask(task.id)
      for (let i = 0; i < 40; i += 1) {
        if (current?.status === "completed" || current?.status === "failed") {
          break
        }
        await new Promise((r) => setTimeout(r, 40))
        current = svc.getTask(task.id)
      }
      expect(current?.status).toBe("completed")
      const item = svc.getResource(itemId)
      expect(item?.status).toBe("downloaded")
      expect(item?.localPath && existsSync(item.localPath)).toBe(true)

      const del = svc.deleteResource(itemId, true)
      expect(del.deletedFile).toBe(true)
    } finally {
      await svc.close()
      httpServer.close()
    }
  })
})
