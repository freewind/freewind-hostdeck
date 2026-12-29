import { SplitButton } from "@freewind-ui/components/split-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Item,
  ItemActions,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@freewind-ui/primitives/item"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  type ActionResponse,
  DOCKER_RESTART_POLICIES,
  type DockerContainer,
  type DockerRestartPolicy,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  actOnDockerContainer,
  updateDockerContainerRestartPolicy,
} from "@shared/client-api"
import { dockerContainerTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { useResolveActiveHostUrl } from "@web/hooks/use-active-host-url"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  Bot,
  Box,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  MonitorSmartphone,
  Package,
  Play,
  Plug,
  Power,
  RotateCw,
  Smartphone,
  Square,
  Terminal,
  Unplug,
  Wifi,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  buildUnifiedAndroidDevices,
  type UnifiedAndroidDevice,
} from "./device-list"
import {
  androidKeys,
  useAndroidAdbConnection,
  useAndroidAdbDevices,
  useAndroidAvdAction,
  useAndroidAvds,
  useAndroidNapcatContainers,
  useAndroidNapcatStatus,
  useAndroidRedroid,
  useAndroidRedroidAction,
  useAndroidRedroidVmAction,
  useAndroidScrcpyStatus,
  useStartAndroidScrcpy,
  useStartRedroidContainer,
  useStopAndroidScrcpy,
  useUpdateRedroidRestartPolicy,
  useUpdateRedroidVmAutoStart,
} from "./queries"

type DeviceFilter = "all" | "online" | "startable"

const ToolPill = ({ label, ok }: { label: string; ok: boolean }) => (
  <Badge variant={ok ? "default" : "outline"} className="gap-1">
    {ok ? (
      <CheckCircle2 className="size-3" />
    ) : (
      <XCircle className="size-3 text-muted-foreground" />
    )}
    {label}
  </Badge>
)

const kindIcon = (kind: UnifiedAndroidDevice["kind"]) => {
  switch (kind) {
    case "physical":
      return <Smartphone className="size-4 shrink-0" />
    case "tcp":
      return <Wifi className="size-4 shrink-0" />
    case "avd":
      return <Cpu className="size-4 shrink-0" />
    case "redroid":
      return <Box className="size-4 shrink-0" />
  }
}

const isAutoStartPolicy = (policy: DockerRestartPolicy): boolean =>
  policy === "always" || policy === "unless-stopped"

const formatNapcatPorts = (container: DockerContainer): string => {
  const ports = container.ports
    .map((p) =>
      p.hostPort !== null ? `:${p.hostPort}` : `:${p.containerPort}`
    )
    .filter((item, idx, arr) => arr.indexOf(item) === idx)
  return ports.length > 0 ? `端口 ${ports.join(" · ")}` : "无端口映射"
}

const RESTART_POLICY_TEXT: Record<DockerRestartPolicy, string> = {
  no: "不自启",
  always: "总是自启",
  "unless-stopped": "开机自启",
  "on-failure": "仅崩溃重启",
}

const RESTART_POLICY_DESCRIPTIONS: Record<DockerRestartPolicy, string> = {
  no: "不会自动启动，需要手动点「启动」。",
  "unless-stopped":
    "推荐：重启电脑或崩溃后自动启动；你手动点「停止」后就保持停止。",
  always: "重启电脑或容器退出后都会自动启动，即使之前手动停止过。",
  "on-failure": "只有报错退出时才重启，开机不会自动启动。",
}

type OverviewTabProps = {
  isAndroidNode?: boolean
  hostToolsReady?: boolean
  scrcpyHostId?: string
  targetHostAdbAddress?: string | null
  onOpenAdb: (serial: string | null) => void
  onOpenApps: (serial: string | null) => void
  onOpenScrcpy: (serial: string | null) => void
  onOpenTab: (tab: "adb" | "scrcpy" | "avd" | "redroid") => void
  onOpenNapcat?: (instance?: string) => void
}

