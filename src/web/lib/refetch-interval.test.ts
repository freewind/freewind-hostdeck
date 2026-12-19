import { describe, expect, it } from "vitest"
import { afterSettledRefetch } from "./refetch-interval"

describe("afterSettledRefetch", () => {
  it("请求进行中返回 false，避免与慢请求重叠或刚完成立刻重发", () => {
    const fn = afterSettledRefetch(5000)
    expect(fn({ state: { fetchStatus: "fetching" } })).toBe(false)
    expect(fn({ state: { fetchStatus: "idle" } })).toBe(5000)
  })

  it("支持动态计算间隔", () => {
    const fn = afterSettledRefetch<{
      state: { fetchStatus: string; data?: { fast: boolean } }
    }>((query) => (query.state.data?.fast ? 1200 : 5000))
    expect(
      fn({ state: { fetchStatus: "fetching", data: { fast: true } } })
    ).toBe(false)
    expect(fn({ state: { fetchStatus: "idle", data: { fast: true } } })).toBe(
      1200
    )
    expect(fn({ state: { fetchStatus: "idle", data: { fast: false } } })).toBe(
      5000
    )
  })
})
