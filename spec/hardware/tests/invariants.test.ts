import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createHardwareStore } from "../src/hardwareMachine"
import { HARDWARE_GROUP_KEYS, type HardwareOverview } from "../src/protocol"
import type { HardwareEvent } from "../src/types"
import { deriveHardwareView } from "../src/view"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/hardware-overview-sample.json"
)
const sampleOverview = JSON.parse(
  readFileSync(fixturePath, "utf8")
) as HardwareOverview

const checkInvariants = (store: ReturnType<typeof createHardwareStore>) => {
  const state = store.getState()
  const view = deriveHardwareView(state)

  // 1. 无数据时复制和导出按钮必须禁用
  if (state.data === null) {
    expect(view.CopyTextButton.disabled).toBe(true)
    expect(view.ExportTextButton.disabled).toBe(true)
    expect(view.ExportPayload.available).toBe(false)
  } else {
    expect(view.CopyTextButton.disabled).toBe(false)
    expect(view.ExportTextButton.disabled).toBe(false)
    expect(view.ExportPayload.redactedText).not.toBeNull()
    // 2. 导出文本无论页面上是否展开敏感字段，绝不包含明文敏感标识
    expect(view.ExportPayload.redactedText).not.toContain("C02ABCDEF123")
    expect(view.ExportPayload.redactedText).not.toContain(
      "11112222-3333-4444-5555-666677778888"
    )
    expect(view.ExportPayload.redactedText).not.toContain("aa:bb:cc:dd:ee:ff")
    expect(view.ExportPayload.redactedText).not.toContain("11:22:33:44:55:66")
    expect(view.ExportPayload.redactedText).not.toContain("S5G9NX0T123456")
  }

  // 3. 展开分组数 + 折叠分组数恒等于 9
  expect(
    view.HardwareGroupsGrid.expandedGroups.length +
      view.HardwareGroupsGrid.collapsedCount
  ).toBe(HARDWARE_GROUP_KEYS.length)

  // 4. 采集中刷新按钮必须禁用防重入
  expect(view.RefreshButton.disabled).toBe(state.isFetching)
}

describe("Hardware state machine invariants", () => {
  it("无意义事件原样返回上一状态引用且不触发订阅", () => {
    const store = createHardwareStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const prev = store.getState()
    expect(store.dispatch({ type: "REQUEST_REFRESH" })).toBe(prev)
    expect(store.dispatch({ type: "REQUEST_EXPORT" })).toBe(prev)
    expect(store.dispatch({ type: "COPY_OK" })).toBe(prev)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量", () => {
    const store = createHardwareStore()
    const pool: readonly HardwareEvent[] = [
      { type: "LOAD_OK", data: sampleOverview },
      { type: "LOAD_ERR", message: "profiler error" },
      { type: "REQUEST_REFRESH" },
      { type: "TOGGLE_GROUP", group: "machine" },
      { type: "TOGGLE_GROUP", group: "network" },
      { type: "TOGGLE_GROUP", group: "identity" },
      { type: "TOGGLE_SENSITIVE", key: "serial" },
      { type: "TOGGLE_SENSITIVE", key: "uuid" },
      { type: "TOGGLE_SENSITIVE", key: "mac-en0" },
      { type: "TOGGLE_SENSITIVE", key: "   " },
      { type: "HIDE_ALL_SENSITIVE" },
      { type: "COPY_OK" },
      { type: "COPY_ERR" },
      { type: "REQUEST_EXPORT" },
    ]

    const nextInt = createSeededRng(202)
    for (let step = 0; step < 120; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
