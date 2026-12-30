import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { GroupStageSlot } from "@shared/api-contract"
import { afterEach, describe, expect, it, vi } from "vitest"
import { buildCompilerPrompts, parseCompiledScript } from "./compiler"
import { GroupStageRunner } from "./runner"
import { GroupStageStore } from "./store"

const tempDirs: string[] = []

const createTempStore = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-gs-"))
  tempDirs.push(dir)
  return new GroupStageStore(path.join(dir, "settings.db"))
}

const sampleSlots: GroupStageSlot[] = [
  {
    id: "napcat:host-e3:napcat-2",
    kind: "napcat",
    hostId: "host-e3",
    hostLabel: "e3",
    hostAddress: "192.168.1.123",
    instanceName: "napcat-2",
    displayName: "糖有点多",
    state: "running",
    webUiUrl: null,
    roleHint: "开场抛话题",
    targetIdOverride: "",
  },
  {
    id: "android:192.168.1.89:5555",
    kind: "android",
    serial: "192.168.1.89:5555",
    displayName: "Xiaomi MI 6",
    hostId: "host-mi6",
    hostLabel: "Xiaomi MI 6 · 真机",
    roleHint: "捧哏",
    targetIdOverride: "",
  },
]

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("group-stage store & compiler", () => {
  it("支持场景 CRUD、台词增删改、重排与重置", () => {
    const store = createTempStore()
    const scene = store.createScene({
      name: "测试冷启动",
      targetGroupId: "123456",
      slots: sampleSlots,
    })

    const l1 = store.addLine(scene.id, {
      slotId: sampleSlots[0].id,
      text: "第一句",
      delaySec: 0,
    })
    const l2 = store.addLine(scene.id, {
      slotId: sampleSlots[1].id,
      text: "第二句",
      delaySec: 5,
    })
    expect(store.listLines(scene.id).map((l) => l.text)).toEqual([
      "第一句",
      "第二句",
    ])

    store.reorderLines(scene.id, [l2.id, l1.id])
    expect(store.listLines(scene.id).map((l) => l.text)).toEqual([
      "第二句",
      "第一句",
    ])

    store.updateLine(scene.id, l1.id, { text: "修改后", delaySec: 12 })
    expect(store.requireLine(scene.id, l1.id).text).toBe("修改后")
    expect(store.requireLine(scene.id, l1.id).delaySec).toBe(12)

    store.setLineExecutionState(scene.id, l2.id, {
      status: "sent",
      sentAt: 1000,
    })
    expect(store.getLineStats(scene.id)).toEqual({
      lineCount: 2,
      sentCount: 1,
    })

    store.resetLines(scene.id)
    expect(store.getLineStats(scene.id)).toEqual({
      lineCount: 2,
      sentCount: 0,
    })

    store.deleteLine(scene.id, l2.id)
    expect(store.listLines(scene.id).map((l) => l.position)).toEqual([0])
  })

  it("支持 linux-qq 参演端写入与编译提示词", () => {
    const store = createTempStore()
    const linuxSlot: GroupStageSlot = {
      id: "linux-qq:host-e3:linux-qq-2",
      kind: "linux-qq",
      hostId: "host-e3",
      hostLabel: "e3",
      hostAddress: "192.168.1.82",
      instanceName: "linux-qq-2",
      displayName: "糖有点多",
      state: "running",
      roleHint: "接话",
      targetIdOverride: "Freewind",
    }
    const scene = store.createScene({
      name: "含 Linux QQ 场景",
      targetGroupName: "Freewind",
      slots: [...sampleSlots, linuxSlot],
    })
    const line = store.addLine(scene.id, {
      slotId: linuxSlot.id,
      text: "收到",
      delaySec: 2,
    })
    expect(line.speakerLabel).toBe("糖有点多")
    const { userPrompt } = buildCompilerPrompts({
      scene,
      existingLines: [],
      mode: "replace",
    })
    expect(userPrompt).toContain("类型=Linux QQ")
    expect(userPrompt).toContain('slotId="linux-qq:host-e3:linux-qq-2"')
  })

  it("解析 AI 编剧 JSON，清洗引号并兜底非法 slotId", () => {
    const raw = `\`\`\`json
{"lines":[
  {"slotId":"napcat:host-e3:napcat-2","text":"“有人试过新工具没”","delaySec":0,"trigger":"after_prev","note":"开场"},
  {"slotId":"unknown-slot","text":"我刚装上","delaySec":999,"trigger":"manual"}
]}
\`\`\``

    const drafts = parseCompiledScript(raw, sampleSlots, "normal")
    expect(drafts).toEqual([
      {
        slotId: "napcat:host-e3:napcat-2",
        speakerLabel: "糖有点多",
        text: "有人试过新工具没",
        delaySec: 0,
        trigger: "after_prev",
        note: "开场",
      },
      {
        slotId: "android:192.168.1.89:5555",
        speakerLabel: "Xiaomi MI 6",
        text: "我刚装上",
        delaySec: 600,
        trigger: "manual",
        note: "",
      },
    ])
  })

  it("构建编译提示词时包含角色定位与人设信息", () => {
    const store = createTempStore()
    const scene = store.createScene({
      name: "提示词场景",
      rawMaterial: "聊今天 AI 更新",
      styleNotes: "自然别像广告",
      slots: sampleSlots,
    })
    const { userPrompt } = buildCompilerPrompts({
      scene,
      existingLines: [],
      mode: "replace",
      personaBySlotId: new Map([
        [
          sampleSlots[0].id,
          {
            name: "毒舌程序员",
            badge: "吐槽役",
            tagline: "直白爱吐槽",
            catchphrases: ["离谱"],
            stylePrompt: "说话短平快，喜欢吐槽过度设计。",
          },
        ],
      ]),
    })
    expect(userPrompt).toContain("开场抛话题")
    expect(userPrompt).toContain("人设=毒舌程序员（吐槽役）")
    expect(userPrompt).toContain("聊今天 AI 更新")
    expect(userPrompt).toContain("自然别像广告")
  })
})

