import { splitInlineFaces } from "@web/features/ai-group/inline-faces"
import { describe, expect, it } from "vitest"
import { formatBrainSectionsForPrompt, parseBrainSections } from "./brain"
import {
  computeTypingDelayMs,
  describeFamiliarity,
  formatCoachNotes,
  formatConsensusPrompt,
  formatEarlierRecall,
  formatHistory,
  formatReactionFeedback,
  formatSearchResults,
  isEchoingRecentAi,
  isHumanGroupActive,
  limitBubblesByInterest,
  shouldAllowBigMeme,
  shouldMissMention,
} from "./engine"
import { findPersonaProfile, GROUP_PERSONAS } from "./personas"
import { computeActivity, extractMemoryQueryTerms } from "./store"

describe("ai-group personas, pacing, restraint & inline faces", () => {
  it("预置恰好 10 个来自真实群聊语料的角色，且 id 唯一", () => {
    expect(GROUP_PERSONAS).toHaveLength(10)
    const ids = new Set(GROUP_PERSONAS.map((p) => p.id))
    expect(ids.size).toBe(10)
    for (const p of GROUP_PERSONAS) {
      expect(p.gender).toBe("男")
      expect(p.age).toBeGreaterThanOrEqual(20)
      expect(p.age).toBeLessThanOrEqual(40)
      expect(p.city.length).toBeGreaterThan(0)
      expect(p.occupation.length).toBeGreaterThan(0)
      expect(p.sourceNames.length).toBeGreaterThan(0)
      expect(p.sourceAccounts.length).toBeGreaterThan(0)
      expect(p.hourlyWeights).toHaveLength(24)
      expect(p.known.length).toBeGreaterThan(0)
      expect(p.blindSpots.length).toBeGreaterThan(0)
      expect(p.strengths.length).toBeGreaterThan(0)
      expect(p.hobbies.length).toBeGreaterThan(0)
    }
    const cities = new Set(GROUP_PERSONAS.map((p) => p.city))
    expect(cities.size).toBe(10)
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
        reaction: null,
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
      reaction: null,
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
    const makeHumanMsgs = (count: number, userIds: readonly string[]) =>
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        senderType: "user" as const,
        senderId: userIds[i % userIds.length] ?? "user-a",
        senderName: userIds[i % userIds.length] ?? "user-a",
        text: "聊聊",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: null,
        ts: now - 30_000,
      }))

    // 只有 2 个真人或 10 分钟内未超过 10 句时都不算热聊。
    expect(
      isHumanGroupActive(makeHumanMsgs(12, ["user-a", "user-b"]), now)
    ).toBe(false)
    expect(
      isHumanGroupActive(makeHumanMsgs(10, ["user-a", "user-b", "user-c"]), now)
    ).toBe(false)
    // ≥3 个不同真人且 10 分钟内超过 10 句（≥11 句）才退居二线。
    expect(
      isHumanGroupActive(makeHumanMsgs(11, ["user-a", "user-b", "user-c"]), now)
    ).toBe(true)
  })

  it("上下文历史保留最近 200 条并明确区分说话人与自己", () => {
    const now = Date.now()
    const msgs = Array.from({ length: 220 }, (_, i) => ({
      id: i + 1,
      senderType: i % 3 === 0 ? ("user" as const) : ("ai" as const),
      senderId: i % 3 === 0 ? "me" : i % 3 === 1 ? "daigetang" : "stevent",
      senderName: i % 3 === 0 ? "我" : i % 3 === 1 ? "糖有点多" : "Kevin",
      text: `msg-${i + 1}`,
      replyToId: i === 219 ? 218 : null,
      memeId: null,
      meme: null,
      burstId: null,
      thought: null,
      reaction: null,
      ts: now - (220 - i) * 1000,
    }))
    const formatted = formatHistory(msgs, new Map(), "stevent")
    expect(formatted).not.toContain("#20 ")
    expect(formatted).toContain("#21 ")
    expect(formatted).toContain("#220 ")
    expect(formatted).toContain("用户(真人)")
    expect(formatted).toContain("糖有点多")
    expect(formatted).toContain("Kevin(你自己)")
    expect(formatted).toContain("(回#218·糖有点多)")
  })

  it("更早历史回忆能提取有效关键词并区分自己与别人以前说过的话", () => {
    const terms = extractMemoryQueryTerms(
      "@Kevin 你之前说过 Claude 的 502 日志和香港卡怎么弄"
    )
    expect(terms).toContain("claude")
    expect(terms).toContain("502")
    expect(terms).not.toContain("之前")
    expect(terms).not.toContain("说过")

    const now = Date.now()
    const recall = formatEarlierRecall({
      selfHits: [
        {
          id: 5,
          senderType: "ai",
          senderId: "stevent",
          senderName: "Kevin",
          text: "香港卡得走线下",
          replyToId: null,
          memeId: null,
          meme: null,
          burstId: null,
          thought: null,
          reaction: null,
          ts: now - 3 * 86_400_000,
        },
      ],
      otherHits: [
        {
          id: 6,
          senderType: "ai",
          senderId: "zilv",
          senderName: "阿明",
          text: "昨晚502占了一大半",
          replyToId: null,
          memeId: null,
          meme: null,
          burstId: null,
          thought: null,
          reaction: null,
          ts: now - 2 * 86_400_000,
        },
      ],
      memesById: new Map(),
      selfPersonaId: "stevent",
    })
    expect(recall).toContain("你以前说过的话：")
    expect(recall).toContain("Kevin(你自己): 香港卡得走线下")
    expect(recall).toContain("别人以前说过的话：")
    expect(recall).toContain("阿明: 昨晚502占了一大半")
  })

  it("场外点评不混入普通聊天记录也不计入真人热聊，仅作后台隐性共识蒸馏素材", () => {
    const now = Date.now()
    const msgs = [
      {
        id: 1,
        senderType: "user" as const,
        senderId: "me",
        senderName: "我",
        text: "这两天gemini怎么没重置了",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: null,
        ts: now - 60_000,
      },
      {
        id: 2,
        senderType: "coach" as const,
        senderId: "coach",
        senderName: "场外点评",
        text: "这里可以多来 1–2 个懂行的人聊聊各自体感，别冷场",
        replyToId: 1,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: null,
        ts: now - 30_000,
      },
    ]
    const history = formatHistory(msgs, new Map())
    expect(history).not.toContain("场外点评")
    expect(history).not.toContain("别冷场")
    const notes = formatCoachNotes(msgs)
    expect(notes).toContain("离线提炼素材·后台备注")
    expect(notes).toContain("不会直接注入任何群友角色对话 Prompt")
    expect(notes).toContain("针对 #1 我")
    expect(notes).toContain("这里可以多来 1–2 个懂行的人聊聊各自体感")
    expect(isHumanGroupActive(msgs, now)).toBe(false)
  })

  it("联网搜索结果格式化保留日期与摘要，空结果提醒诚实不编造", () => {
    const empty = formatSearchResults({
      query: "gemini 重置",
      hits: [],
      error: "超时",
    })
    expect(empty).toContain("没搜到靠谱结果")
    expect(empty).toContain("别编造")

    const filled = formatSearchResults({
      query: "gemini 圣诞 重置",
      nowMs: Date.parse("2026-12-29T12:00:00+08:00"),
      hits: [
        {
          title: "Gemini 圣诞节限额重置公告",
          url: "https://example.com",
          snippet: "12月25日临时重置一次",
          publishedAt: "2026-12-25",
        },
        {
          title: "月初重置旧闻",
          url: "https://example.com/old",
          snippet: "12月1日重置",
          publishedAt: "2026-12-01",
        },
      ],
    })
    expect(filled).toContain("Gemini 圣诞节限额重置公告")
    expect(filled).toContain("2026-12-25 · 4天前")
    expect(filled).toContain("28天前，偏旧")
    expect(filled).toContain("12月25日临时重置一次")
  })

  it("防复读检测能拦下连续 3 人复读相近短语", () => {
    const now = Date.now()
    const recent = [
      {
        id: 1,
        senderType: "ai" as const,
        senderId: "daigetang",
        senderName: "糖有点多",
        text: "三个pro 富哥",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: null,
        ts: now - 20_000,
      },
      {
        id: 2,
        senderType: "ai" as const,
        senderId: "zilv",
        senderName: "阿明",
        text: "三个pro [发呆]",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: null,
        ts: now - 10_000,
      },
    ]
    expect(isEchoingRecentAi("三个pro 妥妥有米[流泪]", recent)).toBe(true)
    expect(isEchoingRecentAi("现在低价卡多 其实不算夸张", recent)).toBe(false)
  })

  it("点赞与点踩反馈会整理成后续提示词段落", () => {
    const now = Date.now()
    const feedback = formatReactionFeedback([
      {
        id: 1,
        senderType: "ai",
        senderId: "zilv",
        senderName: "阿明",
        text: "我瞅瞅日志，502确实多",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: 1,
        ts: now,
      },
      {
        id: 2,
        senderType: "ai",
        senderId: "renpingsheng",
        senderName: "任我行行行",
        text: "看官方",
        replyToId: null,
        memeId: null,
        meme: null,
        burstId: null,
        thought: null,
        reaction: -1,
        ts: now,
      },
    ])
    expect(feedback).toContain("👍 阿明：我瞅瞅日志，502确实多")
    expect(feedback).toContain("👎 任我行行行：看官方")
  })

  it("群内隐性共识格式化为底层知识且提醒不刻意显摆", () => {
    expect(formatConsensusPrompt([])).toBe("")
    const out = formatConsensusPrompt([
      { id: 1, text: "低价bug卡较多，三个Pro不算富哥", createdAt: Date.now() },
    ])
    expect(out).toContain("群内默认隐性共识")
    expect(out).toContain("不用专门强调、不要显摆自己懂")
    expect(out).toContain("三个Pro不算富哥")
  })

  it("角色独立知识库 Markdown 可准确解析 4 个段落并忽略占位提示", () => {
    const sample = `# 阿明 的知识库与记忆

## 实用工具与 URL
- 中转站审计：https://pypi.org/project/relay-audit/
- （待补充）

## 个人知识积累
- 关注方向：502/超时排查

## 群聊记忆（群友与兴趣点）
- （暂无）

## 群氛围与热门话题观察
- 大家最近常聊低价卡与降智检测
`
    const sections = parseBrainSections(sample)
    expect(sections.resources).toEqual([
      "中转站审计：https://pypi.org/project/relay-audit/",
    ])
    expect(sections.knowledge).toEqual(["关注方向：502/超时排查"])
    expect(sections.memory).toEqual([])
    expect(sections.topics).toEqual(["大家最近常聊低价卡与降智检测"])

    const formatted = formatBrainSectionsForPrompt("zilv", sections)
    expect(formatted).toContain("data/ai-group-brains/zilv.md")
    expect(formatted).toContain("relay-audit")
    expect(formatted).toContain("不要刻意显摆".replace("不要", "不用"))
    expect(formatted).not.toContain("（暂无）")
  })
})
