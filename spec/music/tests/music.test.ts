import { describe, expect, it } from "vitest"
import { isMediaExtension, nextPlayIndex } from "../../_shared/media"

describe("Music spec", () => {
  it("校验音频格式与播放队列切歌模式（顺序/单曲循环/随机）", () => {
    expect(isMediaExtension("music", "song.flac")).toBe(true)
    expect(isMediaExtension("music", "track.mp3")).toBe(true)
    expect(isMediaExtension("music", "video.mkv")).toBe(false)

    expect(
      nextPlayIndex({
        total: 3,
        currentIndex: 2,
        direction: "next",
        mode: "sequence",
      })
    ).toBe(0)
    expect(
      nextPlayIndex({
        total: 3,
        currentIndex: 0,
        direction: "prev",
        mode: "sequence",
      })
    ).toBe(2)
    expect(
      nextPlayIndex({
        total: 3,
        currentIndex: 1,
        direction: "next",
        mode: "loop-one",
      })
    ).toBe(1)
    expect(
      nextPlayIndex({
        total: 3,
        currentIndex: 1,
        direction: "next",
        mode: "shuffle",
        randomUnit: 0.4,
      })
    ).not.toBe(1)
  })
})
