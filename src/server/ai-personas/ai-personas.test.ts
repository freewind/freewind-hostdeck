import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { buildAssistantSystemPrompt } from "@server/ai-assistant/session"
import { describe, expect, it } from "vitest"
import { DEFAULT_AI_PERSONA_SEEDS } from "./defaults"
import { buildPersonaSystemPrompt } from "./prompt"
import { AiPersonaStore } from "./store"

const withTempDb = (fn: (dbFile: string) => void) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-ai-personas-"))
  try {
    fn(path.join(dir, "settings.sqlite3"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("AiPersonaStore 种子、迁移与 CRUD", () => {
  it("首次初始化导入 10 个内置角色，删除后重启不会复活", () => {
    withTempDb((dbFile) => {
      const store1 = new AiPersonaStore(dbFile)
      const initial = store1.list()
      expect(initial).toHaveLength(10)
      expect(initial.map((p) => p.id)).toEqual(
        DEFAULT_AI_PERSONA_SEEDS.map((p) => p.id)
      )

      store1.delete("stevent")
      expect(store1.get("stevent")).toBeNull()
      expect(store1.list()).toHaveLength(9)
      store1.close()

      const store2 = new AiPersonaStore(dbFile)
      expect(store2.list()).toHaveLength(9)
      expect(store2.get("stevent")).toBeNull()
      store2.close()
    })
  })

  it("从老库 ai_group_persona_states 平滑迁移自定义字段而不丢运行态数据", () => {
    withTempDb((dbFile) => {
      const legacyDb = new DatabaseSync(dbFile)
      legacyDb.exec(`
        CREATE TABLE ai_group_persona_states (
          persona_id TEXT PRIMARY KEY,
          enabled INTEGER NOT NULL DEFAULT 1,
          mood TEXT NOT NULL DEFAULT '正常',
          energy INTEGER NOT NULL DEFAULT 80,
          familiarity INTEGER NOT NULL DEFAULT 15,
          daily_cap INTEGER NOT NULL DEFAULT 6,
          busy_reason TEXT NOT NULL DEFAULT '',
          known_json TEXT NOT NULL DEFAULT '[]',
          blind_spots_json TEXT NOT NULL DEFAULT '[]',
          strengths_json TEXT NOT NULL DEFAULT '',
          hobbies_json TEXT NOT NULL DEFAULT '',
          learned_json TEXT NOT NULL DEFAULT '[]',
          faded_json TEXT NOT NULL DEFAULT '[]',
          source_names_json TEXT NOT NULL DEFAULT '',
          source_accounts_json TEXT NOT NULL DEFAULT '',
          message_count INTEGER NOT NULL DEFAULT 0,
          last_spoke_at INTEGER
        );
      `)
      legacyDb
        .prepare(
          `INSERT INTO ai_group_persona_states(
             persona_id, enabled, mood, familiarity, daily_cap,
             known_json, blind_spots_json, strengths_json, hobbies_json,
             learned_json, source_names_json, source_accounts_json, message_count
           ) VALUES (?, 0, '犯困', 72, 12, ?, ?, ?, ?, ?, ?, ?, 42)`
        )
        .run(
          "zilv",
          JSON.stringify(["自定义擅长"]),
          JSON.stringify(["自定义盲区"]),
          JSON.stringify(["日志排查Pro"]),
          JSON.stringify(["深夜咖啡"]),
          JSON.stringify(["新学到的事"]),
          JSON.stringify(["自律", "老明"]),
          JSON.stringify([{ platform: "wx", accountId: "wxid_custom_1" }])
        )
      legacyDb.close()

      const store = new AiPersonaStore(dbFile)
      const zilv = store.require("zilv")
      expect(zilv.known).toEqual(["自定义擅长"])
      expect(zilv.blindSpots).toEqual(["自定义盲区"])
      expect(zilv.strengths).toEqual(["日志排查Pro"])
      expect(zilv.hobbies).toEqual(["深夜咖啡"])
      expect(zilv.sourceNames).toEqual(["自律", "老明"])
      expect(zilv.sourceAccounts).toEqual([
        { platform: "wx", accountId: "wxid_custom_1" },
      ])
      expect(zilv.stylePrompt.length).toBeGreaterThan(0)
      store.close()

      // 确认群聊运行态表中的历史数据完整保留
      const checkDb = new DatabaseSync(dbFile)
      const row = checkDb
        .prepare(
          "SELECT enabled, mood, familiarity, daily_cap, learned_json, message_count FROM ai_group_persona_states WHERE persona_id='zilv'"
        )
        .get() as {
        enabled: number
        mood: string
        familiarity: number
        daily_cap: number
        learned_json: string
        message_count: number
      }
      expect(row).toEqual({
        enabled: 0,
        mood: "犯困",
        familiarity: 72,
        daily_cap: 12,
        learned_json: JSON.stringify(["新学到的事"]),
        message_count: 42,
      })
      checkDb.close()
    })
  })

  it("支持新建、更新、重复 ID 冲突校验与删除", () => {
    withTempDb((dbFile) => {
      const store = new AiPersonaStore(dbFile)
      const created = store.create({
        id: "coder-bot",
        name: "小码",
        stylePrompt: "你是务实的 TypeScript 工程师，回答简洁。",
        tagline: "代码助手",
        strengths: ["TypeScript", "Vite"],
        hobbies: ["折腾开源"],
      })
      expect(created.id).toBe("coder-bot")
      expect(created.shortName).toBe("小")
      expect(created.strengths).toEqual(["TypeScript", "Vite"])

      expect(() =>
        store.create({
          id: "coder-bot",
          name: "重复",
          stylePrompt: "重复 ID",
        })
      ).toThrow("角色 ID 已存在")

      const updated = store.update("coder-bot", {
        name: "小码Pro",
        badge: "专家",
        city: "杭州",
      })
      expect(updated.name).toBe("小码Pro")
      expect(updated.badge).toBe("专家")
      expect(updated.city).toBe("杭州")
      expect(updated.stylePrompt).toBe(
        "你是务实的 TypeScript 工程师，回答简洁。"
      )

      store.delete("coder-bot")
      expect(() => store.require("coder-bot")).toThrow("AI 角色不存在")
      expect(() => store.delete("coder-bot")).toThrow("AI 角色不存在")
      store.close()
    })
  })
})

describe("角色系统提示词拼接（AI Chat / 通用）", () => {
  it("buildPersonaSystemPrompt 注入角色人设与补充提示词，不泄漏群聊 JSON 协议", () => {
    withTempDb((dbFile) => {
      const store = new AiPersonaStore(dbFile)
      const persona = store.require("zilv")
      const prompt = buildPersonaSystemPrompt(persona, {
        sceneHeader: "测试场景：私聊回复",
        supplementPrompt: "只用两句话内回答。",
      })
      expect(prompt).toContain("测试场景：私聊回复")
      expect(prompt).toContain("你是阿明")
      expect(prompt).toContain("502/超时/缓存日志定位排查")
      expect(prompt).toContain("## 补充提示词\n只用两句话内回答。")
      expect(prompt).not.toContain('"action": "speak"')
      expect(prompt).not.toContain("dailyCap")

      const assistantNoPersona = buildAssistantSystemPrompt("基础规则", null)
      expect(assistantNoPersona).toBe("基础规则")

      const assistantWithPersona = buildAssistantSystemPrompt(
        "基础规则",
        persona
      )
      expect(assistantWithPersona).toContain("你是阿明")
      expect(assistantWithPersona).toContain(
        "## 控制台助手能力与安全规则\n基础规则"
      )
      store.close()
    })
  })
})
