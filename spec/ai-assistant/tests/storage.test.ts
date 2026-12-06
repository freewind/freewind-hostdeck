import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  AI_CONTEXT_NOTICE,
  buildAiAssistantContext,
  canonicalizeAssistantSettings,
  formatAssistantMessagePath,
  formatToolBadgeLabel,
  isAssistantConfigured,
  mapToolPartType,
  resolveApiRequest,
  summarizeToolBody,
  unwrapToolOutput,
} from "../src/protocol"
import {
  AI_ASSISTANT_DB_DDL,
  AI_ASSISTANT_LEGACY_MIGRATION_SQL,
  AI_ASSISTANT_LIMITS,
  AI_ASSISTANT_RETENTION_DELETE_SQL,
  AI_ASSISTANT_STARTUP_RECOVERY_SQL,
  AI_ASSISTANT_TABLES,
  AI_ASSISTANT_TOOL_NAME,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/assistant-sample.json"
)

describe("AI Assistant storage & protocol contract", () => {
  it("DDL 覆盖两张表、WAL、request_id 迁移、30天清理与重启 running->unknown 恢复", () => {
    const ddl = AI_ASSISTANT_DB_DDL.join("\n")
    expect(ddl).toContain("PRAGMA journal_mode = WAL;")
    expect(ddl).toContain("PRAGMA synchronous = NORMAL;")
    expect(ddl).toContain(AI_ASSISTANT_TABLES.settings)
    expect(ddl).toContain(AI_ASSISTANT_TABLES.session)
    expect(AI_ASSISTANT_LEGACY_MIGRATION_SQL).toContain("ADD COLUMN request_id")
    expect(AI_ASSISTANT_STARTUP_RECOVERY_SQL).toContain("status='unknown'")
    expect(AI_ASSISTANT_RETENTION_DELETE_SQL).toContain("status <> 'running'")
  })

  it("call_computer_manager_api 路由守卫拒绝递归/改密/非本机回环并规范化合法路径", () => {
    expect(
      resolveApiRequest(
        { method: "GET", path: "/api/docker/containers" },
        51509
      )
    ).toEqual({
      ok: true,
      request: {
        method: "GET",
        url: "http://127.0.0.1:51509/api/docker/containers",
        path: "/api/docker/containers",
        write: false,
      },
    })
    expect(
      resolveApiRequest({ method: "POST", path: "/api/tasks" }, 51509).ok
    ).toBe(true)
    expect(
      resolveApiRequest(
        { method: "GET", path: "/api/files/../ai-assistant/settings" },
        51509
      ).ok
    ).toBe(false)
    expect(
      resolveApiRequest({ method: "POST", path: "/api/auth/login" }, 51509).ok
    ).toBe(false)
    expect(
      resolveApiRequest(
        { method: "GET", path: "https://example.com/api/health" },
        51509
      ).ok
    ).toBe(false)
  })

  it("工具卡片映射与解包、上下文脱敏截断及配置规范化与样本一致", () => {
    const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
      settingsResponse: { settings: { providerId?: string; modelId?: string } }
      toolOutputSample: unknown
    }

    expect(isAssistantConfigured(sample.settingsResponse.settings)).toBe(true)
    expect(isAssistantConfigured({ providerId: "openai" })).toBe(false)
    expect(formatAssistantMessagePath(null)).toBe(
      "/api/ai-assistant/sessions/new/message"
    )
    expect(formatAssistantMessagePath("sess-1")).toBe(
      "/api/ai-assistant/sessions/sess-1/message"
    )

    expect(
      canonicalizeAssistantSettings({ modelId: "m1", providerId: "p1" })
    ).toBe(canonicalizeAssistantSettings({ providerId: "p1", modelId: "m1" }))

    expect(mapToolPartType(AI_ASSISTANT_TOOL_NAME)).toBe(
      "tool-mcp__user-tools__call_computer_manager_api"
    )
    expect(mapToolPartType("bash")).toBe("tool-Bash")
    expect(formatToolBadgeLabel("success", 200)).toBe("HTTP 200")
    expect(formatToolBadgeLabel("error")).toBe("失败")

    const unwrapped = unwrapToolOutput(sample.toolOutputSample) as {
      status: number
      body: unknown
    }
    expect(unwrapped.status).toBe(200)
    expect(summarizeToolBody(unwrapped.body)).toContain("caddy")

    const ctx = buildAiAssistantContext({
      feature: "系统设置",
      status: "ready",
      summary: ["api_key=secret-123", "端口：51509"],
      lists: [
        {
          label: "项目",
          items: Array.from({ length: 15 }, (_, idx) => `item-${idx}`),
        },
      ],
    })
    expect(ctx).toContain("（已省略疑似凭据内容）")
    expect(ctx).not.toContain("secret-123")
    expect(ctx).toContain("仅列前 10 条")
    expect(ctx).toContain(AI_CONTEXT_NOTICE)
    expect(ctx.length).toBeLessThanOrEqual(AI_ASSISTANT_LIMITS.contextMaxChars)
  })
})
