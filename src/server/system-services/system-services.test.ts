import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  isValidPlistFileName,
  parseListeningPortsByPid,
  parsePsEtimeSeconds,
  readFileTailLines,
} from "./service"

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("system-services runtime parsers & log tail", () => {
  it("正确解析 ps etime 各类时长格式", () => {
    expect(parsePsEtimeSeconds("03:45")).toBe(225)
    expect(parsePsEtimeSeconds("02:10:05")).toBe(7805)
    expect(parsePsEtimeSeconds("3-04:05:06")).toBe(
      ((3 * 24 + 4) * 60 + 5) * 60 + 6
    )
    expect(parsePsEtimeSeconds("bad")).toBeNull()
  })

  it("解析 lsof 监听端口并按 PID 去重升序归组", () => {
    const output = [
      "p20996",
      "n*:51510",
      "n127.0.0.1:51510",
      "n[::1]:8080",
      "p3034",
      "n*:21116",
    ].join("\n")
    const map = parseListeningPortsByPid(output)
    expect(map.get(20996)).toEqual([8080, 51510])
    expect(map.get(3034)).toEqual([21116])
  })

  it("按行数与字节上限截取大日志文件尾部", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "sys-svc-log-"))
    tempDirs.push(dir)
    const logFile = path.join(dir, "app.log")
    const lines = Array.from({ length: 50 }, (_, i) => `line-${i + 1}`)
    writeFileSync(logFile, lines.join("\n"))

    const tail = await readFileTailLines(logFile, 5)
    expect(tail.truncated).toBe(true)
    expect(tail.content).toBe("line-46\nline-47\nline-48\nline-49\nline-50")

    const byteClipped = await readFileTailLines(logFile, 100, 32)
    expect(byteClipped.truncated).toBe(true)
    expect(byteClipped.content.endsWith("line-50")).toBe(true)
  })

  it("严格校验 plist 文件名，拒绝路径穿越与非 plist 文件", () => {
    expect(isValidPlistFileName("com.freewind.pi-harness.dev.plist")).toBe(true)
    expect(isValidPlistFileName("com.freewind.pi-harness.dev copy.plist")).toBe(
      true
    )
    expect(isValidPlistFileName("../evil.plist")).toBe(false)
    expect(isValidPlistFileName("/etc/passwd.plist")).toBe(false)
    expect(isValidPlistFileName(".hidden.plist")).toBe(false)
    expect(isValidPlistFileName("not-a-plist.txt")).toBe(false)
    expect(isValidPlistFileName(".plist")).toBe(false)
  })
})
