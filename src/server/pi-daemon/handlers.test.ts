import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { createDomainApp } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { TaskStore } from "@server/common/tasks/store"
import { createTaskRuntime } from "@server/tasks/runtime"
import type { PiDaemonServiceState } from "@shared/api-contract"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { afterEach, describe, expect, it } from "vitest"
import { createPiDaemonClient, type PiDaemonTarget } from "./client"
import { registerPiDaemonEventEndpoint } from "./events"
import { createPiDaemonApp } from "./handlers"

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const fakeServiceState: PiDaemonServiceState = {
  label: "com.freewind.pi-harness.daemon",
  plistPath: "/tmp/test/com.freewind.pi-harness.daemon.plist",
  plistExists: true,
  loaded: true,
  running: true,
  pid: 4321,
  lastExitCode: null,
}

const target: PiDaemonTarget = {
  baseUrl: "http://127.0.0.1:56435",
  port: 56435,
}

const createRuntime = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pi-daemon-test-"))
  tempDirs.push(dir)
  return createTaskRuntime({
    store: new TaskStore(path.join(dir, "tasks.sqlite3")),
    recoverInterrupted: false,
    host: {
      execute: async () => ({
        status: "done",
        result: { message: "已启动 pi-daemon 服务" },
        message: "已启动 pi-daemon 服务",
        error: null,
      }),
    },
  })
}

const createApp = (options: {
  fetchImpl?: typeof fetch
  resolveTarget?: () => PiDaemonTarget
  readServiceState?: () => Promise<PiDaemonServiceState>
}) =>
  createPiDaemonApp(createRuntime(), {
    client: createPiDaemonClient({
      fetchImpl: options.fetchImpl,
      resolveTarget: options.resolveTarget ?? (() => target),
    }),
    readServiceState:
      options.readServiceState ?? (async () => fakeServiceState),
  })

