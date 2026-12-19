import { describe, expect, it } from "vitest"
import {
  parseLinuxMemoryPressureLevel,
  parseMacMemoryPressureLevel,
} from "./collect"

describe("parseMacMemoryPressureLevel", () => {
  it("按 macOS 内核压力等级映射 1/2/4", () => {
    expect(parseMacMemoryPressureLevel("1\n")).toBe("ok")
    expect(parseMacMemoryPressureLevel("2")).toBe("warn")
    expect(parseMacMemoryPressureLevel(" 4 ")).toBe("high")
  })

  it("遇到未知值时返回 null，不强行假定正常", () => {
    expect(parseMacMemoryPressureLevel("")).toBeNull()
    expect(parseMacMemoryPressureLevel("0")).toBeNull()
    expect(parseMacMemoryPressureLevel("8")).toBeNull()
  })
})

describe("parseLinuxMemoryPressureLevel", () => {
  const normalPsi = [
    "some avg10=0.00 avg60=0.10 avg300=0.05 total=1234",
    "full avg10=0.00 avg60=0.00 avg300=0.00 total=0",
  ].join("\n")

  it("PSI 与物理内存都充裕时返回 ok", () => {
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 50)).toBe("ok")
  })

  it("PSI 正常但物理内存占用偏高或紧张时按占用率升级", () => {
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 29)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel(normalPsi, 100, 14)).toBe("high")
  })

  it("物理内存尚可但 PSI 出现停顿时按 PSI 升级", () => {
    const warnPsi = [
      "some avg10=12.00 avg60=10.50 avg300=5.00 total=100",
      "full avg10=0.00 avg60=0.00 avg300=0.00 total=0",
    ].join("\n")
    const highPsi = [
      "some avg10=10.00 avg60=8.00 avg300=4.00 total=100",
      "full avg10=6.00 avg60=5.00 avg300=2.00 total=100",
    ].join("\n")
    expect(parseLinuxMemoryPressureLevel(warnPsi, 100, 60)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel(highPsi, 100, 60)).toBe("high")
  })

  it("不支持 PSI（空内容）时只按可用物理内存判定", () => {
    expect(parseLinuxMemoryPressureLevel("", 100, 40)).toBe("ok")
    expect(parseLinuxMemoryPressureLevel("", 100, 25)).toBe("warn")
    expect(parseLinuxMemoryPressureLevel("", 100, 10)).toBe("high")
  })
})
