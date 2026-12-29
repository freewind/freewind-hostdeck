import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { NapcatSendMessageBodySchema } from "@shared/api-contract"
import { describe, expect, it } from "vitest"
import { extractMessageText } from "./service"
import {
  discoverLocalNapcatConfig,
  discoverLocalNapcatRuntimeInfo,
  NapcatStore,
} from "./store"

describe("extractMessageText", () => {
  it("将 OneBot 消息段拼接为可读文本", () => {
    expect(
      extractMessageText([
        { type: "reply", data: { id: "1" } },
        { type: "at", data: { qq: "12345" } },
        { type: "text", data: { text: " 你好 " } },
        { type: "image", data: {} },
      ])
    ).toBe("[回复] @12345 你好 [图片]")
  })

  it("兼容纯字符串与空消息", () => {
    expect(extractMessageText("纯文本")).toBe("纯文本")
    expect(extractMessageText([], "")).toBe("[空消息]")
  })
})

describe("NapcatStore 与自动发现", () => {
  it("从本地 ~/napcat/instances/*/config 自动发现已启用的 HTTP 配置", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-"))
    const dbFile = path.join(dir, "settings.sqlite3")
    const instancesRoot = path.join(dir, "instances")
    const cfgDir = path.join(instancesRoot, "1", "config")
    mkdirSync(cfgDir, { recursive: true })
    writeFileSync(
      path.join(cfgDir, "onebot11_3668211595.json"),
      JSON.stringify({
        network: {
          httpServers: [
            {
              enable: true,
              host: "0.0.0.0",
              port: 3000,
              token: "secret-token",
            },
          ],
        },
      })
    )

    writeFileSync(
      path.join(cfgDir, "webui.json"),
      JSON.stringify({
        host: "0.0.0.0",
        prefix: "/nc/",
        port: 6099,
        token: "ui token",
      })
    )

    try {
      expect(discoverLocalNapcatRuntimeInfo(instancesRoot)).toEqual({
        instanceDir: path.join(instancesRoot, "1"),
        webUiUrl: "http://127.0.0.1:6099/nc/webui?token=ui%20token",
      })
      expect(discoverLocalNapcatConfig(instancesRoot)).toEqual({
        baseUrl: "http://127.0.0.1:3000",
        wsUrl: "",
        accessToken: "secret-token",
      })

      const store = new NapcatStore(dbFile, instancesRoot)
      expect(store.getSettings()).toEqual({
        baseUrl: "http://127.0.0.1:3000",
        wsUrl: "",
        accessToken: "secret-token",
        source: "auto-discovered",
        aiProviderId: "",
        aiModelId: "",
        aiThinkingLevel: "",
        aiSystemPrompt: "",
        autoReplyPrivate: false,
        autoReplyGroup: false,
      })

      const updated = store.updateSettings({
        baseUrl: "http://192.168.1.10:3005/",
        wsUrl: "ws://192.168.1.10:3006/",
        accessToken: "custom-token",
        aiProviderId: "openai",
        aiModelId: "gpt-4o-mini",
        aiThinkingLevel: "medium",
        aiSystemPrompt: "简洁回复",
        autoReplyPrivate: true,
        autoReplyGroup: false,
      })
      expect(updated).toEqual({
        baseUrl: "http://192.168.1.10:3005",
        wsUrl: "ws://192.168.1.10:3006",
        accessToken: "custom-token",
        source: "database",
        aiProviderId: "openai",
        aiModelId: "gpt-4o-mini",
        aiThinkingLevel: "medium",
        aiSystemPrompt: "简洁回复",
        autoReplyPrivate: true,
        autoReplyGroup: false,
      })
      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("拒绝非法目标 ID 与空消息", () => {
    expect(
      NapcatSendMessageBodySchema.safeParse({
        type: "private",
        targetId: "abc",
        message: "hello",
      }).success
    ).toBe(false)
    expect(
      NapcatSendMessageBodySchema.safeParse({
        type: "group",
        targetId: "123456",
        message: "   ",
      }).success
    ).toBe(false)
  })
})
