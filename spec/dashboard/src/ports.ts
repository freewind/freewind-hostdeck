/**
 * 概览页（Dashboard）系统能力抽象 Ports（SSOT）。
 *
 * 将 macOS 底层只读采样命令、内存短 TTL 缓存、功能页路由跳转与审计事件
 * 收口成平台无关的纯类型契约。
 */

import type {
  MachineOverview,
  PortInfo,
  ProcessInfo,
  ProcessSortKey,
} from "./protocol"

/**
 * 本机实时指标采集 Port（全部只读，不产生写入副作用）：
 * - 系统信息：`/usr/bin/sw_vers`、`/usr/sbin/sysctl -n hw.model`、
 *   `/usr/sbin/sysctl -n machdep.cpu.brand_string`、`/usr/bin/who`、`os.hostname`、`os.uptime`
 * - CPU：`os.loadavg` + 两次 `os.cpus()` tick 差分（首次等 200ms，后续最小间隔 800ms）
 * - 内存：`/usr/sbin/sysctl -n hw.memsize`、`/usr/bin/vm_stat`、`/usr/sbin/sysctl -n vm.swapusage`
 * - 磁盘：`/bin/df -k` + `/sbin/mount`（10 秒缓存；优先 `/System/Volumes/Data` 作为系统盘，过滤外接只读卷）
 * - 网络：`/usr/sbin/netstat -ibn`（仅统计 `<Link#N>` 行，排除 `lo0`/`gif*`/`stf*`，与上一轮做速率差分）
 * - Top 进程：`/bin/ps -axo pid=,pcpu=,pmem=,rss=,user=,args= -r`（按 CPU 降序截取 limit 条）
 * - 监听端口：`/usr/sbin/lsof -nP -iTCP -sTCP:LISTEN -Fpcn`（5 秒缓存，按 `port-pid` 去重并按端口升序）
 */
export type DashboardCollectorPort = {
  readonly collectMachineOverview: () => Promise<MachineOverview>
  readonly collectTopProcesses: (
    limit: number
  ) => Promise<readonly ProcessInfo[]>
  readonly collectListeningPorts: () => Promise<readonly PortInfo[]>
}

export type DashboardFeatureTarget = "processes" | "ports"

/** 跨功能页导航 Port：更新 URL `feature` 查询参数而不刷新整页。 */
export type DashboardNavigationPort = {
  readonly openFeature: (feature: DashboardFeatureTarget) => void
}

export type DashboardTelemetryEvent =
  | { readonly kind: "polling_toggled"; readonly paused: boolean }
  | { readonly kind: "manual_refresh_requested" }
  | {
      readonly kind: "process_sort_changed"
      readonly sortKey: ProcessSortKey
      readonly descending: boolean
    }
  | {
      readonly kind: "feature_navigated"
      readonly target: DashboardFeatureTarget
    }
  | {
      readonly kind: "sample_failed"
      readonly source: "overview" | "processes" | "ports"
      readonly message: string
    }

export type DashboardTelemetryPort = {
  readonly emit: (event: DashboardTelemetryEvent) => void
}
