import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  deriveNtqqDbKey,
  deriveNtqqPathHash,
  NTQQ_HEADER_SIZE,
  parseNtqqHeader,
} from "./ntqq-crypto"
import { parseNtqqMessageElements } from "./ntqq-protobuf"
import { detectReachedTopHint } from "./qq-adb"
import { formatQqGroupExport } from "./qq-reader"
import { createChatExportQqStore } from "./qq-store"

const encodeVarint = (num: number): Buffer => {
  const bytes: number[] = []
  let v = num
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80)
    v = Math.floor(v / 128)
  }
  bytes.push(v)
  return Buffer.from(bytes)
}

const encodeLenField = (fieldNumber: number, payload: Buffer): Buffer => {
  const tag = encodeVarint((fieldNumber << 3) | 2)
  const len = encodeVarint(payload.length)
  return Buffer.concat([tag, len, payload])
}

const encodeVarintField = (fieldNumber: number, value: number): Buffer => {
  const tag = encodeVarint((fieldNumber << 3) | 0)
  return Buffer.concat([tag, encodeVarint(value)])
}

describe("chat-export ntqq-crypto", () => {
  it("正确计算 path hash 与 db key", () => {
    const uid = "u_blOWK37Lmq8V_q08p-XXNw"
    expect(deriveNtqqPathHash(uid)).toBe("632f75ef113887d7371e7b4b2c615036")
    expect(deriveNtqqDbKey(uid, "n4L0MYXy")).toHaveLength(32)
  })

  it("解析 QQ_NT DB 1024 字节自定义头", () => {
    const pb = Buffer.concat([
      encodeLenField(2, Buffer.from("n4L0MYXy", "utf8")),
      encodeLenField(3, Buffer.from("1.1.0.1", "utf8")),
      encodeLenField(4, Buffer.from("HMAC_SHA1", "utf8")),
      encodeVarintField(5, 1798469154),
    ])
    const hdr = Buffer.alloc(NTQQ_HEADER_SIZE)
    Buffer.from("SQLite header 3\x00", "ascii").copy(hdr, 0)
    Buffer.from("QQ_NT DB", "ascii").copy(hdr, 32)
    hdr.writeUInt32LE(pb.length, 40)
    pb.copy(hdr, 44)

    expect(parseNtqqHeader(hdr)).toMatchInlineSnapshot(`
      {
        "hmacAlgorithm": "HMAC_SHA1",
        "rand": "n4L0MYXy",
        "timestamp": 1798469154,
        "version": "1.1.0.1",
      }
    `)
  })
})

describe("chat-export ntqq-protobuf", () => {
  it("解析文本、图片与表情混合元素", () => {
    const textElem = Buffer.concat([
      encodeVarintField(45002, 1),
      encodeLenField(45101, Buffer.from("你好世界", "utf8")),
      encodeVarintField(45102, 0),
    ])
    const imgElem = Buffer.concat([
      encodeVarintField(45002, 2),
      encodeLenField(45402, Buffer.from("abc.jpg", "utf8")),
      encodeVarintField(45405, 12345),
    ])
    const faceElem = Buffer.concat([
      encodeVarintField(45002, 6),
      encodeVarintField(47601, 181),
    ])
    const wrapped = Buffer.concat([
      encodeLenField(40800, textElem),
      encodeLenField(40800, imgElem),
      encodeLenField(40800, faceElem),
    ])

    expect(parseNtqqMessageElements(wrapped)).toMatchInlineSnapshot(`
      {
        "elements": [
          {
            "text": "你好世界",
            "type": "text",
          },
          {
            "meta": {
              "fileName": "abc.jpg",
              "fileSize": 12345,
            },
            "text": "[图片: abc.jpg]",
            "type": "image",
          },
          {
            "meta": {
              "faceIndex": 181,
            },
            "text": "[表情#181]",
            "type": "face",
          },
        ],
        "text": "你好世界[图片: abc.jpg][表情#181]",
      }
    `)
  })
})

