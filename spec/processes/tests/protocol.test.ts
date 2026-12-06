import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  averageCoreUsage,
  classifyProcessKind,
  computePeakMemoryBytes,
  defaultDescendingForSortKey,
  filterProcesses,
  formatProcessDuration,
  isProtectedPid,
  KILL_SENT_MESSAGE,
  PROCESSES_LIMITS,
  PROTECTED_PID_MESSAGE,
  type ProcessListResponse,
  parseElapsedSeconds,
  parseProcessState,
  sortProcesses,
  summarizeKillResults,
  toPercent,
  validateKillProcessesBody,
} from "../src/protocol"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/process-list-sample.json"
)

const readSample = (): ProcessListResponse =>
  JSON.parse(readFileSync(fixturePath, "utf8")) as ProcessListResponse

describe("Processes protocol & fixture contracts", () => {
  it("校验 ps 状态映射、归属分类与 etime 时长解析", () => {
    expect(parseProcessState("R+")).toBe("running")
    expect(parseProcessState("I")).toBe("idle")
    expect(parseProcessState("T")).toBe("stopped")
    expect(parseProcessState("Z")).toBe("zombie")
    expect(parseProcessState("Ss")).toBe("sleeping")

    expect(
      classifyProcessKind("/System/Library/Kernels/kernel", "kernel_task", 0)
    ).toBe("kernel")
    expect(
      classifyProcessKind(
        "/Applications/Safari.app/Contents/MacOS/Safari Helper",
        "Safari Helper",
        420
      )
    ).toBe("helper")
    expect(
      classifyProcessKind(
        "/Applications/Safari.app/Contents/MacOS/Safari",
        "Safari",
        1
      )
    ).toBe("app")
    expect(classifyProcessKind("/opt/homebrew/bin/node", "node", 1)).toBe(
      "service"
    )
    expect(classifyProcessKind("/sbin/launchd", "launchd", 1)).toBe("daemon")
    expect(classifyProcessKind("/usr/sbin/cfprefsd", "cfprefsd", 500)).toBe(
      "service"
    )

    expect(parseElapsedSeconds("42:14")).toBe(42 * 60 + 14)
    expect(parseElapsedSeconds("03:42:14")).toBe(3 * 3600 + 42 * 60 + 14)
    expect(parseElapsedSeconds("07-23:42:14")).toBe(
      7 * 86400 + 23 * 3600 + 42 * 60 + 14
    )
    expect(parseElapsedSeconds("bad")).toBe(0)
  })

  it("校验 kill 请求边界与受保护 PID 规则", () => {
    expect(validateKillProcessesBody({ pids: [] }).ok).toBe(false)
    expect(
      validateKillProcessesBody({
        pids: Array.from(
          { length: PROCESSES_LIMITS.killMaxPids + 1 },
          (_, i) => i + 2
        ),
      }).ok
    ).toBe(false)
    expect(validateKillProcessesBody({ pids: [0] }).ok).toBe(false)
    expect(
      validateKillProcessesBody({ pids: [PROCESSES_LIMITS.killMaxPid + 1] }).ok
    ).toBe(false)
    expect(validateKillProcessesBody({ pids: [12.5] }).ok).toBe(false)
    expect(validateKillProcessesBody({ pids: [420, 880] })).toEqual({
      ok: true,
      pids: [420, 880],
      force: false,
    })

    expect(isProtectedPid(0, 999)).toBe(true)
    expect(isProtectedPid(1, 999)).toBe(true)
    expect(isProtectedPid(999, 999)).toBe(true)
    expect(isProtectedPid(420, 999)).toBe(false)
  })

  it("基于样本夹具校验过滤、排序、资源计算与结束结果汇总", () => {
    const sample = readSample()
    expect(
      filterProcesses(sample.processes, "all", "", sample.currentUser)
    ).toHaveLength(5)
    expect(
      filterProcesses(sample.processes, "mine", "", sample.currentUser).map(
        (p) => p.pid
      )
    ).toEqual([420, 421, 880])
    expect(
      filterProcesses(sample.processes, "system", "", sample.currentUser).map(
        (p) => p.pid
      )
    ).toEqual([1, 910])
    expect(
      filterProcesses(sample.processes, "ports", "", sample.currentUser).map(
        (p) => p.pid
      )
    ).toEqual([880, 910])
    expect(
      filterProcesses(sample.processes, "all", "2019", sample.currentUser).map(
        (p) => p.pid
      )
    ).toEqual([910])

    expect(defaultDescendingForSortKey("name")).toBe(false)
    expect(defaultDescendingForSortKey("cpu")).toBe(true)
    expect(
      sortProcesses(sample.processes, "cpu", true).map((p) => p.pid)
    ).toEqual([880, 421, 420, 910, 1])
    expect(
      sortProcesses(sample.processes, "threads", true).map((p) => p.pid)
    ).toEqual([420, 421, 910, 1, 880])

    expect(computePeakMemoryBytes(sample.processes)).toBe(1073741824)
    expect(computePeakMemoryBytes([])).toBe(1)
    expect(averageCoreUsage(sample.overview.cpu.coreUsage)).toBe(25)
    expect(averageCoreUsage([])).toBe(0)
    expect(toPercent(1.2)).toBe(100)
    expect(toPercent(-0.1)).toBe(0)
    expect(formatProcessDuration(26)).toBe("26 秒")
    expect(formatProcessDuration(720)).toBe("12 分钟")
    expect(formatProcessDuration(3 * 3600 + 5 * 60)).toBe("3 小时 5 分")
    expect(formatProcessDuration(sample.overview.system.uptimeSeconds)).toBe(
      "6 天 3 小时"
    )

    const summary = summarizeKillResults(
      [
        { pid: 1, succeeded: false, message: PROTECTED_PID_MESSAGE },
        { pid: 880, succeeded: true, message: KILL_SENT_MESSAGE },
      ],
      { 1: "launchd", 880: "node" },
      true
    )
    expect(summary).toEqual({
      succeededPids: [880],
      failedPids: [1],
      successMessage: "已强制结束 node（880）",
      errorMessage: "launchd（1）：该进程受保护，不能结束",
    })
  })
})
