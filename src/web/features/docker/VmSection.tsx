import { SplitButton } from "@freewind-ui/components/split-button"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import { Label } from "@freewind-ui/primitives/label"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import type { DockerVmInstance } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { useDockerVms } from "@web/features/docker/useDocker"
import { VmDetailDialog } from "@web/features/docker/VmDetailDialog"
import {
  Check,
  Cpu,
  FileText,
  Info,
  Play,
  RotateCw,
  Square,
} from "lucide-react"
import { useState } from "react"

type VmSectionProps = {
  /** 当前 Docker 视图正在使用的 Colima profile（undefined 表示默认）。 */
  activeProfile: string | undefined
  /** 当前选中环境的运行中容器数（停止/重启该 profile 时展示影响范围）。 */
  activeRunningContainers: number
  onSelectProfile: (profile: string | undefined) => void
}

type ConfirmState = {
  vm: DockerVmInstance
  action: "stop" | "restart"
} | null

const KIND_LABELS: Record<DockerVmInstance["kind"], string> = {
  colima: "Colima",
  lima: "Lima",
  qemu: "QEMU",
}

/** 虚拟机列表区块：统一展示本机全部 Colima profile、Lima 实例与独立 QEMU 进程。 */
export const VmSection = (props: VmSectionProps) => {
  const model = useDockerVms()
  const [confirm, setConfirm] = useState<ConfirmState>(null)
  const [detail, setDetail] = useState<{
    vm: DockerVmInstance
    tab: "details" | "logs"
  } | null>(null)

  const vms = model.vms
  const busy = model.action.busy
  const effectiveActive = props.activeProfile ?? "default"

  const isActiveVm = (vm: DockerVmInstance): boolean =>
    vm.kind === "colima" && vm.profile === effectiveActive

  const confirmTitle = (state: NonNullable<ConfirmState>): string => {
    const runningHint =
      isActiveVm(state.vm) && props.activeRunningContainers > 0
        ? `（当前有 ${props.activeRunningContainers} 个运行中容器）`
        : ""
    return state.action === "stop"
      ? `停止 ${state.vm.name}${runningHint}`
      : `重启 ${state.vm.name}${runningHint}`
  }

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-medium">本机虚拟机</h2>
          <Badge variant="secondary">{vms.length}</Badge>
        </div>
        {model.data && model.data.platform === "linux" ? (
          <p className="text-xs text-muted-foreground">
            Linux 原生 Docker（无需 Colima）
          </p>
        ) : null}
      </div>

      {model.error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>读取虚拟机列表失败</AlertTitle>
          <AlertDescription>{model.error}</AlertDescription>
        </Alert>
      ) : null}

      {model.failure ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>虚拟机操作没有完成</AlertTitle>
          <AlertDescription>{model.failure}</AlertDescription>
        </Alert>
      ) : null}

      {model.isLoading ? (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : vms.length === 0 ? (
        <div className="rounded-md border border-dashed p-4 text-xs text-muted-foreground">
          {model.data?.platform === "linux"
            ? "当前 Linux 主机未检测到运行中的独立 QEMU 虚拟机进程；下方展示原生 Docker 资源。"
            : "未检测到 Colima、Lima 或 QEMU 虚拟机。"}
        </div>
      ) : (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {vms.map((vm) => {
            const running = vm.status === "running"
            const isActive = isActiveVm(vm)
            const canSelectDocker =
              vm.kind === "colima" && vm.runtime === "docker" && vm.profile
            const specs = [
              vm.cpus !== null ? `${vm.cpus} 核` : null,
              vm.memoryBytes !== null ? formatBytes(vm.memoryBytes) : null,
              vm.diskBytes !== null ? `${formatBytes(vm.diskBytes)} 盘` : null,
            ]
              .filter(Boolean)
              .join(" · ")
            const procLine = vm.process
              ? `PID ${vm.process.pid} · CPU ${vm.process.cpuPercent.toFixed(1)}% · 内存 ${formatBytes(vm.process.rssBytes)} · ${vm.process.elapsed}`
              : null

            return (
              <StatCard
                key={vm.id}
                title={
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">
                      {vm.name}
                    </span>
                    <Badge variant="outline">{KIND_LABELS[vm.kind]}</Badge>
                    {vm.vmType ? (
                      <Badge variant="secondary">{vm.vmType}</Badge>
                    ) : null}
                  </span>
                }
                value={
                  vm.manageable && vm.profile ? (
                    <SplitButton
                      size="sm"
                      variant={running ? "default" : "secondary"}
                      disabled={busy}
                      menuClassName="w-max min-w-24"
                      menuAriaLabel={`切换 ${vm.name} 状态`}
                      menu={
                        running ? (
                          <>
                            <DropdownMenuItem
                              onClick={() =>
                                setConfirm({ vm, action: "restart" })
                              }
                            >
                              <RotateCw />
                              重启
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setConfirm({ vm, action: "stop" })}
                            >
                              <Square />
                              停止
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <DropdownMenuItem
                            onClick={() => {
                              void model.action.run({
                                action: "start",
                                profile: vm.profile ?? undefined,
                              })
                            }}
                          >
                            <Play />
                            启动
                          </DropdownMenuItem>
                        )
                      }
                    >
                      {running ? "运行中" : "未运行"}
                    </SplitButton>
                  ) : (
                    <Badge variant={running ? "default" : "secondary"}>
                      {running ? "运行中" : "未运行"}
                    </Badge>
                  )
                }
                description={[
                  specs || "规格未知",
                  vm.arch ? `架构 ${vm.arch}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <div className="flex flex-col gap-2">
                  {procLine ? (
                    <p className="font-mono text-[11px] text-foreground">
                      {procLine}
                    </p>
                  ) : null}

                  <p className="text-xs text-muted-foreground">
                    {[
                      vm.diskUsedBytes !== null
                        ? `宿主机占用 ${formatBytes(vm.diskUsedBytes)}`
                        : null,
                      vm.sshPort !== null ? `SSH ${vm.sshPort}` : null,
                      vm.runtime ? `runtime ${vm.runtime}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") ||
                      (vm.kind === "qemu" ? "独立 QEMU 进程（只读）" : "—")}
                  </p>

                  {vm.kind === "colima" &&
                  vm.profile === "default" &&
                  vm.autoStart !== null ? (
                    <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2">
                      <div className="min-w-0">
                        <Label
                          htmlFor="colima-autostart"
                          className="text-xs font-medium"
                        >
                          开机自启（sh.brew.colima）
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          登录后自动启动默认 Colima。
                        </p>
                      </div>
                      <Switch
                        id="colima-autostart"
                        checked={vm.autoStart}
                        disabled={busy || model.autoStartBusy}
                        onCheckedChange={(checked) =>
                          model.setAutoStart(checked)
                        }
                      />
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {canSelectDocker ? (
                      <Button
                        size="sm"
                        variant={isActive ? "secondary" : "outline"}
                        disabled={isActive}
                        onClick={() =>
                          props.onSelectProfile(
                            vm.profile === "default"
                              ? undefined
                              : (vm.profile ?? undefined)
                          )
                        }
                      >
                        {isActive ? (
                          <>
                            <Check className="size-3.5" />
                            当前 Docker 环境
                          </>
                        ) : (
                          "管理其 Docker"
                        )}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDetail({ vm, tab: "details" })}
                    >
                      <Info className="size-3.5" />
                      详情
                    </Button>
                    {vm.availableLogs.length > 0 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDetail({ vm, tab: "logs" })}
                      >
                        <FileText className="size-3.5" />
                        日志
                      </Button>
                    ) : null}
                  </div>
                </div>
              </StatCard>
            )
          })}
        </div>
      )}

      <VmDetailDialog
        vm={detail?.vm ?? null}
        initialTab={detail?.tab}
        onClose={() => setDetail(null)}
      />

      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm ? confirmTitle(confirm) : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.action === "stop"
                ? "停止后，依赖该虚拟机的容器和服务将暂时不可用。"
                : "重启期间，正在运行的容器连接会短暂中断。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm?.action === "stop" ? "destructive" : "default"}
              onClick={() => {
                const pending = confirm
                setConfirm(null)
                if (pending?.vm.profile) {
                  void model.action.run({
                    action: pending.action,
                    profile: pending.vm.profile,
                  })
                }
              }}
            >
              {confirm?.action === "stop" ? "确认停止" : "确认重启"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
