import { mkdtempSync, rmSync } from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { getRequestListener } from "@hono/node-server"
import { createApp } from "@server/app"
import { CollaborationStore } from "@server/collaboration/store"
import type { DatabaseService } from "@server/database/handlers"
import { HostStore } from "@server/hosts/store"
import { afterEach, describe, expect, it, vi } from "vitest"

const tempDirs: string[] = []
const servers: http.Server[] = []

const createTempDb = (name: string): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "cm-app-test-"))
  tempDirs.push(dir)
  return path.join(dir, name)
}

const listenApp = (app: ReturnType<typeof createApp>): Promise<string> =>
  new Promise((resolve, reject) => {
    const server = http.createServer(getRequestListener(app.fetch))
    servers.push(server)
    server.listen(0, "127.0.0.1", () => {
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    })
    server.on("error", reject)
  })

const createStubDatabase = (
  calls: { listRecords?: unknown[]; getRecord?: unknown[] } = {}
): DatabaseService => ({
  listTables: async () => ({ tables: [] }),
  getTable: async (name) => ({
    name,
    kind: "table",
    rowCount: 0,
    capabilities: [
      { operation: "read", allowed: true },
      { operation: "insert", allowed: true },
      { operation: "update", allowed: true },
      { operation: "delete", allowed: true },
    ],
    columns: [
      {
        name: "id",
        declaredType: "TEXT",
        affinity: "text",
        notNull: true,
        primaryKeyPosition: 1,
        generated: false,
        hidden: false,
        write: { allowed: true },
      },
    ],
    constraints: {
      primaryKey: ["id"],
      unique: [],
      foreignKeys: [],
      checks: [],
    },
    signature: "sig-1",
    withoutRowId: false,
    triggers: [],
    referencedBy: [],
  }),
  listRecords: async (input) => {
    calls.listRecords?.push(input)
    return {
      table: input.table,
      records: [],
      page: input.page,
      pageSize: input.pageSize,
      total: 0,
      hasMore: false,
      signature: "sig-1",
    }
  },
  getRecord: async (input) => {
    calls.getRecord?.push(input)
    return {
      table: input.table,
      record: {
        key: input.key,
        values: { id: { type: "text", value: "h1" } },
        signature: "sig-1",
      },
    }
  },
  insert: async (input) => ({
    table: input.table,
    record: {
      key: [],
      values: { id: { type: "text", value: "h1" } },
      signature: "sig-1",
    },
  }),
  update: async (input) => ({
    table: input.table,
    record: {
      key: input.key,
      values: { id: { type: "text", value: "h1" } },
      signature: "sig-1",
    },
  }),
  delete: async () => ({ deleted: [], conflicts: [], failed: [] }),
  shutdown: () => {},
})

afterEach(async () => {
  vi.useRealTimers()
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

describe("Hono HTTP boundary parity", () => {
  it("基础端点：health 返回 200，未知接口返回 404 JSON", async () => {
    const app = createApp({
      initializeBusiness: false,
      hosts: new HostStore(createTempDb("settings-health.sqlite3")),
      database: createStubDatabase(),
    })
    const base = await listenApp(app)

    const healthRes = await fetch(`${base}/api/health`)
    expect(healthRes.status).toBe(200)
    expect(await healthRes.json()).toEqual({ ok: true })

    const missingApi = await fetch(`${base}/api/no-such-endpoint`)
    expect(missingApi.status).toBe(404)
    expect(await missingApi.json()).toEqual({
      message: "接口不存在：GET /api/no-such-endpoint",
    })
  })

  it("契约边界：400 参数校验返回 {message, issues}，支持 JSON 数组 query 与 204 无响应体", async () => {
    const listCalls: unknown[] = []
    const recordCalls: unknown[] = []
    const collabStore = new CollaborationStore(createTempDb("collab.sqlite3"))
    const topic = collabStore.createTopic({
      id: "topic-test-1",
      title: "测试主题",
      createdByAgent: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    const app = createApp({
      initializeBusiness: false,
      hosts: new HostStore(createTempDb("settings-parity.sqlite3")),
      collaboration: collabStore,
      database: createStubDatabase({
        listRecords: listCalls,
        getRecord: recordCalls,
      }),
    })
    const base = await listenApp(app)
    const jsonHeaders = {
      "content-type": "application/json",
    }

    // 1. 校验失败统一回 400 JSON + message/issues
    const badHost = await fetch(`${base}/api/hosts`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ name: "" }),
    })
    expect(badHost.status).toBe(400)
    const badHostBody = (await badHost.json()) as {
      message?: unknown
      issues?: unknown
    }
    expect(typeof badHostBody.message).toBe("string")
    expect(Array.isArray(badHostBody.issues)).toBe(true)

    // 2. database JSON 数组 query（filters / sorts / key）与默认布尔/数字转换
    const listQuery = new URLSearchParams({
      database: "settings",
      page: "2",
      pageSize: "25",
      filters: JSON.stringify([
        { column: "id", operator: "eq", value: { type: "text", value: "abc" } },
      ]),
      sorts: JSON.stringify([{ column: "id", direction: "desc" }]),
    })
    const recordsRes = await fetch(
      `${base}/api/database/tables/host_remote/records?${listQuery}`
    )
    expect(recordsRes.status).toBe(200)
    expect(listCalls).toHaveLength(1)
    expect(listCalls[0]).toMatchObject({
      table: "host_remote",
      database: "settings",
      page: 2,
      pageSize: 25,
      filters: [
        { column: "id", operator: "eq", value: { type: "text", value: "abc" } },
      ],
      sorts: [{ column: "id", direction: "desc" }],
    })

    const keyQuery = new URLSearchParams({
      database: "settings",
      key: JSON.stringify([
        { column: "id", value: { type: "text", value: "h1" } },
      ]),
    })
    const recordRes = await fetch(
      `${base}/api/database/tables/host_remote/record?${keyQuery}`
    )
    expect(recordRes.status).toBe(200)
    expect(recordCalls).toHaveLength(1)
    expect(recordCalls[0]).toMatchObject({
      table: "host_remote",
      database: "settings",
      key: [{ column: "id", value: { type: "text", value: "h1" } }],
    })

    // 3. 204 无响应体（DELETE collaboration topic）
    const deleteRes = await fetch(
      `${base}/api/collaboration/topics/${topic.id}`,
      { method: "DELETE" }
    )
    expect(deleteRes.status).toBe(204)
    expect(await deleteRes.text()).toBe("")
  })
})
