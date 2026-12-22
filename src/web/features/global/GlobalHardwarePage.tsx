import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { GlobalHardwareHost } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import {
  ArrowUpRight,
  CircuitBoard,
  Laptop,
  Server,
  TriangleAlert,
} from "lucide-react"
import { Fragment, useState } from "react"
import {
  formatSampleTime,
  formatUptime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  MatrixLines,
  SkippedHostsAlert,
} from "./components"
import { useGlobalHardware } from "./queries"

type HardwareRowSpec = {
  id: string
  section: string
  label: string
  mono?: boolean
  read: (host: GlobalHardwareHost) => string
}

const dash = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || value === "") return "—"
  return String(value)
}

const HARDWARE_ROWS: readonly HardwareRowSpec[] = [
  {
    id: "model",
    section: "系统",
    label: "型号 / 标识",
    read: (h) => {
      const m = h.hardware?.machine
      if (!m) return "—"
      if (
        m.modelName &&
        m.modelIdentifier &&
        m.modelName !== m.modelIdentifier
      ) {
        return `${m.modelName} (${m.modelIdentifier})`
      }
      return dash(m.modelName ?? m.modelIdentifier)
    },
  },
  {
    id: "arch",
    section: "系统",
    label: "架构",
    mono: true,
    read: (h) =>
      dash(h.hardware?.cpu.architecture ?? h.hardware?.machine.architecture),
  },
  {
    id: "os",
    section: "系统",
    label: "操作系统 / Build",
    read: (h) => {
      const m = h.hardware?.machine
      if (!m) return "—"
      if (m.macOSVersion && m.build) return `${m.macOSVersion} (${m.build})`
      return dash(m.macOSVersion ?? m.build)
    },
  },
  {
    id: "uptime",
    section: "系统",
    label: "运行时间",
    mono: true,
    read: (h) => formatUptime(h.hardware?.machine.uptimeSeconds ?? null),
  },
  {
    id: "cpu-brand",
    section: "CPU",
    label: "处理器型号",
    read: (h) =>
      dash(h.hardware?.cpu.brand ?? h.hardware?.machine.processorName),
  },
  {
    id: "cpu-cores",
    section: "CPU",
    label: "核心数（物理 / 逻辑）",
    mono: true,
    read: (h) => {
      const c = h.hardware?.cpu
      const m = h.hardware?.machine
      const phys = c?.physicalCores ?? m?.physicalCores
      const log = c?.logicalCores ?? m?.logicalCores
      if (phys == null && log == null) return "—"
      if (phys != null && log != null) return `${phys} 核 / ${log} 线程`
      return `${phys ?? log} 核`
    },
  },
  {
    id: "cpu-freq",
    section: "CPU",
    label: "频率",
    mono: true,
    read: (h) => {
      const mhz = h.hardware?.cpu.frequencyMHz
      if (mhz != null && mhz > 0) {
        return mhz >= 1000
          ? `${(mhz / 1000).toFixed(2)} GHz`
          : `${Math.round(mhz)} MHz`
      }
      return dash(h.hardware?.machine.processorSpeed)
    },
  },
  {
    id: "cpu-cache",
    section: "CPU",
    label: "缓存（L2 / L3）",
    mono: true,
    read: (h) => {
      const l2 = h.hardware?.cpu.l2CachePerCore ?? h.hardware?.machine.l2Cache
      const l3 = h.hardware?.cpu.l3Cache ?? h.hardware?.machine.l3Cache
      if (!l2 && !l3) return "—"
      return `${l2 ?? "—"} / ${l3 ?? "—"}`
    },
  },
  {
    id: "mem-total",
    section: "内存",
    label: "内存容量",
    mono: true,
    read: (h) => {
      const total =
        h.hardware?.memory.total ?? h.hardware?.machine.memoryTotal ?? null
      return total != null && total > 0 ? formatBytes(total) : "—"
    },
  },
  {
    id: "mem-spec",
    section: "内存",
    label: "内存类型 / 频率",
    mono: true,
    read: (h) => {
      const mem = h.hardware?.memory
      if (!mem || (!mem.type && !mem.speed)) return "—"
      return [mem.type, mem.speed].filter(Boolean).join(" · ")
    },
  },
  {
    id: "mem-slots",
    section: "内存",
    label: "内存插槽",
    mono: true,
    read: (h) => {
      const slots = h.hardware?.memory.slots ?? []
      if (slots.length === 0) return "—"
      return `${slots.length} 条`
    },
  },
  {
    id: "mem-swap",
    section: "内存",
    label: "Swap 总量",
    mono: true,
    read: (h) => {
      const swap = h.hardware?.memory.swapTotal
      return swap != null && swap > 0 ? formatBytes(swap) : "—"
    },
  },
  {
    id: "disk-summary",
    section: "存储",
    label: "挂载卷总容量",
    mono: true,
    read: (h) => {
      const vols = h.hardware?.storage.volumes ?? []
      if (vols.length === 0) return "—"
      const total = vols.reduce((sum, v) => sum + (v.total ?? 0), 0)
      return `${vols.length} 卷 · ${formatBytes(total)}`
    },
  },
  {
    id: "disk-devices",
    section: "存储",
    label: "物理硬盘",
    read: (h) => {
      const devs = h.hardware?.storage.devices ?? []
      if (devs.length === 0) return "—"
      return devs
        .map((d) => {
          const name = d.model ?? d.mediaName ?? "未知盘"
          const size = d.capacity != null ? ` (${formatBytes(d.capacity)})` : ""
          return `${name}${size}`
        })
        .join("\n")
    },
  },
  {
    id: "gpu",
    section: "显卡与显示",
    label: "GPU",
    read: (h) => {
      const gpus = h.hardware?.graphics.gpus ?? []
      if (gpus.length === 0) return "—"
      return gpus
        .map((g) => {
          const parts = [g.model ?? "未知 GPU"]
          if (g.cores != null) parts.push(`${g.cores}核`)
          if (g.memory != null && g.memory > 0) {
            parts.push(formatBytes(g.memory))
          }
          return parts.join(" · ")
        })
        .join("\n")
    },
  },
  {
    id: "display",
    section: "显卡与显示",
    label: "显示器",
    read: (h) => {
      const displays = h.hardware?.graphics.displays ?? []
      if (displays.length === 0) return "—"
      return displays
        .map((d) => {
          const parts = [d.name ?? "显示器"]
          if (d.resolution) parts.push(d.resolution)
          if (d.refreshRateHz != null) parts.push(`${d.refreshRateHz}Hz`)
          return parts.join(" ")
        })
        .join("\n")
    },
  },
  {
    id: "net-ifaces",
    section: "网络",
    label: "活跃网卡",
    mono: true,
    read: (h) => {
      const list = (h.hardware?.network.interfaces ?? []).filter(
        (i) => i.ipv4.length > 0 && i.name !== "lo" && i.name !== "lo0"
      )
      if (list.length === 0) return "—"
      return list
        .slice(0, 4)
        .map((i) => {
          const speed = i.speed ? ` ${i.speed}` : ""
          return `${i.name ?? "?"}${speed} (${i.ipv4[0]})`
        })
        .join("\n")
    },
  },
  {
    id: "wifi",
    section: "网络",
    label: "Wi-Fi 芯片",
    read: (h) => dash(h.hardware?.network.wifi.chipset),
  },
  {
    id: "battery",
    section: "电源",
    label: "电池 / 健康度",
    mono: true,
    read: (h) => {
      const p = h.hardware?.power
      if (!p || p.hasBattery === false) return "无电池"
      const b = p.battery
      if (!b) return "—"
      const parts: string[] = []
      if (b.healthPercent != null) parts.push(`${b.healthPercent}%`)
      if (b.cycleCount != null) parts.push(`${b.cycleCount} 次`)
      return parts.length > 0 ? parts.join(" · ") : dash(b.condition)
    },
  },
  {
    id: "adapter",
    section: "电源",
    label: "适配器功率",
    mono: true,
    read: (h) => {
      const w = h.hardware?.power.adapter.wattage
      return w != null && w > 0 ? `${w} W` : "—"
    },
  },
]