describe("pi-daemon 状态与进程接口", () => {
  it("状态接口汇总健康检查与 launchd 状态", async () => {
    const requests: string[] = []
    const app = createApp({
      fetchImpl: async (input) => {
        requests.push(String(input))
        return jsonResponse({ ok: true, pid: 111, processCount: 2 })
      },
    })

    const res = await app.request("/api/pi-daemon/status")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      baseUrl: "http://127.0.0.1:56435",
      port: 56435,
      reachable: true,
      error: null,
      health: { ok: true, pid: 111, processCount: 2 },
      service: fakeServiceState,
    })
    expect(requests).toEqual(["http://127.0.0.1:56435/health"])
  })

  it("地址配置非法时状态仍返回服务状态与原因", async () => {
    const app = createApp({
      resolveTarget: () => {
        throw new PublicOperationError(500, "pi-daemon 地址配置非法")
      },
    })

    const res = await app.request("/api/pi-daemon/status")
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      port: 0,
      reachable: false,
      health: null,
      service: fakeServiceState,
    })
  })

  it("进程列表只保留契约字段，不泄漏 bridgeToken 与 extraEnv", async () => {
    const app = createApp({
      fetchImpl: async () =>
        jsonResponse({
          processes: [
            {
              id: "proc-1",
              pid: 2222,
              cwd: "/Users/me/project",
              sessionId: "sess-1",
              sessionFile: "/tmp/sess-1.jsonl",
              bridgeToken: "secret-token",
              bridgePort: 6001,
              extraEnv: { SECRET: "value" },
              startedAt: 1_700_000_000_000,
              alive: true,
              exitReason: null,
              seq: 12,
            },
          ],
        }),
    })

    const res = await app.request("/api/pi-daemon/processes")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      processes: [
        {
          id: "proc-1",
          pid: 2222,
          cwd: "/Users/me/project",
          sessionId: "sess-1",
          sessionFile: "/tmp/sess-1.jsonl",
          bridgePort: 6001,
          startedAt: 1_700_000_000_000,
          alive: true,
          exitReason: null,
          seq: 12,
        },
      ],
    })
  })

  it("进程详情透传 latestStatuses 与 turnEvents，process 不存在时返回 404", async () => {
    const app = createApp({
      fetchImpl: async (input) => {
        if (String(input).endsWith("/processes/missing")) {
          return jsonResponse({ error: "进程不存在" }, 404)
        }
        return jsonResponse({
          process: {
            id: "proc-1",
            pid: 2222,
            cwd: "/Users/me/project",
            startedAt: 1_700_000_000_000,
            alive: true,
          },
          latestStatuses: [{ statusKey: "harness.bridge", statusText: "{}" }],
          turnEvents: [{ seq: 3, event: { type: "agent_start" } }],
        })
      },
    })

    const ok = await app.request("/api/pi-daemon/processes/proc-1")
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      process: {
        id: "proc-1",
        pid: 2222,
        cwd: "/Users/me/project",
        sessionId: "",
        sessionFile: "",
        bridgePort: null,
        startedAt: 1_700_000_000_000,
        alive: true,
        exitReason: null,
        seq: 0,
      },
      latestStatuses: [{ statusKey: "harness.bridge", statusText: "{}" }],
      turnEvents: [{ seq: 3, event: { type: "agent_start" } }],
    })

    const missing = await app.request("/api/pi-daemon/processes/missing")
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      message: "pi-daemon 返回 HTTP 404：进程不存在",
    })
  })

  it("RPC 读取只接受 getState / getSessionStats 并转发方法名", async () => {
    const bodies: unknown[] = []
    const app = createApp({
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)))
        return jsonResponse({ data: { sessionId: "sess-1", messages: 3 } })
      },
    })

    const ok = await app.request("/api/pi-daemon/processes/proc-1/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "getSessionStats" }),
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({
      method: "getSessionStats",
      data: { sessionId: "sess-1", messages: 3 },
    })
    expect(bodies).toEqual([{ method: "getSessionStats", args: [] }])

    const bad = await app.request("/api/pi-daemon/processes/proc-1/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "prompt" }),
    })
    expect(bad.status).toBe(400)
  })

  it("扩展 RPC 方法按约定校验参数并转发", async () => {
    const bodies: unknown[] = []
    const app = createApp({
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)))
        return jsonResponse({ data: null })
      },
    })
    const send = (method: string, args: unknown[]) =>
      app.request("/api/pi-daemon/processes/proc-1/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, args }),
      })

    expect((await send("setSessionName", ["新会话名称"])).status).toBe(200)
    expect((await send("setModel", ["anthropic", "claude-x"])).status).toBe(200)
    expect((await send("setThinkingLevel", ["high"])).status).toBe(200)
    expect((await send("compact", [])).status).toBe(200)
    expect(bodies).toEqual([
      { method: "setSessionName", args: ["新会话名称"] },
      { method: "setModel", args: ["anthropic", "claude-x"] },
      { method: "setThinkingLevel", args: ["high"] },
      { method: "compact", args: [] },
    ])

    expect((await send("setSessionName", [""])).status).toBe(400)
    expect((await send("setModel", ["anthropic"])).status).toBe(400)
    expect((await send("setThinkingLevel", [123])).status).toBe(400)
    expect((await send("getState", ["extra"])).status).toBe(400)
    expect((await send("getCommands", [])).status).toBe(200)
  })

  it("中止与停止进程返回已完成动作消息", async () => {
    const seen: string[] = []
    const app = createApp({
      fetchImpl: async (input, init) => {
        seen.push(
          `${init?.method} ${String(input)} ${String(init?.body ?? "")}`
        )
        if (init?.method === "DELETE") {
          return jsonResponse({ ok: true, stopped: true })
        }
        return jsonResponse({ data: null })
      },
    })

    const abortRes = await app.request(
      "/api/pi-daemon/processes/proc-1/abort",
      { method: "POST" }
    )
    expect(abortRes.status).toBe(200)
    expect(await abortRes.json()).toEqual({
      message: "已向进程 proc-1 发送中止请求（abort）",
    })

    const stopRes = await app.request("/api/pi-daemon/processes/proc-1", {
      method: "DELETE",
    })
    expect(stopRes.status).toBe(200)
    expect(await stopRes.json()).toEqual({ message: "已停止进程 proc-1" })
    expect(seen[0]).toContain(
      'POST http://127.0.0.1:56435/processes/proc-1/rpc {"method":"abort"}'
    )
  })

  it("写动作连接被拒绝说明未发送，超时或中断说明结果未知", async () => {
    const refused = createApp({
      fetchImpl: async () => {
        throw Object.assign(new TypeError("fetch failed"), {
          cause: { code: "ECONNREFUSED" },
        })
      },
    })
    const refusedRes = await refused.request(
      "/api/pi-daemon/processes/proc-1",
      { method: "DELETE" }
    )
    expect(refusedRes.status).toBe(500)
    const refusedBody = (await refusedRes.json()) as { message: string }
    expect(refusedBody.message).toContain("无法连接 pi-daemon")
    expect(refusedBody.message).toContain("停止进程未发送")

    const unknown = createApp({
      fetchImpl: async () => {
        throw Object.assign(new TypeError("fetch failed"), {
          cause: { code: "ECONNRESET" },
        })
      },
    })
    const unknownRes = await unknown.request(
      "/api/pi-daemon/processes/proc-1/abort",
      { method: "POST" }
    )
    expect(unknownRes.status).toBe(500)
    const unknownBody = (await unknownRes.json()) as { message: string }
    expect(unknownBody.message).toContain("结果未知")
    expect(unknownBody.message).toContain("请重新读取进程状态确认")

    const unknownRpc = await unknown.request(
      "/api/pi-daemon/processes/proc-1/rpc",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "setSessionName", args: ["新名称"] }),
      }
    )
    expect(unknownRpc.status).toBe(500)
    const unknownRpcBody = (await unknownRpc.json()) as { message: string }
    expect(unknownRpcBody.message).toContain("RPC setSessionName的结果未知")
  })

  it("SSE 事件流透传上游帧，上游不可用时返回 500", async () => {
    const encoder = new TextEncoder()
    const app = createDomainApp()
    registerPiDaemonEventEndpoint(app, {
      resolveTarget: () => target,
      fetchImpl: async () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode("event: connected\ndata: {}\n\n"))
            controller.enqueue(
              encoder.encode(
                'data: {"type":"process_exited","processId":"p1","sessionId":"s1","reason":"stopped","at":1}\n\n'
              )
            )
            controller.close()
          },
        })
        return new Response(body, {
          headers: { "Content-Type": "text/event-stream" },
        })
      },
    })

    const res = await app.request("/api/pi-daemon/events")
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/event-stream")
    const text = await res.text()
    expect(text).toContain("event: connected")
    expect(text).toContain('"process_exited"')

    const downApp = createDomainApp()
    registerPiDaemonEventEndpoint(downApp, {
      resolveTarget: () => target,
      fetchImpl: async () => jsonResponse({ error: "daemon down" }, 502),
    })
    const downRes = await downApp.request("/api/pi-daemon/events")
    expect(downRes.status).toBe(500)
    expect(await downRes.json()).toEqual({
      message: "pi-daemon 事件流不可用：HTTP 502",
    })
  })

  it("服务控制必须携带请求标识，合法动作走任务并返回完成结果", async () => {
    const app = createApp({})

    const missingHeader = await app.request("/api/pi-daemon/service", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start" }),
    })
    expect(missingHeader.status).toBe(400)

    const invalidAction = await app.request("/api/pi-daemon/service", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TASK_REQUEST_ID_HEADER]: "req-test-0000000001",
      },
      body: JSON.stringify({ action: "destroy" }),
    })
    expect(invalidAction.status).toBe(400)

    const ok = await app.request("/api/pi-daemon/service", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TASK_REQUEST_ID_HEADER]: "req-test-0000000002",
      },
      body: JSON.stringify({ action: "start" }),
    })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ message: "已启动 pi-daemon 服务" })
  })
})
