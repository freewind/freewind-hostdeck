import type {
  AndroidAdbDevice,
  AndroidAdbState,
  AndroidAvdItem,
  AndroidRedroidContainer,
  AndroidRedroidVmStatus,
  AndroidScrcpySession,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"

export type UnifiedAndroidDeviceKind = "physical" | "tcp" | "avd" | "redroid"

export type UnifiedAndroidDevice = {
  key: string
  kind: UnifiedAndroidDeviceKind
  kindLabel: string
  title: string
  subtitle: string
  adbSerial: string | null
  adbState: AndroidAdbState | null
  online: boolean
  running: boolean
  statusLabel: string
  statusVariant: "default" | "secondary" | "destructive" | "outline"
  specs: string[]
  scrcpySession: AndroidScrcpySession | null
  adbDevice: AndroidAdbDevice | null
  avd: AndroidAvdItem | null
  redroid: AndroidRedroidContainer | null
  /** 若为 Lima VM 停止时的可启动占位项，标记需先启动 redroid-1。 */
  isRedroidPlaceholder: boolean
}

const adbStateLabel = (device: AndroidAdbDevice): string => {
  switch (device.state) {
    case "device":
      return "在线"
    case "unauthorized":
      return "未授权"
    case "offline":
      return "离线"
    case "recovery":
      return "Recovery"
    case "bootloader":
      return "Bootloader"
    case "sideload":
      return "Sideload"
    default:
      return device.rawState
  }
}

const adbStateVariant = (
  state: AndroidAdbState
): UnifiedAndroidDevice["statusVariant"] => {
  switch (state) {
    case "device":
      return "default"
    case "unauthorized":
      return "destructive"
    case "offline":
      return "secondary"
    default:
      return "outline"
  }
}

const sortRank = (item: UnifiedAndroidDevice): number => {
  if (item.scrcpySession) return 0
  if (item.online) return 1
  if (item.adbState === "unauthorized") return 2
  if (item.running) return 3
  if (item.adbState === "offline") return 4
  return 5
}

export type BuildUnifiedDevicesInput = {
  adbDevices: readonly AndroidAdbDevice[]
  scrcpySessions: readonly AndroidScrcpySession[]
  avds: readonly AndroidAvdItem[]
  redroidVm: AndroidRedroidVmStatus | null
  redroidContainers: readonly AndroidRedroidContainer[]
}

/**
 * 将 ADB 真机/TCP、AVD 模拟器与 Redroid 容器合并为统一的设备清单：
 * - AVD / Redroid 自动关联同序列号的 ADB 状态与 scrcpy 会话，避免重复展示。
 * - 按「投屏中 > 在线 > 未授权/运行中 > 离线 > 已停止可启动」排序。
 */
export const buildUnifiedAndroidDevices = ({
  adbDevices,
  scrcpySessions,
  avds,
  redroidVm,
  redroidContainers,
}: BuildUnifiedDevicesInput): UnifiedAndroidDevice[] => {
  const adbBySerial = new Map(adbDevices.map((item) => [item.serial, item]))
  const scrcpyBySerial = new Map<string, AndroidScrcpySession>()
  for (const session of scrcpySessions) {
    if (session.serial && !scrcpyBySerial.has(session.serial)) {
      scrcpyBySerial.set(session.serial, session)
    }
  }

  const consumedSerials = new Set<string>()
  const result: UnifiedAndroidDevice[] = []

  // 1. AVD 模拟器（运行中与已停止全部列出）
  for (const avd of avds) {
    const adbDevice = avd.serial ? (adbBySerial.get(avd.serial) ?? null) : null
    if (avd.serial && adbDevice) consumedSerials.add(avd.serial)
    const scrcpySession = avd.serial
      ? (scrcpyBySerial.get(avd.serial) ?? null)
      : null
    const online =
      avd.running && (avd.bootCompleted || adbDevice?.state === "device")
    const specs: string[] = []
    if (avd.apiLevel) {
      specs.push(`API ${avd.apiLevel}${avd.abi ? ` · ${avd.abi}` : ""}`)
    }
    if (avd.cores && avd.ramMb) specs.push(`${avd.cores}C / ${avd.ramMb} MB`)
    if (avd.width && avd.height) specs.push(`${avd.width}×${avd.height}`)
    if (avd.running && avd.rssBytes !== null) {
      specs.push(`RSS ${formatBytes(avd.rssBytes)}`)
    }

    result.push({
      key: `avd:${avd.name}`,
      kind: "avd",
      kindLabel: "AVD 模拟器",
      title: avd.displayName,
      subtitle: avd.serial ?? avd.name,
      adbSerial: avd.serial,
      adbState: adbDevice?.state ?? null,
      online,
      running: avd.running,
      statusLabel: avd.running
        ? avd.bootCompleted
          ? "已就绪"
          : "启动中"
        : "已停止",
      statusVariant: avd.running
        ? avd.bootCompleted
          ? "default"
          : "outline"
        : "secondary",
      specs,
      scrcpySession,
      adbDevice,
      avd,
      redroid: null,
      isRedroidPlaceholder: false,
    })
  }

  // 2. Redroid 容器（VM 运行时展示真实容器；VM 停止但已创建时展示 redroid-1 可启动入口）
  for (const container of redroidContainers) {
    const adbDevice = adbBySerial.get(container.adbAddress) ?? null
    if (adbDevice) consumedSerials.add(container.adbAddress)
    const scrcpySession = scrcpyBySerial.get(container.adbAddress) ?? null
    const online =
      container.running &&
      (container.adbConnected || adbDevice?.state === "device")
    const specs: string[] = [`端口 :${container.port}`]
    if (container.cpuPercent) specs.push(`CPU ${container.cpuPercent}`)
    if (container.memoryUsageText) specs.push(container.memoryUsageText)

    result.push({
      key: `redroid:${container.id}`,
      kind: "redroid",
      kindLabel: "Redroid 容器",
      title: container.name,
      subtitle: container.adbAddress,
      adbSerial: container.adbAddress,
      adbState: adbDevice?.state ?? (container.adbConnected ? "device" : null),
      online,
      running: container.running,
      statusLabel: container.running
        ? container.bootCompleted
          ? "已就绪"
          : container.adbConnected
            ? "启动中"
            : "ADB 未连"
        : "已停止",
      statusVariant: container.running
        ? container.bootCompleted
          ? "default"
          : "outline"
        : "secondary",
      specs,
      scrcpySession,
      adbDevice,
      avd: null,
      redroid: container,
      isRedroidPlaceholder: false,
    })
  }

  if (redroidVm?.exists && redroidContainers.length === 0) {
    const specs = [
      redroidVm.imageInstalled ? redroidVm.imageName : "未拉取镜像",
    ]
    if (redroidVm.cpus) specs.push(`${redroidVm.cpus} 核 VM`)
    if (redroidVm.memoryTotalBytes) {
      specs.push(formatBytes(redroidVm.memoryTotalBytes))
    }
    result.push({
      key: "redroid:1:placeholder",
      kind: "redroid",
      kindLabel: "Redroid 容器",
      title: "redroid-1",
      subtitle: "127.0.0.1:5555",
      adbSerial: "127.0.0.1:5555",
      adbState: null,
      online: false,
      running: false,
      statusLabel: redroidVm.running ? "未创建" : "VM 已停止",
      statusVariant: "secondary",
      specs,
      scrcpySession: null,
      adbDevice: null,
      avd: null,
      redroid: null,
      isRedroidPlaceholder: true,
    })
  }

  // 3. 其余 ADB 设备（USB 真机、无线 TCP 设备、未归属的模拟器）
  for (const device of adbDevices) {
    if (consumedSerials.has(device.serial)) continue
    const scrcpySession = scrcpyBySerial.get(device.serial) ?? null
    const kind: UnifiedAndroidDeviceKind =
      device.transport === "tcp"
        ? "tcp"
        : device.transport === "emulator"
          ? "avd"
          : "physical"
    const kindLabel =
      kind === "tcp" ? "TCP / 无线" : kind === "avd" ? "模拟器" : "USB 真机"
    const specs: string[] = []
    if (device.model) specs.push(`型号 ${device.model}`)
    if (device.device) specs.push(`代号 ${device.device}`)
    if (device.usb) specs.push(`USB ${device.usb}`)
    if (device.transportId) specs.push(`TID ${device.transportId}`)

    result.push({
      key: `adb:${device.serial}`,
      kind,
      kindLabel,
      title: device.model ? device.model.replaceAll("_", " ") : device.serial,
      subtitle: device.serial,
      adbSerial: device.serial,
      adbState: device.state,
      online: device.state === "device",
      running: true,
      statusLabel: adbStateLabel(device),
      statusVariant: adbStateVariant(device.state),
      specs,
      scrcpySession,
      adbDevice: device,
      avd: null,
      redroid: null,
      isRedroidPlaceholder: false,
    })
  }

  return result.sort((a, b) => {
    const diff = sortRank(a) - sortRank(b)
    if (diff !== 0) return diff
    return a.title.localeCompare(b.title)
  })
}
