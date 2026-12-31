import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  collectSubtreeListeningPorts,
  isValidPlistFileName,
  parseListeningPortsByPid,
  parseProcessSnapshot,
  parsePsEtimeSeconds,
  readFileTailLines,
} from "./service"
import { parseSystemdUnitNames } from "./systemd"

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

  it("解析 ps 进程快照并递归汇总子孙进程监听端口（含防环）", () => {
    const nowMs = 1_700_000_000_000
    const psOutput = [
      "  529     1 05:00",
      " 2889   529 04:55",
      " 2897  2889 04:50",
      " 2898  2897 04:49",
      " 9001  9002 01:00",
      " 9002  9001 01:00",
    ].join("\n")

    const { startTimes, childrenByPid } = parseProcessSnapshot(psOutput, nowMs)
    expect(startTimes.get(529)).toBe(nowMs - 300_000)
    expect(childrenByPid.get(529)).toEqual([2889])
    expect(childrenByPid.get(2897)).toEqual([2898])

    const portsByPid = new Map<number, number[]>([
      [529, [56441]],
      [2898, [56440, 56441]],
      [9002, [8080]],
    ])
    expect(
      collectSubtreeListeningPorts(529, childrenByPid, portsByPid)
    ).toEqual([56440, 56441])
    expect(
      collectSubtreeListeningPorts(9001, childrenByPid, portsByPid)
    ).toEqual([8080])
    expect(
      collectSubtreeListeningPorts(777, childrenByPid, portsByPid)
    ).toEqual([])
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
    expect(isValidPlistFileName(".hidden.plist")).toBe(true)
    expect(isValidPlistFileName("not-a-plist.txt")).toBe(false)
    expect(isValidPlistFileName(".plist")).toBe(false)
  })

  it("解析 systemctl --output=json 服务列表并去重、过滤模板单元", () => {
    const unitFiles = JSON.stringify([
      { unit_file: "caddy.service", state: "enabled" },
      { unit_file: "getty@.service", state: "enabled" },
      { unit_file: "local-fs.target", state: "static" },
    ])
    const units = JSON.stringify([
      { unit: "caddy.service", active: "active", sub: "running" },
      { unit: "getty@tty1.service", active: "active", sub: "running" },
      { unit: "sysinit.target", active: "active", sub: "active" },
    ])
    expect(parseSystemdUnitNames(unitFiles, units)).toEqual([
      "caddy.service",
      "getty@tty1.service",
    ])
  })
})
