import { describe, expect, it } from "vitest"
import {
  createSpeedMeter,
  formatTransferSpeed,
  resolveTaskSpeedText,
} from "./transfer-speed"

describe("transfer-speed", () => {
  it("格式化常见传输速率并处理零值", () => {
    expect(formatTransferSpeed(0)).toBe("0 B/s")
    expect(formatTransferSpeed(-100)).toBe("0 B/s")
    expect(formatTransferSpeed(Number.NaN)).toBe("0 B/s")
    expect(formatTransferSpeed(512)).toBe("512 B/s")
    expect(formatTransferSpeed(2048)).toBe("2.0 KB/s")
    expect(formatTransferSpeed(10.5 * 1024 * 1024)).toBe("10.5 MB/s")
    expect(formatTransferSpeed(128 * 1024 * 1024)).toBe("128 MB/s")
  })

  it("滑动窗口计算实时速率并在停滞时自然回落", () => {
    const meter = createSpeedMeter({ windowMs: 1000, minSampleMs: 100 })
    expect(meter.record(0, 1000)).toBeNull()
    expect(meter.record(500, 1050)).toBeNull()
    // 500ms 传输 500KB => 1MB/s
    expect(meter.record(512 * 1024, 1500)).toBe(1024 * 1024)
    // 停滞超过窗口后回落到 0
    expect(meter.record(512 * 1024, 2500)).toBe(0)
    // reset 后重新采样
    meter.reset()
    expect(meter.record(512 * 1024, 3000)).toBeNull()
    expect(meter.record(1024 * 1024, 3500)).toBe(1024 * 1024)
  })

  it("字节数回退时自动重置窗口而不是产生负数速率", () => {
    const meter = createSpeedMeter({ windowMs: 1000, minSampleMs: 100 })
    meter.record(1000, 0)
    expect(meter.record(2000, 500)).toBe(2000)
    expect(meter.record(100, 600)).toBeNull()
    expect(meter.record(600, 1100)).toBe(1000)
  })

  it("后台任务速度新鲜度判断", () => {
    expect(
      resolveTaskSpeedText({
        status: "running",
        stage: "复制中",
        bytesPerSecond: 10 * 1024 * 1024,
        updatedAtSeconds: 100,
        nowSeconds: 101,
      })
    ).toBe("10.0 MB/s")
    expect(
      resolveTaskSpeedText({
        status: "running",
        stage: "复制中",
        bytesPerSecond: 10 * 1024 * 1024,
        updatedAtSeconds: 100,
        nowSeconds: 106,
      })
    ).toBe("0 B/s")
    expect(
      resolveTaskSpeedText({
        status: "done",
        stage: "复制中",
        bytesPerSecond: 10 * 1024 * 1024,
        updatedAtSeconds: 100,
        nowSeconds: 101,
      })
    ).toBeNull()
    expect(
      resolveTaskSpeedText({
        status: "running",
        stage: "清点文件",
        bytesPerSecond: 1024,
        updatedAtSeconds: 100,
        nowSeconds: 101,
      })
    ).toBeNull()
  })
})
