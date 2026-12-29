import { splitInlineFaces } from "@web/features/ai-group/inline-faces"
import { describe, expect, it } from "vitest"
import {
  computeTypingDelayMs,
  describeFamiliarity,
  isHumanGroupActive,
  limitBubblesByInterest,
  shouldAllowBigMeme,
  shouldMissMention,
} from "./engine"
import { findPersonaProfile, GROUP_PERSONAS } from "./personas"
import { computeActivity } from "./store"

describe("ai-group personas, pacing, restraint & inline faces", () => {
  it("预置恰好 10 个来自真实群聊语料的角色，且 id 唯一", () => {
    expect(GROUP_PERSONAS).toHaveLength(10)
    const ids = new Set(GROUP_PERSONAS.map((p) => p.id))
    expect(ids.size).toBe(10)
    for (const p of GROUP_PERSONAS) {
      expect(p.gender).toBe("男")
      expect(p.age).toBeGreaterThanOrEqual(20)
      expect(p.age).toBeLessThanOrEqual(40)
      expect(p.occupation.length).toBeGreaterThan(0)
      expect(p.sourceNames.length).toBeGreaterThan(0)
      expect(p.sourceAccounts.length).toBeGreaterThan(0)
      expect(p.hourlyWeights).toHaveLength(24)
      expect(p.known.length).toBeGreaterThan(0)
      expect(p.blindSpots.length).toBeGreaterThan(0)
    }
  })

  it("作息门控准确区分夜猫子与白天派", () => {
    const zilv = findPersonaProfile("zilv")
    const candy = findPersonaProfile("daigetang")
    expect(zilv).toBeDefined()
    expect(candy).toBeDefined()
    if (!zilv || !candy) return
    expect(computeActivity(zilv, true, 3).status).toBe("sleeping")
    expect(computeActivity(zilv, true, 16).status).toBe("online")
    expect(computeActivity(candy, true, 6).status).toBe("sleeping")
    expect(computeActivity(candy, true, 22).status).toBe("online")
    expect(computeActivity(candy, false, 22).status).toBe("disabled")
  })

  it("微信内嵌文字表情可拆分为可视化片段并保留未知方括号原文", () => {
    expect(splitInlineFaces("穷学生[流泪]确实[未知词]")).toEqual([
      { type: "text", value: "穷学生", offset: 0 },
      { type: "face", value: "😭", raw: "[流泪]", offset: 3 },
      { type: "text", value: "确实", offset: 7 },
      { type: "text", value: "[未知词]", offset: 9 },
    ])
  })

  it("真实模式下打字和接话间隔显著慢于机关枪速度", () => {
    const normalFirst = computeTypingDelayMs({
      text: "确实",
      paceMode: "realistic",
      urgency: "low",
      interest: "normal",
      isFirstBubble: true,
    })
    const secondLine = computeTypingDelayMs({
      text: "今天这个接口好像确实不太稳",
      paceMode: "realistic",
      urgency: "normal",
      interest: "high",
      isFirstBubble: false,
    })
    expect(normalFirst).toBeGreaterThanOrEqual(14_000)
    expect(secondLine).toBeGreaterThanOrEqual(6_500)
  })

  it("平铺群聊硬门控：一般兴趣最多 1 句，有人密集发言时克制不连发", () => {
    const lines = ["第一句", "第二句", "第三句", "第四句"]
    expect(
      limitBubblesByInterest({
        bubbles: lines,
        interest: "normal",
        urgency: "low",
        mentioned: false,
        hasDenseActiveSpeaker: false,
      })
    ).toEqual(["第一句"])
    expect(
      limitBubblesByInterest({
        bubbles: lines,
        interest: "high",
        urgency: "low",
        mentioned: true,
        hasDenseActiveSpeaker: false,
      })
    ).toEqual(["第一句", "第二句", "第三句"])
    expect(
      limitBubblesByInterest({
        bubbles: lines,
        interest: "high",
        urgency: "low",
        mentioned: false,
        hasDenseActiveSpeaker: true,
      })
    ).toEqual(["第一句"])
  })

  it("大梗图冷却与互聊降频生效", () => {
    const now = Date.now()
    const withRecentMeme = [
      {
        id: 1,
        senderType: "ai" as const,
        senderId: "naixin",
        senderName: "路过",
        text: "",
        replyToId: null,
        memeId: "meme-melon",
        meme: null,
        burstId: null,
        thought: null,
        ts: now - 10_000,
      },
    ]
    expect(
      shouldAllowBigMeme({
        requestedMemeId: "meme-lol",
        mode: "proactive",
        recent: withRecentMeme,
        personaStickerProb: 0.4,
        now,
        randomValue: 0,
      })
    ).toBeNull()

    const denseMsgs = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      senderType: "ai" as const,
      senderId: i % 2 === 0 ? "renpingsheng" : "daigetang",
      senderName: "群友",
      text: "短句",
      replyToId: null,
      memeId: null,
      meme: null,
      burstId: null,
      thought: null,
      ts: now - 20_000,
    }))
    expect(
      shouldAllowBigMeme({
        requestedMemeId: "meme-lol",
        mode: "reply",
        recent: denseMsgs,
        personaStickerProb: 0.4,
        now,
        randomValue: 0.2,
      })
    ).toBeNull()
  })

  it("陌生人距离感、被 @ 漏看与真人热聊自动退居二线", () => {
    expect(describeFamiliarity(10)).toContain("不熟")
    expect(describeFamiliarity(40)).toContain("眼熟")
    expect(describeFamiliarity(80)).toContain("熟人")

    expect(
      shouldMissMention({
        mood: "忙碌",
        familiarity: 10,
        activityWeight: 50,
        useScheduleGate: true,
        paceMode: "realistic",
        randomValue: 0.1,
      })
    ).toBe(true)
    expect(
      shouldMissMention({
        mood: "开心",
        familiarity: 10,
        activityWeight: 90,
        useScheduleGate: true,
        paceMode: "fast",
        randomValue: 0,
      })
    ).toBe(false)

    const now = Date.now()
    // 只有 1 个真人连续自言自语时不算「热聊起来了」，避免把群冻死。
    const singleHumanBurst = Array.from({ length: 4 }, (_, i) => ({
      id: i + 1,
      senderType: "user" as const,
      senderId: "me",
      senderName: "我",
      text: "有人吗",
      replyToId: null,
      memeId: null,
      meme: null,
      burstId: null,
      thought: null,
      ts: now - 30_000,
    }))
    expect(isHumanGroupActive(singleHumanBurst, now)).toBe(false)

    // ≥2 个不同真人在 10 分钟内互动满 4 条才退居二线。
    const twoHumansChat = singleHumanBurst.map((m, i) => ({
      ...m,
      senderId: i % 2 === 0 ? "user-a" : "user-b",
    }))
    expect(isHumanGroupActive(twoHumansChat, now)).toBe(true)
  })
})
