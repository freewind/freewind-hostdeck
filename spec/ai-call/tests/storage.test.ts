import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  AI_CALL_SPEAK_RULES,
  buildCallSystemPrompt,
  canDeleteCallSession,
  deriveCallPhase,
  deriveCallStatusLabel,
  isLiveTextAlreadyStored,
  speakableText,
  takeSpeakableSentences,
  validateCallTitle,
  validatePersonaDraft,
} from "../src/protocol"
import {
  AI_CALL_DB_DDL,
  AI_CALL_LEGACY_MIGRATION_SQL,
  AI_CALL_STARTUP_RECOVERY_SQL,
  AI_CALL_TABLES,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/call-sample.json"
)

describe("AI Call storage & protocol contract", () => {
  it("DDL 覆盖三张表、WAL 模式、persona_id 迁移与重启 running->unknown 恢复", () => {
    const ddl = AI_CALL_DB_DDL.join("\n")
    expect(ddl).toContain("PRAGMA journal_mode = WAL;")
    expect(ddl).toContain("PRAGMA synchronous = NORMAL;")
    expect(ddl).toContain(AI_CALL_TABLES.persona)
    expect(ddl).toContain(AI_CALL_TABLES.session)
    expect(ddl).toContain(AI_CALL_TABLES.message)
    expect(AI_CALL_LEGACY_MIGRATION_SQL).toContain("ADD COLUMN persona_id")
    expect(AI_CALL_STARTUP_RECOVERY_SQL).toContain("status='unknown'")
  })

  it("系统提示词始终附带说话规则、标题与角色草稿校验及删会话守卫符合真实实现", () => {
    expect(buildCallSystemPrompt("   ")).toBe(AI_CALL_SPEAK_RULES)
    expect(buildCallSystemPrompt("说话干脆")).toBe(
      `说话干脆\n\n${AI_CALL_SPEAK_RULES}`
    )
    expect(validateCallTitle("   ").ok).toBe(false)
    expect(validateCallTitle("  今晚排查  ")).toEqual({
      ok: true,
      title: "今晚排查",
    })
    expect(
      validatePersonaDraft({
        name: "顾问",
        systemPrompt: "",
        providerId: "",
        modelId: "gpt-5",
      }).ok
    ).toBe(false)
    expect(
      validatePersonaDraft({
        name: "顾问",
        systemPrompt: "简洁",
        providerId: "openai",
        modelId: "gpt-5",
      }).ok
    ).toBe(true)
    expect(canDeleteCallSession({ status: "running" }).ok).toBe(false)
    expect(canDeleteCallSession({ status: "unknown" }).ok).toBe(true)
  })

  it("阶段与状态标签、TTS 断句清洗、以及气泡去重规则与样本一致", () => {
    const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
      messages: readonly { role: "user" | "agent"; body: string }[]
    }

    expect(
      isLiveTextAlreadyStored(
        sample.messages,
        "它的启动命令是 pnpm start，当前监听在全网卡"
      )
    ).toBe(true)
    expect(isLiveTextAlreadyStored(sample.messages, "还没落盘的新句")).toBe(
      false
    )

    expect(deriveCallPhase({ speaking: true, busy: true })).toBe("speaking")
    expect(deriveCallPhase({ speaking: false, busy: true })).toBe("thinking")
    expect(deriveCallPhase({ speaking: false, busy: false })).toBe("listening")
    expect(
      deriveCallStatusLabel({ recognizing: true, phase: "listening" })
    ).toBe("正在识别")

    expect(speakableText("**51510** 端口 [详情](https://example.com)")).toBe(
      "51510 端口 详情"
    )
    const [sentences, rest] = takeSpeakableSentences("第一句好了。第二句还没")
    expect(sentences).toEqual(["第一句好了。"])
    expect(rest).toBe("第二句还没")
  })
})
