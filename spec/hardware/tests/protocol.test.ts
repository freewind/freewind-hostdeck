import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildNetworkSensitiveKey,
  buildStorageSensitiveKey,
  buildUsbSensitiveKey,
  formatHardwareBytes,
  formatHardwareValue,
  type HardwareOverview,
  hardwareOverviewText,
  maskMacAddress,
  maskSensitiveValue,
  parseRefreshRate,
  parseResolution,
} from "../src/protocol"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/hardware-overview-sample.json"
)
const sampleOverview = JSON.parse(
  readFileSync(fixturePath, "utf8")
) as HardwareOverview

describe("Hardware protocol & redaction rules", () => {
  it("formatHardwareValue 与 formatHardwareBytes 保持与页面展示一致", () => {
    expect(formatHardwareValue(null)).toBe("未知")
    expect(formatHardwareValue(true)).toBe("是")
    expect(formatHardwareValue(false)).toBe("否")
    expect(formatHardwareValue(12)).toBe("12")

    expect(formatHardwareBytes(null)).toBe("未知")
    expect(formatHardwareBytes(512)).toBe("512 B")
    expect(formatHardwareBytes(1024 * 1024 * 16)).toBe("16.0 MB")
  })

  it("maskMacAddress 与 maskSensitiveValue 遵循遮蔽长度与末 4 位规则", () => {
    expect(maskMacAddress("aa:bb")).toBe("•••••")
    expect(maskSensitiveValue("1234")).toBe("••••")
    expect(maskSensitiveValue("C02ABCDEF123")).toBe("••••••••F123")
    // 超长字符串前缀圆点上限为 12
    expect(maskSensitiveValue("11112222-3333-4444-5555-666677778888")).toBe(
      "••••••••••••8888"
    )
  })

  it("hardwareOverviewText 递归遮蔽九组中的所有敏感字段且保留非敏感信息", () => {
    const exported = hardwareOverviewText(sampleOverview)
    const parsed = JSON.parse(exported) as HardwareOverview

    expect(parsed.machine.modelName).toBe("MacBook Pro")
    expect(parsed.identity.serialNumber).toBe("••••••••F123")
    expect(parsed.identity.hardwareUuid).toBe("••••••••••••8888")
    expect(parsed.identity.provisioningUdid).toBe("••••••••••••6677")
    expect(parsed.network.interfaces[0]?.macAddress).toBe("•••••••••••••••••")
    expect(parsed.network.bluetooth.address).toBe("•••••••••••••••••")
    expect(parsed.storage.devices[0]?.serialNumber).toBe("••••••••••3456")
    expect(parsed.peripherals.usbDevices[0]?.serialNumber).toBe("•••••••••7654")
  })

  it("分辨率、刷新率解析与敏感字段 key 生成正确", () => {
    expect(parseResolution("3840 x 2160 @ 120.00Hz")).toBe("3840 x 2160")
    expect(parseRefreshRate("3840 x 2160 @ 120.00Hz")).toBe(120)
    expect(parseResolution(null)).toBeNull()
    expect(parseRefreshRate("3840 x 2160")).toBeNull()

    const firstStorage = sampleOverview.storage.devices[0]
    const firstInterface = sampleOverview.network.interfaces[0]
    const firstUsb = sampleOverview.peripherals.usbDevices[0]
    expect(firstStorage).toBeDefined()
    expect(firstInterface).toBeDefined()
    expect(firstUsb).toBeDefined()
    if (firstStorage) {
      expect(buildStorageSensitiveKey(firstStorage)).toBe(
        "storage-S5G9NX0T123456"
      )
    }
    if (firstInterface) {
      expect(buildNetworkSensitiveKey(firstInterface)).toBe("mac-en0")
    }
    if (firstUsb) {
      expect(buildUsbSensitiveKey(firstUsb)).toBe("usb-USB-SN-987654")
    }
  })
})
