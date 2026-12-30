import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import { tryExecText } from "@server/common/system-exec"
import type {
  HackintoshCheckItem,
  HackintoshCheckStatus,
  HackintoshCrashReport,
  HackintoshKextItem,
  HackintoshOverview,
} from "@shared/api-contract"

const APPLE_COMPAT_KEXTS = new Set([
  "com.apple.iokit.IOSkywalkFamily",
  "com.apple.iokit.IO80211FamilyLegacy",
])

const parseNvramValue = (raw: string | null): string | null => {
  if (!raw) return null
  const parts = raw.trim().split(/\t+/)
  return (parts.length > 1 ? parts.slice(1).join(" ") : raw).trim() || null
}

const parseDynamicKexts = (
  raw: string | null
): { loadedMap: Map<string, string>; items: HackintoshKextItem[] } => {
  const loadedMap = new Map<string, string>()
  const items: HackintoshKextItem[] = []
  if (!raw) return { loadedMap, items }

  for (const line of raw.split(/\r?\n/)) {
    const match =
      /^\s*(\d+)\s+(\d+)\s+0x[0-9a-fA-F]+\s+0x([0-9a-fA-F]+)\s+0x[0-9a-fA-F]+\s+([A-Za-z0-9._-]+)\s+\(([^)]+)\)/.exec(
        line
      )
    if (!match) continue
    const index = Number.parseInt(match[1] ?? "0", 10)
    const refs = Number.parseInt(match[2] ?? "0", 10)
    const sizeBytes = Number.parseInt(match[3] ?? "0", 16)
    const id = match[4] ?? ""
    const version = match[5] ?? ""
    if (!id) continue
    loadedMap.set(id, version)

    const isThirdParty = !id.startsWith("com.apple.")
    const isAppleCompat = APPLE_COMPAT_KEXTS.has(id)
    if (!isThirdParty && !isAppleCompat) continue

    const segments = id.split(".").filter(Boolean)
    while (segments.length > 1) {
      const tail = segments[segments.length - 1] ?? ""
      if (tail.toLowerCase() === "kext" || /^\d+$/.test(tail)) {
        segments.pop()
        continue
      }
      break
    }
    const label = segments[segments.length - 1] || id
    items.push({
      id,
      label,
      version,
      index,
      refs,
      sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
      isAppleCompat,
    })
  }

  items.sort((a, b) => {
    if (a.isAppleCompat !== b.isAppleCompat) {
      return a.isAppleCompat ? 1 : -1
    }
    return a.id.localeCompare(b.id)
  })
  return { loadedMap, items }
}

