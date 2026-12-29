import { describe, expect, it } from "vitest"
import {
  computeTextSimilarity,
  decodeImageBase64,
  filterOcrItemsByRegion,
  normalizeOcrText,
} from "./utils"

describe("ocr utils", () => {
  it("normalizes whitespace, group member count suffixes, and trailing ellipsis", () => {
    expect(normalizeOcrText("AI 交流群 (128)")).toBe("ai交流群")
    expect(normalizeOcrText("技术讨论组（56）…")).toBe("技术讨论组")
    expect(normalizeOcrText("张三...")).toBe("张三")
  })

  it("computes similarity resilient to truncation and extra noise", () => {
    expect(computeTextSimilarity("AI交流群 (88)", "AI交流群")).toBeGreaterThan(
      0.8
    )
    expect(computeTextSimilarity("完全不相干的群", "技术交流群")).toBeLessThan(
      0.5
    )
  })

  it("filters items by normalized region", () => {
    const items = [
      {
        text: "顶部标题",
        score: 0.99,
        bounds: {
          left: 300,
          top: 80,
          right: 700,
          bottom: 140,
          cx: 500,
          cy: 110,
        },
      },
      {
        text: "底部按钮",
        score: 0.99,
        bounds: {
          left: 800,
          top: 1760,
          right: 1000,
          bottom: 1840,
          cx: 900,
          cy: 1800,
        },
      },
    ]
    const topOnly = filterOcrItemsByRegion(items, 1080, 1920, {
      left: 0,
      top: 0,
      right: 1,
      bottom: 0.2,
    })
    expect(topOnly.map((item) => item.text)).toEqual(["顶部标题"])
  })

  it("strips data URL prefix before base64 decoding", () => {
    const encoded = Buffer.from("hello-ocr").toString("base64")
    expect(
      decodeImageBase64(`data:image/png;base64,${encoded}`).toString("utf8")
    ).toBe("hello-ocr")
  })
})
