import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { isMcpBridgePath } from "./http"
import { McpBridgeService } from "./service"
import { McpBridgeStore } from "./store"

describe("McpBridgeService", () => {
  let tempDir: string
  let store: McpBridgeStore
  let service: McpBridgeService
  let server: Server
  let baseUrl: string

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), "hostdeck-mcp-bridge-test-"))
    writeFileSync(path.join(tempDir, "hello.txt"), "line1\nline2\n", "utf8")
    store = new McpBridgeStore(path.join(tempDir, "settings.sqlite3"), {
      importLegacy: false,
      defaultWorkDir: tempDir,
    })
    service = new McpBridgeService({
      store,
      perfLogPath: path.join(tempDir, "perf.log"),
      echoLogsToConsole: false,
    })
    server = createServer((req, res) => {
      if (isMcpBridgePath(req.url)) {
        void service.handleHttpRequest(req, res)
        return
      }
      res.writeHead(404).end("not found")
    })
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve())
    })
    const addr = server.address()
    if (!addr || typeof addr === "string") throw new Error("no address")
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  afterEach(async () => {
    await service.shutdown()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    store.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("校验 Origin 与 Bearer Token，并在正确凭据下返回工具列表与执行内置工具", async () => {
    const state = await service.getState()
    expect(state.running).toBe(true)
    expect(state.tools.some((t) => t.name === "read_file")).toBe(true)

    // 无 Token 拒绝 401
    const noAuth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(noAuth.status).toBe(401)

    // 非法 Origin 拒绝 403
    const badOrigin = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        authorization: `Bearer ${state.config.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(badOrigin.status).toBe(403)

    // 合法 chrome-extension Origin + Bearer Token 调用 tools/list
    const listRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        origin: "chrome-extension://abcdefghijklmnop",
        authorization: `Bearer ${state.config.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as {
      result?: { tools?: { name: string }[] }
    }
    expect(listJson.result?.tools?.some((t) => t.name === "read_file")).toBe(
      true
    )

    // 调用 read_file 读取临时文件
    const callRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${state.config.token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "read_file", arguments: { path: "hello.txt" } },
      }),
    })
    expect(callRes.status).toBe(200)
    const callJson = (await callRes.json()) as {
      result?: { content?: { type: string; text?: string }[] }
    }
    expect(callJson.result?.content?.[0]?.text).toContain("line1")
  })

  it("支持动态开关工具、重置 Token、停用服务以及 /perf 日志读写", async () => {
    const updated = await service.updateConfig({
      tools: { read_file: false, run_command: false },
    })
    expect(updated.tools.some((t) => t.name === "read_file")).toBe(false)
    expect(updated.tools.some((t) => t.name === "run_command")).toBe(false)
    expect(updated.tools.some((t) => t.name === "write_file")).toBe(true)

    const oldToken = updated.config.token
    const rotated = await service.rotateToken()
    expect(rotated.config.token).not.toBe(oldToken)

    // /perf 写入与读取
    const perfRes = await fetch(`${baseUrl}/perf`, {
      method: "POST",
      headers: { authorization: `Bearer ${rotated.config.token}` },
      body: "click 12ms\nframe 8ms",
    })
    expect(perfRes.status).toBe(200)
    expect(service.getPerfLog().content).toContain("click 12ms")
    service.clearPerfLog()
    expect(service.getPerfLog().content).toBe("")

    // 自定义系统提示词与指令文件路径可各自可选、同时存在时都注入
    const customGuide = path.join(tempDir, "CUSTOM_RULES.md")
    writeFileSync(customGuide, "Always use custom bridge rules.", "utf8")
    const withGuide = await service.updateConfig({
      instructionFilePaths: ["CUSTOM_RULES.md"],
      customInstructions: "Prefer concise Chinese replies.",
    })
    expect(withGuide.config.instructionFilePaths).toEqual(["CUSTOM_RULES.md"])
    expect(withGuide.config.customInstructions).toBe(
      "Prefer concise Chinese replies."
    )
    expect(withGuide.instructionFilesFound).toContain(customGuide)
    const initRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${rotated.config.token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "gemini-mcp-bridge", version: "0.12.0" },
        },
      }),
    })
    expect(initRes.status).toBe(200)
    const initJson = (await initRes.json()) as {
      result?: { instructions?: string }
    }
    expect(initJson.result?.instructions).toContain(
      "Prefer concise Chinese replies."
    )
    expect(initJson.result?.instructions).toContain(
      "Always use custom bridge rules."
    )

    // 停用后 /mcp 返回 503
    const disabled = await service.updateConfig({ enabled: false })
    expect(disabled.running).toBe(false)
    const res503 = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${rotated.config.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })
    expect(res503.status).toBe(503)
  })
})
