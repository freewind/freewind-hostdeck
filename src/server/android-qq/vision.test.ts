import type { OcrTextItem } from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import {
  doesChatTitleMatch,
  extractHeaderTitle,
  findButtonByOcr,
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

  it("detects chat screen and finds send button in bottom area", () => {
    const items = [
      makeItem("你好", 180, 600, 320, 660),
      makeItem("发送", 900, 1750, 1030, 1830),
    ]
    expect(isChatScreenByOcr(items, W, H)).toBe(true)
    const btn = findButtonByOcr(items, W, H, ["发送"], {
      left: 0.65,
      top: 0.5,
      right: 1,
      bottom: 1,
    })
    expect(btn?.text).toBe("发送")
  })

  it("picks the matching search result below section header", () => {
    const items = [
      makeItem("搜索: 技术群", 120, 100, 520, 160),
      makeItem("取消", 920, 100, 1030, 160),
      makeItem("群聊", 40, 290, 140, 340),
      makeItem("技术交流群 (120)", 180, 390, 620, 450),
      makeItem("其他闲聊群", 180, 540, 460, 600),
    ]
    const match = findSearchResultByOcr(items, W, H, "技术交流群")
    expect(match?.item.text).toBe("技术交流群 (120)")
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
