/**
 * 硬件页（Hardware）前后端协议 DTO、敏感脱敏与格式化纯规则（SSOT）。
 *
 * 与真实实现保持严格一致：
 * - `src/shared/api-contract/schemas/hardware.ts`
 * - `src/shared/api-contract/routes/hardware.ts`
 * - `src/server/hardware/collect.ts`
 * - `src/web/features/hardware/display.ts` / `queries.ts` / `useHardware.ts` / `HardwarePage.tsx`
 */

export const HARDWARE_API_PATH = "/api/hardware/overview" as const

export const HARDWARE_LIMITS = {
  /** 服务端内存缓存 TTL 与前端 TanStack Query staleTime（5 分钟）。 */
  cacheTtlMs: 300_000,
  /** `system_profiler` 单次执行超时（毫秒）。 */
  profilerTimeoutMs: 10_000,
  /** `system_profiler` stdout 缓冲区上限（16 MiB）。 */
  profilerMaxBufferBytes: 16 * 1024 * 1024,
  /** 敏感值遮蔽前缀最大圆点数（末尾保留 4 位）。 */
  maxSensitiveMaskDots: 12,
  /** 导出文件名。 */
  exportFilename: "hardware-overview.txt",
} as const

export const SYSTEM_PROFILER_DATA_TYPES = [
  "SPHardwareDataType",
  "SPDisplaysDataType",
  "SPMemoryDataType",
  "SPStorageDataType",
  "SPNVMeDataType",
  "SPPowerDataType",
  "SPNetworkDataType",
  "SPAirPortDataType",
  "SPUSBDataType",
  "SPAudioDataType",
  "SPBluetoothDataType",
  "SPCameraDataType",
  "SPCardReaderDataType",
] as const

export const HARDWARE_SYSCTL_KEYS = [
  "hw.machine",
  "hw.model",
  "hw.physicalcpu",
  "hw.logicalcpu",
  "hw.memsize",
  "hw.l2cachesize",
  "hw.l3cachesize",
  "kern.boottime",
  "vm.swapusage",
  "machdep.cpu.brand_string",
  "machdep.cpu.features",
] as const

export type HardwareErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "INTERNAL_ERROR"

export type HardwareGroupKey =
  | "machine"
  | "cpu"
  | "memory"
  | "storage"
  | "graphics"
  | "network"
  | "power"
  | "peripherals"
  | "identity"

export const HARDWARE_GROUP_KEYS: readonly HardwareGroupKey[] = [
  "machine",
  "cpu",
  "memory",
  "storage",
  "graphics",
  "network",
  "power",
  "peripherals",
  "identity",
] as const

export type HardwareMachine = {
  readonly modelName: string | null
  readonly modelIdentifier: string | null
  readonly processorName: string | null
  readonly processorSpeed: string | null
  readonly physicalCores: number | null
  readonly logicalCores: number | null
  readonly l2Cache: string | null
  readonly l3Cache: string | null
  readonly hyperThreading: boolean | null
  readonly memoryTotal: number | null
  readonly firmwareVersion: string | null
  readonly osLoaderVersion: string | null
  readonly uptimeSeconds: number | null
  readonly macOSVersion: string | null
  readonly build: string | null
  readonly architecture: string | null
}

export type HardwareCpu = {
  readonly brand: string | null
  readonly physicalCores: number | null
  readonly logicalCores: number | null
  readonly architecture: string | null
  readonly frequencyMHz: number | null
  readonly l2CachePerCore: string | null
  readonly l3Cache: string | null
}

export type HardwareMemorySlot = {
  readonly name: string | null
  readonly capacity: number | null
  readonly type: string | null
  readonly speed: string | null
  readonly status: string | null
}

export type HardwareMemory = {
  readonly total: number | null
  readonly type: string | null
  readonly speed: string | null
  readonly slots: readonly HardwareMemorySlot[]
  readonly swapTotal: number | null
  readonly swapUsed: number | null
}

export type HardwareVolume = {
  readonly name: string | null
  readonly mountPoint: string | null
  readonly fileSystem: string | null
  readonly total: number | null
  readonly used: number | null
  readonly available: number | null
  readonly writable: boolean | null
}

export type HardwareStorageDevice = {
  readonly model: string | null
  readonly capacity: number | null
  readonly trim: boolean | null
  readonly serialNumber: string | null
  readonly mediaName: string | null
  readonly smartStatus: string | null
}

export type HardwareStorage = {
  readonly volumes: readonly HardwareVolume[]
  readonly devices: readonly HardwareStorageDevice[]
}

export type HardwareGpu = {
  readonly model: string | null
  readonly vendor: string | null
  readonly deviceId: string | null
  readonly memory: number | null
  readonly bus: string | null
  readonly pcieWidth: number | null
  readonly cores: number | null
}

export type HardwareDisplay = {
  readonly name: string | null
  readonly resolution: string | null
  readonly refreshRateHz: number | null
  readonly sizeInches: number | null
  readonly connection: string | null
  readonly isMain: boolean | null
}

export type HardwareGraphics = {
  readonly gpus: readonly HardwareGpu[]
  readonly displays: readonly HardwareDisplay[]
}

export type HardwareNetworkInterface = {
  readonly name: string | null
  readonly type: string | null
  readonly macAddress: string | null
  readonly ipv4: readonly string[]
  readonly ipv6: readonly string[]
  readonly status: string | null
  readonly speed: string | null
  readonly duplex: string | null
}

