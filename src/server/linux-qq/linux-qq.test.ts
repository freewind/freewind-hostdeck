import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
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
  type AtspiStaticToken,
  computeHistoryFingerprint,
  extractIncrementalPrefix,
  extractNewLivePrefix,
  indexMessagesOldestFirst,
  mergeOverlappingPages,
  normalizeLiveMessages,
  parseHistoryTokens,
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

  it("archives history messages idempotently and supports incremental append with duplicates", () => {
    const store = new LinuxQqStore(createTempDb())
    const mk = (
      msgDate: string,
      msgTime: string,
      sender: string,
      content: string
    ) => ({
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

    // 首次全量同步（最新在前）
    const initial = [
      mk("2026/12/30", "12:10", "任我行行行", "你好"),
      mk("2026/12/30", "12:10", "任我行行行", "你好"),
      mk("2026/12/30", "12:04", "任我行行行", "再发一句"),
    ]
    const indexed1 = indexMessagesOldestFirst(initial, new Map(), 0)
    const r1 = store.insertMessages("linux-qq-1", "Freewind", indexed1, {
      mode: "backfill",
      reachedEnd: true,
    })
    expect(r1.inserted).toBe(3)
    expect(r1.skipped).toBe(0)
    expect(r1.total).toBe(3)

    // 重复全量同步必须幂等跳过
    const r2 = store.insertMessages("linux-qq-1", "Freewind", indexed1, {
      mode: "backfill",
      reachedEnd: true,
    })
    expect(r2.inserted).toBe(0)
    expect(r2.skipped).toBe(3)
    expect(r2.total).toBe(3)

    // 同一分钟再新增第 3 条相同的「你好」
    const latest = [mk("2026/12/30", "12:10", "任我行行行", "你好"), ...initial]
    const known = store.getNewestFingerprints("linux-qq-1", "Freewind", 40)
    const { prefix, matchedAnchor } = extractIncrementalPrefix(latest, known)
    expect(matchedAnchor).toBe(true)
    expect(prefix).toHaveLength(1)

    const counts = store.getFingerprintCounts(
      "linux-qq-1",
      "Freewind",
      prefix.map((m) => m.fingerprint)
    )
    const indexed3 = indexMessagesOldestFirst(
      prefix,
      counts,
      store.getMaxSeq("linux-qq-1", "Freewind")
    )
    const r3 = store.insertMessages("linux-qq-1", "Freewind", indexed3, {
      mode: "incremental",
      reachedEnd: false,
    })
    expect(r3.inserted).toBe(1)
    expect(r3.total).toBe(4)

    const list = store.listMessages("linux-qq-1", {
      chatName: "Freewind",
      q: "再发",
      limit: 20,
      offset: 0,
    })
    expect(list.total).toBe(1)
    expect(list.items[0]?.content).toBe("再发一句")

    const states = store.listSyncStates("linux-qq-1")
    expect(states).toHaveLength(1)
    expect(states[0]?.reachedEnd).toBe(true)
    expect(states[0]?.totalCount).toBe(4)
  })
})