export const GlobalHardwarePage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { hardwareQuery, refresh } = useGlobalHardware()
  const [onlyDiff, setOnlyDiff] = useState(false)
  const data = hardwareQuery.data
  const hosts = data?.hosts ?? []

  const visibleRows = HARDWARE_ROWS.filter((row) => {
    if (!onlyDiff) return true
    const values = new Set(
      hosts.filter((h) => h.reachable && h.hardware).map((h) => row.read(h))
    )
    return values.size > 1
  })

  // 按 section 分组保留顺序
  const sections: { title: string; rows: HardwareRowSpec[] }[] = []
  for (const row of visibleRows) {
    const last = sections[sections.length - 1]
    if (last && last.title === row.section) {
      last.rows.push(row)
    } else {
      sections.push({ title: row.section, rows: [row] })
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <CircuitBoard className="size-4" />
          <PageHeader title="硬件对比" loading={hardwareQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant={onlyDiff ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyDiff((prev) => !prev)}
            >
              {onlyDiff ? "显示全部项" : "仅看差异项"}
            </Button>
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={hardwareQuery.isFetching}
              disabled={hardwareQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {hardwareQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载硬件对比失败</AlertTitle>
            <AlertDescription>
              {hardwareQuery.error instanceof Error
                ? hardwareQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {hardwareQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <table className={MATRIX_TABLE_CLASS}>
                <thead className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-36`}>
                      配置项
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-44`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenHostFeature(host.id, "hardware")}
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <span
                              role="img"
                              className={
                                host.reachable
                                  ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                  : "inline-block size-2 shrink-0 rounded-full bg-destructive"
                              }
                              aria-label={host.reachable ? "在线" : "不可达"}
                            />
                            {host.isLocal ? (
                              <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Server className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate">{host.name}</span>
                            {host.isLocal ? (
                              <Badge variant="secondary">本机</Badge>
                            ) : null}
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            {host.reachable
                              ? (host.hostAddress ?? "本地控制端")
                              : (host.error ?? "不可达")}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => (
                    <Fragment key={section.title}>
                      <tr className="border-b bg-muted/40">
                        <td
                          colSpan={hosts.length + 1}
                          className="sticky left-0 px-3 py-1.5 text-xs font-semibold text-muted-foreground"
                        >
                          {section.title}
                        </td>
                      </tr>
                      {section.rows.map((row) => (
                        <tr key={row.id} className={MATRIX_TR_CLASS}>
                          <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                          {hosts.map((host) => (
                            <td
                              key={host.id}
                              className={`${MATRIX_CELL_CLASS} max-w-60`}
                            >
                              {host.reachable && host.hardware ? (
                                <MatrixLines
                                  text={row.read(host)}
                                  mono={row.mono}
                                />
                              ) : host.reachable ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                <span className="text-muted-foreground">
                                  离线
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