export type HardwareWifi = {
  readonly chipset: string | null
  readonly channel: string | null
  readonly phyMode: string | null
  readonly countryCode: string | null
  readonly signalNoise: string | null
}

export type HardwareBluetooth = {
  readonly chipset: string | null
  readonly status: string | null
  readonly firmware: string | null
  readonly address: string | null
}

export type HardwareNetwork = {
  readonly interfaces: readonly HardwareNetworkInterface[]
  readonly wifi: HardwareWifi
  readonly bluetooth: HardwareBluetooth
}

export type HardwareBattery = {
  readonly cycleCount: number | null
  readonly condition: string | null
  readonly healthPercent: number | null
  readonly maximumCapacity: number | null
  readonly currentCapacity: number | null
  readonly isCharging: boolean | null
}

export type HardwarePowerAdapter = {
  readonly wattage: number | null
  readonly connected: boolean | null
}

export type HardwarePower = {
  readonly hasBattery: boolean | null
  readonly battery: HardwareBattery | null
  readonly adapter: HardwarePowerAdapter
  readonly settings: readonly string[]
}

export type HardwareUsbDevice = {
  readonly name: string | null
  readonly vendor: string | null
  readonly productId: string | null
  readonly serialNumber: string | null
  readonly speed: string | null
  readonly power: string | null
}

export type HardwareAudioDevice = {
  readonly name: string | null
  readonly vendor: string | null
  readonly outputChannels: number | null
  readonly sampleRate: number | null
  readonly transport: string | null
}

export type HardwarePeripheral = {
  readonly usbDevices: readonly HardwareUsbDevice[]
  readonly audioDevices: readonly HardwareAudioDevice[]
  readonly cameras: readonly string[]
  readonly cardReaders: readonly string[]
}

export type HardwareIdentity = {
  readonly serialNumber: string | null
  readonly hardwareUuid: string | null
  readonly provisioningUdid: string | null
}

/** `GET /api/hardware/overview` 200 响应（sampledAt 为毫秒时间戳）。 */
export type HardwareOverview = {
  readonly sampledAt: number
  readonly machine: HardwareMachine
  readonly cpu: HardwareCpu
  readonly memory: HardwareMemory
  readonly storage: HardwareStorage
  readonly graphics: HardwareGraphics
  readonly network: HardwareNetwork
  readonly power: HardwarePower
  readonly peripherals: HardwarePeripheral
  readonly identity: HardwareIdentity
}

export const formatHardwareValue = (
  value: string | number | boolean | null
): string => {
  if (value === null) return "未知"
  if (typeof value === "boolean") return value ? "是" : "否"
  return String(value)
}

export const formatHardwareBytes = (value: number | null): string => {
  if (value === null) return "未知"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let amount = value
  let unit = 0
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024
    unit += 1
  }
  return `${amount.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

/** MAC 与蓝牙地址全长打码。 */
export const maskMacAddress = (value: string): string =>
  "•".repeat(value.length)

/** 序列号 / UUID / UDID：长度 <= 4 全打码，否则保留末 4 位且前缀最多 12 个圆点。 */
export const maskSensitiveValue = (value: string): string => {
  if (value.length <= 4) return "•".repeat(value.length)
  return `${"•".repeat(
    Math.min(value.length - 4, HARDWARE_LIMITS.maxSensitiveMaskDots)
  )}${value.slice(-4)}`
}

/** 递归脱敏：与 `src/web/features/hardware/display.ts` 保持完全同构。 */
export const redactSensitiveFields = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactSensitiveFields)
  if (typeof value !== "object" || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      typeof child === "string" && /macAddress|address/i.test(key)
        ? maskMacAddress(child)
        : typeof child === "string" &&
            /serialNumber|hardwareUuid|provisioningUdid/i.test(key)
          ? maskSensitiveValue(child)
          : redactSensitiveFields(child),
    ])
  )
}

/** 导出或复制完整九组信息：无论页面当前是否展开敏感字段，文本始终脱敏。 */
export const hardwareOverviewText = (overview: HardwareOverview): string =>
  JSON.stringify(redactSensitiveFields(overview), null, 2)

/** 从 `spdisplays_resolution` 文本提取分辨率（如 `3840 x 2160`）。 */
export const parseResolution = (value: string | null): string | null => {
  if (value === null) return null
  const match = value.trim().match(/\d+\s*x\s*\d+/i)
  return match?.[0] ?? null
}

/** 从 `spdisplays_resolution` 文本提取刷新率 Hz（如 `@ 120 Hz`）。 */
export const parseRefreshRate = (value: string | null): number | null => {
  if (value === null) return null
  const match = value.trim().match(/@\s*([\d.]+)\s*Hz/i)
  return match ? Number(match[1]) : null
}

/** 页面内各敏感字段的稳定显隐键（与 `HardwarePage.tsx` 一致）。 */
export const buildStorageSensitiveKey = (
  device: HardwareStorageDevice
): string => `storage-${device.serialNumber ?? device.model ?? "unknown"}`

export const buildNetworkSensitiveKey = (
  iface: HardwareNetworkInterface
): string => `mac-${iface.name ?? iface.type ?? "unknown"}`

export const buildUsbSensitiveKey = (device: HardwareUsbDevice): string =>
  `usb-${device.serialNumber ?? `${device.productId}-${device.name}`}`
