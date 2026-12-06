import { describe, expect, it } from "vitest"
import { clampGridColumns, isMediaExtension } from "../../_shared/media"

describe("Videos spec", () => {
  it("校验视频格式识别与列数边界", () => {
    expect(isMediaExtension("videos", "movie.mp4")).toBe(true)
    expect(isMediaExtension("videos", "clip.MOV")).toBe(true)
    expect(isMediaExtension("videos", "photo.jpg")).toBe(false)
    expect(clampGridColumns("videos", 1)).toBe(2)
    expect(clampGridColumns("videos", 12)).toBe(8)
  })
})
