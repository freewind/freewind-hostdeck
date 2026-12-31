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

const asJsonRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const asJsonString = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

const AIRPORT_STATUS_MAP: Record<string, string> = {
  spairport_status_off: "Off",
  spairport_status_connected: "Connected",
  spairport_status_disassociated: "Not Associated",
  spairport_status_inactive: "Network Service Inactive",
}

const AIRPORT_CARD_TYPE_MAP: Record<string, string> = {
  spairport_wireless_card_type_third_party: "Third-Party Wireless Card",
  spairport_wireless_card_type_airport_extreme: "AirPort Extreme",
  spairport_wireless_card_type_airport: "AirPort",
  spairport_wireless_card_type_wifi: "Wi-Fi",
}

const BT_STATE_MAP: Record<string, string> = {
  attrib_off: "Off",
  attrib_on: "On",
  attrib_unauthorized: "Unauthorized",
  attrib_unsupported: "Unsupported",
  attrib_unknown: "Unknown",
}

const AUDIO_TRANSPORT_MAP: Record<string, string> = {
  coreaudio_device_type_builtin: "Built-in",
  coreaudio_device_type_hdmi: "HDMI",
  coreaudio_device_type_displayport: "DisplayPort",
  coreaudio_device_type_usb: "USB",
  coreaudio_device_type_bluetooth: "Bluetooth",
  coreaudio_device_type_virtual: "Virtual",
  coreaudio_device_type_airplay: "AirPlay",
  coreaudio_device_type_pci: "PCI",
  coreaudio_device_type_thunderbolt: "Thunderbolt",
  coreaudio_device_type_firewire: "FireWire",
  coreaudio_device_type_avb: "AVB",
  coreaudio_device_type_network: "Network",
  coreaudio_device_type_wireless: "Wireless",
  coreaudio_device_type_other: "Other",
  coreaudio_device_type_unknown: "Unknown",
}

export const parseHackintoshProfilerJson = (raw: string | null) => {
  let root: Record<string, unknown> = {}
  if (raw?.trim()) {
    try {
      root = asJsonRecord(JSON.parse(raw))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`解析 system_profiler JSON 失败：${detail}`, {
        tag: "hackintosh",
      })
    }
  }

  const airportSection = Array.isArray(root.SPAirPortDataType)
    ? asJsonRecord(root.SPAirPortDataType[0])
    : {}
  const interfaces = Array.isArray(airportSection.spairport_airport_interfaces)
    ? airportSection.spairport_airport_interfaces.map(asJsonRecord)
    : []
  const primaryWifi = interfaces[0] ?? {}
  const currentNet = asJsonRecord(
    primaryWifi.spairport_current_network_information
  )
  const rawStatus = asJsonString(primaryWifi.spairport_status_information)
  const rawCardType = asJsonString(primaryWifi.spairport_wireless_card_type)
  const rawRate = currentNet.spairport_network_rate
  const transmitRate =
    typeof rawRate === "number" && Number.isFinite(rawRate)
      ? `${rawRate} Mbps`
      : asJsonString(rawRate)
  const wifi = {
    interfaceName: asJsonString(primaryWifi._name),
    cardType: rawCardType
      ? (AIRPORT_CARD_TYPE_MAP[rawCardType] ?? rawCardType)
      : null,
    firmware: asJsonString(primaryWifi.spairport_wireless_firmware_version),
    status: rawStatus ? (AIRPORT_STATUS_MAP[rawStatus] ?? rawStatus) : null,
    phyMode: asJsonString(currentNet.spairport_network_phymode),
    channel: asJsonString(currentNet.spairport_network_channel),
    transmitRate,
    signalNoise: asJsonString(currentNet.spairport_signal_noise),
  }

  const btSection = Array.isArray(root.SPBluetoothDataType)
    ? asJsonRecord(root.SPBluetoothDataType[0])
    : {}
  const btController = asJsonRecord(btSection.controller_properties)
  const rawBtState = asJsonString(btController.controller_state)
  const bluetooth = {
    state: rawBtState ? (BT_STATE_MAP[rawBtState] ?? rawBtState) : null,
    chipset: asJsonString(btController.controller_chipset),
    firmware: asJsonString(btController.controller_firmwareVersion),
    transport: asJsonString(btController.controller_transport),
    address: asJsonString(btController.controller_address),
  }

  const audioSection = Array.isArray(root.SPAudioDataType)
    ? asJsonRecord(root.SPAudioDataType[0])
    : {}
  const audioItems = Array.isArray(audioSection._items)
    ? audioSection._items.map(asJsonRecord)
    : []
  const devices = audioItems
    .map((item) => {
      const name = asJsonString(item._name)
      if (!name) return null
      const rawTransport = asJsonString(item.coreaudio_device_transport)
      return {
        name,
        transport: rawTransport
          ? (AUDIO_TRANSPORT_MAP[rawTransport] ?? rawTransport)
          : null,
        isDefaultOutput:
          item.coreaudio_default_audio_output_device === "spaudio_yes",
        isDefaultInput:
          item.coreaudio_default_audio_input_device === "spaudio_yes",
      }
    })
    .filter(
      (
        item
      ): item is {
        name: string
        transport: string | null
        isDefaultOutput: boolean
        isDefaultInput: boolean
      } => item !== null
    )

  const audio = {
    defaultOutput: devices.find((d) => d.isDefaultOutput)?.name ?? null,
    defaultInput: devices.find((d) => d.isDefaultInput)?.name ?? null,
    hasBuiltInOutput: devices.some((d) => d.transport === "Built-in"),
    hasHdmiOutput: devices.some((d) => d.transport === "HDMI"),
    devices,
  }

  return { wifi, bluetooth, audio }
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
      profilerRaw,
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
      tryExecText(
        "system_profiler",
        [
          "-json",
          "SPAirPortDataType",
          "SPBluetoothDataType",
          "SPAudioDataType",
        ],
        {
          timeoutMs: 15_000,
        }
      ),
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
    const { wifi, bluetooth, audio } = parseHackintoshProfilerJson(profilerRaw)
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
