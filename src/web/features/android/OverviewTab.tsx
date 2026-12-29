import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Box,
  CheckCircle2,
  Cpu,
  MonitorSmartphone,
  Package,
  Play,
  Plug,
  Power,
  Smartphone,
  Square,
  Terminal,
  Unplug,
  Wifi,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  buildUnifiedAndroidDevices,
  type UnifiedAndroidDevice,
} from "./device-list"
import {
  useAndroidAdbConnection,
  useAndroidAdbDevices,
  useAndroidAvdAction,
  useAndroidAvds,
  useAndroidRedroid,
  useAndroidRedroidAction,
  useAndroidRedroidVmAction,
  useAndroidScrcpyStatus,
  useStartAndroidScrcpy,
  useStartRedroidContainer,
  useStopAndroidScrcpy,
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

type OverviewTabProps = {
  isAndroidNode?: boolean
  hostToolsReady?: boolean
  scrcpyHostId?: string
  targetHostAdbAddress?: string | null
  onOpenAdb: (serial: string | null) => void
  onOpenApps: (serial: string | null) => void
  onOpenScrcpy: (serial: string | null) => void
  onOpenTab: (tab: "adb" | "scrcpy" | "avd" | "redroid") => void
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
}: OverviewTabProps) => {
  const [filter, setFilter] = useState<DeviceFilter>("all")

  const adbQuery = useAndroidAdbDevices()
  const scrcpyQuery = useAndroidScrcpyStatus(hostToolsReady, scrcpyHostId)
  const avdsQuery = useAndroidAvds(!isAndroidNode && hostToolsReady)
  const redroidQuery = useAndroidRedroid(!isAndroidNode && hostToolsReady)

  const connMutation = useAndroidAdbConnection()
  const hostConnMutation = useAndroidAdbConnection(scrcpyHostId)
  const startScrcpy = useStartAndroidScrcpy(scrcpyHostId)
  const stopScrcpy = useStopAndroidScrcpy(scrcpyHostId)
  const avdAction = useAndroidAvdAction()
  const startRedroid = useStartRedroidContainer()
  const redroidAction = useAndroidRedroidAction()
  const vmAction = useAndroidRedroidVmAction()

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

  const onlineCount = allDevices.filter((item) => item.online).length
  const scrcpyCount = scrcpyQuery.data?.sessions.length ?? 0
  const startableCount = allDevices.filter((item) => !item.running).length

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
          <span>设备 {allDevices.length}</span>
          <span>·</span>
          <span>在线 {onlineCount}</span>
          <span>·</span>
          <span>投屏 {scrcpyCount}</span>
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
          全部（{allDevices.length}）
        </Button>
        <Button
          size="sm"
          variant={filter === "online" ? "default" : "outline"}
          onClick={() => setFilter("online")}
        >
          活跃 / 在线（{allDevices.filter((d) => d.online || d.running).length}
          ）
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
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : filteredDevices.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>当前筛选下没有 Android 设备</EmptyTitle>
            <EmptyDescription>
              插入 USB
              设备、在「ADB」连接无线地址，或前往「AVD」「Redroid」创建与启动实例。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredDevices.map((device) => (
            <Card key={device.key} className="min-w-0">
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2 text-base">
                    {kindIcon(device.kind)}
                    <span className="truncate">{device.title}</span>
                  </CardTitle>
                  <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                    {device.subtitle}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  <Badge variant="outline">{device.kindLabel}</Badge>
                  <Badge variant={device.statusVariant}>
                    {device.statusLabel}
                  </Badge>
                  {device.scrcpySession ? (
                    <Badge variant="default">
                      投屏中 · PID {device.scrcpySession.pid}
                    </Badge>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {device.specs.length > 0 ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {device.specs.map((spec) => (
                      <span key={spec}>{spec}</span>
                    ))}
                  </div>
                ) : null}

                {device.adbState === "unauthorized" ? (
                  <p className="text-xs text-destructive">
                    设备尚未授权，请在屏幕上点击「允许 USB 调试」。
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {/* 投屏快捷操作 */}
                  {device.scrcpySession ? (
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
                  ) : device.online && device.adbSerial ? (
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
                  ) : null}

                  {/* ADB 快捷入口 */}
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

                  {/* USB 一键开 5555 */}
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

                  {/* TCP 断开 */}
                  {!isAndroidNode &&
                  device.kind === "tcp" &&
                  device.adbSerial ? (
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

                  {/* AVD 启停 */}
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
                      <>
                        <Button
                          size="sm"
                          disabled={avdAction.isPending}
                          onClick={() =>
                            avdAction.mutate({
                              action: "start",
                              name: device.avd?.name ?? "",
                            })
                          }
                        >
                          <Play />
                          启动
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={avdAction.isPending}
                          onClick={() =>
                            avdAction.mutate({
                              action: "start",
                              name: device.avd?.name ?? "",
                              headless: true,
                            })
                          }
                        >
                          无头启动
                        </Button>
                      </>
                    )
                  ) : null}

                  {/* Redroid 启停 */}
                  {device.redroid ? (
                    device.redroid.running ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={redroidAction.isPending}
                        onClick={() =>
                          redroidAction.mutate({
                            action: "stop",
                            id: device.redroid?.id ?? 1,
                          })
                        }
                      >
                        <Square />
                        停止容器
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={startRedroid.isPending}
                        onClick={() =>
                          startRedroid.mutate({
                            id: device.redroid?.id ?? 1,
                            width: 720,
                            height: 1280,
                            dpi: 320,
                          })
                        }
                      >
                        <Play />
                        启动容器
                      </Button>
                    )
                  ) : device.isRedroidPlaceholder ? (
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
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
