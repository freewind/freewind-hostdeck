import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import {
  CommandError,
  execText,
  runPrivileged,
  tryExecText,
} from "@server/common/system-exec"
import type {
  DiskActionBody,
  DisksOverview,
  ManagedDiskDevice,
  ManagedDiskVolume,
} from "@shared/api-contract"

type DfVolume = {
  device: string
  totalBytes: number
  usedBytes: number
  availableBytes: number
  capacityPercent: number
  mountPoint: string
}

const isPseudoDevice = (device: string): boolean => !device.startsWith("/dev/")

const parseDf = (output: string): DfVolume[] => {
  const volumes: DfVolume[] = []
  for (const line of output.split("\n").slice(1)) {
    const match = /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(.+)$/.exec(
      line.trim()
    )
    if (!match) continue
    const [, device, total, used, available, percent, mountPoint] = match
    if (!device || isPseudoDevice(device)) continue
    volumes.push({
      device,
      totalBytes: Number(total) * 1024,
      usedBytes: Number(used) * 1024,
      availableBytes: Number(available) * 1024,
      capacityPercent: Number(percent),
      mountPoint: mountPoint.trim(),
    })
  }
  return volumes
}

const plistBool = (xml: string, key: string): boolean | null => {
  const match = new RegExp(`<key>${key}</key>\\s*<(true|false)/>`).exec(xml)
  return match ? match[1] === "true" : null
}

