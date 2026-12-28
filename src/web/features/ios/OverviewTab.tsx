import { CopyButton } from "@freewind-ui/components/copy-button"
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Progress } from "@freewind-ui/primitives/progress"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type {
  IosDevice,
  IosDeviceInput,
  IosDeviceProbeResult,
  IosEnvironment,
} from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import {
  BatteryCharging,
  BatteryFull,
  Cpu,
  HardDrive,
  KeyRound,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  TriangleAlert,
  Wifi,
  WifiOff,
} from "lucide-react"
import { useState } from "react"
import { DeviceFormDialog } from "./DeviceFormDialog"
import {
  useCreateIosDevice,
  useDeleteIosDevice,
  useIosDeviceInfo,
  useProbeAllIosDevices,
  useUpdateIosDevice,
} from "./queries"

type OverviewTabProps = {
  environment: IosEnvironment | undefined
  devices: IosDevice[]
  selectedDevice: IosDevice | null
  probeMap: Record<string, IosDeviceProbeResult>
  onSelectDevice: (id: string) => void
  onProbeResults: (results: IosDeviceProbeResult[]) => void
  onOpenTab: (
    tab:
      | "screen"
      | "control"
      | "apps"
      | "system"
      | "network"
      | "files"
      | "terminal"
  ) => void
}

const CapabilityBadge = ({
  label,
  ready,
}: {
  label: string
  ready: boolean
}) => (
  <Badge
    variant={ready ? "secondary" : "outline"}
    className={`font-mono text-[11px] ${ready ? "" : "opacity-50"}`}
  >
    {label}
  </Badge>
)

