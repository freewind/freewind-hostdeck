import { StatCard, StatCardProgress } from "@freewind-ui/components/stat-card"
import { Badge } from "@freewind-ui/primitives/badge"
import type { MachineOverview } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  averageCoreUsage,
  formatRate,
  toPercent,
} from "@web/features/processes/display"
import {
  ArrowDown,
  ArrowUp,
  Cpu,
  HardDrive,
  MemoryStick,
  Server,
  Wifi,
} from "lucide-react"

/** 网络进度条的满量程，用来把瞬时速率换算成可见长度。 */
const NETWORK_FULL_SCALE = 4 * 1024 ** 2

type ProcessOverviewCardsProps = {
  overview: MachineOverview
}

/** 顶部四张概览卡：CPU、内存、磁盘、网络，数据与概览页同源。 */
export const ProcessOverviewCards = (props: ProcessOverviewCardsProps) => {
  const { overview } = props
  const { cpu, memory, disk, network, system } = overview
  const cpuTotal = averageCoreUsage(cpu.coreUsage)
  const primaryDisk = disk[0] ?? null
  const memoryUsedRatio = memory.total === 0 ? 0 : memory.used / memory.total

  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 min-w-0">
      <StatCard
        icon={<Cpu aria-hidden="true" />}
        title="CPU"
        value={`${cpuTotal.toFixed(1)}%`}
        action={
          <span className="text-[0.625rem] text-muted-foreground">
            {cpu.coreCount} 核
          </span>
        }
        progress={toPercent(cpuTotal / 100)}
      >
        <div className="flex flex-col gap-1 text-[0.625rem] text-muted-foreground">
          <span>
            负载 {cpu.loadAverage.map((value) => value.toFixed(2)).join(" / ")}
          </span>
          <span className="truncate">{system.chip}</span>
        </div>
      </StatCard>

      <StatCard
        icon={<MemoryStick aria-hidden="true" />}
        title="内存"
        value={formatBytes(memory.used)}
        action={
          <Badge
            variant={memoryUsedRatio >= 0.85 ? "destructive" : "secondary"}
          >
            共 {formatBytes(memory.total)}
          </Badge>
        }
        progress={toPercent(memoryUsedRatio)}
      >
        <div className="flex flex-col gap-1 text-[0.625rem] text-muted-foreground">
          <span>
            联动 {formatBytes(memory.wired)} · 压缩{" "}
            {formatBytes(memory.compressed)}
          </span>
          <span>
            可用 {formatBytes(memory.free)} · 交换{" "}
            {formatBytes(memory.swapUsed)} / {formatBytes(memory.swapTotal)}
          </span>
        </div>
      </StatCard>

      <StatCard
        icon={<HardDrive aria-hidden="true" />}
        title="磁盘"
        value={primaryDisk ? formatBytes(primaryDisk.used) : "—"}
        action={
          primaryDisk ? (
            <span className="text-[0.625rem] text-muted-foreground">
              {primaryDisk.name}
            </span>
          ) : undefined
        }
        progress={
          primaryDisk
            ? toPercent(
                primaryDisk.total === 0
                  ? 0
                  : primaryDisk.used / primaryDisk.total
              )
            : undefined
        }
      >
        <div className="flex flex-col gap-1 text-[0.625rem] text-muted-foreground">
          {primaryDisk === null ? (
            <span>读不到卷信息</span>
          ) : (
            <span>
              共 {formatBytes(primaryDisk.total)} · 剩余{" "}
              {formatBytes(primaryDisk.free)}
            </span>
          )}
          <span className="truncate">
            {disk.length > 1
              ? `另有 ${disk.length - 1} 个卷`
              : `挂载于 ${primaryDisk?.mount ?? "—"}`}
          </span>
        </div>
      </StatCard>

      <StatCard
        icon={<Wifi aria-hidden="true" />}
        title="网络"
        value={
          <span className="flex items-center gap-1.5">
            <ArrowDown className="size-4 text-emerald-500" />
            {formatRate(network.downloadRate)}
          </span>
        }
        action={
          <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            <ArrowUp className="size-3.5 text-sky-500" />
            {formatRate(network.uploadRate)}
          </span>
        }
      >
        <div className="flex flex-col gap-2">
          <StatCardProgress
            value={toPercent(network.downloadRate / NETWORK_FULL_SCALE)}
          />
          <StatCardProgress
            value={toPercent(network.uploadRate / NETWORK_FULL_SCALE)}
          />
          <span className="flex items-center gap-1 truncate text-[0.625rem] text-muted-foreground">
            <Server className="size-3 shrink-0" />
            {network.interfaceName} · {network.address}
          </span>
        </div>
      </StatCard>
    </div>
  )
}
