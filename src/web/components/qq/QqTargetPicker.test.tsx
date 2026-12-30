// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { QqTargetPicker } from "./QqTargetPicker"
import type { QqTarget } from "./types"

afterEach(cleanup)

const SAMPLE_OPTIONS: QqTarget[] = [
  {
    key: "private:10001",
    kind: "private",
    name: "晚风",
    meta: "我的好友 · 在线",
    badge: "本人",
    badgeVariant: "info",
    isSelf: true,
  },
  {
    key: "private:10002",
    kind: "private",
    name: "Freewind",
    meta: "我的好友 · 在线",
  },
  {
    key: "group:20001",
    kind: "group",
    name: "测试群",
    meta: "我加入的群聊",
  },
]

describe("QqTargetPicker", () => {
  it("combobox 模式显示好友/群计数、支持选择并支持远端搜索", async () => {
    const onSelect = vi.fn()
    const onRemoteSearch = vi.fn()
    const onRefresh = vi.fn()

    render(
      <QqTargetPicker
        mode="combobox"
        ariaLabel="linux-qq-3 选择联系人或群"
        options={SAMPLE_OPTIONS}
        onSelect={onSelect}
        onRefresh={onRefresh}
        onRemoteSearch={onRemoteSearch}
      />
    )

    const input = screen.getByLabelText("linux-qq-3 选择联系人或群")
    expect(input.getAttribute("placeholder")).toBe("选择好友 (2) 或群聊 (1)…")

    fireEvent.click(screen.getByRole("button", { name: "刷新联系人与群列表" }))
    expect(onRefresh).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(input, { key: "ArrowDown" })
    const selfOption = (await screen.findByText("晚风")).closest(
      '[role="option"]'
    ) as HTMLElement
    expect(within(selfOption).getByText("本人")).toBeTruthy()
    fireEvent.click(selfOption)
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_OPTIONS[0])

    fireEvent.change(input, { target: { value: "不存在的人" } })
    fireEvent.keyDown(input, { key: "ArrowDown" })
    const searchBtn = await screen.findByRole("button", {
      name: /在 QQ 中搜索「不存在的人」/,
    })
    fireEvent.click(searchBtn)
    expect(onRemoteSearch).toHaveBeenCalledWith("不存在的人")
  })

  it("list 模式同时渲染顶部下拉与下方会话列表", () => {
    const onSelect = vi.fn()
    const sessions: QqTarget[] = [
      {
        key: "Freewind",
        kind: "unknown",
        name: "Freewind",
        preview: "你好呀",
        lastTime: "12:30",
      },
    ]

    render(
      <QqTargetPicker
        mode="list"
        ariaLabel="选择联系人或群"
        options={SAMPLE_OPTIONS}
        listItems={sessions}
        onSelect={onSelect}
      />
    )

    expect(screen.getByLabelText("选择联系人或群")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Freewind.*你好呀/ }))
    expect(onSelect).toHaveBeenCalledWith(sessions[0])
  })
})
