import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { DEFAULT_AI_PERSONA_SEEDS } from "@server/ai-personas/defaults"
import type { AiPersona } from "@shared/api-contract"
import {
  NapcatRecallMessageBodySchema,
  NapcatSendMessageBodySchema,
} from "@shared/api-contract"
import { describe, expect, it, vi } from "vitest"
import { composeNapcatSystemPrompt, resolveNapcatSystemPrompt } from "./ai"
import {
  buildOutgoingMessagePayload,
  extractMessageText,
  kickNapcatGroupMember,
  recallNapcatMessage,
  setNapcatFriendRemark,
  setNapcatGroupBan,
  updateNapcatAvatar,
  updateNapcatProfile,
} from "./service"
import {
  discoverLocalNapcatConfig,
  discoverLocalNapcatRuntimeInfo,
  NapcatStore,
  readWebUiAutoLoginAccount,
  writeWebUiAutoLoginAccount,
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
        aiPersonaId: "",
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
        aiPersonaId: "zilv",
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
        aiPersonaId: "zilv",
        aiSystemPrompt: "简洁回复",
        autoReplyPrivate: true,
        autoReplyGroup: false,
      })
      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("按实例隔离配置并按 Docker 端口映射解析第二个容器地址", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-multi-"))
    const dbFile = path.join(dir, "settings.sqlite3")
    const instancesRoot = path.join(dir, "instances")
    const cfg1 = path.join(instancesRoot, "1", "config")
    const cfg2 = path.join(instancesRoot, "2", "config")
    mkdirSync(cfg1, { recursive: true })
    mkdirSync(cfg2, { recursive: true })

    writeFileSync(
      path.join(cfg1, "onebot11_111.json"),
      JSON.stringify({
        network: {
          httpServers: [
            { enable: true, host: "0.0.0.0", port: 3000, token: "tok1" },
          ],
          websocketServers: [
            { enable: true, host: "0.0.0.0", port: 3001, token: "tok1" },
          ],
        },
      })
    )
    writeFileSync(
      path.join(cfg2, "webui.json"),
      JSON.stringify({ host: "::", port: 6099, token: "ui2" })
    )

    const store = new NapcatStore(dbFile, instancesRoot, async () => [
      {
        name: "napcat-1",
        displayName: "晚风 3668211595",
        state: "running",
        instanceDir: path.join(instancesRoot, "1"),
        ports: [
          { hostPort: 3000, containerPort: 3000, protocol: "tcp", hostIp: "" },
          { hostPort: 3001, containerPort: 3001, protocol: "tcp", hostIp: "" },
          { hostPort: 6099, containerPort: 6099, protocol: "tcp", hostIp: "" },
        ],
      },
      {
        name: "napcat-2",
        displayName: null,
        state: "running",
        instanceDir: path.join(instancesRoot, "2"),
        ports: [
          { hostPort: 3002, containerPort: 3000, protocol: "tcp", hostIp: "" },
          { hostPort: 3003, containerPort: 3001, protocol: "tcp", hostIp: "" },
          { hostPort: 6100, containerPort: 6099, protocol: "tcp", hostIp: "" },
        ],
      },
    ])

    try {
      const listed = await store.listInstances()
      expect(listed.defaultInstance).toBe("napcat-1")
      expect(listed.instances).toEqual([
        {
          name: "napcat-1",
          displayName: "晚风 3668211595",
          state: "running",
          instanceDir: path.join(instancesRoot, "1"),
          webUiUrl: "http://127.0.0.1:6099/webui",
        },
        {
          name: "napcat-2",
          displayName: null,
          state: "running",
          instanceDir: path.join(instancesRoot, "2"),
          webUiUrl: "http://127.0.0.1:6100/webui?token=ui2",
        },
      ])

      const c2 = await store.resolveContainer("napcat-2")
      expect(store.getSettings("napcat-2", c2)).toEqual({
        baseUrl: "http://127.0.0.1:3002",
        wsUrl: "ws://127.0.0.1:3003",
        accessToken: "",
        source: "auto-discovered",
        aiProviderId: "",
        aiModelId: "",
        aiThinkingLevel: "",
        aiPersonaId: "",
        aiSystemPrompt: "",
        autoReplyPrivate: false,
        autoReplyGroup: false,
      })

      // 修改 napcat-2 配置不影响 napcat-1
      store.updateSettings(
        {
          baseUrl: "http://127.0.0.1:3002",
          wsUrl: "ws://127.0.0.1:3003",
          accessToken: "tok2",
          aiProviderId: "p2",
          aiModelId: "m2",
          aiThinkingLevel: "",
          aiPersonaId: "daigetang",
          aiSystemPrompt: "多用口语",
          autoReplyPrivate: true,
          autoReplyGroup: false,
        },
        "napcat-2"
      )
      expect(store.getSettings("napcat-1").accessToken).toBe("tok1")
      expect(store.getSettings("napcat-1").aiPersonaId).toBe("")
      expect(store.getSettings("napcat-2").accessToken).toBe("tok2")
      expect(store.getSettings("napcat-2").aiModelId).toBe("m2")
      expect(store.getSettings("napcat-2").aiPersonaId).toBe("daigetang")

      // 仅更新 AI 配置时不覆盖自动发现的连接字段（napcat-1 保持 auto-discovered）
      const aiOnly = store.updateSettings(
        {
          aiProviderId: "p1",
          aiModelId: "m1",
          aiThinkingLevel: "low",
          aiPersonaId: "zilv",
          aiSystemPrompt: "你好",
          autoReplyPrivate: true,
          autoReplyGroup: false,
        },
        "napcat-1"
      )
      expect(aiOnly).toEqual({
        baseUrl: "http://127.0.0.1:3000",
        wsUrl: "ws://127.0.0.1:3001",
        accessToken: "tok1",
        source: "auto-discovered",
        aiProviderId: "p1",
        aiModelId: "m1",
        aiThinkingLevel: "low",
        aiPersonaId: "zilv",
        aiSystemPrompt: "你好",
        autoReplyPrivate: true,
        autoReplyGroup: false,
      })

      // 仅更新 AI 配置时也不覆盖 napcat-2 已保存的 database 连接字段，并支持清除角色关联
      const aiOnlyDb = store.updateSettings(
        {
          aiProviderId: "p2-next",
          aiModelId: "m2-next",
          aiThinkingLevel: "",
          aiPersonaId: "",
          aiSystemPrompt: "",
          autoReplyPrivate: false,
          autoReplyGroup: true,
        },
        "napcat-2"
      )
      expect(aiOnlyDb.source).toBe("database")
      expect(aiOnlyDb.accessToken).toBe("tok2")
      expect(aiOnlyDb.baseUrl).toBe("http://127.0.0.1:3002")
      expect(aiOnlyDb.aiModelId).toBe("m2-next")
      expect(aiOnlyDb.aiPersonaId).toBe("")
      expect(aiOnlyDb.autoReplyGroup).toBe(true)
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("容器已删除时不从残留目录、配置库或默认值伪造实例", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-empty-"))
    const dbFile = path.join(dir, "settings.sqlite3")
    const instancesRoot = path.join(dir, "instances")
    const cfg1 = path.join(instancesRoot, "1", "config")
    mkdirSync(cfg1, { recursive: true })
    writeFileSync(
      path.join(cfg1, "webui.json"),
      JSON.stringify({ host: "0.0.0.0", port: 6099, token: "ui1" })
    )

    const store = new NapcatStore(dbFile, instancesRoot, async () => [])
    try {
      store.updateSettings(
        {
          baseUrl: "http://127.0.0.1:3002",
          wsUrl: "ws://127.0.0.1:3003",
          accessToken: "tok2",
          aiProviderId: "",
          aiModelId: "",
          aiThinkingLevel: "",
          aiPersonaId: "",
          aiSystemPrompt: "",
          autoReplyPrivate: false,
          autoReplyGroup: false,
        },
        "napcat-2"
      )

      const listed = await store.listInstances()
      expect(listed.instances).toEqual([])
      expect(listed.defaultInstance).toBeNull()
      expect(() => store.getSettings("napcat-1")).toThrow("未发现实例")
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("容器发现失败时不吞错返回空列表", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-err-"))
    const store = new NapcatStore(
      path.join(dir, "settings.sqlite3"),
      path.join(dir, "instances"),
      async () => {
        throw new Error("docker daemon unavailable")
      }
    )
    try {
      await expect(store.listInstances()).rejects.toThrow(
        "docker daemon unavailable"
      )
      await expect(store.resolveContainer("napcat-1")).rejects.toThrow(
        "docker daemon unavailable"
      )
    } finally {
      store.close()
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
    expect(
      NapcatSendMessageBodySchema.safeParse({
        type: "group",
        targetId: "123456",
        message: "",
        image: "https://example.com/a.png",
      }).success
    ).toBe(true)
    expect(
      NapcatRecallMessageBodySchema.safeParse({ messageId: "-12345" }).success
    ).toBe(true)
    expect(
      NapcatRecallMessageBodySchema.safeParse({ messageId: "abc" }).success
    ).toBe(false)
  })
})

describe("buildOutgoingMessagePayload 与扩展 OneBot11 动作", () => {
  it("纯文本返回字符串，含回复/@/图片时构造消息段数组", () => {
    expect(
      buildOutgoingMessagePayload({
        type: "private",
        targetId: "123456",
        message: "你好",
      })
    ).toBe("你好")

    expect(
      buildOutgoingMessagePayload({
        type: "group",
        targetId: "888",
        message: "看这个",
        replyToMessageId: "42",
        atUserIds: ["10001", "all", "10001"],
        image: "https://example.com/pic.jpg",
      })
    ).toEqual([
      { type: "reply", data: { id: "42" } },
      { type: "at", data: { qq: "10001" } },
      { type: "at", data: { qq: "all" } },
      { type: "text", data: { text: " 看这个" } },
      { type: "image", data: { file: "https://example.com/pic.jpg" } },
    ])
  })

  it("正确映射个人资料、头像、撤回、好友备注与群管理 OneBot11 请求", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-ops-"))
    const store = new NapcatStore(
      path.join(dir, "settings.sqlite3"),
      path.join(dir, "instances")
    )
    store.updateSettings(
      {
        baseUrl: "http://127.0.0.1:3000",
        wsUrl: "",
        accessToken: "",
        aiProviderId: "",
        aiModelId: "",
        aiThinkingLevel: "",
        aiPersonaId: "",
        aiSystemPrompt: "",
        autoReplyPrivate: false,
        autoReplyGroup: false,
      },
      "napcat-1"
    )
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        calls.push({
          url: String(input),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >,
        })
        return new Response(
          JSON.stringify({ status: "ok", retcode: 0, data: {} }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      })

    try {
      await updateNapcatProfile(
        { nickname: "晚风", personalNote: "在线", sex: 1 },
        store,
        "napcat-1"
      )
      await updateNapcatAvatar("https://example.com/a.jpg", store, "napcat-1")
      await recallNapcatMessage("99", store, "napcat-1")
      await setNapcatFriendRemark("23246779", "老大", store, "napcat-1")
      await setNapcatGroupBan("888", "10002", 600, store, "napcat-1")
      await kickNapcatGroupMember("888", "10003", true, store, "napcat-1")

      expect(calls.map((c) => c.url.split("/").pop())).toEqual([
        "set_qq_profile",
        "set_qq_avatar",
        "delete_msg",
        "set_friend_remark",
        "set_group_ban",
        "set_group_kick",
      ])
      expect(calls[0]?.body).toEqual({
        nickname: "晚风",
        personal_note: "在线",
        sex: 1,
      })
      expect(calls[4]?.body).toEqual({
        group_id: 888,
        user_id: 10002,
        duration: 600,
      })
      expect(calls[5]?.body).toEqual({
        group_id: 888,
        user_id: 10003,
        reject_add_request: true,
      })
    } finally {
      fetchSpy.mockRestore()
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("NapCat 角色关联与补充提示词拼接", () => {
  const sampleSeed = DEFAULT_AI_PERSONA_SEEDS.find((p) => p.id === "zilv")
  const samplePersona: AiPersona | null = sampleSeed
    ? {
        ...sampleSeed,
        sourceNames: [...sampleSeed.sourceNames],
        sourceAccounts: [...sampleSeed.sourceAccounts],
        hourlyWeights: [...sampleSeed.hourlyWeights],
        known: [...sampleSeed.known],
        blindSpots: [...sampleSeed.blindSpots],
        strengths: [...sampleSeed.strengths],
        hobbies: [...sampleSeed.hobbies],
        catchphrases: [...sampleSeed.catchphrases],
        keywords: [...sampleSeed.keywords],
        examples: [...sampleSeed.examples],
        createdAt: 0,
        updatedAt: 0,
      }
    : null

  it("同时有角色与补充提示词时正确拼接，无角色时仅用补充或默认提示词", () => {
    expect(samplePersona).not.toBeNull()
    const combined = composeNapcatSystemPrompt(
      samplePersona,
      "遇到报价格的问题直接说加群主微信。"
    )
    expect(combined).toContain("QQ 机器人回复消息")
    expect(combined).toContain("你是阿明")
    expect(combined).toContain(
      "## 补充提示词\n遇到报价格的问题直接说加群主微信。"
    )

    const personaOnly = composeNapcatSystemPrompt(samplePersona, "")
    expect(personaOnly).toContain("你是阿明")
    expect(personaOnly).not.toContain("## 补充提示词")

    const supplementOnly = composeNapcatSystemPrompt(null, "只回复一个字")
    expect(supplementOnly).toBe("只回复一个字")

    const defaultOnly = composeNapcatSystemPrompt(null, "   ")
    expect(defaultOnly).toContain("QQ 机器人回复消息")
  })

  it("resolveNapcatSystemPrompt 在关联角色不存在时抛 404 错误", () => {
    expect(() =>
      resolveNapcatSystemPrompt(
        { aiPersonaId: "missing-role", aiSystemPrompt: "补充" },
        () => null
      )
    ).toThrow("关联的 AI 角色不存在")
  })
})

describe("webui.json autoLoginAccount 读写", () => {
  it("读取缺失/空值/有效账号，并在写入时保留全部既有字段与权限", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-napcat-webui-"))
    const cfgDir = path.join(dir, "config")
    const webUiFile = path.join(cfgDir, "webui.json")
    mkdirSync(cfgDir, { recursive: true })

    try {
      expect(readWebUiAutoLoginAccount(null)).toBeNull()
      expect(readWebUiAutoLoginAccount(dir)).toBeNull()

      const original = {
        host: "::",
        port: 6099,
        token: "keep-token",
        loginRate: 10,
        autoLoginAccount: "",
        theme: { dark: { primary: "#123456" }, mode: "auto" },
      }
      writeFileSync(webUiFile, JSON.stringify(original, null, 2), {
        encoding: "utf8",
        mode: 0o644,
      })
      expect(readWebUiAutoLoginAccount(dir)).toBeNull()

      writeWebUiAutoLoginAccount(dir, "3536087600")
      expect(readWebUiAutoLoginAccount(dir)).toBe("3536087600")
      const saved = JSON.parse(readFileSync(webUiFile, "utf8")) as Record<
        string,
        unknown
      >
      expect(saved).toEqual({
        ...original,
        autoLoginAccount: "3536087600",
      })
      expect(statSync(webUiFile).mode & 0o777).toBe(0o644)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("缺少 webui.json 或 QQ 号非法时抛错拒绝写入", () => {
    const dir = mkdtempSync(
      path.join(os.tmpdir(), "hostdeck-napcat-webui-err-")
    )
    try {
      expect(() => writeWebUiAutoLoginAccount(dir, "not-a-qq")).toThrow(
        "QQ 号无效"
      )
      expect(() => writeWebUiAutoLoginAccount(dir, "3536087600")).toThrow(
        "未找到 NapCat WebUI 配置文件"
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
