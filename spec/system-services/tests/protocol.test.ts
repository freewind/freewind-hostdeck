import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  clampLogLines,
  commandSummary,
  computeDuplicateLabelCounts,
  computeServiceState,
  filterAndSortServices,
  fullCommandLine,
  isPersonalService,
  isValidPlistFileName,
  isValidServiceLabel,
  isValidTaskRequestId,
  parseListeningPortsByPid,
  parsePsEtimeSeconds,
  plistFileName,
  policyBadges,
  type SystemService,
  serviceLabelKey,
  shortServiceName,
  toPlistFields,
} from "../src/protocol"
import {
  DUPLICATE_LABEL_UNLOAD_POLICY,
  launchctlTargetDomain,
  SYSTEM_SERVICES_DB_DDL,
  serviceTaskTarget,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/services-sample.json"
)
const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  services: SystemService[]
  plistJson: Record<string, unknown>
  lsofSample: string
}

describe("System Services protocol & storage contracts", () => {
  it("严格校验 plist 文件名、label 与 requestId，拒绝路径穿越", () => {
    expect(isValidPlistFileName("com.freewind.pi-harness.dev.plist")).toBe(true)
    expect(isValidPlistFileName("com.example.worker copy.plist")).toBe(true)
    expect(isValidPlistFileName("../evil.plist")).toBe(false)
    expect(isValidPlistFileName("/etc/passwd.plist")).toBe(false)
    expect(isValidPlistFileName(".hidden.plist")).toBe(false)
    expect(isValidPlistFileName("not-a-plist.txt")).toBe(false)
    expect(isValidPlistFileName(".plist")).toBe(false)

    expect(isValidServiceLabel("com.freewind.computer-manager")).toBe(true)
    expect(isValidServiceLabel("bad/label")).toBe(false)
    expect(isValidTaskRequestId("req_svc_1234567890")).toBe(true)
    expect(isValidTaskRequestId("short")).toBe(false)
  })

  it("存储边界、launchctl 目标域与任务锁键保持一致", () => {
    expect(SYSTEM_SERVICES_DB_DDL).toEqual([])
    expect(DUPLICATE_LABEL_UNLOAD_POLICY.skipBootoutWhenSiblingExists).toBe(
      true
    )
    expect(launchctlTargetDomain("user", 501)).toBe("gui/501")
    expect(launchctlTargetDomain("global", 501)).toBe("gui/501")
    expect(launchctlTargetDomain("system", 501)).toBe("system")
    expect(serviceTaskTarget("user", "com.example.worker")).toBe(
      "service:user/com.example.worker"
    )
    expect(clampLogLines(undefined)).toBe(200)
    expect(clampLogLines(1)).toBe(10)
    expect(clampLogLines(9999)).toBe(1000)
  })

  it("重复 Label 计数、短名提取、个人服务判定与智能排序正确", () => {
    const counts = computeDuplicateLabelCounts(sample.services)
    expect(counts[serviceLabelKey("user", "com.example.worker")]).toBe(2)
    expect(
      counts[serviceLabelKey("user", "com.freewind.computer-manager")]
    ).toBe(1)

    expect(shortServiceName("com.freewind.caddy")).toBe("caddy")
    expect(shortServiceName("com.carriez.RustDesk_service")).toBe(
      "RustDesk_service"
    )
    expect(shortServiceName("homebrew.mxcl.redis")).toBe("homebrew.mxcl.redis")

    const cm = sample.services[0]
    const sys = sample.services[4]
    expect(cm).toBeDefined()
    expect(sys).toBeDefined()
    if (cm && sys) {
      expect(isPersonalService(cm)).toBe(true)
      expect(isPersonalService(sys)).toBe(false)
      expect(commandSummary(cm)).toBe("node dist-ssr/server/main.js")
      expect(fullCommandLine(cm)).toBe(
        "/opt/homebrew/bin/node dist-ssr/server/main.js"
      )
      expect(policyBadges(cm)).toEqual(["开机自启", "崩溃保活"])
    }

    const sorted = filterAndSortServices(sample.services, {
      keyword: "",
      stateFilter: "all",
      scopeFilter: "all",
      sortBy: "smart",
    })
    expect(sorted[0]?.label).toBe("com.pengli.broken")
    expect(sorted[1]?.label).toBe("com.freewind.computer-manager")
    expect(sorted[sorted.length - 1]?.label).toBe("com.apple.system.daemon")
    expect(plistFileName(sorted[2]?.filePath ?? "")).toBe(
      "com.example.worker.plist"
    )
    expect(plistFileName(sorted[3]?.filePath ?? "")).toBe(
      "com.example.worker copy.plist"
    )
  })

  it("解析 ps etime、lsof 监听端口、plist 字段与运行态推导", () => {
    expect(parsePsEtimeSeconds("03:45")).toBe(225)
    expect(parsePsEtimeSeconds("02:10:05")).toBe(7805)
    expect(parsePsEtimeSeconds("3-04:05:06")).toBe(
      ((3 * 24 + 4) * 60 + 5) * 60 + 6
    )
    expect(parsePsEtimeSeconds("bad")).toBeNull()

    expect(parseListeningPortsByPid(sample.lsofSample)).toEqual({
      "20996": [8080, 51510],
      "3034": [21116],
    })

    const fields = toPlistFields(sample.plistJson)
    expect(fields.label).toBe("com.freewind.demo")
    expect(fields.program).toBe("/opt/homebrew/bin/demo")
    expect(fields.args).toEqual(["--port", "8080"])
    expect(fields.keepAlive).toBe(true)
    expect(fields.environment).toEqual({ PORT: "8080" })

    expect(
      computeServiceState({
        loaded: true,
        running: true,
        disabled: true,
        lastExitCode: 0,
      })
    ).toBe("disabled")
    expect(
      computeServiceState({
        loaded: true,
        running: false,
        disabled: false,
        lastExitCode: 78,
      })
    ).toBe("failed")
  })
})