const plistString = (xml: string, key: string): string | null => {
  const match = new RegExp(
    `<key>${key}</key>\\s*<string>([\\s\\S]*?)</string>`
  ).exec(xml)
  if (!match) return null
  return (match[1] ?? "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .trim()
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null

const asNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (
    typeof value === "string" &&
    value.trim() &&
    Number.isFinite(Number(value))
  ) {
    return Number(value)
  }
  return null
}

const diskutilPlistJson = async (): Promise<Record<string, unknown> | null> => {
  const xml = await tryExecText("diskutil", ["list", "-plist"], {
    timeoutMs: 20_000,
  })
  if (!xml) return null
  const dir = await mkdtemp(path.join(os.tmpdir(), "hostdeck-disk-"))
  const file = path.join(dir, "disks.plist")
  try {
    await writeFile(file, xml, "utf8")
    const json = await tryExecText("plutil", [
      "-convert",
      "json",
      "-o",
      "-",
      file,
    ])
    if (!json) return null
    return asRecord(JSON.parse(json) as unknown)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 diskutil plist 失败：${detail}`, { tag: "disks" })
    throw error
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

type MacVolumeInfo = {
  name: string | null
  mountPoint: string | null
  fileSystem: string | null
  internal: boolean | null
  removable: boolean | null
  sizeBytes: number | null
}

const macVolumeInfo = async (identifier: string): Promise<MacVolumeInfo> => {
  const xml = await tryExecText("diskutil", ["info", "-plist", identifier])
  if (!xml) {
    return {
      name: null,
      mountPoint: null,
      fileSystem: null,
      internal: null,
      removable: null,
      sizeBytes: null,
    }
  }
  return {
    name: plistString(xml, "VolumeName") ?? plistString(xml, "MediaName"),
    mountPoint: plistString(xml, "MountPoint"),
    fileSystem:
      plistString(xml, "FileSystemPersonality") ??
      plistString(xml, "FilesystemType"),
    internal: plistBool(xml, "Internal") ?? plistBool(xml, "DeviceInternal"),
    removable: plistBool(xml, "RemovableMedia"),
    sizeBytes:
      asNumber(plistString(xml, "TotalSize")) ??
      asNumber(plistString(xml, "Size")),
  }
}

const collectMacDisks = async (): Promise<DisksOverview> => {
  const [dfOutput, plist] = await Promise.all([
    tryExecText("df", ["-kP"]),
    diskutilPlistJson(),
  ])
  const dfVolumes = parseDf(dfOutput ?? "").filter(
    (item) => !item.mountPoint.startsWith("/System/Volumes/")
  )
  const identifierOf = (device: string): string =>
    device.replace(/^\/dev\//, "")

  const volumes: ManagedDiskVolume[] = await Promise.all(
    dfVolumes.map(async (item) => {
      const info = await macVolumeInfo(identifierOf(item.device))
      const mounted = true
      return {
        id: `${item.device}::${item.mountPoint}`,
        name:
          info.name ??
          (item.mountPoint === "/"
            ? "Macintosh HD"
            : path.basename(item.mountPoint)),
        device: item.device,
        mountPoint: item.mountPoint,
        fileSystem: info.fileSystem,
        totalBytes: item.totalBytes,
        usedBytes: item.usedBytes,
        availableBytes: item.availableBytes,
        capacityPercent: item.capacityPercent,
        removable: info.removable ?? false,
        internal: info.internal,
        canMount: false,
        canUnmount: mounted && item.mountPoint !== "/",
        canEject:
          mounted && (info.removable === true || info.internal === false),
      }
    })
  )

  const mountedDevices = new Set(volumes.map((item) => item.device))
  const devicesMap = new Map<string, ManagedDiskDevice>()

  const registerDevice = (raw: Record<string, unknown>): void => {
    const identifier = asString(raw.DeviceIdentifier)
    if (!identifier) return
    const device = `/dev/${identifier}`
    const sizeBytes = asNumber(raw.Size)
    const content = asString(raw.Content) ?? asString(raw.FilesystemType)
    const name = asString(raw.MediaName) ?? asString(raw.VolumeName)
    const existing = devicesMap.get(device)
    if (existing) return
    devicesMap.set(device, {
      id: device,
      device,
      name,
      model: asString(raw.MediaName),
      serial: null,
      sizeBytes,
      type: identifier.startsWith("disk")
        ? identifier.includes("s")
          ? "partition"
          : "disk"
        : "volume",
      fileSystem: asString(raw.FilesystemType) ?? content,
      label: asString(raw.VolumeName),
      mountPoints: [],
      removable: /external/i.test(asString(raw.BusProtocol) ?? ""),
      internal: null,
    })
    if (Array.isArray(raw.APFSVolumes)) {
      for (const child of raw.APFSVolumes) {
        const record = asRecord(child)
        if (!record) continue
        registerDevice(record)
        const childId = asString(record.DeviceIdentifier)
        if (!childId) continue
        const childDevice = `/dev/${childId}`
        if (mountedDevices.has(childDevice)) continue
        const mountPoint = asString(record.MountPoint)
        const childName = asString(record.VolumeName) ?? childId
        if (
          mountPoint?.startsWith("/System/Volumes/") ||
          ["Recovery", "Preboot", "VM", "Update"].includes(childName) ||
          (Array.isArray(record.MountedSnapshots) &&
            record.MountedSnapshots.length > 0)
        ) {
          continue
        }
        volumes.push({
          id: `${childDevice}::${mountPoint ?? ""}`,
          name: childName,
          device: childDevice,
          mountPoint,
          fileSystem: asString(record.FilesystemType) ?? "apfs",
          totalBytes: asNumber(record.Size),
          usedBytes: null,
          availableBytes: null,
          capacityPercent: null,
          removable: false,
          internal: null,
          canMount: !mountPoint,
          canUnmount: Boolean(mountPoint) && mountPoint !== "/",
          canEject: false,
        })
        if (mountPoint) {
          const deviceEntry = devicesMap.get(childDevice)
          if (deviceEntry) deviceEntry.mountPoints.push(mountPoint)
        }
      }
    }
    if (Array.isArray(raw.Partitions)) {
      for (const child of raw.Partitions) {
        const record = asRecord(child)
        if (!record) continue
        registerDevice(record)
        const childId = asString(record.DeviceIdentifier)
        const mountPoint = asString(record.MountPoint)
        if (
          childId &&
          mountPoint &&
          !mountPoint.startsWith("/System/Volumes/")
        ) {
          const deviceEntry = devicesMap.get(`/dev/${childId}`)
          if (deviceEntry && !deviceEntry.mountPoints.includes(mountPoint)) {
            deviceEntry.mountPoints.push(mountPoint)
          }
        }
      }
    }
  }

  const disks = Array.isArray(plist?.AllDisksAndPartitions)
    ? plist.AllDisksAndPartitions
    : []
  for (const disk of disks) {
    const record = asRecord(disk)
    if (record) registerDevice(record)
  }
  for (const volume of volumes) {
    const entry = devicesMap.get(volume.device)
    if (
      entry &&
      volume.mountPoint &&
      !entry.mountPoints.includes(volume.mountPoint)
    ) {
      entry.mountPoints.push(volume.mountPoint)
    }
    if (entry) {
      entry.removable = entry.removable || volume.removable
      entry.internal = entry.internal ?? volume.internal
    }
  }

  return {
    platform: "darwin",
    sampledAt: Date.now(),
    volumes,
    devices: [...devicesMap.values()],
    note: null,
  }
}

type LsblkNode = {
  name?: string
  kname?: string
  path?: string
  type?: string
  size?: number | string
  fstype?: string | null
  label?: string | null
  mountpoint?: string | null
  mountpoints?: Array<string | null> | null
  model?: string | null
  serial?: string | null
  rm?: boolean | number | string
  children?: LsblkNode[]
}

const collectLinuxDisks = async (): Promise<DisksOverview> => {
  const [dfOutput, lsblkOutput] = await Promise.all([
    tryExecText("df", ["-kP"]),
    tryExecText("lsblk", [
      "-J",
      "-b",
      "-o",
      "NAME,KNAME,PATH,TYPE,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINT,MOUNTPOINTS,MODEL,SERIAL,RM",
    ]),
  ])
  const dfVolumes = parseDf(dfOutput ?? "")
  const devices: ManagedDiskDevice[] = []
  const lsblkVolumes = new Map<string, LsblkNode>()

  const visit = (node: LsblkNode): void => {
    const device =
      node.path ??
      (node.kname
        ? `/dev/${node.kname}`
        : node.name
          ? `/dev/${node.name}`
          : null)
    if (!device) return
    const removeFlag =
      node.rm === true || node.rm === 1 || node.rm === "1" || node.rm === "true"
    const mountPoints = (node.mountpoints ?? [node.mountpoint]).filter(
      (item): item is string => Boolean(item)
    )
    devices.push({
      id: device,
      device,
      name: node.name ?? node.kname ?? null,
      model: node.model?.trim() || null,
      serial: node.serial?.trim() || null,
      sizeBytes: asNumber(node.size),
      type: node.type ?? null,
      fileSystem: node.fstype?.trim() || null,
      label: node.label?.trim() || null,
      mountPoints,
      removable: removeFlag,
      internal: !removeFlag,
    })
    if (node.type === "part" || node.type === "lvm" || node.type === "crypt") {
      lsblkVolumes.set(device, node)
    }
    for (const child of node.children ?? []) visit(child)
  }

  let parsed: unknown = null
  if (lsblkOutput) {
    try {
      parsed = JSON.parse(lsblkOutput)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`解析 lsblk JSON 输出失败：${detail}`, { tag: "disks" })
      throw new Error(`解析 lsblk JSON 输出失败：${detail}`, { cause: error })
    }
  }
  const blockdevices = asRecord(parsed)?.blockdevices
  if (Array.isArray(blockdevices)) {
    for (const node of blockdevices) {
      const record = asRecord(node)
      if (record) visit(record as LsblkNode)
    }
  }

  const volumes: ManagedDiskVolume[] = dfVolumes.map((item) => {
    const node = lsblkVolumes.get(item.device)
    const label = node?.label?.trim() || null
    const fstype = node?.fstype?.trim()
    const deviceInfo = devices.find((entry) => entry.device === item.device)
    return {
      id: `${item.device}::${item.mountPoint}`,
      name:
        label ??
        (item.mountPoint === "/" ? "根分区" : path.basename(item.mountPoint)) ??
        item.device,
      device: item.device,
      mountPoint: item.mountPoint,
      fileSystem: fstype || item.device,
      totalBytes: item.totalBytes,
      usedBytes: item.usedBytes,
      availableBytes: item.availableBytes,
      capacityPercent: item.capacityPercent,
      removable: deviceInfo?.removable ?? false,
      internal: deviceInfo?.internal ?? null,
      canMount: false,
      canUnmount: item.mountPoint !== "/",
      canEject: false,
    }
  })

  const mountedDevices = new Set(volumes.map((item) => item.device))
  for (const [device, node] of lsblkVolumes) {
    if (mountedDevices.has(device)) continue
    const fstype = node.fstype?.trim() || null
    if (!fstype) continue
    const label = node.label?.trim() || null
    const deviceInfo = devices.find((entry) => entry.device === device)
    volumes.push({
      id: `${device}::`,
      name: label ?? node.name ?? device,
      device,
      mountPoint: null,
      fileSystem: fstype,
      totalBytes: asNumber(node.size),
      usedBytes: null,
      availableBytes: null,
      capacityPercent: null,
      removable: deviceInfo?.removable ?? false,
      internal: deviceInfo?.internal ?? null,
      canMount: true,
      canUnmount: false,
      canEject: false,
    })
  }

  return {
    platform: "linux",
    sampledAt: Date.now(),
    volumes,
    devices,
    note: null,
  }
}

export const collectDisks = async (): Promise<DisksOverview> => {
  if (process.platform === "darwin") return collectMacDisks()
  if (process.platform === "linux") return collectLinuxDisks()
  return {
    platform: process.platform,
    sampledAt: Date.now(),
    volumes: [],
    devices: [],
    note: `当前平台暂不支持磁盘管理：${process.platform}`,
  }
}

const isSafeTarget = (value: string): boolean =>
  value.length > 0 &&
  !/[\0\n\r]/.test(value) &&
  (value.startsWith("/dev/") || value.startsWith("/")) &&
  !value.includes("..")

const isPermissionFailure = (error: unknown): boolean => {
  if (!(error instanceof CommandError)) return false
  return /requires root|must be run as root|permission denied|not privileged|operation not permitted|sudo/i.test(
    `${error.stderr}\n${error.message}`
  )
}

/** macOS 下用户挂载的 DMG/外置盘可直接执行 diskutil，仅在权限不足时再申请管理员授权，避免无谓弹出/阻塞在 osascript 密码框。 */
const runDiskutil = async (args: string[]): Promise<void> => {
  try {
    await execText("diskutil", args, { timeoutMs: 30_000 })
  } catch (error) {
    if (!isPermissionFailure(error)) throw error
    await runPrivileged("diskutil", args)
  }
}

export const runDiskAction = async (
  input: DiskActionBody
): Promise<{ message: string }> => {
  const overview = await collectDisks()
  const volume = overview.volumes.find((item) => item.id === input.id)
  if (!volume) {
    throw new Error("目标卷不存在或已移除，请刷新后重试")
  }
  if (input.action === "mount") {
    if (!volume.canMount) throw new Error("该卷当前不需要或无法挂载")
    if (!isSafeTarget(volume.device)) throw new Error("卷设备路径不合法")
    if (process.platform === "darwin") {
      await runDiskutil(["mount", volume.device])
    } else if (process.platform === "linux") {
      await runPrivileged("mount", ["--", volume.device])
    } else {
      throw new Error(`当前平台不支持挂载：${process.platform}`)
    }
    return { message: `已挂载 ${volume.name}（${volume.device}）` }
  }
  if (input.action === "unmount") {
    if (!volume.canUnmount || !volume.mountPoint) {
      throw new Error("该卷当前无法卸载（根分区或其他系统卷不允许卸载）")
    }
    if (!isSafeTarget(volume.mountPoint)) throw new Error("挂载点路径不合法")
    if (process.platform === "darwin") {
      await runDiskutil(["unmount", volume.mountPoint])
    } else if (process.platform === "linux") {
      await runPrivileged("umount", ["--", volume.mountPoint])
    } else {
      throw new Error(`当前平台不支持卸载：${process.platform}`)
    }
    return { message: `已卸载 ${volume.name}（${volume.mountPoint}）` }
  }
  if (input.action === "eject") {
    if (!volume.canEject) throw new Error("该卷不支持推出或当前未挂载")
    if (!isSafeTarget(volume.device)) throw new Error("卷设备路径不合法")
    if (process.platform !== "darwin") {
      throw new Error("当前平台不支持一键推出，请使用卸载")
    }
    await runDiskutil(["eject", volume.device])
    return { message: `已推出 ${volume.name}（${volume.device}）` }
  }
  throw new Error("不支持的磁盘操作")
}

export const _testExports = { parseDf, isPseudoDevice }