describe("AT-SPI history parser", () => {
  const tok = (text: string, x: number, y: number): AtspiStaticToken => ({
    text,
    x,
    y,
    w: Math.max(8, text.length * 8),
    h: 16,
  })

  it("joins single-char static nodes and carries date across scrolled pages", () => {
    const page1: AtspiStaticToken[] = [
      tok("全部", 100, 80),
      tok("图片/视频", 160, 80),
      tok("2026/12/30", 120, 140),
      tok("任我行行行", 100, 180),
      tok("12:10", 300, 180),
      tok("h", 100, 206),
      tok("e", 108, 206),
      tok("l", 116, 206),
      tok("l", 124, 206),
      tok("o", 132, 206),
      tok("任我行行行", 100, 240),
      tok("12:04", 300, 240),
      tok("再", 100, 266),
      tok("发", 114, 266),
      tok("一", 128, 266),
      tok("句", 142, 266),
    ]
    const page2: AtspiStaticToken[] = [
      // 翻页后顶部日期头滚出屏幕，沿用 page1 的最后日期
      tok("任我行行行", 100, 140),
      tok("12:04", 300, 140),
      tok("再", 100, 166),
      tok("发", 114, 166),
      tok("一", 128, 166),
      tok("句", 142, 166),
      tok("任我行行行", 100, 200),
      tok("12:00", 300, 200),
      tok("2", 100, 226),
      tok("3", 108, 226),
    ]

    const p1 = parseHistoryTokens(page1)
    const p2 = parseHistoryTokens(page2, p1[p1.length - 1]?.msgDate)
    const merged = mergeOverlappingPages([p1, p2, p2])
    expect(
      merged.map((m) => `${m.msgDate} ${m.msgTime} ${m.sender}: ${m.content}`)
    ).toMatchInlineSnapshot(`
      [
        "2026/12/30 12:10 任我行行行: hello",
        "2026/12/30 12:04 任我行行行: 再发一句",
        "2026/12/30 12:00 任我行行行: 23",
      ]
    `)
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
        "restartPolicy": "unless-stopped",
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

  it("extracts only newly sent live messages even with grouped time drift", () => {
    const store = new LinuxQqStore(createTempDb())
    const mk = (
      msgDate: string,
      msgTime: string,
      sender: string,
      content: string
    ) => ({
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

    // 模拟「聊天记录」弹窗先前归档的数据（含 12:04 精确分钟）
    const existing = [
      mk("2026/12/30", "12:45", "任我行行行", "33"),
      mk("2026/12/30", "12:39", "任我行行行", "你好"),
      mk("2026/12/30", "12:10", "任我行行行", "hello"),
      mk("2026/12/30", "12:04", "任我行行行", "再发一句"),
    ]
    store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(existing, new Map(), 0),
      { mode: "backfill", reachedEnd: true }
    )

    // 模拟主窗口实时「消息列表」：12:00 折叠了后续时间，末尾新增两条相同的「再来一个」
    const live = normalizeLiveMessages(
      [
        { timeLabel: "12:00", sender: "任我行行行", content: "再发一句" },
        { timeLabel: "12:10", sender: "任我行行行", content: "hello" },
        { timeLabel: "12:39", sender: "任我行行行", content: "你好" },
        { timeLabel: "12:45", sender: "任我行行行", content: "33" },
        { timeLabel: "13:01", sender: "任我行行行", content: "再来一个" },
        { timeLabel: "", sender: "任我行行行", content: "再来一个" },
      ],
      new Date("2026-12-30T13:05:00+08:00")
    )

    const known = store.getNewestMessages("linux-qq-1", "Freewind", 40)
    const { prefix, matchedAnchor } = extractNewLivePrefix(live, known)
    expect(matchedAnchor).toBe(true)
    expect(
      prefix.map((m) => `${m.msgDate} ${m.msgTime} ${m.sender}: ${m.content}`)
    ).toEqual([
      "2026/12/30 13:01 任我行行行: 再来一个",
      "2026/12/30 13:01 任我行行行: 再来一个",
    ])

    // 入库后再同步一次必须幂等新增 0 条
    const counts = store.getFingerprintCounts(
      "linux-qq-1",
      "Freewind",
      prefix.map((m) => m.fingerprint)
    )
    const firstInsert = store.insertMessages(
      "linux-qq-1",
      "Freewind",
      indexMessagesOldestFirst(
        prefix,
        counts,
        store.getMaxSeq("linux-qq-1", "Freewind")
      ),
      { mode: "incremental", reachedEnd: false }
    )
    expect(firstInsert.inserted).toBe(2)

    const second = extractNewLivePrefix(
      live,
      store.getNewestMessages("linux-qq-1", "Freewind", 40)
    )
    expect(second.matchedAnchor).toBe(true)
    expect(second.prefix).toHaveLength(0)
  })
})
