/**
 * 端口管理页（Ports）系统能力与外部 Ports（SSOT）。
 *
 * 将 macOS `lsof` / `ps` 套接字扫描、结束前端口二次核验与信号发送、
 * 剪贴板、历史返回栈与可观测事件收口为纯类型契约。
 */

import type {
  KillPortProcessResult,
  PortBinding,
  PortExposureFilter,
  PortProtocolFilter,
  PortScopeFilter,
  PortSortKey,
  PortView,
} from "./protocol"

/**
 * 1. 本机端口绑定采集 Port：
 *    - 执行 `/usr/sbin/lsof -nP -iTCP -iUDP -FpcLnPTt`（超时 10s，退出码 0/1 视为正常）
 *    - 并发执行 `/bin/ps` 与 `/usr/sbin/lsof -d cwd -Fpn` 补充命令行、父进程名、工作目录与启动时间
 */
export type PortScannerPort = {
  readonly collectPortBindings: () => Promise<readonly PortBinding[]>
}

/**
 * 2. 端口进程安全终止 Port：
 *    - 先重新执行 `collectPortBindings()` 确认当前占用 `port` 的真实 PID 集合；
 *    - 未占用该端口的 PID 与服务自身 PID 一律跳过并返回明确说明；
 *    - 仅向确认占用的其他 PID 发送 `SIGTERM`。
 */
export type PortProcessKillerPort = {
  readonly killPortProcesses: (
    port: number,
    pids: readonly number[]
  ) => Promise<readonly KillPortProcessResult[]>
}

/** 3. 剪贴板 Port（复制整行信息、PID、命令或工作目录）。 */
export type PortsClipboardPort = {
  readonly writeText: (text: string) => Promise<void>
}

/** 4. 移动端返回键浮层栈：仅确认弹窗接入 `useHistoryOverlay`。 */
export type PortsOverlayKind = "kill_confirm_dialog"

export type PortsTelemetryEvent =
  | { readonly kind: "auto_refresh_toggled"; readonly enabled: boolean }
  | { readonly kind: "manual_refresh_requested" }
  | { readonly kind: "view_changed"; readonly view: PortView }
  | {
      readonly kind: "filters_changed"
      readonly protocol: PortProtocolFilter
      readonly scope: PortScopeFilter
      readonly exposure: PortExposureFilter
      readonly search: string
    }
  | {
      readonly kind: "sort_changed"
      readonly sortKey: PortSortKey
      readonly descending: boolean
    }
  | {
      readonly kind: "kill_requested"
      readonly port: number
      readonly pids: readonly number[]
    }

export type PortsTelemetryPort = {
  readonly emit: (event: PortsTelemetryEvent) => void
}
