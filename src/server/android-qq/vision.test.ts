import type { OcrTextItem } from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import {
  doesChatTitleMatch,
  extractHeaderTitle,
  findButtonByOcr,
  findHomeRecentChatByOcr,
  findSearchResultByOcr,
  isChatScreenByOcr,
} from "./vision"

const makeItem = (
  text: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
  score = 0.98
): OcrTextItem => ({
  text,
  score,
  bounds: {
    left,
    top,
    right,
    bottom,
    cx: Math.round((left + right) / 2),
    cy: Math.round((top + bottom) / 2),
  },
})

describe("android-qq vision helpers", () => {
  const W = 1080
  const H = 1920

  it("extracts chat header title ignoring clock and battery status bar", () => {
    const items = [
      makeItem("02:50", 40, 18, 160, 56),
      makeItem("95%", 960, 18, 1040, 56),
      makeItem("AI 测试群 (42)", 320, 110, 760, 170),
      makeItem("大家好", 180, 420, 420, 480),
    ]
    expect(extractHeaderTitle(items, W, H)).toBe("AI 测试群 (42)")
  })

  it("detects chat screen and finds send button without confusing profile card", () => {
    const chatItems = [
      makeItem("你好", 180, 600, 320, 660),
      makeItem("发送", 900, 1700, 994, 1766),
    ]
    expect(isChatScreenByOcr(chatItems, W, H)).toBe(true)
    const btn = findButtonByOcr(chatItems, W, H, ["发送"], {
      left: 0.65,
      top: 0.5,
      right: 1,
      bottom: 1,
    })
    expect(btn?.text).toBe("发送")

    // 个人资料卡底部的「发消息」按钮不应被误判为已在聊天窗
    const profileItems = [makeItem("发消息", 420, 1720, 660, 1790)]
    expect(isChatScreenByOcr(profileItems, W, H)).toBe(false)
  })

  it("finds visible chat directly on QQ messages home screen", () => {
    const homeItems = [
      makeItem("搜索", 480, 270, 630, 318),
      makeItem("腾讯新闻", 200, 420, 390, 470),
      makeItem("Freewind", 200, 810, 390, 860),
      makeItem("消息", 90, 1860, 186, 1912),
    ]
    expect(findHomeRecentChatByOcr(homeItems, W, H, "freewind")?.text).toBe(
      "Freewind"
    )
    expect(findHomeRecentChatByOcr(homeItems, W, H, "23246779")).toBeNull()
  })

  it("picks Freewind above 「联系人」subtitle and skips search suggestion rows", () => {
    // 复现 MI_6 真实 QQ 搜索结果页截图 OCR
    const items = [
      makeItem("Q freewind", 74, 141, 310, 182),
      makeItem("取消", 923, 137, 1039, 186),
      makeItem("最常使用", 40, 265, 192, 316),
      makeItem("Freewind", 180, 384, 370, 434),
      makeItem("联系人", 180, 446, 300, 496),
      makeItem("搜索综合结果（人/群/频道等更多内容）", 37, 578, 699, 628),
      makeItem("Q freewind", 46, 698, 284, 742),
      makeItem("© freewind", 46, 828, 284, 872),
    ]
    const match = findSearchResultByOcr(items, W, H, "freewind")
    expect(match?.item.text).toBe("Freewind")
  })

  it("skips 「23246779- 用户」header and picks 「Freewind（23246779）」", () => {
    // 复现 MI_6 真实 QQ 号搜索结果页截图 OCR
    const items = [
      makeItem("Q 23246779", 74, 141, 340, 182),
      makeItem("取消", 923, 137, 1039, 186),
      makeItem("全部", 40, 260, 120, 308),
      makeItem("用户", 160, 260, 240, 308),
      makeItem("23246779- 用户", 40, 360, 320, 410),
      makeItem("更多〉", 910, 360, 1039, 410),
      makeItem("Freewind（23246779）", 180, 460, 620, 512),
      makeItem("已添加", 900, 460, 1039, 512),
    ]
    const match = findSearchResultByOcr(items, W, H, "23246779")
    expect(match?.item.text).toBe("Freewind（23246779）")
  })

  it("matches chat titles ignoring count suffix and ellipsis", () => {
    expect(doesChatTitleMatch("技术交流群 (120)", "技术交流群").matched).toBe(
      true
    )
    expect(doesChatTitleMatch("技术交流群...", "技术交流群").matched).toBe(true)
    expect(doesChatTitleMatch("张三", "技术交流群").matched).toBe(false)
    expect(doesChatTitleMatch(null, "技术交流群").matched).toBe(false)
  })
})
