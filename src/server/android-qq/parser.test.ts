import { describe, expect, it } from "vitest"
import {
  detectScreen,
  findFirstSearchResultBounds,
  parseGroups,
  parseMessages,
  parseRecentChats,
  parseUiNodes,
} from "./parser"

describe("android-qq parser", () => {
  it("解析最近会话列表与置顶/未读/免打扰状态", () => {
    const xml = `<?xml version='1.0' encoding='UTF-8'?>
      <hierarchy>
        <node text="" resource-id="com.tencent.mobileqq:id/aua" content-desc="AI武装程序员（1群）, ,你好,昨天 21:18,置顶聊天" bounds="[0,504][1080,698]" />
        <node text="" resource-id="com.tencent.mobileqq:id/aua" content-desc="编程群, ,有12条未读,张三: 在吗,13:52, 消息免打扰" bounds="[0,698][1080,892]" />
        <node text="联系人" resource-id="com.tencent.mobileqq:id/kbi" content-desc="" bounds="[631,1863][718,1904]" />
      </hierarchy>`
    const nodes = parseUiNodes(xml)
    expect(detectScreen(nodes)).toBe("home_messages")
    expect(parseRecentChats(nodes)).toEqual([
      {
        title: "AI武装程序员（1群）",
        preview: "你好",
        time: "昨天 21:18",
        unread: null,
        pinned: true,
        muted: false,
        bounds: {
          left: 0,
          top: 504,
          right: 1080,
          bottom: 698,
          cx: 540,
          cy: 601,
        },
      },
      {
        title: "编程群",
        preview: "张三: 在吗",
        time: "13:52",
        unread: "12",
        pinned: false,
        muted: true,
        bounds: {
          left: 0,
          top: 698,
          right: 1080,
          bottom: 892,
          cx: 540,
          cy: 795,
        },
      },
    ])
  })

  it("解析群名列表并去重", () => {
    const xml = `<?xml version='1.0'?>
      <hierarchy>
        <node text="AI热情交流群" resource-id="com.tencent.mobileqq:id/text1" content-desc="" bounds="[183,781][456,835]" />
        <node text="无名小群" resource-id="com.tencent.mobileqq:id/text1" content-desc="" bounds="[183,943][367,997]" />
        <node text="无名小群" resource-id="com.tencent.mobileqq:id/text1" content-desc="" bounds="[183,943][367,997]" />
      </hierarchy>`
    expect(parseGroups(parseUiNodes(xml))).toEqual(["AI热情交流群", "无名小群"])
  })

  it("解析聊天消息并区分发送方与时间", () => {
    const xml = `<?xml version='1.0'?>
      <hierarchy>
        <node text="13:53" resource-id="" content-desc="13:53" bounds="[500,100][580,140]" />
        <node text="你好晚风" resource-id="com.tencent.mobileqq:id/mio" content-desc="" bounds="[300,160][940,280]" />
        <node text="" resource-id="" content-desc="我的资料卡" bounds="[940,170][1048,278]" />
        <node text="" resource-id="" content-desc="晚风的资料卡" bounds="[32,330][140,438]" />
        <node text="不错不错" resource-id="com.tencent.mobileqq:id/mio" content-desc="" bounds="[140,310][421,470]" />
        <node text="发送" resource-id="com.tencent.mobileqq:id/send_btn" content-desc="" bounds="[843,1673][1037,1786]" />
      </hierarchy>`
    const nodes = parseUiNodes(xml)
    expect(detectScreen(nodes)).toBe("chat")
    const msgs = parseMessages(nodes)
    expect(
      msgs.map((m) => ({
        sender: m.sender,
        isSelf: m.isSelf,
        text: m.text,
        time: m.time,
      }))
    ).toEqual([
      { sender: "我", isSelf: true, text: "你好晚风", time: "13:53" },
      { sender: "晚风", isSelf: false, text: "不错不错", time: "13:53" },
    ])
  })

  it("定位搜索结果首个联系人", () => {
    const xml = `<?xml version='1.0'?>
      <hierarchy>
        <node text="联系人" resource-id="com.tencent.mobileqq:id/title" content-desc="" bounds="[41,264][1039,316]" />
        <node text="晚风" resource-id="com.tencent.mobileqq:id/title" content-desc="" bounds="[183,375][275,437]" />
      </hierarchy>`
    expect(findFirstSearchResultBounds(parseUiNodes(xml))).toEqual({
      left: 183,
      top: 375,
      right: 275,
      bottom: 437,
      cx: 229,
      cy: 406,
    })
  })
})
