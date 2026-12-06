/**
 * 硬件页（Hardware）外部能力抽象 Ports（SSOT）。
 */

import type { HardwareGroupKey, HardwareOverview } from "./protocol"

/**
 * 硬件信息采集 Port（只读，含 300 秒内存 Promise 去重缓存）：
 * - `/usr/sbin/system_profiler -json <13 SP*DataType>`（timeout 10s, maxBuffer 16MiB）
 * - `/usr/bin/sw_vers`
 * - `/bin/df -k`（用于按 mountPoint 覆盖卷容量，保证与系统盘一致）
 * - `/usr/sbin/sysctl -n <11 keys>`
 * - 并发请求共享同一份 in-flight Promise；若采集失败必须立即驱逐该缓存项。
 */
export type HardwareCollectorPort = {
  readonly collectHardwareOverview: () => Promise<HardwareOverview>
}

/** 剪贴板写入 Port：仅允许写入经 `hardwareOverviewText` 脱敏后的文本。 */
export type HardwareClipboardPort = {
  readonly writeRedactedText: (redactedJsonText: string) => Promise<void>
}

/** 文本导出下载 Port：触发浏览器下载 `hardware-overview.txt`，内容始终脱敏。 */
export type HardwareFileExportPort = {
  readonly downloadRedactedText: (
    filename: string,
    redactedJsonText: string
  ) => void
}

export type HardwareTelemetryEvent =
  | { readonly kind: "hardware_refresh_requested" }
  | { readonly kind: "hardware_loaded"; readonly sampledAt: number }
  | { readonly kind: "hardware_load_failed"; readonly message: string }
  | {
      readonly kind: "group_toggled"
      readonly group: HardwareGroupKey
      readonly open: boolean
    }
  | {
      readonly kind: "sensitive_field_toggled"
      readonly key: string
      readonly revealed: boolean
    }
  | { readonly kind: "redacted_text_copied"; readonly ok: boolean }
  | { readonly kind: "redacted_text_exported"; readonly filename: string }

export type HardwareTelemetryPort = {
  readonly emit: (event: HardwareTelemetryEvent) => void
}
