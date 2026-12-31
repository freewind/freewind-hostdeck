import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  LinuxQqClipboardBodySchema,
  LinuxQqCreateBodySchema,
  LinuxQqHistorySyncBodySchema,
  LinuxQqInputBodySchema,
  LinuxQqInstanceNameSchema,
  LinuxQqOpenChatBodySchema,
  LinuxQqSearchBodySchema,
  LinuxQqSendBodySchema,
} from "@shared/api-contract"
import { buildLinuxQqVncWsUrl, setActiveHostId } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  computeHistoryFingerprint,
  dedupeMessagesByMsgId,
  indexMessagesOldestFirst,
  normalizeLiveMessages,
  normalizeModalMessages,
  parsePeerQqFromTexts,
} from "./atspi"
import { cropPngRect, pngToDataUrl } from "./png-crop"
import { LinuxQqStore } from "./store"

const tempDirs: string[] = []

const createTempDb = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-linux-qq-test-"))
  tempDirs.push(dir)
  return path.join(dir, "settings.db")
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("LinuxQqStore", () => {
  it("supports upsert, read, list and delete for instance metadata", () => {
    const store = new LinuxQqStore(createTempDb())
    expect(store.getMeta("linux-qq-1").displayName).toBe("")

    const saved = store.upsertMeta("linux-qq-1", {
      displayName: "测试小号",
      aiPersonaId: "persona-1",
      aiProviderId: "openai",
      aiModelId: "gpt-4o-mini",
      aiThinkingLevel: "low",
      notes: "先不登录",
    })
    expect(saved.displayName).toBe("测试小号")
    expect(saved.aiPersonaId).toBe("persona-1")
    expect(store.getAllMeta().get("linux-qq-1")?.notes).toBe("先不登录")

    store.deleteMeta("linux-qq-1")
    expect(store.getMeta("linux-qq-1").displayName).toBe("")
    expect(store.getAllMeta().size).toBe(0)
  })

  it("persists selfName separately and migrates legacy linux_qq_instances table", () => {
    const dbFile = createTempDb()
    const raw = new DatabaseSync(dbFile)
    raw.exec(`
      CREATE TABLE linux_qq_instances (
        name TEXT PRIMARY KEY,
        display_name TEXT NOT NULL DEFAULT '',
        ai_persona_id TEXT NOT NULL DEFAULT '',
        ai_provider_id TEXT NOT NULL DEFAULT '',
        ai_model_id TEXT NOT NULL DEFAULT '',
        ai_thinking_level TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );
      INSERT INTO linux_qq_instances (name, display_name, updated_at)
      VALUES ('linux-qq-1', '官方 QQ 1', 100);
    `)
    raw.close()

    const store = new LinuxQqStore(dbFile)
    expect(store.getMeta("linux-qq-1").selfName).toBe("")
    expect(store.getMeta("linux-qq-1").displayName).toBe("官方 QQ 1")

    store.setSelfName("linux-qq-1", "任我行行行")
    expect(store.getMeta("linux-qq-1").selfName).toBe("任我行行行")
    expect(store.getMeta("linux-qq-1").displayName).toBe("官方 QQ 1")

    // 更新实例设置不会清空已记录的 selfName
    store.upsertMeta("linux-qq-1", {
      displayName: "主号",
      aiPersonaId: "",
      aiProviderId: "",
      aiModelId: "",
      aiThinkingLevel: "",
      notes: "",
    })
    expect(store.getMeta("linux-qq-1").displayName).toBe("主号")
    expect(store.getMeta("linux-qq-1").selfName).toBe("任我行行行")
    expect(store.getMeta("linux-qq-1").selfQq).toBe("")

    store.setSelfQq("linux-qq-1", "3216245365")
    expect(store.getMeta("linux-qq-1").selfQq).toBe("3216245365")

    store.setPeerQq("linux-qq-1", "Freewind", "23246779")
    store.setPeerQq("linux-qq-1", "AI武装程序员（1群）", "132569382")
    expect(store.getPeerQqs("linux-qq-1").get("Freewind")).toBe("23246779")
    expect(store.getPeerQqs("linux-qq-1").get("AI武装程序员（1群）")).toBe(
      "132569382"
    )
  })

  it("parses friend QQ and group numbers from AT-SPI profile card texts", () => {
    expect(
      parsePeerQqFromTexts([
        { role: "button", text: "Freewind的头像" },
        { role: "static", text: "QQ" },
        { role: "static", text: "23246779" },
      ])
    ).toBe("23246779")
    expect(
      parsePeerQqFromTexts([
        { role: "button", text: "AI武装程序员（1群）的头像" },
        { role: "button", text: "查看群主页" },
        { role: "static", text: "132569382" },
        { role: "static", text: "(387人)" },
      ])
    ).toBe("132569382")
    expect(
      parsePeerQqFromTexts([
        { role: "static", text: "QQ" },
        { role: "static", text: "未填写" },
      ])
    ).toBeNull()
  })

  it("migrates legacy table without msg_id column and preserves existing rows", () => {
    const dbFile = createTempDb()
    const raw = new DatabaseSync(dbFile)
    raw.exec(`
      CREATE TABLE linux_qq_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_name TEXT NOT NULL,
        chat_name TEXT NOT NULL,
        msg_date TEXT NOT NULL,
        msg_time TEXT NOT NULL,
        sender TEXT NOT NULL,
        content TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        occurrence INTEGER NOT NULL DEFAULT 0,
        seq INTEGER NOT NULL DEFAULT 0,
        captured_at INTEGER NOT NULL,
        UNIQUE(instance_name, chat_name, fingerprint, occurrence)
      );
      INSERT INTO linux_qq_messages (
        instance_name, chat_name, msg_date, msg_time, sender,
        content, fingerprint, occurrence, seq, captured_at
      ) VALUES (
        'linux-qq-1', 'Freewind', '2026/12/30', '12:04', '任我行行行',
        '再发一句', 'fp-old-1', 0, 5, 1000
      );
    `)
    raw.close()

    const store = new LinuxQqStore(dbFile)
    const list = store.listMessages("linux-qq-1", {
      chatName: "Freewind",
      limit: 20,
      offset: 0,
    })
    expect(list.total).toBe(1)
    expect(list.items[0]?.content).toBe("再发一句")

    const legacy = store.getLegacyMessagesWithoutId("linux-qq-1", "Freewind")
    expect(legacy).toHaveLength(1)
    expect(
      store.attachMsgIds("linux-qq-1", "Freewind", [
        { rowId: legacy[0]?.rowId ?? 0, msgId: "7725068144490732636" },
      ])
    ).toBe(1)
    expect(
      store.getExistingMsgIds("linux-qq-1", "Freewind", ["7725068144490732636"])
    ).toEqual(new Set(["7725068144490732636"]))
    expect(
      store.getLegacyMessagesWithoutId("linux-qq-1", "Freewind")
    ).toHaveLength(0)
  })

  it("deduplicates by opaque msg_id set membership even when IDs decrease", () => {
    const store = new LinuxQqStore(createTempDb())
    // 模拟真实 QQ 批次中 msg_id 递减（...648 -> ...645 -> ...642）
    const modal = normalizeModalMessages([
      {
        msgId: "7725068144490732642",
        msgDate: "2026/12/30",
        msgTime: "12:00",
        sender: "任我行行行",
        content: "345345",
      },
      {
        msgId: "7725068144490732645",
        msgDate: "2026/12/30",
        msgTime: "12:00",
        sender: "任我行行行",
        content: "你好333",
      },
      {
        msgId: "7725068144490732648",
        msgDate: "2026/12/30",
        msgTime: "07:10",
        sender: "任我行行行",
        content: "你好",
      },
    ])

    const r1 = store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(modal, new Map(), 0),
      { mode: "backfill", reachedEnd: true }
    )
    expect(r1.inserted).toBe(3)
    expect(r1.total).toBe(3)

    // 再来两条文本完全相同但 msg_id 不同的消息，且其中一条 id 比最旧的还小
    const incoming = normalizeModalMessages([
      {
        msgId: "7725068144490732600",
        msgDate: "2026/12/30",
        msgTime: "12:10",
        sender: "任我行行行",
        content: "你好",
      },
      {
        msgId: "7725068144490732601",
        msgDate: "2026/12/30",
        msgTime: "12:10",
        sender: "任我行行行",
        content: "你好",
      },
      {
        msgId: "7725068144490732642",
        msgDate: "2026/12/30",
        msgTime: "12:00",
        sender: "任我行行行",
        content: "345345",
      },
      {
        msgId: "7725068144490732648",
        msgDate: "2026/12/30",
        msgTime: "07:10",
        sender: "任我行行行",
        content: "你好",
      },
    ])

    const existingIds = store.getExistingMsgIds(
      "linux-qq-1",
      "Freewind",
      incoming.map((m) => m.msgId)
    )
    const d1 = dedupeMessagesByMsgId(incoming, existingIds)
    expect(d1.matchedAnchor).toBe(true)
    expect(d1.toInsert.map((m) => m.msgId)).toEqual([
      "7725068144490732600",
      "7725068144490732601",
    ])

    const r2 = store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(
        d1.toInsert,
        store.getFingerprintCounts(
          "linux-qq-1",
          "Freewind",
          d1.toInsert.map((m) => m.fingerprint)
        ),
        store.getMaxSeq("linux-qq-1", "Freewind")
      ),
      { mode: "incremental", reachedEnd: false }
    )
    expect(r2.inserted).toBe(2)
    expect(r2.total).toBe(5)

    // 同一批再同步一次必须新增 0 条
    const d2 = dedupeMessagesByMsgId(
      incoming,
      store.getExistingMsgIds(
        "linux-qq-1",
        "Freewind",
        incoming.map((m) => m.msgId)
      )
    )
    expect(d2.matchedAnchor).toBe(true)
    expect(d2.toInsert).toHaveLength(0)
  })

  it("backfills msg_id onto legacy rows (including duplicate text and grouped time drift) without duplicating", () => {
    const store = new LinuxQqStore(createTempDb())
    const mk = (
      msgDate: string,
      msgTime: string,
      sender: string,
      content: string
    ) => ({
      msgId: "",
      msgDate,
      msgTime,
      sender,
      content,
      fingerprint: computeHistoryFingerprint({
        msgDate,
        msgTime,
        sender,
        content,
      }),
    })

    const existing = [
      mk("2026/12/30", "13:01", "任我行行行", "再来一个"),
      mk("2026/12/30", "13:01", "任我行行行", "再来一个"),
      mk("2026/12/30", "12:04", "任我行行行", "再发一句"),
    ]
    store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(existing, new Map(), 0),
      { mode: "backfill", reachedEnd: true }
    )

    const live = normalizeLiveMessages(
      [
        {
          msgId: "7725068144490732636",
          timeLabel: "12:00",
          sender: "任我行行行",
          content: "再发一句",
        },
        {
          msgId: "7725081432438078040",
          timeLabel: "13:01",
          sender: "任我行行行",
          content: "再来一个",
        },
        {
          msgId: "7725082347223078790",
          timeLabel: "",
          sender: "任我行行行",
          content: "再来一个",
        },
        {
          msgId: "7725084053336066191",
          timeLabel: "13:11",
          sender: "任我行行行",
          content: "234",
        },
      ],
      new Date("2026-12-30T13:15:00+08:00")
    )

    const legacy = store.getLegacyMessagesWithoutId("linux-qq-1", "Freewind")
    const deduped = dedupeMessagesByMsgId(live, new Set(), legacy)
    expect(deduped.matchedAnchor).toBe(true)
    expect(deduped.toBackfill).toHaveLength(3)
    expect(deduped.toInsert.map((m) => `${m.msgId}:${m.content}`)).toEqual([
      "7725084053336066191:234",
    ])

    expect(
      store.attachMsgIds("linux-qq-1", "Freewind", deduped.toBackfill)
    ).toBe(3)
    const inserted = store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(
        deduped.toInsert,
        new Map(),
        store.getMaxSeq("linux-qq-1", "Freewind")
      ),
      { mode: "incremental", reachedEnd: false }
    )
    expect(inserted.inserted).toBe(1)
    expect(inserted.total).toBe(4)

    // 再次同步完全幂等
    const second = dedupeMessagesByMsgId(
      live,
      store.getExistingMsgIds(
        "linux-qq-1",
        "Freewind",
        live.map((m) => m.msgId)
      ),
      store.getLegacyMessagesWithoutId("linux-qq-1", "Freewind")
    )
    expect(second.toInsert).toHaveLength(0)
    expect(second.toBackfill).toHaveLength(0)
    expect(second.matchedAnchor).toBe(true)
  })
})

