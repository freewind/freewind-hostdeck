// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import {
  QqComposer,
  type QqComposerReplyQuote,
  type QqComposerSendContext,
  type QqEncodedImage,
} from "@web/components/qq"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(cleanup)

const Harness = ({
  initialReply = null,
  initialImage = null,
  enableMentions = true,
  sendContext = null,
  onSend = vi.fn(),
}: {
  initialReply?: QqComposerReplyQuote | null
  initialImage?: QqEncodedImage | null
  enableMentions?: boolean
  sendContext?: QqComposerSendContext | null
  onSend?: () => void
}) => {
  const [text, setText] = useState("")
  const [reply, setReply] = useState<QqComposerReplyQuote | null>(initialReply)
  const [image, setImage] = useState<QqEncodedImage | null>(initialImage)
  const [mentions, setMentions] = useState<string[]>([])

  return (
    <QqComposer
      idPrefix="test-composer"
      value={text}
      onChange={setText}
      replyTo={reply}
      onClearReply={() => setReply(null)}
      image={image}
      onImageChange={setImage}
      enableMentions={enableMentions}
      mentionIds={mentions}
      onMentionIdsChange={setMentions}
      mentionCandidates={[
        { id: "10001", name: "晚风", subtitle: "10001" },
        { id: "10002", name: "糖有点多", subtitle: "10002" },
      ]}
      onSend={onSend}
      sendContext={sendContext}
    />
  )
}

describe("QqComposer", () => {
  it("支持展示引用回复并一键取消", () => {
    render(
      <Harness
        initialReply={{
          id: "42",
          senderName: "Freewind",
          text: "晚上吃什么？",
        }}
      />
    )
    expect(screen.getByText("回复 Freewind")).toBeTruthy()
    expect(screen.getByText(/晚上吃什么？/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "取消引用" }))
    expect(screen.queryByText("回复 Freewind")).toBeNull()
  })

  it("支持打开表情 picker 插入表情并支持删除待发送图片", () => {
    render(
      <Harness
        initialImage={{
          source: "https://example.com/a.png",
          previewUrl: "https://example.com/a.png",
          label: "a.png",
        }}
      />
    )
    expect(screen.getByAltText("待发送图片预览")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "移除待发送图片" }))
    expect(screen.queryByAltText("待发送图片预览")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "插入表情" }))
    fireEvent.click(screen.getByRole("button", { name: "表情 😀" }))
    const box = screen.getByPlaceholderText(
      /输入消息内容/
    ) as HTMLTextAreaElement
    expect(box.value).toBe("😀")
  })

  it("键入 @ 时弹出候选列表并支持搜索与选中后转成 chip", async () => {
    render(<Harness />)
    const box = screen.getByPlaceholderText(
      /输入消息内容/
    ) as HTMLTextAreaElement
    fireEvent.change(box, {
      target: { value: "hi @糖", selectionStart: 5 },
    })

    const searchInput = await screen.findByLabelText("搜索 @ 成员")
    expect((searchInput as HTMLInputElement).value).toBe("糖")
    expect(screen.getByRole("button", { name: /糖有点多/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /晚风/ })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /糖有点多/ }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移除 @10002" })).toBeTruthy()
    })
    expect(box.value).toBe("hi ")
  })

  it("Ctrl+Enter 可触发发送", () => {
    const onSend = vi.fn()
    render(<Harness onSend={onSend} />)
    const box = screen.getByPlaceholderText(/输入消息内容/)
    fireEvent.change(box, { target: { value: "测试发送" } })
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true })
    expect(onSend).toHaveBeenCalledTimes(1)
  })

  it("在发送按钮前展示发送者头像、昵称与目标会话", () => {
    render(
      <Harness
        sendContext={{
          senderName: "海之蓝",
          senderAvatar: "https://example.com/avatar.png",
          targetLabel: "群 · AI武装程序员（1群）",
        }}
      />
    )
    const context = screen.getByTitle(
      "发送身份：海之蓝 → 发送对象：群 · AI武装程序员（1群）"
    )
    expect(context.textContent).toContain("海之蓝")
    expect(context.textContent).toContain("群 · AI武装程序员（1群）")
    const avatar = screen.getByAltText("海之蓝")
    expect(avatar.getAttribute("src")).toBe("https://example.com/avatar.png")

    const sendButton = screen.getByRole("button", { name: "发送" })
    expect(
      context.compareDocumentPosition(sendButton) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })
})