export const OverviewTab = ({
  environment,
  devices,
  selectedDevice,
  probeMap,
  onSelectDevice,
  onProbeResults,
  onOpenTab,
}: OverviewTabProps) => {
  const probeAllMutation = useProbeAllIosDevices()
  const createMutation = useCreateIosDevice()
  const updateMutation = useUpdateIosDevice()
  const deleteMutation = useDeleteIosDevice()
  const infoQuery = useIosDeviceInfo(selectedDevice?.id ?? null, true)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingDevice, setEditingDevice] = useState<IosDevice | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<IosDevice | null>(null)

  const handleProbeAll = async () => {
    const res = await probeAllMutation.mutateAsync()
    onProbeResults(res.results)
  }

  const handleOpenAdd = () => {
    setEditingDevice(null)
    setDialogOpen(true)
  }

  const handleOpenEdit = (device: IosDevice) => {
    setEditingDevice(device)
    setDialogOpen(true)
  }

  const handleSubmitDevice = async (payload: IosDeviceInput) => {
    if (editingDevice) {
      await updateMutation.mutateAsync({ id: editingDevice.id, body: payload })
    } else {
      const created = await createMutation.mutateAsync(payload)
      onSelectDevice(created.id)
    }
    setDialogOpen(false)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    await deleteMutation.mutateAsync(deleteTarget.id)
    setDeleteTarget(null)
  }

  const info = infoQuery.data
  const sshCommand = selectedDevice
    ? selectedDevice.sshAlias
      ? `ssh ${selectedDevice.sshAlias}`
      : `ssh ${selectedDevice.port !== 22 ? `-p ${selectedDevice.port} ` : ""}${selectedDevice.username}@${selectedDevice.host}`
    : ""

  return (
    <div className="space-y-4">
      {/* 顶部操作与 SSH 环境 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge
            variant={environment?.sshInstalled ? "secondary" : "destructive"}
          >
            <KeyRound aria-hidden="true" />
            SSH {environment?.sshInstalled ? "就绪" : "缺失"}
          </Badge>
          {environment?.defaultKeyExists ? (
            <Badge variant="outline" className="font-mono">
              id_ed25519
            </Badge>
          ) : (
            <Badge variant="outline" className="text-amber-600">
              未检测到 ~/.ssh/id_ed25519
            </Badge>
          )}
          <span className="hidden sm:inline">
            运行节点：{environment?.platform ?? "—"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={probeAllMutation.isPending || devices.length === 0}
            onClick={() => void handleProbeAll()}
          >
            <Radar aria-hidden="true" />
            {probeAllMutation.isPending ? "探测中…" : "探测全部在线"}
          </Button>
          <Button size="sm" onClick={handleOpenAdd}>
            <Plus aria-hidden="true" />
            添加设备
          </Button>
        </div>
      </div>

      {/* 设备卡片列表 */}
      {devices.length === 0 ? (
        <Alert>
          <Terminal aria-hidden="true" />
          <AlertTitle>还没有配置 iOS 设备</AlertTitle>
          <AlertDescription>
            点击「添加设备」录入已越狱的 iPhone / iPad 的 IP 与 SSH 免密信息。
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {devices.map((device) => {
            const probe = probeMap[device.id]
            const isSelected = selectedDevice?.id === device.id
            return (
              <Card
                key={device.id}
                size="sm"
                className={`cursor-pointer transition-colors ${
                  isSelected
                    ? "border-primary ring-1 ring-primary/40"
                    : "hover:border-muted-foreground/40"
                }`}
                onClick={() => onSelectDevice(device.id)}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex flex-wrap items-center gap-1.5 text-sm">
                        <span className="truncate">{device.name}</span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {probe?.jailbreakType &&
                          probe.jailbreakType !== "unknown"
                            ? probe.jailbreakType
                            : device.jailbreakType}
                        </Badge>
                        {device.vncEngine !== "none" && device.vncPort ? (
                          <Badge
                            variant="secondary"
                            className="font-mono text-[11px]"
                          >
                            VNC :{device.vncPort}
                          </Badge>
                        ) : null}
                      </CardTitle>
                      <CardDescription className="mt-0.5 font-mono text-xs">
                        {device.username}@{device.host}
                        {device.port !== 22 ? `:${device.port}` : ""}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`编辑 ${device.name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleOpenEdit(device)
                        }}
                      >
                        <Pencil aria-hidden="true" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`删除 ${device.name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeleteTarget(device)
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {probe ? (
                      probe.online ? (
                        <Badge variant="default" className="gap-1">
                          <Wifi className="size-3" aria-hidden="true" />
                          在线 {probe.latencyMs ?? 0}ms
                        </Badge>
                      ) : (
                        <Badge variant="destructive" className="gap-1">
                          <WifiOff className="size-3" aria-hidden="true" />
                          离线
                        </Badge>
                      )
                    ) : (
                      <Badge variant="outline">未探测</Badge>
                    )}
                    {probe?.batteryPercent !== null &&
                    probe?.batteryPercent !== undefined ? (
                      <Badge variant="secondary" className="gap-1 font-mono">
                        {probe.isCharging ? (
                          <BatteryCharging className="size-3" />
                        ) : (
                          <BatteryFull className="size-3" />
                        )}
                        {probe.batteryPercent}%
                      </Badge>
                    ) : null}
                  </div>
                  <div className="text-muted-foreground">
                    {[
                      probe?.model ?? device.modelHint,
                      probe?.iosVersion
                        ? `iOS ${probe.iosVersion}`
                        : device.osHint,
                      probe?.hostname,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </div>
                  {probe && !probe.online && probe.error ? (
                    <div className="line-clamp-2 text-destructive">
                      {probe.error}
                    </div>
                  ) : device.notes ? (
                    <div className="line-clamp-2 text-muted-foreground">
                      {device.notes}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* 当前选中设备的详细信息 */}
      {selectedDevice ? (
        <div className="space-y-4">
          <Card size="sm">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">
                    {selectedDevice.name} · 实时档案
                  </CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-2 font-mono text-xs">
                    <span>{sshCommand}</span>
                    <CopyButton value={sshCommand} />
                    {info ? (
                      <span className="font-sans">
                        · 采样耗时 {info.latencyMs}ms ·{" "}
                        {new Date(info.sampledAt).toLocaleTimeString("zh-CN")}
                      </span>
                    ) : null}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="default"
                    onClick={() => onOpenTab("screen")}
                  >
                    远程屏幕
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenTab("control")}
                  >
                    系统控制
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenTab("network")}
                  >
                    网络端口
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenTab("apps")}
                  >
                    应用/包
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenTab("files")}
                  >
                    文件管理
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={infoQuery.isFetching}
                    onClick={() => void infoQuery.refetch()}
                  >
                    <RefreshCw
                      className={infoQuery.isFetching ? "animate-spin" : ""}
                      aria-hidden="true"
                    />
                    刷新
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {infoQuery.isLoading ? (
                <div className="grid gap-3 md:grid-cols-3">
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : infoQuery.isError ? (
                <Alert variant="destructive">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>无法连接到 {selectedDevice.name}</AlertTitle>
                  <AlertDescription>
                    {describeError(infoQuery.error)}
                    <div className="mt-1 text-xs">
                      请确认设备处于唤醒且已连入局域网 Wi-Fi、越狱与 OpenSSH
                      服务已启动，且当前 HostDeck 运行机器已配置免密私钥（
                      {selectedDevice.identityFile ?? "~/.ssh/id_ed25519"}）。
                    </div>
                  </AlertDescription>
                </Alert>
              ) : info ? (
                <>
                  {/* 关键资源卡片 */}
                  <div className="grid gap-3 md:grid-cols-3">
                    {/* 电池健康 */}
                    <div className="space-y-2 rounded-md border p-3 text-xs">
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1.5">
                          {info.battery.isCharging ? (
                            <BatteryCharging className="size-4 text-emerald-500" />
                          ) : (
                            <BatteryFull className="size-4" />
                          )}
                          电池与健康
                        </span>
                        <span className="font-mono text-sm">
                          {info.battery.currentCapacity ?? "—"}%
                        </span>
                      </div>
                      <Progress value={info.battery.currentCapacity ?? 0} />
                      <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-muted-foreground">
                        <span>
                          状态：
                          {info.battery.isCharging
                            ? "充电中"
                            : info.battery.externalConnected
                              ? "已接电源"
                              : "电池供电"}
                        </span>
                        <span>循环：{info.battery.cycleCount ?? "—"} 次</span>
                        <span>
                          健康度：
                          {info.battery.healthPercent !== null
                            ? `${info.battery.healthPercent}%`
                            : "—"}
                        </span>
                        <span>
                          电压：
                          {info.battery.voltageMv !== null
                            ? `${info.battery.voltageMv} mV`
                            : "—"}
                        </span>
                        <span className="col-span-2 font-mono">
                          容量：{info.battery.rawMaxCapacityMah ?? "—"} /{" "}
                          {info.battery.designCapacityMah ?? "—"} mAh
                        </span>
                      </div>
                    </div>

                    {/* 内存状态 */}
                    <div className="space-y-2 rounded-md border p-3 text-xs">
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1.5">
                          <Cpu className="size-4" />
                          内存使用
                        </span>
                        <span className="font-mono text-sm">
                          {info.memory.usedPercent ?? "—"}%
                        </span>
                      </div>
                      <Progress value={info.memory.usedPercent ?? 0} />
                      <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-muted-foreground">
                        <span>
                          总计：
                          {info.memory.totalBytes
                            ? formatBytes(info.memory.totalBytes)
                            : "—"}
                        </span>
                        <span>
                          活跃：
                          {info.memory.activeBytes
                            ? formatBytes(info.memory.activeBytes)
                            : "—"}
                        </span>
                        <span>
                          联动：
                          {info.memory.wiredBytes
                            ? formatBytes(info.memory.wiredBytes)
                            : "—"}
                        </span>
                        <span>
                          压缩：
                          {info.memory.compressedBytes
                            ? formatBytes(info.memory.compressedBytes)
                            : "—"}
                        </span>
                        <span>
                          空闲：
                          {info.memory.freeBytes
                            ? formatBytes(info.memory.freeBytes)
                            : "—"}
                        </span>
                        <span>核心：{info.cpuCores ?? "—"} 核</span>
                      </div>
                    </div>

                    {/* 存储挂载 */}
                    <div className="space-y-2 rounded-md border p-3 text-xs">
                      <div className="flex items-center justify-between font-medium">
                        <span className="flex items-center gap-1.5">
                          <HardDrive className="size-4" />
                          存储分区
                        </span>
                        <span className="text-muted-foreground">
                          {info.disks.length} 个挂载
                        </span>
                      </div>
                      <div className="space-y-2">
                        {info.disks.slice(0, 4).map((disk) => (
                          <div key={disk.mountPoint} className="space-y-1">
                            <div className="flex items-center justify-between font-mono">
                              <span className="truncate">
                                {disk.mountPoint}
                              </span>
                              <span>
                                {disk.used} / {disk.size} ({disk.capacity})
                              </span>
                            </div>
                            <Progress value={disk.capacityPercent ?? 0} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 硬件与标识 */}
                  <div className="grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <div className="text-muted-foreground">主机名 / 名称</div>
                      <div className="font-mono">
                        {info.hostname ?? "—"}
                        {info.deviceName ? ` (${info.deviceName})` : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">型号 / 区域</div>
                      <div className="font-mono">
                        {[info.productType, info.modelNumber, info.regionInfo]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">系统 / Build</div>
                      <div className="font-mono">
                        {info.iosVersion ?? "—"}
                        {info.buildVersion ? ` (${info.buildVersion})` : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">越狱环境</div>
                      <div className="font-mono">
                        {info.jailbreakType} ({info.jailbreakRoot})
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">
                        运行时间 / 负载
                      </div>
                      <div className="font-mono">
                        {info.uptime ?? "—"}
                        {info.loadAverage ? ` · ${info.loadAverage}` : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">序列号 / ECID</div>
                      <div className="font-mono break-all">
                        {info.serialNumber ?? "—"}
                        {info.ecid ? ` · ${info.ecid}` : ""}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-muted-foreground">UDID</div>
                      <div className="flex items-center gap-1.5 font-mono break-all">
                        <span>{info.udid ?? "—"}</span>
                        {info.udid ? <CopyButton value={info.udid} /> : null}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">已装 dpkg 包</div>
                      <div className="font-mono">
                        {info.installedPackageCount ?? "—"} 个
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">APT 源目录</div>
                      <div className="font-mono break-all">
                        {info.aptSourcesDir}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">崩溃日志</div>
                      <div className="font-mono">
                        {info.crashLogCount ?? "—"} 份
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">蓝牙 MAC</div>
                      <div className="font-mono">
                        {info.bluetoothAddress ?? "—"}
                      </div>
                    </div>
                  </div>

                  {/* 工具能力矩阵 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <ShieldCheck className="size-3.5" />
                      已探测到的越狱控制工具
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <CapabilityBadge
                        label="uiopen"
                        ready={info.capabilities.uiopen}
                      />
                      <CapabilityBadge
                        label="uialert"
                        ready={info.capabilities.uialert}
                      />
                      <CapabilityBadge
                        label="sbreload"
                        ready={info.capabilities.sbreload}
                      />
                      <CapabilityBadge
                        label="uicache"
                        ready={info.capabilities.uicache}
                      />
                      <CapabilityBadge
                        label="ldrestart"
                        ready={info.capabilities.ldrestart}
                      />
                      <CapabilityBadge
                        label="reboot"
                        ready={info.capabilities.reboot}
                      />
                      <CapabilityBadge
                        label="jbctl"
                        ready={info.capabilities.jbctl}
                      />
                      <CapabilityBadge
                        label="apt-get"
                        ready={info.capabilities.apt}
                      />
                      <CapabilityBadge
                        label="dpkg-query"
                        ready={info.capabilities.dpkg}
                      />
                      <CapabilityBadge
                        label="launchctl"
                        ready={info.capabilities.launchctl}
                      />
                      <CapabilityBadge
                        label="mgask"
                        ready={info.capabilities.mgask}
                      />
                      <CapabilityBadge
                        label="ioreg"
                        ready={info.capabilities.ioreg}
                      />
                      <CapabilityBadge
                        label="ifconfig"
                        ready={info.capabilities.ifconfig}
                      />
                      <CapabilityBadge
                        label="netstat"
                        ready={info.capabilities.netstat}
                      />
                      <CapabilityBadge
                        label="route"
                        ready={info.capabilities.route}
                      />
                      <CapabilityBadge
                        label="arp"
                        ready={info.capabilities.arp}
                      />
                      <CapabilityBadge
                        label="plutil"
                        ready={info.capabilities.plutil}
                      />
                      <CapabilityBadge
                        label="sqlite3"
                        ready={info.capabilities.sqlite3}
                      />
                      <CapabilityBadge
                        label="curl"
                        ready={info.capabilities.curl}
                      />
                      <CapabilityBadge
                        label="jq"
                        ready={info.capabilities.jq}
                      />
                      <CapabilityBadge
                        label="zip"
                        ready={info.capabilities.zip}
                      />
                      <CapabilityBadge
                        label="unzip"
                        ready={info.capabilities.unzip}
                      />
                    </div>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <DeviceFormDialog
        key={editingDevice?.id ?? (dialogOpen ? "new" : "closed")}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        device={editingDevice}
        submitting={createMutation.isPending || updateMutation.isPending}
        onSubmit={handleSubmitDevice}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              移除设备「{deleteTarget?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              仅从 HostDeck 列表移除 SSH
              连接配置及命令历史，不会对设备本身做任何修改。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmDelete()}>
              确认移除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
