import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  AI_TOPIC_TOOL_RULES,
  buildTopicPromptEnvelope,
  buildTopicSystemPrompt,
  canDeleteThread,
  canonicalizeTopicSettings,
  computeThreadUnreadCount,
  normalizeTopicLocation,
  resolveActiveThread,
  toolActivityLabel,
  validateTopicTitle,
} from "../src/protocol"
import {
  AI_TOPIC_DB_DDL,
  AI_TOPIC_STARTUP_RECOVERY_SQL,
  AI_TOPIC_TABLES,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/topic-sample.json"
)

describe("AI Topics storage & protocol contract", () => {
  it("DDL 覆盖四张表、WAL 模式与重启 running->unknown 恢复语句", () => {
    const ddl = AI_TOPIC_DB_DDL.join("\n")
    expect(ddl).toContain("PRAGMA journal_mode = WAL;")
    expect(ddl).toContain("PRAGMA synchronous = NORMAL;")
    expect(ddl).toContain(AI_TOPIC_TABLES.settings)
    expect(ddl).toContain(AI_TOPIC_TABLES.topic)
    expect(ddl).toContain(AI_TOPIC_TABLES.thread)
    expect(ddl).toContain(AI_TOPIC_TABLES.message)
    expect(AI_TOPIC_STARTUP_RECOVERY_SQL).toContain("status='unknown'")
  })

  it("URL 空参规整、线程回退与删除最后一个可用线程守卫符合真实实现", () => {
    expect(normalizeTopicLocation({ topic: "", thread: "" })).toEqual({
      topicId: null,
      threadId: null,
    })

    const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
      threads: readonly {
        id: string
        archivedAt: number | null
        unreadCount: number
      }[]
      messages: readonly {
        threadId: string
        role: "user" | "agent"
        seq: number
      }[]
    }

    // 显式命中归档线程时保留；不存在时回退到第一个未归档线程
    expect(resolveActiveThread(sample.threads, "th-done")?.id).toBe("th-done")
    expect(resolveActiveThread(sample.threads, "missing")?.id).toBe(
      "th-default"
    )

    // 未读只统计 role='agent' 且 seq > last_read_seq
    expect(computeThreadUnreadCount(sample.messages, "th-default", 0)).toBe(1)
    expect(computeThreadUnreadCount(sample.messages, "th-sse", 0)).toBe(1)
    expect(computeThreadUnreadCount(sample.messages, "th-sse", 3)).toBe(0)

    // 只剩 1 个未归档线程时禁止删它，但允许删已归档线程
    const onlyOneActive = [
      { id: "a", archivedAt: null },
      { id: "b", archivedAt: 1000 },
    ]
    expect(canDeleteThread(onlyOneActive, "a").ok).toBe(false)
    expect(canDeleteThread(onlyOneActive, "b").ok).toBe(true)
  })

  it("系统提示词拼接、信封格式、设置规范化与工具活动标签确定性一致", () => {
    expect(buildTopicSystemPrompt("  ", "DEFAULT")).toBe("DEFAULT")
    expect(buildTopicSystemPrompt("你很简洁", "DEFAULT")).toBe(
      `你很简洁\n\n${AI_TOPIC_TOOL_RULES}`
    )
    expect(
      buildTopicPromptEnvelope({ id: "th-1", title: "默认线程" }, "你好")
    ).toBe("【线程 默认线程｜th-1】\n你好")
    expect(canonicalizeTopicSettings({ modelId: "m1", providerId: "p1" })).toBe(
      canonicalizeTopicSettings({ providerId: "p1", modelId: "m1" })
    )
    expect(toolActivityLabel("reply_thread")).toBe("正在写入线程")
    expect(toolActivityLabel("unknown_tool")).toBe("正在执行")
    expect(validateTopicTitle("   ").ok).toBe(false)
    expect(validateTopicTitle("  有效标题  ")).toEqual({
      ok: true,
      title: "有效标题",
    })
  })
})
