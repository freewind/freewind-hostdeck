import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import { tryExecText } from "@server/common/system-exec"
import type {
  AndroidAdbDevice,
  AndroidAdbState,
  AndroidAdbTransport,
} from "@shared/api-contract"

export const homeDir = () => os.homedir()
export const sdkRoot = () =>
  process.env.ANDROID_HOME || path.join(homeDir(), "Library/Android/sdk")
export const avdRoot = () => path.join(homeDir(), ".android/avd")
export const avdLogsDir = () => path.join(homeDir(), ".android/logs")

export const javaHome = () => {
  const candidates = [
    process.env.JAVA_HOME ?? "",
    "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    path.join(homeDir(), "Library/Java/openjdk.jdk/Contents/Home"),
  ]
  return candidates.find((item) => item && existsSync(item)) ?? ""
}

export const findEmulatorBin = () =>
  findCliBin("emulator", {
    candidates: [path.join(sdkRoot(), "emulator/emulator")],
  })

export const findAdbBin = () =>
  findCliBin("adb", {
    candidates: [path.join(sdkRoot(), "platform-tools/adb")],
  })

export const findAvdManagerBin = () =>
  findCliBin("avdmanager", {
    candidates: [
      path.join(sdkRoot(), "cmdline-tools/latest/bin/avdmanager"),
      path.join(sdkRoot(), "cmdline-tools/latest-2/bin/avdmanager"),
    ],
  })

export const findScrcpyBin = () =>
  findCliBin("scrcpy", {
    candidates: [path.join(homeDir(), ".local/bin/scrcpy")],
  })

export const findLimactlBin = () => findCliBin("limactl")

export const requireAdbBin = (): string => {
  const bin = findAdbBin()
  if (!bin) {
    throw new PublicOperationError(500, "未找到 adb 命令")
  }
  return bin
}

export const parseIntOrNull = (val: string | undefined): number | null => {
  if (!val) return null
  const num = Number.parseInt(val, 10)
  return Number.isFinite(num) ? num : null
}

export const tailLines = (
  raw: string,
  lines: number
): { text: string; truncated: boolean } => {
  const all = raw.split(/\r?\n/)
  const truncated = all.length > lines
  return {
    text: all.slice(-lines).join("\n").trim(),
    truncated,
  }
}

export const sanitizeLogTarget = (raw: string): string =>
  raw.replace(/[^A-Za-z0-9._-]+/g, "_")

export const expandLocalPath = (input: string): string => {
  const trimmed = input.trim()
  if (trimmed === "~") return homeDir()
  if (trimmed.startsWith("~/")) {
    return path.join(homeDir(), trimmed.slice(2))
  }
  return path.resolve(trimmed)
}

const KNOWN_ADB_STATES = new Set<AndroidAdbState>([
  "device",
  "offline",
  "unauthorized",
  "recovery",
  "bootloader",
  "sideload",
])

const inferTransport = (
  serial: string,
  usb: string | null
): AndroidAdbTransport => {
  if (serial.startsWith("emulator-")) return "emulator"
  if (serial.includes(":")) return "tcp"
  if (usb) return "usb"
  return "usb"
}

export const parseAdbDevicesOutput = (raw: string): AndroidAdbDevice[] => {
  const devices: AndroidAdbDevice[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (
      !trimmed ||
      trimmed.startsWith("List of devices") ||
      trimmed.startsWith("*")
    ) {
      continue
    }
    const parts = trimmed.split(/\s+/)
    const serial = parts[0]
    const rawState = parts[1]
    if (!serial || !rawState) continue

    let model: string | null = null
    let product: string | null = null
    let device: string | null = null
    let usb: string | null = null
    let transportId: string | null = null

    for (const token of parts.slice(2)) {
      const idx = token.indexOf(":")
      if (idx <= 0) continue
      const key = token.slice(0, idx)
      const value = token.slice(idx + 1)
      if (!value) continue
      switch (key) {
        case "model":
          model = value
          break
        case "product":
          product = value
          break
        case "device":
          device = value
          break
        case "usb":
          usb = value
          break
        case "transport_id":
          transportId = value
          break
      }
    }

    const state: AndroidAdbState = KNOWN_ADB_STATES.has(
      rawState as AndroidAdbState
    )
      ? (rawState as AndroidAdbState)
      : "other"

    devices.push({
      serial,
      state,
      rawState,
      transport: inferTransport(serial, usb),
      model,
      product,
      device,
      usb,
      transportId,
    })
  }
  return devices
}

export const listAdbDeviceDetails = async (): Promise<AndroidAdbDevice[]> => {
  const adb = findAdbBin()
  if (!adb) return []
  const out = await tryExecText(adb, ["devices", "-l"], { timeoutMs: 5_000 })
  if (!out) return []
  return parseAdbDevicesOutput(out)
}

export const listAdbDevices = async (): Promise<Map<string, string>> => {
  const devices = await listAdbDeviceDetails()
  const map = new Map<string, string>()
  for (const item of devices) {
    map.set(item.serial, item.rawState)
  }
  return map
}

export const isAdbBootCompleted = async (serial: string): Promise<boolean> => {
  const adb = findAdbBin()
  if (!adb) return false
  const out = await tryExecText(
    adb,
    ["-s", serial, "shell", "getprop", "sys.boot_completed"],
    { timeoutMs: 4_000 }
  )
  return out?.trim() === "1"
}

export const ensureDeviceOnline = async (
  serial: string
): Promise<AndroidAdbDevice> => {
  const devices = await listAdbDeviceDetails()
  const target = devices.find((item) => item.serial === serial)
  if (!target) {
    throw new PublicOperationError(404, `未检测到设备 ${serial}`)
  }
  if (target.state !== "device") {
    throw new PublicOperationError(
      409,
      `设备 ${serial} 当前状态为「${target.rawState}」，请先完成授权或等待上线`
    )
  }
  return target
}