const parseBootSource = (
  bootPath: string | null
): {
  source: "internal-nvme" | "external-usb" | "unknown"
  uuid: string | null
} => {
  if (!bootPath) return { source: "unknown", uuid: null }
  const uuidMatch = /HD\(\d+,GPT,([0-9A-Fa-f-]+),/.exec(bootPath)
  const uuid = uuidMatch?.[1]?.toUpperCase() ?? null
  if (bootPath.includes("USB(")) return { source: "external-usb", uuid }
  if (bootPath.includes("NVMe(") || bootPath.includes("SATA(")) {
    return { source: "internal-nvme", uuid }
  }
  return { source: "unknown", uuid }
}

const parseUptimeSeconds = (boottimeRaw: string | null): number | null => {
  if (!boottimeRaw) return null
  const match = /sec\s*=\s*(\d+)/.exec(boottimeRaw)
  if (!match?.[1]) return null
  const sec = Number.parseInt(match[1], 10)
  return Number.isFinite(sec)
    ? Math.max(0, Math.floor(Date.now() / 1000) - sec)
    : null
}

const parseWifi = (raw: string | null) => {
  const text = raw ?? ""
  const grab = (re: RegExp): string | null => re.exec(text)?.[1]?.trim() ?? null
  return {
    interfaceName: grab(/^\s*(en\d+):/m),
    cardType: grab(/Card Type:\s*(.+)/),
    firmware: grab(/Firmware Version:\s*(.+)/),
    status: grab(/Status:\s*(.+)/),
    phyMode: grab(/PHY Mode:\s*(.+)/),
    channel: grab(/Channel:\s*(.+)/),
    transmitRate: grab(/Transmit Rate:\s*(.+)/),
    signalNoise: grab(/Signal \/ Noise:\s*(.+)/),
  }
}

const parseBluetooth = (raw: string | null) => {
  const text = raw ?? ""
  const grab = (re: RegExp): string | null => re.exec(text)?.[1]?.trim() ?? null
  return {
    state: grab(/State:\s*(.+)/),
    chipset: grab(/Chipset:\s*(.+)/),
    firmware: grab(/Firmware Version:\s*(.+)/),
    transport: grab(/Transport:\s*(.+)/),
    address: grab(/Address:\s*(.+)/),
  }
}

const parseAudio = (raw: string | null) => {
  const lines = (raw ?? "").split(/\r?\n/)
  const devices: {
    name: string
    transport: string | null
    isDefaultOutput: boolean
    isDefaultInput: boolean
  }[] = []
  let current: (typeof devices)[number] | null = null
  for (const line of lines) {
    const devMatch = /^ {8}([^ ].*):$/.exec(line)
    if (devMatch?.[1]) {
      if (current) devices.push(current)
      current = {
        name: devMatch[1].trim(),
        transport: null,
        isDefaultOutput: false,
        isDefaultInput: false,
      }
      continue
    }
    if (!current) continue
    if (/Default Output Device:\s*Yes/.test(line)) {
      current.isDefaultOutput = true
    } else if (/Default Input Device:\s*Yes/.test(line)) {
      current.isDefaultInput = true
    } else {
      const tr = /Transport:\s*(.+)/.exec(line)
      if (tr?.[1]) current.transport = tr[1].trim()
    }
  }
  if (current) devices.push(current)
  return {
    defaultOutput: devices.find((d) => d.isDefaultOutput)?.name ?? null,
    defaultInput: devices.find((d) => d.isDefaultInput)?.name ?? null,
    hasBuiltInOutput: devices.some((d) => d.transport === "Built-in"),
    hasHdmiOutput: devices.some((d) => d.transport === "HDMI"),
    devices,
  }
}

const readRecentReports = (): HackintoshCrashReport[] => {
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000
  const dirs = [
    "/Library/Logs/DiagnosticReports",
    path.join(os.homedir(), "Library/Logs/DiagnosticReports"),
  ]
  const reports: HackintoshCrashReport[] = []
  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    let entries: string[] = []
    try {
      entries = readdirSync(dir)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === "ENOENT" || code === "EACCES" || code === "EPERM") {
        if (code !== "ENOENT") {
          logduck.warn(`无权限读取诊断报告目录（${dir}）：${code}`, {
            tag: "hackintosh",
          })
        }
        continue
      }
      throw error
    }
    for (const name of entries) {
      if (name.startsWith(".")) continue
      const full = path.join(dir, name)
      try {
        const st = statSync(full)
        if (!st.isFile() || st.mtimeMs < cutoffMs) continue
        const lower = name.toLowerCase()
        const kind: HackintoshCrashReport["kind"] = lower.endsWith(".panic")
          ? "panic"
          : lower.includes("shutdown_stall")
            ? "shutdown_stall"
            : lower.includes("bluetoothd")
              ? "bluetoothd"
              : lower.includes("configd")
                ? "configd"
                : "other"
        if (kind === "other") continue
        reports.push({
          name,
          kind,
          modifiedAt: st.mtime.toISOString(),
        })
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") continue
        const detail = error instanceof Error ? error.message : String(error)
        logduck.warn(`读取诊断报告 stat 失败（${full}）：${detail}`, {
          tag: "hackintosh",
        })
      }
    }
  }
  return reports.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

