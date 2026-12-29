import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createUrlcapService } from "./service"

describe("urlcap service", () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-urlcap-"))
    mkdirSync(path.join(tmpDir, "data"), { recursive: true })
    mkdirSync(path.join(tmpDir, "certs"), { recursive: true })
    mkdirSync(path.join(tmpDir, "downloads", "manual"), { recursive: true })
    writeFileSync(
      path.join(tmpDir, "config.json"),
      JSON.stringify({
        clients: ["192.168.1.59"],
        ports: [80, 443],
        ignore_hosts: [".*\\.apple\\.com$"],
        exclude_extensions: [],
        retention_days: 14,
        auto_download_rules: [],
        block_quic: true,
        download_dir: path.join(tmpDir, "downloads"),
        max_download_mb: 100,
      })
    )
    writeFileSync(
      path.join(tmpDir, "certs", "mitmproxy-ca-cert.cer"),
      "fake-cer"
    )
    writeFileSync(path.join(tmpDir, "downloads", "manual", "demo.txt"), "hello")

    const db = new DatabaseSync(path.join(tmpDir, "data", "urls.db"))
    db.exec(`
      CREATE TABLE urls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts REAL NOT NULL,
        client_ip TEXT NOT NULL,
        method TEXT NOT NULL,
        scheme TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL,
        path TEXT NOT NULL,
        url TEXT NOT NULL,
        status INTEGER,
        content_type TEXT,
        content_length INTEGER,
        duration_ms INTEGER,
        referer TEXT,
        user_agent TEXT,
        rule_id TEXT,
        downloaded_file TEXT
      );
    `)
    const now = Date.now() / 1000
    const stmt = db.prepare(`
      INSERT INTO urls (ts, client_ip, method, scheme, host, port, path, url, status, content_type, content_length, duration_ms, referer, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '')
    `)
    stmt.run(
      now - 10,
      "192.168.1.59",
      "GET",
      "https",
      "example.com",
      443,
      "/a?x=1",
      "https://example.com/a?x=1",
      200,
      "text/html",
      1200,
      50
    )
    stmt.run(
      now - 5,
      "192.168.1.59",
      "GET",
      "https",
      "example.com",
      443,
      "/a?x=1",
      "https://example.com/a?x=1",
      200,
      "text/html",
      1200,
      40
    )
    stmt.run(
      now - 1,
      "192.168.1.72",
      "POST",
      "https",
      "api.test",
      443,
      "/upload",
      "https://api.test/upload",
      201,
      "application/json",
      300,
      20
    )
    db.close()
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it("reads/updates config and rejects invalid IPv4 or regex", async () => {
    let applied = 0
    const service = createUrlcapService({
      baseDir: tmpDir,
      applyNftFn: async () => {
        applied += 1
        return "ok"
      },
    })
    expect(service.getConfig().clients).toEqual(["192.168.1.59"])

    await expect(
      service.updateConfig({ clients: ["not-an-ip"] })
    ).rejects.toThrow("无效的 IPv4 地址")
    await expect(
      service.updateConfig({ ignoreHosts: ["[unclosed"] })
    ).rejects.toThrow("无效的忽略域名正则")

    const updated = await service.updateConfig({
      clients: ["192.168.1.72", "192.168.1.59"],
      blockQuic: false,
    })
    expect(applied).toBe(1)
    expect(updated.config.clients).toEqual(["192.168.1.59", "192.168.1.72"])
    expect(updated.config.blockQuic).toBe(false)
  })

  it("queries, dedupes, summarizes, exports, and clears urls", () => {
    const service = createUrlcapService({ baseDir: tmpDir })
    const all = service.listUrls({})
    expect(all.total).toBe(3)

    const deduped = service.listUrls({ dedupe: "1" })
    expect(deduped.total).toBe(2)
    expect(
      deduped.items.find((x) => x.url === "https://example.com/a?x=1")?.hits
    ).toBe(2)

    const stats = service.getStats({ hours: "1" })
    expect(stats.summary.total).toBe(3)
    expect(stats.summary.uniqueUrls).toBe(2)
    expect(stats.summary.uniqueHosts).toBe(2)

    const exported = service.exportUrls("txt", { host: "api.test" })
    expect(exported.content.trim()).toBe("https://api.test/upload")

    expect(service.clearUrls().deleted).toBe(3)
    expect(service.listUrls({}).total).toBe(0)
  })

  it("auto-migrates legacy db and exposes detail headers and media filter", () => {
    const service = createUrlcapService({ baseDir: tmpDir })
    const db = new DatabaseSync(path.join(tmpDir, "data", "urls.db"))
    // 触发迁移
    expect(service.listUrls({}).total).toBe(3)
    db.prepare(
      `INSERT INTO urls (
        ts, client_ip, method, scheme, host, port, path, url, status,
        content_type, content_length, duration_ms, referer, user_agent,
        title, media_kind, meta_json, req_headers_json, resp_headers_json,
        http_version, page_url, page_title
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      Date.now() / 1000,
      "192.168.1.59",
      "GET",
      "https",
      "cdn.video.test",
      443,
      "/clip.m3u8",
      "https://cdn.video.test/clip.m3u8",
      200,
      "application/vnd.apple.mpegurl",
      2048,
      30,
      "https://video.test/watch/1",
      "TestUA",
      "示例视频标题",
      "hls",
      JSON.stringify({ hlsType: "master", hlsVariants: 3 }),
      JSON.stringify({ cookie: "sid=abc", authorization: "Bearer tok" }),
      JSON.stringify({ "content-type": "application/vnd.apple.mpegurl" }),
      "HTTP/2.0",
      "https://video.test/watch/1",
      "播放页标题"
    )
    db.close()

    const mediaList = service.listUrls({ mediaKind: "hls" })
    expect(mediaList.total).toBe(1)
    expect(mediaList.items[0]?.hasAuth).toBe(true)
    expect(mediaList.items[0]?.hasCookie).toBe(true)
    expect(mediaList.items[0]?.pageTitle).toBe("播放页标题")

    const byTitle = service.listUrls({ q: "示例视频" })
    expect(byTitle.total).toBe(1)

    const firstId = mediaList.items[0]?.id ?? 0
    expect(firstId).toBeGreaterThan(0)
    const detail = service.getUrlDetail(firstId)
    expect(detail.reqHeaders.cookie).toBe("sid=abc")
    expect(detail.reqHeaders.authorization).toBe("Bearer tok")
    expect(detail.meta?.hlsVariants).toBe(3)
  })

  it("lists connected HostDeck LAN hosts enriched with mihomo status", async () => {
    const mockHostStore = {
      listRemoteHosts: () => [
        {
          id: "h1",
          name: "9700x-9.local",
          host: "192.168.1.59",
          port: 51510,
          source: "lan",
          instanceId: null,
          enabled: true,
          position: 0,
          expiresAt: null,
          icon: null,
          iconColor: null,
          networkKind: null,
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: "h2",
          name: "dedione",
          host: "10.100.0.1",
          port: 51510,
          source: "manual",
          instanceId: null,
          enabled: true,
          position: 1,
          expiresAt: null,
          icon: null,
          iconColor: null,
          networkKind: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    } as never
    const service = createUrlcapService({
      baseDir: tmpDir,
      hostStore: mockHostStore,
      mihomoConnectionsFn: async () =>
        new Map([
          [
            "192.168.1.59",
            { activeConnections: 12, topHosts: ["www.google.com"] },
          ],
        ]),
    })
    const status = await service.getStatus()
    expect(status.neighbors).toHaveLength(1)
    const mac = status.neighbors[0]
    expect(mac?.name).toBe("9700x-9.local")
    expect(mac?.ip).toBe("192.168.1.59")
    expect(mac?.enabled).toBe(true)
    expect(mac?.routingViaRouter).toBe(true)
    expect(mac?.activeConnections).toBe(12)
  })

  it("guards download file access against path traversal", () => {
    const service = createUrlcapService({ baseDir: tmpDir })
    expect(service.listDownloads().items).toHaveLength(1)
    expect(() => service.openDownloadStream("../../etc/passwd")).toThrow(
      "文件不存在"
    )
    expect(() => service.deleteDownload("../config.json")).toThrow("文件不存在")
    expect(service.readCertFile("cer").bytes.toString()).toBe("fake-cer")
  })
})