describe("GroupStageRunner", () => {
  it("支持自动执行、手动放行暂停、失败不盲重试", async () => {
    const store = createTempStore()
    const scene = store.createScene({
      name: "运行测试",
      targetGroupId: "888888",
      slots: sampleSlots,
    })
    store.addLine(scene.id, {
      slotId: sampleSlots[0].id,
      text: "第一句",
      delaySec: 0,
      trigger: "after_prev",
    })
    store.addLine(scene.id, {
      slotId: sampleSlots[1].id,
      text: "第二句需要手动放行",
      delaySec: 0,
      trigger: "manual",
    })

    const sent: string[] = []
    const runner = new GroupStageRunner(store, async ({ line }) => {
      sent.push(line.text)
    })

    runner.start(scene.id, false)
    await vi.waitFor(() => {
      expect(runner.getRunState(scene.id).status).toBe("paused")
    })
    expect(sent).toEqual(["第一句"])

    runner.resume(scene.id)
    await vi.waitFor(() => {
      expect(runner.getRunState(scene.id).status).toBe("completed")
    })
    expect(sent).toEqual(["第一句", "第二句需要手动放行"])
  })

  it("发送失败时立即中断并记录错误，不盲目重试", async () => {
    const store = createTempStore()
    const scene = store.createScene({
      name: "失败中断测试",
      targetGroupId: "888888",
      slots: sampleSlots,
    })
    const line = store.addLine(scene.id, {
      slotId: sampleSlots[0].id,
      text: "会失败的消息",
      delaySec: 0,
    })

    const sender = vi.fn(async () => {
      throw new Error("OneBot 离线")
    })
    const runner = new GroupStageRunner(store, sender)

    runner.start(scene.id, false)
    await vi.waitFor(() => {
      expect(runner.getRunState(scene.id).status).toBe("failed")
    })
    expect(sender).toHaveBeenCalledTimes(1)
    expect(store.requireLine(scene.id, line.id).status).toBe("failed")
    expect(store.requireLine(scene.id, line.id).error).toBe("OneBot 离线")
  })
})
