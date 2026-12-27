// @vitest-environment jsdom
import { HOST_ICON_KEYS } from "@shared/hosts"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { HOST_ICON_GROUPS, HOST_ICON_LABELS, HOST_ICON_MAP } from "./HostIcon"
import { HostIconPicker } from "./HostIconPicker"

afterEach(cleanup)

describe("HostIcon & HostIconPicker", () => {
  it("HOST_ICON_GROUPS 完整覆盖 HOST_ICON_KEYS 且无重复", () => {
    const groupedKeys = HOST_ICON_GROUPS.flatMap((group) => group.keys)
    expect(groupedKeys.length).toBe(HOST_ICON_KEYS.length)
    expect(new Set(groupedKeys)).toEqual(new Set(HOST_ICON_KEYS))
    for (const key of HOST_ICON_KEYS) {
      expect(HOST_ICON_MAP[key]).toBeDefined()
      expect(HOST_ICON_LABELS[key]).toBeTruthy()
    }
  })

  it("支持选择 Android、iOS 与电视盒子图标", () => {
    const onChange = vi.fn()
    render(<HostIconPicker icon={null} iconColor={null} onChange={onChange} />)

    fireEvent.click(screen.getByRole("button", { name: "选择主机图标与颜色" }))
    expect(screen.getByText("移动与影音")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Android" }))
    fireEvent.click(screen.getByRole("button", { name: "iOS / Apple" }))
    fireEvent.click(screen.getByRole("button", { name: "电视盒子" }))

    expect(onChange).toHaveBeenNthCalledWith(1, {
      icon: "android",
      iconColor: null,
    })
    expect(onChange).toHaveBeenNthCalledWith(2, {
      icon: "ios",
      iconColor: null,
    })
    expect(onChange).toHaveBeenNthCalledWith(3, {
      icon: "tv-box",
      iconColor: null,
    })
  })
})
