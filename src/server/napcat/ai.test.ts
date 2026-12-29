import { NapcatAiReplyBodySchema } from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import { buildCandidatesUserPrompt, parseAiCandidates } from "./ai"

describe("NapCat AI 候选回复提示词与解析", () => {
  it("buildCandidatesUserPrompt 正确组合上下文、参考材料与排除候选", () => {
    const prompt = buildCandidatesUserPrompt({
      historyBlock: "张三: 周末有空吗？",
      referenceMaterial: "周六上午要体检，下午有空",
      excludeCandidates: ["周六上午不行", "周天可以"],
    })
    expect(prompt).toContain("最近聊天记录：\n张三: 周末有空吗？")
    expect(prompt).toContain("参考材料：\n周六上午要体检，下午有空")
    expect(prompt).toContain("- 周六上午不行")
    expect(prompt).toContain("- 周天可以")
    expect(prompt).toContain("生成 3 个可直接发送的候选回复")
  })

  it("buildCandidatesUserPrompt 在无参考材料和无排除项时保持简洁", () => {
    const prompt = buildCandidatesUserPrompt({
      historyBlock: "李四: 吃饭了吗",
      referenceMaterial: "   ",
      excludeCandidates: [],
    })
    expect(prompt).toContain("最近聊天记录：\n李四: 吃饭了吗")
    expect(prompt).not.toContain("参考材料：")
    expect(prompt).not.toContain("之前已经展示过")
  })

  it("parseAiCandidates 支持纯 JSON、Markdown 代码块与额外包裹文本", () => {
    expect(
      parseAiCandidates('{"candidates":["方案A","方案B","方案C"]}')
    ).toEqual(["方案A", "方案B", "方案C"])

    expect(
      parseAiCandidates('```json\n{"candidates":["A","B","C","D"]}\n```')
    ).toEqual(["A", "B", "C"])

    expect(
      parseAiCandidates(
        '好的，这是回复：{"candidates":["  第一条 ","第一条","第二条",""]} 完成'
      )
    ).toEqual(["第一条", "第二条"])
  })

  it("parseAiCandidates 过滤已展示过的旧候选并拒绝非法内容", () => {
    expect(
      parseAiCandidates(
        '{"candidates":["旧候选1","新候选1","新候选2","新候选3"]}',
        ["旧候选1"]
      )
    ).toEqual(["新候选1", "新候选2", "新候选3"])

    expect(
      parseAiCandidates('{"candidates":["旧候选1"]}', ["旧候选1"])
    ).toEqual([])
    expect(parseAiCandidates("不是 JSON")).toEqual([])
    expect(parseAiCandidates("")).toEqual([])
  })

  it("NapcatAiReplyBodySchema 默认空参考材料与空排除列表", () => {
    const parsed = NapcatAiReplyBodySchema.parse({
      type: "private",
      targetId: "23246779",
    })
    expect(parsed).toEqual({
      type: "private",
      targetId: "23246779",
      referenceMaterial: "",
      excludeCandidates: [],
    })
  })
})
