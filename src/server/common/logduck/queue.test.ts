import { mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { SHARD_MAX_ENTRIES, ShardQueue } from "./queue"
import type { LogDuckLogEntry } from "./types"

const makeDir = (): string =>
  mkdtempSync(path.join(os.tmpdir(), "hostdeck-logduck-"))

const entry = (
  index: number,
  level: LogDuckLogEntry["level"] = "info"
): LogDuckLogEntry => ({
  app: "freewind-hostdeck",
  version: "0.0.1+test",
  platform: "macos",
  device_id: "dev_test",
  level,
  message: `m${index}`,
  timestamp: 1700000000000 + index,
})

const pendingFiles = (dir: string): string[] =>
  readdirSync(dir)
    .filter((name) => name.startsWith("pending-"))
    .sort()

describe("ShardQueue", () => {
  it("满 100 条切成一片并整片发送，成功即删", async () => {
    const dir = makeDir()
    const sent: LogDuckLogEntry[][] = []
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000000,
      sendGapMs: 0,
      send: async (entries) => {
        sent.push(entries)
        return "sent"
      },
    })
    for (let index = 0; index < SHARD_MAX_ENTRIES; index += 1) {
      queue.enqueue(entry(index))
    }
    expect(pendingFiles(dir)).toHaveLength(1)
    await queue.flush(500)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveLength(SHARD_MAX_ENTRIES)
    expect(pendingFiles(dir)).toHaveLength(0)
    queue.stop()
  })

  it("出现 error 立即切分，不等攒满", async () => {
    const dir = makeDir()
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000001,
      sendGapMs: 0,
      send: async () => "sent",
    })
    queue.enqueue(entry(1))
    queue.enqueue(entry(2, "error"))
    expect(pendingFiles(dir)).toHaveLength(1)
    queue.stop()
  })

  it("发送失败保留分片，退避后重试成功再删除", async () => {
    const dir = makeDir()
    let attempts = 0
    let clock = 1_700_000_000_000
    const queue = new ShardQueue({
      dir,
      now: () => clock,
      sendGapMs: 0,
      send: async () => {
        attempts += 1
        return attempts === 1 ? "retry" : "sent"
      },
    })
    queue.enqueue(entry(1, "error"))
    await queue.flush(100)
    expect(attempts).toBeGreaterThanOrEqual(1)
    expect(pendingFiles(dir)).toHaveLength(1)
    clock += 10_000
    await queue.flush(500)
    expect(pendingFiles(dir)).toHaveLength(0)
    queue.stop()
  })

  it("LogDuck 拒收整片时丢弃并记本地警告", async () => {
    const dir = makeDir()
    const warnings: string[] = []
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000002,
      sendGapMs: 0,
      onWarn: (message) => warnings.push(message),
      send: async () => "drop",
    })
    queue.enqueue(entry(1, "error"))
    await queue.flush(500)
    expect(pendingFiles(dir)).toHaveLength(0)
    expect(warnings.some((message) => message.includes("拒收整片"))).toBe(true)
    queue.stop()
  })

  it("分片数超出上限时丢掉最老的分片", async () => {
    const dir = makeDir()
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000003,
      sendGapMs: 0,
      maxFiles: 2,
      onWarn: () => {},
      send: async () => "retry",
    })
    for (let index = 0; index < 3; index += 1) {
      queue.enqueue(entry(index, "error"))
    }
    expect(pendingFiles(dir)).toHaveLength(2)
    queue.stop()
  })

  it("坏行跳过，整片无可用行时丢弃分片不卡队列", async () => {
    const dir = makeDir()
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000004,
      sendGapMs: 0,
      send: async () => "sent",
    })
    writeFileSync(
      path.join(dir, "pending-0000000000001-0001.jsonl"),
      "not json\n"
    )
    await queue.flush(500)
    expect(pendingFiles(dir)).toHaveLength(0)
    queue.stop()
  })

  it("残留的 current.jsonl 在启动时归档为待传分片", async () => {
    const dir = makeDir()
    writeFileSync(
      path.join(dir, "current.jsonl"),
      `${JSON.stringify(entry(1))}\n`
    )
    const queue = new ShardQueue({
      dir,
      now: () => 1700000000005,
      sendGapMs: 0,
      send: async () => "sent",
    })
    queue.start()
    await queue.flush(500)
    expect(pendingFiles(dir)).toHaveLength(0)
    queue.stop()
  })
})