export const OverviewTab = ({
  isAndroidNode = false,
  hostToolsReady = true,
  scrcpyHostId,
  targetHostAdbAddress = null,
  onOpenAdb,
  onOpenApps,
  onOpenScrcpy,
  onOpenTab,
  onOpenNapcat,
}: OverviewTabProps) => {
  const qc = useQueryClient()
  const resolveHostUrl = useResolveActiveHostUrl()
  const isDesktop = useIsDesktop()
  const [filter, setFilter] = useState<DeviceFilter>("all")

  const adbQuery = useAndroidAdbDevices()
  const scrcpyQuery = useAndroidScrcpyStatus(hostToolsReady, scrcpyHostId)
  const avdsQuery = useAndroidAvds(!isAndroidNode && hostToolsReady)
  const redroidQuery = useAndroidRedroid(!isAndroidNode && hostToolsReady)
  const napcatContainersQuery = useAndroidNapcatContainers(
    !isAndroidNode && hostToolsReady
  )
  const napcatStatusQuery = useAndroidNapcatStatus(
    !isAndroidNode && hostToolsReady
  )

  const invalidateNapcat = () => {
    void qc.invalidateQueries({ queryKey: androidKeys.napcatContainers })
    void qc.invalidateQueries({ queryKey: androidKeys.napcatStatus })
    void qc.invalidateQueries({ queryKey: ["docker"] })
  }

  const napcatContainerAction = useTaskAction<
    ActionResponse,
    { containerId: string; action: "start" | "stop" | "restart" }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerContainerTaskTarget(payload.containerId),
    run: (requestId, payload) => actOnDockerContainer(requestId, payload),
    onCompleted: (result) => {
      invalidateNapcat()
      toast.success(result.message)
    },
    onAccepted: () => invalidateNapcat(),
  })

  const napcatPolicyAction = useTaskAction<
    ActionResponse,
    { containerId: string; restartPolicy: DockerRestartPolicy }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerContainerTaskTarget(payload.containerId),
    run: (requestId, payload) =>
      updateDockerContainerRestartPolicy(requestId, payload),
    onCompleted: (result) => {
      invalidateNapcat()
      toast.success(result.message)
    },
    onAccepted: () => invalidateNapcat(),
  })

  const connMutation = useAndroidAdbConnection()
  const hostConnMutation = useAndroidAdbConnection(scrcpyHostId)
  const startScrcpy = useStartAndroidScrcpy(scrcpyHostId)
  const stopScrcpy = useStopAndroidScrcpy(scrcpyHostId)
  const avdAction = useAndroidAvdAction()
  const startRedroid = useStartRedroidContainer()
  const redroidAction = useAndroidRedroidAction()
  const redroidPolicy = useUpdateRedroidRestartPolicy()
  const vmAction = useAndroidRedroidVmAction()
  const vmAutoStart = useUpdateRedroidVmAutoStart()

  const hostScrcpySession = useMemo(() => {
    if (!targetHostAdbAddress) return null
    return (
      scrcpyQuery.data?.sessions.find(
        (item) => item.serial === targetHostAdbAddress
      ) ?? null
    )
  }, [scrcpyQuery.data?.sessions, targetHostAdbAddress])

  const allDevices = useMemo(() => {
    const list = buildUnifiedAndroidDevices({
      adbDevices: adbQuery.data?.devices ?? [],
      scrcpySessions: scrcpyQuery.data?.sessions ?? [],
      avds: isAndroidNode ? [] : (avdsQuery.data?.avds ?? []),
      redroidVm: isAndroidNode ? null : (redroidQuery.data?.vm ?? null),
      redroidContainers: isAndroidNode
        ? []
        : (redroidQuery.data?.containers ?? []),
    })
    if (!isAndroidNode || !hostScrcpySession) return list
    return list.map((item) =>
      item.scrcpySession ? item : { ...item, scrcpySession: hostScrcpySession }
    )
  }, [
    adbQuery.data?.devices,
    scrcpyQuery.data?.sessions,
    avdsQuery.data?.avds,
    redroidQuery.data?.vm,
    redroidQuery.data?.containers,
    isAndroidNode,
    hostScrcpySession,
  ])

  const filteredDevices = useMemo(() => {
    switch (filter) {
      case "online":
        return allDevices.filter((item) => item.online || item.running)
      case "startable":
        return allDevices.filter((item) => !item.running)
      default:
        return allDevices
    }
  }, [allDevices, filter])

  const napcatContainers = useMemo(() => {
    if (isAndroidNode) return []
    return (napcatContainersQuery.data?.containers ?? []).filter((item) =>
      item.name.toLowerCase().startsWith("napcat")
    )
  }, [isAndroidNode, napcatContainersQuery.data?.containers])

  const filteredNapcatContainers = useMemo(() => {
    switch (filter) {
      case "online":
        return napcatContainers.filter((item) => item.state === "running")
      case "startable":
        return napcatContainers.filter((item) => item.state !== "running")
      default:
        return napcatContainers
    }
  }, [napcatContainers, filter])

  const napcatStatus = napcatStatusQuery.data ?? null
  const totalCount = allDevices.length + napcatContainers.length
  const onlineCount =
    allDevices.filter((item) => item.online).length +
    napcatContainers.filter((item) => item.state === "running").length
  const activeFilterCount =
    allDevices.filter((d) => d.online || d.running).length +
    napcatContainers.filter((item) => item.state === "running").length
  const scrcpyCount = scrcpyQuery.data?.sessions.length ?? 0
  const startableCount =
    allDevices.filter((item) => !item.running).length +
    napcatContainers.filter((item) => item.state !== "running").length
  const visibleCount = filteredDevices.length + filteredNapcatContainers.length

  const isLoading = isAndroidNode
    ? adbQuery.isPending && scrcpyQuery.isPending
    : adbQuery.isPending &&
      scrcpyQuery.isPending &&
      avdsQuery.isPending &&
      redroidQuery.isPending

  const errors = [
    adbQuery.error ? `ADB：${adbQuery.error.message}` : null,
    scrcpyQuery.error ? `scrcpy：${scrcpyQuery.error.message}` : null,
    !isAndroidNode && avdsQuery.error
      ? `AVD：${avdsQuery.error.message}`
      : null,
    !isAndroidNode && redroidQuery.error
      ? `Redroid：${redroidQuery.error.message}`
      : null,
  ].filter((msg): msg is string => Boolean(msg))

  const scrcpyInstalled = scrcpyQuery.data?.scrcpyInstalled ?? false
  const vmRunning = !isAndroidNode && (redroidQuery.data?.vm.running ?? false)

  const quickLaunchScrcpy = async (device: UnifiedAndroidDevice) => {
    const serial =
      isAndroidNode && targetHostAdbAddress
        ? targetHostAdbAddress
        : device.adbSerial
    if (!serial) return
    if (isAndroidNode && targetHostAdbAddress) {
      const connectedOnHost = (scrcpyQuery.data?.devices ?? []).some(
        (item) =>
          item.serial === targetHostAdbAddress && item.state === "device"
      )
      if (!connectedOnHost) {
        try {
          await hostConnMutation.mutateAsync({
            action: "connect",
            address: targetHostAdbAddress,
          })
        } catch {
          return
        }
      }
    }
    startScrcpy.mutate({
      serial,
      stayAwake: true,
      turnScreenOff: false,
      noAudio: device.kind === "redroid",
      powerOffOnClose: false,
      alwaysOnTop: false,
      windowBorderless: false,
      maxSize: null,
      maxFps: null,
      videoBitRate: null,
      videoCodec: null,
      // redroid 容器的 /dev/uhid 当前为 root:root 600，shell 无权限，使用 sdk。
      keyboard: device.kind === "redroid" ? "sdk" : "uhid",
      windowTitle: device.title,
      extraArgs: "",
    })
  }

  const renderScreenCastAction = (device: UnifiedAndroidDevice) => {
    if (device.scrcpySession) {
      return (
        <Button
          size="sm"
          variant="destructive"
          disabled={stopScrcpy.isPending}
          onClick={() =>
            stopScrcpy.mutate({
              action: "stop",
              pid: device.scrcpySession?.pid ?? 0,
              force: false,
            })
          }
        >
          <Square />
          停止投屏
        </Button>
      )
    }
    if (device.online && device.adbSerial) {
      return (
        <Button
          size="sm"
          disabled={
            !scrcpyInstalled ||
            startScrcpy.isPending ||
            hostConnMutation.isPending
          }
          onClick={() => void quickLaunchScrcpy(device)}
        >
          <MonitorSmartphone />
          投屏
        </Button>
      )
    }
    return null
  }

  const renderDeviceActions = (device: UnifiedAndroidDevice) => (
    <>
      {device.online && device.adbSerial ? (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenApps(device.adbSerial)}
          >
            <Package />
            应用管理
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenAdb(device.adbSerial)}
          >
            <Terminal />
            ADB
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              onOpenScrcpy(targetHostAdbAddress ?? device.adbSerial)
            }
          >
            配置投屏
          </Button>
        </>
      ) : null}

      {!isAndroidNode &&
      device.kind === "physical" &&
      device.online &&
      device.adbSerial ? (
        <Button
          size="sm"
          variant="outline"
          disabled={connMutation.isPending}
          onClick={() =>
            connMutation.mutate({
              action: "tcpip",
              serial: device.adbSerial ?? "",
              port: 5555,
            })
          }
        >
          <Wifi />开 5555
        </Button>
      ) : null}

      {!isAndroidNode && device.kind === "tcp" && device.adbSerial ? (
        <Button
          size="sm"
          variant="outline"
          disabled={connMutation.isPending}
          onClick={() =>
            connMutation.mutate({
              action: "disconnect",
              address: device.adbSerial ?? "",
            })
          }
        >
          <Unplug />
          断开
        </Button>
      ) : null}

      {device.avd ? (
        device.avd.running ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={avdAction.isPending}
            onClick={() =>
              avdAction.mutate({
                action: "stop",
                name: device.avd?.name ?? "",
              })
            }
          >
            <Square />
            停止 AVD
          </Button>
        ) : (
          <SplitButton
            size="sm"
            disabled={avdAction.isPending}
            menuAriaLabel={`更多 ${device.title} 启动方式`}
            onClick={() =>
              avdAction.mutate({
                action: "start",
                name: device.avd?.name ?? "",
              })
            }
            menu={
              <DropdownMenuItem
                onClick={() =>
                  avdAction.mutate({
                    action: "start",
                    name: device.avd?.name ?? "",
                    headless: true,
                  })
                }
              >
                <Terminal />
                无头启动
              </DropdownMenuItem>
            }
          >
            <Play />
            启动
          </SplitButton>
        )
      ) : null}

      {device.isRedroidPlaceholder ? (
        <Button
          size="sm"
          disabled={startRedroid.isPending || vmAction.isPending}
          onClick={() =>
            startRedroid.mutate({
              id: 1,
              width: 720,
              height: 1280,
              dpi: 320,
            })
          }
        >
          <Play />
          启动 redroid-1
        </Button>
      ) : null}
    </>
  )

  const renderRedroidStateSplitButton = (device: UnifiedAndroidDevice) => {
    const redroid = device.redroid
    if (!redroid) return null
    return (
      <SplitButton
        size="sm"
        variant={redroid.running ? "default" : "secondary"}
        disabled={redroidAction.isPending || startRedroid.isPending}
        menuClassName="w-max min-w-24"
        menuAriaLabel={`切换容器 ${device.title} 状态`}
        menu={
          redroid.running ? (
            <DropdownMenuItem
              variant="destructive"
              onClick={() =>
                redroidAction.mutate({
                  action: "stop",
                  id: redroid.id,
                })
              }
            >
              <Square />
              停止
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() =>
                startRedroid.mutate({
                  id: redroid.id,
                  width: 720,
                  height: 1280,
                  dpi: 320,
                })
              }
            >
              <Play />
              启动
            </DropdownMenuItem>
          )
        }
      >
        {device.statusLabel}
      </SplitButton>
    )
  }

  const renderRedroidPolicySplitButton = (device: UnifiedAndroidDevice) => {
    const redroid = device.redroid
    if (!redroid) return null
    return (
      <SplitButton
        size="sm"
        variant={
          isAutoStartPolicy(redroid.restartPolicy) ? "secondary" : "outline"
        }
        disabled={redroidPolicy.isPending}
        menuAlign="start"
        menuClassName="w-64"
        menuAriaLabel={`修改容器 ${device.title} 自启策略`}
        menu={DOCKER_RESTART_POLICIES.map((policy) => {
          const active = redroid.restartPolicy === policy
          return (
            <DropdownMenuItem
              key={policy}
              className="flex flex-col items-start gap-0.5 py-1.5"
              onClick={() => {
                if (active) return
                redroidPolicy.mutate({
                  id: redroid.id,
                  restartPolicy: policy,
                })
              }}
            >
              <div className="flex w-full items-center gap-1.5">
                <span className="text-xs font-medium">
                  {RESTART_POLICY_TEXT[policy]}
                </span>
                {active ? <Check className="ml-auto size-3.5" /> : null}
              </div>
              <span className="whitespace-normal text-[11px] font-normal text-muted-foreground">
                {RESTART_POLICY_DESCRIPTIONS[policy]}
              </span>
            </DropdownMenuItem>
          )
        })}
      >
        {RESTART_POLICY_TEXT[redroid.restartPolicy]}
      </SplitButton>
    )
  }

  const renderNapcatStateSplitButton = (container: DockerContainer) => {
    const running = container.state === "running"
    const busy = napcatContainerAction.busy || napcatPolicyAction.busy
    return (
      <SplitButton
        size="sm"
        variant={running ? "default" : "secondary"}
        disabled={busy}
        menuClassName="w-max min-w-24"
        menuAriaLabel={`切换容器 ${container.name} 状态`}
        menu={
          running ? (
            <>
              <DropdownMenuItem
                onClick={() =>
                  void napcatContainerAction.run({
                    containerId: container.id,
                    action: "restart",
                  })
                }
              >
                <RotateCw />
                重启
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  void napcatContainerAction.run({
                    containerId: container.id,
                    action: "stop",
                  })
                }
              >
                <Square />
                停止
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem
              onClick={() =>
                void napcatContainerAction.run({
                  containerId: container.id,
                  action: "start",
                })
              }
            >
              <Play />
              启动
            </DropdownMenuItem>
          )
        }
      >
        {running ? "运行中" : "已停止"}
      </SplitButton>
    )
  }

  const renderNapcatPolicySplitButton = (container: DockerContainer) => {
    const busy = napcatContainerAction.busy || napcatPolicyAction.busy
    return (
      <SplitButton
        size="sm"
        variant={
          isAutoStartPolicy(container.restartPolicy) ? "secondary" : "outline"
        }
        disabled={busy}
        menuAlign="start"
        menuClassName="w-64"
        menuAriaLabel={`修改容器 ${container.name} 自启策略`}
        menu={DOCKER_RESTART_POLICIES.map((policy) => {
          const active = container.restartPolicy === policy
          return (
            <DropdownMenuItem
              key={policy}
              className="flex flex-col items-start gap-0.5 py-1.5"
              onClick={() => {
                if (active) return
                void napcatPolicyAction.run({
                  containerId: container.id,
                  restartPolicy: policy,
                })
              }}
            >
              <div className="flex w-full items-center gap-1.5">
                <span className="text-xs font-medium">
                  {RESTART_POLICY_TEXT[policy]}
                </span>
                {active ? <Check className="ml-auto size-3.5" /> : null}
              </div>
              <span className="whitespace-normal text-[11px] font-normal text-muted-foreground">
                {RESTART_POLICY_DESCRIPTIONS[policy]}
              </span>
            </DropdownMenuItem>
          )
        })}
      >
        {RESTART_POLICY_TEXT[container.restartPolicy]}
      </SplitButton>
    )
  }

  const renderNapcatScreenSlot = () =>
    napcatStatus?.webUiUrl ? (
      <Button
        size="sm"
        variant="outline"
        render={
          <a
            href={resolveHostUrl(napcatStatus.webUiUrl)}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink />
            WebUI
          </a>
        }
      />
    ) : (
      <span className="text-xs text-muted-foreground">—</span>
    )

  const renderNapcatActions = (container: DockerContainer) =>
    onOpenNapcat ? (
      <Button
        size="sm"
        variant="outline"
        onClick={() => onOpenNapcat(container.name)}
      >
        <Bot />
        控制台
      </Button>
    ) : null

  return (
    <div className="flex flex-col gap-3">
      {errors.length > 0 ? (
        <Alert variant="destructive">
          <AlertTitle>部分设备状态读取失败</AlertTitle>
          <AlertDescription className="flex flex-col gap-1 text-xs">
            {errors.map((err) => (
              <span key={err}>{err}</span>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <ToolPill label="adb" ok={adbQuery.data?.adbInstalled ?? false} />
          <ToolPill
            label={
              scrcpyQuery.data?.scrcpyVersion
                ? `scrcpy ${scrcpyQuery.data.scrcpyVersion}`
                : "scrcpy"
            }
            ok={scrcpyInstalled}
          />
          {!isAndroidNode ? (
            <>
              <ToolPill
                label="emulator"
                ok={avdsQuery.data?.emulatorInstalled ?? false}
              />
              <ToolPill
                label="加速"
                ok={avdsQuery.data?.accelAvailable ?? false}
              />
              <ToolPill
                label="limactl"
                ok={redroidQuery.data?.vm.limaInstalled ?? false}
              />
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>设备 {totalCount}</span>
          <span>·</span>
          <span>在线 {onlineCount}</span>
          <span>·</span>
          <span>投屏 {scrcpyCount}</span>
          {!isAndroidNode &&
          redroidQuery.data?.vm.exists &&
          redroidQuery.data.vm.autoStart !== null ? (
            <Button
              size="sm"
              variant={redroidQuery.data.vm.autoStart ? "secondary" : "outline"}
              disabled={vmAutoStart.isPending}
              onClick={() =>
                vmAutoStart.mutate({
                  enabled: !redroidQuery.data?.vm.autoStart,
                })
              }
            >
              {redroidQuery.data.vm.autoStart
                ? "Lima 自启已开"
                : "开启 Lima 自启"}
            </Button>
          ) : null}
          {vmRunning ? (
            <Button
              size="sm"
              variant="outline"
              disabled={vmAction.isPending}
              onClick={() => vmAction.mutate("stop")}
            >
              <Power />
              停止 Redroid VM
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={filter === "all" ? "default" : "outline"}
          onClick={() => setFilter("all")}
        >
          全部（{totalCount}）
        </Button>
        <Button
          size="sm"
          variant={filter === "online" ? "default" : "outline"}
          onClick={() => setFilter("online")}
        >
          活跃 / 在线（{activeFilterCount}）
        </Button>
        <Button
          size="sm"
          variant={filter === "startable" ? "default" : "outline"}
          onClick={() => setFilter("startable")}
        >
          未启动 / 可连接（{startableCount}）
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => onOpenTab("adb")}>
            <Plug />
            连接无线设备
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : visibleCount === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>当前筛选下没有 Android 设备</EmptyTitle>
            <EmptyDescription>
              插入 USB
              设备、在「ADB」连接无线地址，或前往「AVD」「Redroid」创建与启动实例。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <div className="min-w-0 overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>设备</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">类型</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">状态</TableHead>
                <TableHead>信息</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap">投屏</TableHead>
                <TableHead className="w-[1%] whitespace-nowrap text-right">
                  操作
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredDevices.map((device) => (
                <TableRow key={device.key}>
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-2">
                      {kindIcon(device.kind)}
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {device.title}
                        </div>
                        <div className="truncate font-mono text-xs text-muted-foreground">
                          {device.subtitle}
                        </div>
                        {device.adbState === "unauthorized" ? (
                          <p className="mt-0.5 text-xs text-destructive">
                            未授权，请在屏幕上点击「允许 USB 调试」。
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    <Badge variant="outline">{device.kindLabel}</Badge>
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {device.redroid ? (
                        <>
                          {renderRedroidStateSplitButton(device)}
                          {renderRedroidPolicySplitButton(device)}
                        </>
                      ) : (
                        <Badge variant={device.statusVariant}>
                          {device.statusLabel}
                        </Badge>
                      )}
                      {device.scrcpySession ? (
                        <Badge variant="default">
                          投屏中 · PID {device.scrcpySession.pid}
                        </Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {device.specs.length > 0 ? (
                      <span className="break-words">
                        {device.specs.join(" · ")}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    {renderScreenCastAction(device) ?? (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="w-[1%] whitespace-nowrap">
                    <div className="flex min-w-max justify-end gap-1.5">
                      {renderDeviceActions(device)}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {filteredNapcatContainers.map((container) => {
                const running = container.state === "running"
                const rowStatus =
                  napcatStatus?.instance === container.name
                    ? napcatStatus
                    : null
                const accountLabel =
                  rowStatus?.selfId && running
                    ? `${rowStatus.nickname ?? "QQ"} (${rowStatus.selfId})`
                    : container.image
                return (
                  <TableRow key={`napcat:${container.id}`}>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2">
                        <Bot className="size-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {container.displayName ?? container.name}
                          </div>
                          <div className="truncate font-mono text-xs text-muted-foreground">
                            {container.displayName
                              ? `${container.name} · ${accountLabel}`
                              : accountLabel}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <Badge variant="outline">QQ 机器人</Badge>
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderNapcatStateSplitButton(container)}
                        {running && rowStatus ? (
                          <Badge
                            variant={
                              rowStatus.connected ? "secondary" : "outline"
                            }
                          >
                            {rowStatus.connected
                              ? "OneBot 在线"
                              : "OneBot 未连"}
                          </Badge>
                        ) : null}
                        {renderNapcatPolicySplitButton(container)}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <span className="break-words">
                        {[
                          "Docker 容器",
                          formatNapcatPorts(container),
                          rowStatus?.wsConnected && running
                            ? "WS 监听中"
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      {rowStatus?.webUiUrl ? (
                        renderNapcatScreenSlot()
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="w-[1%] whitespace-nowrap">
                      <div className="flex min-w-max justify-end gap-1.5">
                        {renderNapcatActions(container)}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <ItemGroup className="min-w-0">
          {filteredDevices.map((device) => (
            <Item
              key={device.key}
              variant="outline"
              className="min-w-0 flex-col items-stretch gap-2 overflow-hidden"
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {kindIcon(device.kind)}
                  <div className="min-w-0">
                    <ItemTitle className="truncate">{device.title}</ItemTitle>
                    <ItemDescription className="truncate font-mono text-xs">
                      {device.subtitle}
                    </ItemDescription>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  <Badge variant="outline">{device.kindLabel}</Badge>
                  {device.redroid ? (
                    <>
                      {renderRedroidStateSplitButton(device)}
                      {renderRedroidPolicySplitButton(device)}
                    </>
                  ) : (
                    <Badge variant={device.statusVariant}>
                      {device.statusLabel}
                    </Badge>
                  )}
                  {device.scrcpySession ? (
                    <Badge variant="default">
                      投屏中 · PID {device.scrcpySession.pid}
                    </Badge>
                  ) : null}
                </div>
              </div>
              {device.specs.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {device.specs.join(" · ")}
                </p>
              ) : null}
              {device.adbState === "unauthorized" ? (
                <p className="text-xs text-destructive">
                  设备尚未授权，请在屏幕上点击「允许 USB 调试」。
                </p>
              ) : null}
              <ItemActions className="flex-wrap gap-1.5">
                {renderScreenCastAction(device)}
                {renderDeviceActions(device)}
              </ItemActions>
            </Item>
          ))}
          {filteredNapcatContainers.map((container) => {
            const running = container.state === "running"
            const rowStatus =
              napcatStatus?.instance === container.name ? napcatStatus : null
            const accountLabel =
              rowStatus?.selfId && running
                ? `${rowStatus.nickname ?? "QQ"} (${rowStatus.selfId})`
                : container.image
            return (
              <Item
                key={`napcat:${container.id}`}
                variant="outline"
                className="min-w-0 flex-col items-stretch gap-2 overflow-hidden"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Bot className="size-4 shrink-0" />
                    <div className="min-w-0">
                      <ItemTitle className="truncate">
                        {container.displayName ?? container.name}
                      </ItemTitle>
                      <ItemDescription className="truncate font-mono text-xs">
                        {container.displayName
                          ? `${container.name} · ${accountLabel}`
                          : accountLabel}
                      </ItemDescription>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <Badge variant="outline">QQ 机器人</Badge>
                    {renderNapcatStateSplitButton(container)}
                    {renderNapcatPolicySplitButton(container)}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {["Docker 容器", formatNapcatPorts(container)].join(" · ")}
                </p>
                <ItemActions className="flex-wrap gap-1.5">
                  {rowStatus?.webUiUrl ? renderNapcatScreenSlot() : null}
                  {renderNapcatActions(container)}
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
      )}
    </div>
  )
}