const readHostsBlockedAppleDomains = (): string[] => {
  try {
    const raw = readFileSync("/etc/hosts", "utf8")
    const domains: string[] = []
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const parts = trimmed.split(/\s+/)
      const ip = parts[0]
      if (ip !== "127.0.0.1" && ip !== "0.0.0.0" && ip !== "::1") continue
      for (const host of parts.slice(1)) {
        if (host.startsWith("#")) break
        if (/(apple\.com|cdn-apple\.com)$/i.test(host)) {
          domains.push(host)
        }
      }
    }
    return [...new Set(domains)]
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return []
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 /etc/hosts 失败：${detail}`, { tag: "hackintosh" })
    throw error
  }
}

export const collectHackintoshOverview =
  async (): Promise<HackintoshOverview> => {
    if (process.platform !== "darwin") {
      return {
        sampledAt: Date.now(),
        isMacOS: false,
        isOpenCore: false,
        overall: "info",
        summary: { pass: 0, warn: 0, fail: 0, info: 1 },
        boot: {
          osVersion: null,
          buildVersion: null,
          kernelVersion: null,
          uptimeSeconds: null,
          openCoreVersion: null,
          bootPath: null,
          bootSource: "unknown",
          bootEspUuid: null,
          bootArgs: null,
          sipEnabled: null,
          sipRaw: null,
          csrActiveConfig: null,
        },
        virtualization: {
          hvSupport: false,
          amdVirtLoaded: false,
          amdVirtVersion: null,
          svmToolInstalled: false,
          svmSummary: null,
          svmFeatures: [],
        },
        wifi: {
          interfaceName: null,
          cardType: null,
          firmware: null,
          status: null,
          phyMode: null,
          channel: null,
          transmitRate: null,
          signalNoise: null,
        },
        bluetooth: {
          state: null,
          chipset: null,
          firmware: null,
          transport: null,
          address: null,
          builtIn: null,
          externalDongleFailed: null,
          internalControllerInfo: null,
        },
        audio: {
          defaultOutput: null,
          defaultInput: null,
          hasBuiltInOutput: false,
          hasHdmiOutput: false,
          devices: [],
        },
        security: {
          safariVersion: null,
          safariBuild: null,
          hostsUpdateBlockCount: 0,
          hostsBlockedDomains: [],
        },
        checks: [
          {
            id: "platform",
            category: "系统",
            label: "运行平台",
            status: "info",
            value: process.platform,
            detail: "黑苹果体检仅适用于 macOS 主机",
          },
        ],
        kexts: [],
        recentReports: [],
      }
    }

    const [
      osVersion,
      buildVersion,
      kernelVersion,
      boottimeRaw,
      hvRaw,
      ocVerRaw,
      bootPathRaw,
      bootArgsRaw,
      csrRaw,
      btFailedRaw,
      btInfoRaw,
      sipRaw,
      kmutilRaw,
      wifiRaw,
      btRaw,
      audioRaw,
      safariVer,
      safariBuild,
      amdvirtInfoRaw,
    ] = await Promise.all([
      tryExecText("sw_vers", ["-productVersion"]),
      tryExecText("sw_vers", ["-buildVersion"]),
      tryExecText("uname", ["-r"]),
      tryExecText("sysctl", ["-n", "kern.boottime"]),
      tryExecText("sysctl", ["-n", "kern.hv_support"]),
      tryExecText("nvram", [
        "4D1FDA02-38C7-4A6A-9CC6-4BCCA8B30102:opencore-version",
      ]),
      tryExecText("nvram", ["4D1FDA02-38C7-4A6A-9CC6-4BCCA8B30102:boot-path"]),
      tryExecText("nvram", ["7C436110-AB2A-4BBB-A880-FE41995C9F82:boot-args"]),
      tryExecText("nvram", [
        "7C436110-AB2A-4BBB-A880-FE41995C9F82:csr-active-config",
      ]),
      tryExecText("nvram", [
        "7C436110-AB2A-4BBB-A880-FE41995C9F82:bluetoothExternalDongleFailed",
      ]),
      tryExecText("nvram", [
        "7C436110-AB2A-4BBB-A880-FE41995C9F82:bluetoothInternalControllerInfo",
      ]),
      tryExecText("csrutil", ["status"]),
      tryExecText("kmutil", ["showloaded", "--list-only"]),
      tryExecText("system_profiler", ["SPAirPortDataType"], {
        timeoutMs: 12_000,
      }),
      tryExecText("system_profiler", ["SPBluetoothDataType"], {
        timeoutMs: 12_000,
      }),
      tryExecText("system_profiler", ["SPAudioDataType"], {
        timeoutMs: 10_000,
      }),
      tryExecText("defaults", [
        "read",
        "/Applications/Safari.app/Contents/Info.plist",
        "CFBundleShortVersionString",
      ]),
      tryExecText("defaults", [
        "read",
        "/Applications/Safari.app/Contents/Info.plist",
        "CFBundleVersion",
      ]),
      existsSync("/Users/Shared/amdvirt-tools/amdvirt-info")
        ? tryExecText("/Users/Shared/amdvirt-tools/amdvirt-info", [], {
            timeoutMs: 5_000,
          })
        : Promise.resolve(null),
    ])

    const openCoreVersion = parseNvramValue(ocVerRaw)
    const bootPath = parseNvramValue(bootPathRaw)
    const bootArgs = parseNvramValue(bootArgsRaw)
    const csrActiveConfig = parseNvramValue(csrRaw)
    const btFailed = parseNvramValue(btFailedRaw)
    const btInfo = parseNvramValue(btInfoRaw)
    const { source: bootSource, uuid: bootEspUuid } = parseBootSource(bootPath)
    const sipEnabled = sipRaw ? /enabled/i.test(sipRaw) : null
    const { loadedMap, items: kexts } = parseDynamicKexts(kmutilRaw)
    const hvSupport = hvRaw?.trim() === "1"
    const amdVirtVersion = loadedMap.get("com.liamhnam.AMDVirt") ?? null
    const wifi = parseWifi(wifiRaw)
    const bluetooth = parseBluetooth(btRaw)
    const audio = parseAudio(audioRaw)
    const hostsBlockedDomains = readHostsBlockedAppleDomains()
    const recentReports = readRecentReports()

    const svmFeatures: string[] = []
    let svmSummary: string | null = null
    if (amdvirtInfoRaw) {
      const cpuMatch = /logical CPUs\s*:\s*(.+)/.exec(amdvirtInfoRaw)
      svmSummary = cpuMatch?.[1]?.trim() ?? null
      for (const line of amdvirtInfoRaw.split(/\r?\n/)) {
        const feat = /^\s*\[x\]\s+(\S+)/.exec(line)
        if (feat?.[1]) svmFeatures.push(feat[1])
      }
    }

    const thirdPartyCount = kexts.filter((k) => !k.isAppleCompat).length
    const compatCount = kexts.filter((k) => k.isAppleCompat).length

    const checks: HackintoshCheckItem[] = []
    checks.push({
      id: "opencore",
      category: "引导",
      label: "OpenCore 引导",
      status: openCoreVersion ? "pass" : "info",
      value: openCoreVersion ?? "未检测到",
      detail: openCoreVersion
        ? `macOS ${osVersion ?? "?"} (${buildVersion ?? "?"}) · Darwin ${kernelVersion ?? "?"}`
        : null,
    })

    checks.push({
      id: "boot-source",
      category: "引导",
      label: "引导盘来源",
      status:
        bootSource === "internal-nvme"
          ? "pass"
          : bootSource === "external-usb"
            ? "warn"
            : "info",
      value:
        bootSource === "internal-nvme"
          ? "内置盘引导"
          : bootSource === "external-usb"
            ? "外置 USB 盘引导"
            : "未知",
      detail: bootEspUuid ? `ESP UUID: ${bootEspUuid}` : bootPath,
    })

    checks.push({
      id: "sip",
      category: "安全",
      label: "SIP 状态",
      status:
        sipEnabled === true ? "pass" : sipEnabled === false ? "warn" : "info",
      value:
        sipEnabled === true
          ? "已开启"
          : sipEnabled === false
            ? "已关闭"
            : "未知",
      detail: csrActiveConfig
        ? `csr-active-config: ${csrActiveConfig}`
        : sipRaw,
    })

    checks.push({
      id: "amdvirt",
      category: "虚拟化",
      label: "硬件虚拟化",
      status:
        hvSupport && amdVirtVersion ? "pass" : hvSupport ? "info" : "warn",
      value: hvSupport
        ? `kern.hv_support = 1${amdVirtVersion ? ` (AMDVirt ${amdVirtVersion})` : ""}`
        : "kern.hv_support = 0",
      detail: svmSummary,
    })

    const wifiOff = wifi.status?.toLowerCase() === "off"
    checks.push({
      id: "wifi",
      category: "无线",
      label: "Wi-Fi",
      status: wifi.firmware
        ? wifiOff
          ? "info"
          : wifi.phyMode
            ? "pass"
            : "info"
        : "info",
      value: wifi.firmware
        ? wifiOff
          ? "已关闭"
          : wifi.phyMode
            ? `已连接 · ${wifi.phyMode}`
            : "已开启未连接"
        : "未检测到无线网卡信息",
      detail: wifi.firmware
        ? `${wifi.firmware}${wifi.transmitRate ? ` · ${wifi.transmitRate}` : ""}`
        : null,
    })

    const btOff = bluetooth.state?.toLowerCase() === "off"
    checks.push({
      id: "bluetooth",
      category: "无线",
      label: "蓝牙",
      status: bluetooth.firmware
        ? btOff
          ? "info"
          : bluetooth.state?.toLowerCase() === "on"
            ? "pass"
            : "info"
        : "info",
      value: bluetooth.state ?? "未知",
      detail: bluetooth.firmware
        ? `${bluetooth.firmware}${btFailed ? ` · DongleFailed=${btFailed}` : ""}`
        : null,
    })

    checks.push({
      id: "audio",
      category: "音频",
      label: "音频输出",
      status:
        audio.hasBuiltInOutput && audio.hasHdmiOutput
          ? "pass"
          : audio.hasBuiltInOutput || audio.hasHdmiOutput
            ? "warn"
            : "fail",
      value: `${audio.devices.length} 个设备（板载${audio.hasBuiltInOutput ? "✓" : "×"} · HDMI${audio.hasHdmiOutput ? "✓" : "×"}）`,
      detail: audio.defaultOutput ? `默认输出：${audio.defaultOutput}` : null,
    })

    checks.push({
      id: "kexts",
      category: "驱动",
      label: "已加载扩展 (Kexts)",
      status: thirdPartyCount > 0 ? "pass" : "info",
      value: `${thirdPartyCount} 个第三方 kext`,
      detail:
        compatCount > 0
          ? `另含 ${compatCount} 个兼容栈扩展`
          : "实时枚举自 kmutil",
    })

    const uptimeSeconds = parseUptimeSeconds(boottimeRaw)
    const bootMs =
      uptimeSeconds !== null ? Date.now() - uptimeSeconds * 1000 : null
    const recentPanics = recentReports.filter((r) => r.kind === "panic")
    const recentDaemonCrashes = recentReports.filter(
      (r) => r.kind === "bluetoothd" || r.kind === "configd"
    )
    const currentPanics =
      bootMs !== null
        ? recentPanics.filter((r) => Date.parse(r.modifiedAt) >= bootMs)
        : recentPanics
    const currentDaemonCrashes =
      bootMs !== null
        ? recentDaemonCrashes.filter((r) => Date.parse(r.modifiedAt) >= bootMs)
        : recentDaemonCrashes
    const shutdownStallCount = recentReports.filter(
      (r) => r.kind === "shutdown_stall"
    ).length
    checks.push({
      id: "stability",
      category: "稳定性",
      label: "稳定性与崩溃报告",
      status:
        currentPanics.length > 0
          ? "fail"
          : currentDaemonCrashes.length > 0
            ? "warn"
            : "pass",
      value:
        currentPanics.length > 0
          ? `本次启动后 ${currentPanics.length} 次 Panic`
          : currentDaemonCrashes.length > 0
            ? `本次启动后 ${currentDaemonCrashes.length} 条服务崩溃`
            : "本次启动以来 0 次 Panic",
      detail: `近 24h 历史：${recentPanics.length} 条 Panic · ${recentDaemonCrashes.length} 条服务崩溃 · ${shutdownStallCount} 条关机记录`,
    })

    const summary = {
      pass: checks.filter((c) => c.status === "pass").length,
      warn: checks.filter((c) => c.status === "warn").length,
      fail: checks.filter((c) => c.status === "fail").length,
      info: checks.filter((c) => c.status === "info").length,
    }
    const overall: HackintoshCheckStatus =
      summary.fail > 0 ? "fail" : summary.warn > 0 ? "warn" : "pass"

    return {
      sampledAt: Date.now(),
      isMacOS: true,
      isOpenCore: openCoreVersion !== null,
      overall,
      summary,
      boot: {
        osVersion,
        buildVersion,
        kernelVersion,
        uptimeSeconds,
        openCoreVersion,
        bootPath,
        bootSource,
        bootEspUuid,
        bootArgs,
        sipEnabled,
        sipRaw,
        csrActiveConfig,
      },
      virtualization: {
        hvSupport,
        amdVirtLoaded: amdVirtVersion !== null,
        amdVirtVersion,
        svmToolInstalled: existsSync(
          "/Users/Shared/amdvirt-tools/amdvirt-info"
        ),
        svmSummary,
        svmFeatures,
      },
      wifi,
      bluetooth: {
        ...bluetooth,
        builtIn: null,
        externalDongleFailed: btFailed,
        internalControllerInfo: btInfo,
      },
      audio,
      security: {
        safariVersion: safariVer,
        safariBuild,
        hostsUpdateBlockCount: hostsBlockedDomains.length,
        hostsBlockedDomains,
      },
      checks,
      kexts,
      recentReports,
    }
  }
