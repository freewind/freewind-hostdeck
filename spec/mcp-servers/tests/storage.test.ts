import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildResourceUri,
  emptyToolDraft,
  extractUriTemplateVariables,
  hasMcpTargetChanged,
  normalizeInputSchema,
  normalizeToolAnnotations,
  parseMcpJsonImport,
  resolveMcpSelectionFromSearch,
  sanitizeMcpServerInput,
  toolDraftToArgs,
} from "../src/protocol"
import {
  MCP_CALL_TABLE_DDL,
  MCP_DATABASE_ENV,
  MCP_LIMITS,
  MCP_SERVER_TABLE_DDL,
  MCP_STORAGE_POLICY,
} from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)

type McpFixture = {
  standardMcpServersJson: string
  sseUnsupportedJson: string
  rawToolSchema: unknown
  rawAnnotationsSamples: {
    readOnly: unknown
    omitted: unknown
    nonDestructiveWrite: unknown
  }
}

const sample = JSON.parse(
  readFileSync(path.join(fixturesDir, "mcp-config-sample.json"), "utf8")
) as McpFixture

describe("MCP Servers storage & protocol contracts", () => {
  it("持久化 DDL、容量上限与迁移策略符合设置库约定", () => {
    expect(MCP_DATABASE_ENV.settingsDbEnv).toBe(
      "COMPUTER_MANAGER_SETTINGS_DB_FILE"
    )
    expect(MCP_SERVER_TABLE_DDL).toContain("timeout_seconds INTEGER")
    expect(MCP_SERVER_TABLE_DDL).toContain("capabilities_json TEXT")
    expect(MCP_CALL_TABLE_DDL).toContain("idx_mcp_call_server")
    expect(MCP_LIMITS.callsKeepPerServer).toBe(200)
    expect(MCP_LIMITS.maxImageBytes).toBe(2 * 1024 * 1024)
    expect(MCP_STORAGE_POLICY.clearCapabilitiesOnTargetChange).toBe(true)
  })

  it("标准 mcpServers JSON 导入识别多服务器、提示忽略字段并拒绝旧版 SSE", () => {
    const imported = parseMcpJsonImport(sample.standardMcpServersJson)
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.serverCount).toBe(2)
      expect(imported.firstName).toBe("memory-server")
      expect(imported.input.transport).toBe("stdio")
      expect(imported.input.timeoutSeconds).toBe(120)
      expect(imported.notes.some((n) => n.includes("oauth"))).toBe(true)
    }

    const sse = parseMcpJsonImport(sample.sseUnsupportedJson)
    expect(sse.ok).toBe(false)
    if (!sse.ok) {
      expect(sse.message).toContain("旧版 SSE")
    }
  })

  it("Schema 收敛、Annotations 宁严勿松、表单草稿校验与模板 URI 组装", () => {
    const schema = normalizeInputSchema(sample.rawToolSchema)
    expect(schema.required).toEqual(["path"])
    expect(schema.properties.weird?.type).toBe("object")

    const draft = emptyToolDraft(schema)
    expect(draft.count).toBe("10")
    expect(draft.dryRun).toBe(true)

    const missingRequired = toolDraftToArgs(schema, draft)
    expect(missingRequired).toEqual({
      ok: false,
      errors: { path: "必填项不能为空" },
    })

    const validArgs = toolDraftToArgs(schema, {
      ...draft,
      path: "/Users/demo",
      tags: "a\nb",
      weird: '{"ok":1}',
    })
    expect(validArgs).toEqual({
      ok: true,
      args: {
        path: "/Users/demo",
        count: 10,
        dryRun: true,
        tags: ["a", "b"],
        weird: { ok: 1 },
      },
    })

    expect(
      normalizeToolAnnotations(sample.rawAnnotationsSamples.readOnly)
    ).toEqual({
      readOnly: true,
      destructive: false,
      idempotent: true,
    })
    expect(
      normalizeToolAnnotations(sample.rawAnnotationsSamples.omitted)
    ).toEqual({
      readOnly: false,
      destructive: true,
      idempotent: false,
    })
    expect(
      normalizeToolAnnotations(sample.rawAnnotationsSamples.nonDestructiveWrite)
    ).toEqual({
      readOnly: false,
      destructive: false,
      idempotent: true,
    })

    const vars = extractUriTemplateVariables("file://{root}/{sub}/{root}")
    expect(vars).toEqual(["root", "sub"])
    expect(
      buildResourceUri(
        { uriTemplate: "file://{root}/{sub}", variables: vars },
        { root: "Users", sub: "" }
      )
    ).toBeNull()
    expect(
      buildResourceUri(
        { uriTemplate: "file://{root}/{sub}", variables: vars },
        { root: "Users", sub: "demo" }
      )
    ).toBe("file://Users/demo")
  })

  it("入参清洗拒绝 NUL/相对 cwd/非 http(s) 地址，并正确检测目标变更与 URL 解析", () => {
    expect(
      sanitizeMcpServerInput({
        name: "bad",
        description: "",
        transport: "stdio",
        command: "node",
        args: [],
        cwd: "relative/dir",
        env: [],
        url: "",
        headers: [],
        enabled: true,
        tags: [],
        timeoutSeconds: null,
      })
    ).toEqual({ ok: false, message: "工作目录必须是绝对路径。" })

    expect(
      sanitizeMcpServerInput({
        name: "bad-http",
        description: "",
        transport: "http",
        command: "",
        args: [],
        cwd: null,
        env: [],
        url: "ftp://example.com",
        headers: [],
        enabled: true,
        tags: [],
        timeoutSeconds: null,
      })
    ).toEqual({
      ok: false,
      message: "服务地址必须以 http:// 或 https:// 开头。",
    })

    expect(
      hasMcpTargetChanged(
        { transport: "stdio", command: "npx", url: "", args: ["-y", "a"] },
        { transport: "stdio", command: "npx", url: "", args: ["-y", "b"] }
      )
    ).toBe(true)

    expect(resolveMcpSelectionFromSearch({})).toEqual({
      serverId: null,
      tab: "tools",
    })
    expect(
      resolveMcpSelectionFromSearch({ mcpServer: "s1", mcpTab: "records" })
    ).toEqual({
      serverId: "s1",
      tab: "records",
    })
  })
})
