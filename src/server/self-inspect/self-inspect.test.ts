import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  collectSelfInspectLogduck,
  inspectSqliteDatabase,
  measureDirectory,
  summarizeOpenApiRoutes,
} from "./service"

const tempDirs: string[] = []
const makeTempDir = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-self-inspect-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("self-inspect service", () => {
  it("正确读取 SQLite 文件大小与各表行数（按行数降序）", () => {
    const dir = makeTempDir()
    const dbPath = path.join(dir, "sample.sqlite3")
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE alpha (id INTEGER PRIMARY KEY);
      CREATE TABLE beta (id INTEGER PRIMARY KEY);
      INSERT INTO beta VALUES (1), (2), (3);
      INSERT INTO alpha VALUES (1);
    `)
    db.close()

    const result = inspectSqliteDatabase("settings", "测试库", dbPath)
    expect(result.exists).toBe(true)
    expect(result.tableCount).toBe(2)
    expect(result.sizeBytes).toBeGreaterThan(0)
    expect(result.tables).toEqual([
      { name: "beta", rowCount: 3 },
      { name: "alpha", rowCount: 1 },
    ])
  })

  it("缺失的目录返回 exists=false 且计数归零", async () => {
    const dir = makeTempDir()
    const missing = await measureDirectory(
      "missing",
      "不存在",
      path.join(dir, "nope")
    )
    expect(missing).toEqual({
      key: "missing",
      label: "不存在",
      exists: false,
      fileCount: 0,
      totalBytes: 0,
    })

    writeFileSync(path.join(dir, "a.bin"), Buffer.alloc(128))
    const existing = await measureDirectory("cache", "缓存", dir)
    expect(existing.exists).toBe(true)
    expect(existing.fileCount).toBe(1)
    expect(existing.totalBytes).toBe(128)
  })

  it("从 OpenAPI 路由契约汇总总数与域分布", () => {
    const summary = summarizeOpenApiRoutes()
    expect(summary.total).toBeGreaterThan(10)
    expect(summary.byMethod.some((item) => item.method === "GET")).toBe(true)
    expect(
      summary.byDomain.some((item) => item.domain === "self-inspect")
    ).toBe(true)
  })

  it("未配置 LogDuck 时诚实返回 configured=false", async () => {
    const result = await collectSelfInspectLogduck({ baseUrl: "" })
    expect(result.configured).toBe(false)
    expect(result.reachable).toBe(false)
    expect(result.overview).toBeNull()
  })

  it("解析 LogDuck 总览、多实例心跳与慢/高频/异常列表", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith("/api/overview")) {
        return new Response(
          JSON.stringify({
            apps: [
              {
                app: "freewind-hostdeck",
                latest_version: "0.0.1+abc123",
                instances_online: 2,
                errors_1h: 1,
                errors_24h: 3,
                latest_version_error_24h: 1,
                warns_24h: 5,
              },
            ],
          }),
          { status: 200 }
        )
      }
      if (url.endsWith("/api/heartbeats")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                app: "freewind-hostdeck",
                instance_id: "mac-1",
                state: "online",
                status: "ok",
                version: "0.0.1+abc123",
                uptime_sec: 120,
                silent_ms: 5000,
                metrics: {
                  mem_mb: 320,
                  active_handles: 4,
                  pending_logs: 0,
                  active_conns: 1,
                },
              },
            ],
          }),
          { status: 200 }
        )
      }
      if (url.includes("/api/stats")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                tag: "perf",
                message: "GET /api/processes",
                version: "0.0.1+abc123",
                count: 10,
                error_count: 0,
                warn_count: 2,
                avg_ms: 450,
                max_ms: 900,
              },
            ],
          }),
          { status: 200 }
        )
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 42,
              timestamp: 1700000000000,
              version: "0.0.1+abc123",
              platform: "macos",
              level: "warn",
              tag: "perf",
              duration_ms: 880,
              message: "慢请求",
            },
          ],
        }),
        { status: 200 }
      )
    })

    const result = await collectSelfInspectLogduck({
      baseUrl: "http://logduck.local:52740",
      hours: 24,
      level: "warn",
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    expect(result.configured).toBe(true)
    expect(result.reachable).toBe(true)
    expect(result.overview?.latestVersionError24h).toBe(1)
    expect(result.instances).toHaveLength(1)
    expect(result.instances[0]?.memMb).toBe(320)
    expect(result.hotOps[0]?.count).toBe(10)
    expect(result.slowOps[0]?.durationMs).toBe(880)
  })
})