describe("chat-export helpers", () => {
  it("识别聊天顶部无更多消息提示", () => {
    expect(detectReachedTopHint('<node text="没有更多消息" />')).toBe(
      "没有更多消息"
    )
    expect(detectReachedTopHint('<node text="普通消息" />')).toBeNull()
  })

  it("导出 CSV 与 JSON 格式", () => {
    const group = {
      groupCode: "123456",
      groupName: "测试群",
      remarkName: "",
      memberCount: 10,
      msgCount: 1,
      earliestTime: 1700000000,
      latestTime: 1700000000,
      lastActiveTime: 1700000000,
      lastExportedAt: null,
      lastExportedMsgTime: null,
      lastExportedFormat: null,
      totalExportedCount: 0,
      pendingExportCount: 1,
    }
    const messages = [
      {
        msgId: "1",
        msgSeq: 42,
        msgType: 2,
        subMsgType: 1,
        senderUin: "23246779",
        senderUid: "u_test",
        senderName: "Freewind",
        senderCard: "群主",
        timestamp: 1700000000,
        text: 'hello, "world"',
        elements: [{ type: "text" as const, text: 'hello, "world"' }],
      },
    ]
    const summary = {
      accountUin: "23246779",
      accountUidHash: "hash",
      syncedAt: 1700000000000,
      groupCount: 1,
      groupMsgCount: 1,
      c2cMsgCount: 0,
    }
    const csv = formatQqGroupExport(group, messages, "csv", summary)
    expect(csv.extension).toBe("csv")
    expect(csv.content.startsWith("\ufeff时间,")).toBe(true)
    expect(csv.content).toContain('"hello, ""world"""')

    const json = formatQqGroupExport(group, messages, "json", summary)
    expect(JSON.parse(json.content).messageCount).toBe(1)
  })

  it("增量归档去重、游标推进、增量过滤与重置", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-ce-store-"))
    const dbFile = path.join(tmpDir, "settings.sqlite3")
    const store = createChatExportQqStore(dbFile)
    try {
      store.upsertGroups([
        {
          groupCode: "888888",
          groupName: "测试增量群",
          remarkName: "",
          memberCount: 5,
          msgCount: 0,
          earliestTime: null,
          latestTime: null,
          lastActiveTime: 1700000100,
          lastExportedAt: null,
          lastExportedMsgTime: null,
          lastExportedFormat: null,
          totalExportedCount: 0,
          pendingExportCount: 0,
        },
      ])

      const mkMsg = (id: string, seq: number, ts: number, text: string) => ({
        groupCode: "888888",
        message: {
          msgId: id,
          msgSeq: seq,
          msgType: 2,
          subMsgType: 1,
          senderUin: "10001",
          senderUid: "u_1",
          senderName: "Alice",
          senderCard: "",
          timestamp: ts,
          text,
          elements: [{ type: "text" as const, text }],
        },
      })

      const first = store.upsertMessages([
        mkMsg("100", 1, 1700000100, "第一条"),
        mkMsg("101", 2, 1700000100, "第二条同秒"),
      ])
      expect(first.inserted).toBe(2)

      // 重复归档同一批消息不重复计数
      const dup = store.upsertMessages([mkMsg("100", 1, 1700000100, "第一条")])
      expect(dup.inserted).toBe(0)

      // 首次查询全部 2 条为待增量导出
      const beforeExport = store.queryMessages("888888", {
        mode: "incremental",
        order: "asc",
      })
      expect(beforeExport.total).toBe(2)
      expect(beforeExport.group.pendingExportCount).toBe(2)

      // 记录导出游标后，待导出清零
      store.recordExport("888888", "md", beforeExport.items)
      expect(store.getGroupStats("888888").pendingExportCount).toBe(0)

      // 新增 1 条同秒但 seq 更大的消息 + 1 条更早的历史消息
      const second = store.upsertMessages([
        mkMsg("099", 0, 1700000050, "补抓更早消息"),
        mkMsg("102", 3, 1700000100, "新增同秒消息"),
        mkMsg("103", 1, 1700000200, "新增最新消息"),
      ])
      expect(second.inserted).toBe(3)
      expect(store.getGroupStats("888888").msgCount).toBe(5)

      // 增量查询只返回游标之后的 2 条新消息
      const inc = store.queryMessages("888888", {
        mode: "incremental",
        order: "asc",
      })
      expect(inc.items.map((m) => m.msgId)).toEqual(["102", "103"])
      expect(inc.group.pendingExportCount).toBe(2)
      expect(inc.group.totalExportedCount).toBe(2)

      // 重置游标后全部 5 条重新变为待导出
      expect(store.resetCursor("888888")).toBe(true)
      expect(store.getGroupStats("888888").pendingExportCount).toBe(5)
      expect(store.resetCursor("888888")).toBe(false)
    } finally {
      store.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
