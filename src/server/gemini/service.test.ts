import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { exportGeminiSession } from "./service"

const createTempGeminiHome = () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-gemini-"))
  const sourceDir = path.join(homeDir, ".gemini", "antigravity")
  fs.mkdirSync(sourceDir, { recursive: true })

  const dbPath = path.join(sourceDir, "conversation_summaries.db")
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT,
      preview TEXT,
      step_count INTEGER,
      last_modified_time TEXT,
      last_user_input_time TEXT,
      workspace_uris TEXT,
      status TEXT,
      source TEXT,
      project_id TEXT,
      agent_name TEXT
    );
  `)

  return { homeDir, sourceDir, db }
}

const insertSummary = (
  db: DatabaseSync,
  input: { id: string; title: string; preview: string; stepCount: number }
) => {
  db.prepare(
    `INSERT INTO conversation_summaries (
      conversation_id, title, preview, step_count, last_modified_time,
      last_user_input_time, workspace_uris, status, source, project_id, agent_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.id,
    input.title,
    input.preview,
    input.stepCount,
    "2026-12-26 09:57:54+00:00",
    "2026-12-26 09:55:00+00:00",
    JSON.stringify(["file:///Users/demo/project"]),
    "IDLE",
    "ide",
    "proj-1",
    "agent"
  )
}

const writeTranscript = (
  sourceDir: string,
  conversationId: string,
  records: Array<Record<string, unknown>>
) => {
  const logDir = path.join(
    sourceDir,
    "brain",
    conversationId,
    ".system_generated",
    "logs"
  )
  fs.mkdirSync(logDir, { recursive: true })
  fs.writeFileSync(
    path.join(logDir, "transcript_full.jsonl"),
    `${records.map((item) => JSON.stringify(item)).join("\n")}\n`,
    "utf8"
  )
}

describe("exportGeminiSession", () => {
  let homeDir = ""

  beforeEach(() => {
    homeDir = ""
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (homeDir) {
      fs.rmSync(homeDir, { recursive: true, force: true })
    }
  })

  it("按时间顺序导出完整 Markdown 对话并提取 USER_REQUEST 正文", () => {
    const setup = createTempGeminiHome()
    homeDir = setup.homeDir
    vi.spyOn(os, "homedir").mockReturnValue(homeDir)

    const id = "dee20252-af18-4066-b43e-45cd2f065ca0"
    insertSummary(setup.db, {
      id,
      title: "Extracting Authy 2FA Seed",
      preview: "Extracting Authy 2FA Seed",
      stepCount: 4,
    })
    setup.db.close()

    writeTranscript(setup.sourceDir, id, [
      {
        step_index: 0,
        type: "USER_INPUT",
        created_at: "2026-12-26T09:23:45Z",
        content:
          "<USER_REQUEST>\n第一轮问题\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>",
        media: [{ mime_type: "image/png", uri: "/tmp/shot.png" }],
      },
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-26T09:23:50Z",
        thinking: "internal reasoning",
        tool_calls: [{ name: "run_command", args: { CommandLine: "ls" } }],
      },
      {
        step_index: 2,
        type: "GENERIC",
        created_at: "2026-12-26T09:23:51Z",
        content: "raw tool stdout",
      },
      {
        step_index: 3,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-26T09:24:00Z",
        content: "第一轮完整回复",
      },
      {
        step_index: 4,
        type: "SYSTEM_MESSAGE",
        created_at: "2026-12-26T09:24:10Z",
        content: "system noise",
      },
      {
        step_index: 5,
        type: "USER_INPUT",
        created_at: "2026-12-26T09:25:00Z",
        content: "<USER_REQUEST>\n第二轮追问\n</USER_REQUEST>",
      },
      {
        step_index: 6,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-26T09:25:10Z",
        content: "第二轮完整回复",
      },
      {
        step_index: 7,
        type: "ERROR_MESSAGE",
        created_at: "2026-12-26T09:25:20Z",
        error: "网络超时",
      },
    ])

    const result = exportGeminiSession("antigravity", id, "markdown")

    expect(result.filename).toBe(
      "antigravity-Extracting-Authy-2FA-Seed-dee20252.md"
    )
    expect(result.mimeType).toBe("text/markdown;charset=utf-8")
    expect(result.content).toContain("## User · 2026-12-26T09:23:45Z")
    expect(result.content).toContain("第一轮问题")
    expect(result.content).toContain("- 附件: `/tmp/shot.png`")
    expect(result.content).not.toContain("ADDITIONAL_METADATA")
    expect(result.content).not.toContain("raw tool stdout")
    expect(result.content).not.toContain("system noise")
    expect(result.content).toContain("第一轮完整回复")
    expect(result.content).toContain("第二轮追问")
    expect(result.content).toContain("第二轮完整回复")
    expect(result.content).toContain("> 网络超时")
    expect(result.content.indexOf("第一轮完整回复")).toBeLessThan(
      result.content.indexOf("第二轮追问")
    )
  })

  it("JSON 导出保留 transcript_full.jsonl 的全部原始记录", () => {
    const setup = createTempGeminiHome()
    homeDir = setup.homeDir
    vi.spyOn(os, "homedir").mockReturnValue(homeDir)

    const id = "11111111-2222-3333-4444-555555555555"
    insertSummary(setup.db, {
      id,
      title: "Full JSON Session",
      preview: "Full JSON Session",
      stepCount: 2,
    })
    setup.db.close()

    writeTranscript(setup.sourceDir, id, [
      {
        step_index: 0,
        type: "USER_INPUT",
        created_at: "2026-12-26T10:00:00Z",
        content: "<USER_REQUEST>hello</USER_REQUEST>",
      },
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-26T10:00:02Z",
        thinking: "think text",
        tool_calls: [{ name: "read_file", args: { Path: "/a" } }],
        content: "world",
      },
    ])

    const result = exportGeminiSession("antigravity", id, "json")
    const parsed = JSON.parse(result.content) as {
      transcript: { exists: boolean; entryCount: number; entries: unknown[] }
    }

    expect(result.filename).toBe("antigravity-Full-JSON-Session-11111111.json")
    expect(parsed.transcript.exists).toBe(true)
    expect(parsed.transcript.entryCount).toBe(2)
    expect(parsed.transcript.entries[1]).toMatchObject({
      thinking: "think text",
      content: "world",
    })
  })

  it("缺少 transcript_full.jsonl 时明确提示而非伪装完整导出", () => {
    const setup = createTempGeminiHome()
    homeDir = setup.homeDir
    vi.spyOn(os, "homedir").mockReturnValue(homeDir)

    const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    insertSummary(setup.db, {
      id,
      title: "Empty Session",
      preview: "Empty Session",
      stepCount: 0,
    })
    setup.db.close()

    const result = exportGeminiSession("antigravity", id, "markdown")

    expect(result.note).toContain("未找到完整会话日志文件")
    expect(result.content).toContain("未找到会话日志文件")
  })
})