describe("linux-qq schemas", () => {
  it("validates instance names and rejects path traversal or shell chars", () => {
    expect(LinuxQqInstanceNameSchema.safeParse("linux-qq-1").success).toBe(true)
    expect(LinuxQqInstanceNameSchema.safeParse("../etc").success).toBe(false)
    expect(LinuxQqInstanceNameSchema.safeParse("a;rm -rf /").success).toBe(
      false
    )
  })

  it("applies lightweight defaults when creating a container", () => {
    const parsed = LinuxQqCreateBodySchema.parse({})
    expect(parsed).toMatchInlineSnapshot(`
      {
        "autoStart": true,
        "cpus": 1,
        "depth": 16,
        "displayName": "",
        "geometry": "1024x768",
        "maxOldSpaceMb": 256,
        "memoryLimitMb": 768,
        "proxyUrl": "",
        "restartPolicy": "always",
        "shmSizeMb": 128,
      }
    `)
  })

  it("validates clipboard and input payloads", () => {
    expect(
      LinuxQqClipboardBodySchema.parse({
        kind: "text",
        text: "你好",
        mode: "paste",
      })
    ).toEqual({ kind: "text", text: "你好", mode: "paste" })

    expect(
      LinuxQqInputBodySchema.parse({
        action: "click",
        x: 120,
        y: 240,
      })
    ).toEqual({ action: "click", x: 120, y: 240, button: 1, double: false })

    expect(
      LinuxQqCreateBodySchema.safeParse({ proxyUrl: "ftp://bad" }).success
    ).toBe(false)

    expect(LinuxQqOpenChatBodySchema.parse({ query: " Freewind " })).toEqual({
      query: "Freewind",
    })

    expect(LinuxQqHistorySyncBodySchema.parse({})).toEqual({
      mode: "incremental",
      maxScrolls: 30,
    })

    expect(LinuxQqSearchBodySchema.parse({ query: " Freewind " })).toEqual({
      query: "Freewind",
    })
    expect(LinuxQqSearchBodySchema.safeParse({ query: "   " }).success).toBe(
      false
    )

    expect(
      LinuxQqSendBodySchema.parse({
        kind: "text",
        target: " Freewind ",
        text: "你好",
      })
    ).toEqual({
      kind: "text",
      target: "Freewind",
      text: "你好",
      autoOpen: true,
    })
    expect(
      LinuxQqSendBodySchema.safeParse({
        kind: "text",
        target: "",
        text: "你好",
      }).success
    ).toBe(false)
    expect(
      LinuxQqSendBodySchema.parse({
        kind: "image",
        target: "Freewind",
        imageBase64: "data:image/png;base64,iVBORw0KGgo=",
        autoOpen: true,
      })
    ).toEqual({
      kind: "image",
      target: "Freewind",
      imageBase64: "data:image/png;base64,iVBORw0KGgo=",
      autoOpen: true,
    })
  })

  it("builds local and remote-proxied WebSocket URLs based on activeHostId", () => {
    vi.stubGlobal("window", {
      location: { protocol: "http:", host: "192.168.1.59:51510" },
    })
    try {
      setActiveHostId(LOCAL_HOST_ID)
      expect(buildLinuxQqVncWsUrl("linux-qq-1")).toBe(
        "ws://192.168.1.59:51510/api/linux-qq/instances/linux-qq-1/vnc-ws"
      )

      setActiveHostId("e3-uuid")
      expect(buildLinuxQqVncWsUrl("linux-qq-1")).toBe(
        "ws://192.168.1.59:51510/api/hosts/e3-uuid/proxy/api/linux-qq/instances/linux-qq-1/vnc-ws"
      )
    } finally {
      setActiveHostId(LOCAL_HOST_ID)
      vi.unstubAllGlobals()
    }
  })

  it("stores cached avatars in SQLite", () => {
    const store = new LinuxQqStore(createTempDb())
    store.upsertAvatars("linux-qq-1", [
      { label: "Freewind", dataUrl: "data:image/png;base64,AAAA" },
    ])
    const avatars = store.getAvatars("linux-qq-1")
    expect(avatars.get("Freewind")?.dataUrl).toBe("data:image/png;base64,AAAA")
  })

  it("crops PNG rectangles cleanly and rejects invalid buffers", () => {
    const sample = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAAMIM////ZwAAHu8E/KPItPcAAAAASUVORK5CYII=",
      "base64"
    )
    const cropped = cropPngRect(sample, { x: 0, y: 0, w: 1, h: 1 })
    expect(cropped).not.toBeNull()
    expect(cropped?.readUInt32BE(16)).toBe(1)
    expect(cropped?.readUInt32BE(20)).toBe(1)
    expect(
      pngToDataUrl(cropped as Buffer).startsWith("data:image/png;base64,")
    ).toBe(true)
    expect(
      cropPngRect(Buffer.from("not-a-png"), { x: 0, y: 0, w: 1, h: 1 })
    ).toBeNull()
  })
})
