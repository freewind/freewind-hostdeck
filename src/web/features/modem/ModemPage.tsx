import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type {
  ModemDhcpStaticBinding,
  ModemFirewallLevel,
  ModemTemperatureSensor,
  ModemWanConnection,
} from "@shared/api-contract"
import {
  Cable,
  ExternalLink,
  Eye,
  EyeOff,
  Lightbulb,
  Pencil,
  Pin,
  Plus,
  Power,
  Router,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Thermometer,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useModem } from "./queries"

const FIREWALL_LEVEL_LABELS: Record<ModemFirewallLevel, string> = {
  off: "关闭",
  on: "开启（标准）",
  dos: "开启（含 DoS 保护）",
}

const ROLE_LABELS: Record<"telecomadmin" | "useradmin" | "unknown", string> = {
  telecomadmin: "超级管理员",
  useradmin: "普通用户",
  unknown: "未知角色",
}

const formatDuration = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return "—"
  }
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const parts: string[] = []
  if (days > 0) parts.push(`${days} 天`)
  if (hours > 0 || days > 0) parts.push(`${hours} 小时`)
  parts.push(`${minutes} 分钟`)
  return parts.join(" ")
}

const formatBytes = (raw: string | null): string => {
  if (!raw) return "—"
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0) return raw
  const units = ["B", "KB", "MB", "GB", "TB"]
  let value = num
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`
}

const getOpticalRxLevel = (
  rxPowerDbm: string | null
): "ok" | "warn" | "critical" => {
  if (!rxPowerDbm) return "ok"
  const val = Number.parseFloat(rxPowerDbm)
  if (!Number.isFinite(val)) return "ok"
  if (val <= -27.5) return "critical"
  if (val <= -26.5) return "warn"
  return "ok"
}

const formatTimestamp = (ms: number): string =>
  new Date(ms).toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })

const formatLastChanged = (iso: string): string => {
  if (!iso) return "—"
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Date(ms).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

const isTempHigh = (sensor: ModemTemperatureSensor): boolean =>
  sensor.currentC !== null &&
  sensor.warnThresholdC !== null &&
  sensor.currentC >= sensor.warnThresholdC

const TemperatureItem = ({
  label,
  sensor,
}: {
  label: string
  sensor: ModemTemperatureSensor
}) => {
  const high = isTempHigh(sensor)
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={`font-mono text-sm ${high ? "font-semibold text-destructive" : ""}`}
      >
        {sensor.currentC !== null ? `${sensor.currentC} ℃` : "—"}
      </div>
      {sensor.warnThresholdC !== null || sensor.alarmThresholdC !== null ? (
        <div className="font-mono text-[11px] text-muted-foreground">
          阈值 {sensor.warnThresholdC ?? "—"} / {sensor.alarmThresholdC ?? "—"}{" "}
          ℃
        </div>
      ) : null}
    </div>
  )
}

type PendingAction =
  | { kind: "reboot" }
  | { kind: "ipv6-fw"; nextEnabled: boolean }
  | { kind: "ipv4-fw"; nextLevel: ModemFirewallLevel }
  | { kind: "delete-dhcp"; binding: ModemDhcpStaticBinding }
  | null

type DhcpDialogState = {
  mode: "add" | "edit"
  domain?: string
  ipAddress: string
  macAddress: string
} | null

const WanCard = ({ item }: { item: ModemWanConnection }) => {
  const connected = item.status === "Connected"
  const isBridge = item.mode.toLowerCase().includes("bridge")
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{item.name}</CardTitle>
          <Badge variant={connected ? "secondary" : "outline"}>
            {connected ? "已连接" : item.status || "未连接"}
          </Badge>
          <Badge variant="outline">{item.serviceList || "未分类"}</Badge>
          <Badge variant="outline">{item.protocol}</Badge>
          <Badge variant="outline">{isBridge ? "桥接" : "路由"}</Badge>
          {item.vlanId ? (
            <Badge variant="outline" className="font-mono">
              VLAN {item.vlanId}
            </Badge>
          ) : null}
        </div>
        {item.lastError && item.lastError !== "ERROR_NONE" ? (
          <CardDescription className="break-all text-destructive">
            错误：{item.lastError}
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <div className="text-xs text-muted-foreground">IPv4 地址</div>
          <div className="break-all font-mono">
            {item.ipAddress && item.ipAddress !== "0.0.0.0"
              ? item.ipAddress
              : "—"}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">默认网关</div>
          <div className="break-all font-mono">
            {item.gateway && item.gateway !== "0.0.0.0" ? item.gateway : "—"}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">IPv4 DNS</div>
          <div className="break-all font-mono">
            {item.dns.length > 0 ? item.dns.join(", ") : "—"}
          </div>
        </div>
        {item.pppoeUsername ? (
          <div>
            <div className="text-xs text-muted-foreground">PPPoE 账号</div>
            <div className="break-all font-mono">{item.pppoeUsername}</div>
          </div>
        ) : null}
        <div>
          <div className="text-xs text-muted-foreground">在线时长 / MTU</div>
          <div className="font-mono">
            {formatDuration(item.uptimeSeconds)}
            {item.mtu ? ` · ${item.mtu}` : ""}
          </div>
        </div>
        {item.mac ? (
          <div>
            <div className="text-xs text-muted-foreground">MAC 地址</div>
            <div className="break-all font-mono">{item.mac}</div>
          </div>
        ) : null}
        {item.ipv6 ? (
          <div className="flex flex-col gap-1 border-t pt-2 sm:col-span-2 lg:col-span-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>IPv6</span>
              <Badge variant="outline">{item.ipv6.status || "—"}</Badge>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <div className="text-xs text-muted-foreground">公网地址</div>
                <div className="break-all font-mono text-xs">
                  {item.ipv6.addresses.length > 0
                    ? item.ipv6.addresses.join("\n")
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">PD 前缀</div>
                <div className="break-all font-mono text-xs">
                  {item.ipv6.prefixes.length > 0
                    ? item.ipv6.prefixes.join("\n")
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">IPv6 DNS</div>
                <div className="break-all font-mono text-xs">
                  {item.ipv6.dns.length > 0 ? item.ipv6.dns.join(", ") : "—"}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export const ModemPage = () => {
  const {
    overviewQuery,
    configQuery,
    updateConfigMutation,
    testMutation,
    securityMutation,
    ledMutation,
    rebootMutation,
    addDhcpStaticMutation,
    updateDhcpStaticMutation,
    deleteDhcpStaticMutation,
    refresh,
  } = useModem()

  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [dhcpDialog, setDhcpDialog] = useState<DhcpDialogState>(null)
  const [deviceFilter, setDeviceFilter] = useState("")
  const [onlyOnline, setOnlyOnline] = useState(true)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [baseUrlDraft, setBaseUrlDraft] = useState<string | null>(null)
  const [usernameDraft, setUsernameDraft] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [pppoeUsernameDraft, setPppoeUsernameDraft] = useState<string | null>(
    null
  )
  const [pppoePasswordDraft, setPppoePasswordDraft] = useState<string | null>(
    null
  )
  const [pppoeNoteDraft, setPppoeNoteDraft] = useState<string | null>(null)
  const [showPppoePassword, setShowPppoePassword] = useState(false)

  const configData = configQuery.data ?? overviewQuery.data?.config
  const name = nameDraft ?? configData?.name ?? ""
  const baseUrl = baseUrlDraft ?? configData?.baseUrl ?? ""
  const username = usernameDraft ?? configData?.username ?? ""
  const pppoeUsername = pppoeUsernameDraft ?? configData?.pppoeUsername ?? ""
  const pppoePassword = pppoePasswordDraft ?? configData?.pppoePassword ?? ""
  const pppoeNote = pppoeNoteDraft ?? configData?.pppoeNote ?? ""

  const data = overviewQuery.data
  const busy =
    securityMutation.isPending ||
    ledMutation.isPending ||
    rebootMutation.isPending ||
    updateConfigMutation.isPending ||
    testMutation.isPending ||
    addDhcpStaticMutation.isPending ||
    updateDhcpStaticMutation.isPending ||
    deleteDhcpStaticMutation.isPending

  const isSuperAdmin = data?.role === "telecomadmin"
  const opticalLevel = getOpticalRxLevel(data?.optic.rxPowerDbm ?? null)
  const boundMacSet = useMemo(
    () =>
      new Set((data?.dhcpStatic.bindings ?? []).map((item) => item.macAddress)),
    [data?.dhcpStatic.bindings]
  )

  const filteredDevices = useMemo(() => {
    const list = data?.lanDevices ?? []
    const q = deviceFilter.trim().toLowerCase()
    return list.filter((dev) => {
      if (onlyOnline && !dev.online) return false
      if (!q) return true
      return (
        dev.ipAddress.includes(q) ||
        dev.macAddress.includes(q) ||
        dev.hostName.toLowerCase().includes(q) ||
        dev.brand.toLowerCase().includes(q)
      )
    })
  }, [data?.lanDevices, deviceFilter, onlyOnline])

  const handleSaveConfig = () => {
    if (!name.trim() || !baseUrl.trim() || !username.trim()) return
    updateConfigMutation.mutate(
      {
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        username: username.trim(),
        password: password.length > 0 ? password : "",
        pppoeUsername: pppoeUsername.trim(),
        pppoePassword,
        pppoeNote: pppoeNote.trim(),
      },
      {
        onSuccess: () => {
          setNameDraft(null)
          setBaseUrlDraft(null)
          setUsernameDraft(null)
          setPassword("")
          setPppoeUsernameDraft(null)
          setPppoePasswordDraft(null)
          setPppoeNoteDraft(null)
        },
      }
    )
  }

  const handleTestConfig = () => {
    testMutation.mutate({
      ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      ...(username.trim() ? { username: username.trim() } : {}),
      ...(password.length > 0 ? { password } : {}),
    })
  }

  const handleSubmitDhcpDialog = () => {
    if (!dhcpDialog) return
    const ipAddress = dhcpDialog.ipAddress.trim()
    const macAddress = dhcpDialog.macAddress.trim().toLowerCase()
    if (!ipAddress || !macAddress) return
    if (dhcpDialog.mode === "add") {
      addDhcpStaticMutation.mutate(
        { ipAddress, macAddress },
        { onSuccess: () => setDhcpDialog(null) }
      )
    } else if (dhcpDialog.domain) {
      updateDhcpStaticMutation.mutate(
        { domain: dhcpDialog.domain, ipAddress, macAddress, enabled: true },
        { onSuccess: () => setDhcpDialog(null) }
      )
    }
  }

  const handleConfirmAction = () => {
    if (!pendingAction) return
    if (pendingAction.kind === "reboot") {
      rebootMutation.mutate()
    } else if (pendingAction.kind === "ipv6-fw") {
      securityMutation.mutate({
        ipv6FirewallEnabled: pendingAction.nextEnabled,
      })
    } else if (pendingAction.kind === "ipv4-fw") {
      securityMutation.mutate({
        ipv4FirewallLevel: pendingAction.nextLevel,
      })
    } else if (pendingAction.kind === "delete-dhcp") {
      deleteDhcpStaticMutation.mutate({ domain: pendingAction.binding.domain })
    }
    setPendingAction(null)
  }

  const dhcpFull =
    data !== undefined &&
    data.dhcpStatic.bindings.length >= data.dhcpStatic.maxCount

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Router className="size-4" />
          <PageHeader title="光猫管理" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <>
                <Badge variant={isSuperAdmin ? "secondary" : "outline"}>
                  {ROLE_LABELS[data.role]}
                </Badge>
                <Badge variant="outline" className="font-mono">
                  {data.device.modelName}
                </Badge>
              </>
            ) : null}
            {configData?.baseUrl ? (
              <Button
                size="sm"
                variant="outline"
                render={
                  <a href={configData.baseUrl} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    打开原生后台
                  </a>
                }
              />
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        {data ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>地址：{data.config.baseUrl}</span>
            <span>
              区域：{data.cfgMode || "—"} / {data.area || "—"}
            </span>
            <span>采集时间：{formatTimestamp(data.sampledAt)}</span>
          </div>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <Tabs defaultValue="overview" className="flex flex-col">
          <TabsList className="w-fit max-w-full flex-wrap">
            <TabsTrigger value="overview">概览与控制</TabsTrigger>
            <TabsTrigger value="dhcp">
              DHCP 与设备
              {data
                ? ` (${data.dhcpStatic.bindings.length}/${data.dhcpStatic.maxCount})`
                : ""}
            </TabsTrigger>
            <TabsTrigger value="wan">
              WAN 连接
              {data ? ` (${data.wanConnections.length})` : ""}
            </TabsTrigger>
            <TabsTrigger value="forward">
              转发与 DMZ
              {data
                ? ` (${data.portMappings.length + data.dmzRules.length})`
                : ""}
            </TabsTrigger>
            <TabsTrigger value="settings">连接设置</TabsTrigger>
          </TabsList>

          <TabsContent
            value="overview"
            className="mt-4 flex flex-col gap-4 pb-6"
          >
            {overviewQuery.isLoading ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-36 w-full" />
              </div>
            ) : overviewQuery.isError ? (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>无法读取光猫状态</AlertTitle>
                <AlertDescription>
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{overviewQuery.error.message}</span>
                    <Button size="sm" variant="outline" onClick={refresh}>
                      重试
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : data ? (
              <>
                {opticalLevel !== "ok" ? (
                  <Alert
                    variant={
                      opticalLevel === "critical" ? "destructive" : "default"
                    }
                  >
                    <Signal />
                    <AlertTitle>
                      {opticalLevel === "critical"
                        ? "入户光功率过弱告警"
                        : "入户光功率偏弱预警"}
                    </AlertTitle>
                    <AlertDescription>
                      当前接收光功率为 {data.optic.rxPowerDbm} dBm
                      {data.optic.oltBudgetClass
                        ? `（${data.optic.oltBudgetClass} 等级，下限约 -28 dBm）`
                        : "（下限约 -28 dBm）"}
                      。若出现掉线或丢包，建议联系装维排查入户尾纤弯折、法兰盘灰尘或分光器衰减。
                    </AlertDescription>
                  </Alert>
                ) : null}

                <section className="grid gap-3 md:grid-cols-2">
                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">设备与硬件</CardTitle>
                      <CardDescription>{data.config.name}</CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-muted-foreground">
                          型号
                        </div>
                        <div className="break-all font-mono">
                          {data.device.modelName}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          CPU 规格
                        </div>
                        <div className="font-mono">
                          {data.device.cpuCores
                            ? `${data.device.cpuCores} 核`
                            : "—"}
                          {data.device.cpuFreqMhz
                            ? ` @ ${data.device.cpuFreqMhz} MHz`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          内存 / 闪存
                        </div>
                        <div className="font-mono">
                          {data.device.memTotalMb ?? "—"} /{" "}
                          {data.device.flashTotalMb ?? "—"} MB
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          接入模式
                        </div>
                        <div className="font-mono">
                          {data.device.accessType || data.optic.ponMode || "—"}
                          {data.optic.oltBudgetClass
                            ? ` (${data.optic.oltBudgetClass})`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          PON SN
                        </div>
                        <div className="break-all font-mono text-xs">
                          {data.device.serialNumber || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">MAC</div>
                        <div className="break-all font-mono text-xs">
                          {data.device.mac || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          软件 / 硬件版本
                        </div>
                        <div className="break-all font-mono text-xs">
                          {data.device.softwareVersion || "—"} ·{" "}
                          {data.device.hardwareVersion || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          内核 / 编译时间
                        </div>
                        <div className="break-all font-mono text-xs">
                          {data.device.sysVersion || "—"} ·{" "}
                          {data.device.releaseTime || "—"}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">
                        入户光模块与 PON 质量
                      </CardTitle>
                      <CardDescription>
                        实时外线光纤衰减、误码率与累计流量
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-muted-foreground">
                          接收光功率 (下行 Rx)
                        </div>
                        <div
                          className={`font-mono ${
                            opticalLevel === "critical"
                              ? "font-semibold text-destructive"
                              : opticalLevel === "warn"
                                ? "font-semibold text-amber-600 dark:text-amber-400"
                                : ""
                          }`}
                        >
                          {data.optic.rxPowerDbm
                            ? `${data.optic.rxPowerDbm} dBm`
                            : "—"}
                          {data.optic.rxPowerUw
                            ? ` (${data.optic.rxPowerUw}×0.1μW)`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          发送光功率 (上行 Tx)
                        </div>
                        <div className="font-mono">
                          {data.optic.txPowerDbm
                            ? `${data.optic.txPowerDbm} dBm`
                            : "—"}
                          {data.optic.txPowerUw
                            ? ` (${data.optic.txPowerUw}×0.1μW)`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          接收误码 / 丢包率
                        </div>
                        <div className="font-mono">
                          {data.optic.receivedErrRate || "—"}
                          {data.optic.receivedErrNum
                            ? ` (${data.optic.receivedErrNum} 帧)`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          供电电压 / 偏置电流
                        </div>
                        <div className="font-mono">
                          {data.optic.voltageMv
                            ? `${data.optic.voltageMv} mV`
                            : "—"}
                          {data.optic.biasMa
                            ? ` · ${data.optic.biasMa} mA`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          累计上行
                        </div>
                        <div className="font-mono">
                          {formatBytes(data.optic.bytesSent)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          累计下行
                        </div>
                        <div className="font-mono">
                          {formatBytes(data.optic.bytesReceived)}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-xs text-muted-foreground">
                          TR-069 远程管理
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge
                            variant={
                              data.security.tr069Enabled
                                ? "secondary"
                                : "outline"
                            }
                          >
                            {data.security.tr069Enabled === null
                              ? "未知"
                              : data.security.tr069Enabled
                                ? "已启用"
                                : "已关闭"}
                          </Badge>
                          <span className="break-all font-mono text-muted-foreground">
                            {data.security.tr069Url || "—"}
                          </span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </section>

                <section className="grid gap-3 md:grid-cols-2">
                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        <Thermometer className="size-4" />
                        <CardTitle className="text-base">
                          多点温度监控
                        </CardTitle>
                      </div>
                      <CardDescription>
                        {data.temperatures.alarmLog
                          ? `历史告警：${data.temperatures.alarmLog}`
                          : "无历史高温告警记录"}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <TemperatureItem
                        label="SoC 芯片"
                        sensor={data.temperatures.soc}
                      />
                      <TemperatureItem
                        label="Wi-Fi 2.4G"
                        sensor={data.temperatures.wifi2g}
                      />
                      <TemperatureItem
                        label="Wi-Fi 5G"
                        sensor={data.temperatures.wifi5g}
                      />
                      <TemperatureItem
                        label="光模块"
                        sensor={data.temperatures.optic}
                      />
                    </CardContent>
                  </Card>

                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        <Cable className="size-4" />
                        <CardTitle className="text-base">
                          FTTR 室内链路与电口
                        </CardTitle>
                      </div>
                      <CardDescription>
                        主分光口：{data.fttr.status || "—"}
                        {data.fttr.mainTxDbm
                          ? ` · Tx ${data.fttr.mainTxDbm} dBm`
                          : ""}
                        {data.fttr.mainTempC
                          ? ` · ${data.fttr.mainTempC} ℃`
                          : ""}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      {data.fttr.devices.length > 0 ? (
                        <div className="flex flex-col gap-2">
                          {data.fttr.devices.map((ap) => (
                            <div
                              key={ap.serialNumber}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 font-medium">
                                  <span>{ap.modelName}</span>
                                  <Badge
                                    variant={
                                      ap.online ? "secondary" : "outline"
                                    }
                                  >
                                    {ap.online ? "在线" : "离线"}
                                  </Badge>
                                  <Badge variant="outline">{ap.bands}</Badge>
                                </div>
                                <div className="mt-0.5 break-all font-mono text-muted-foreground">
                                  {ap.mac} · 在线 {ap.uptime || "—"} ·{" "}
                                  {ap.softwareVersion}
                                </div>
                              </div>
                              <div className="font-mono text-sm">
                                {ap.rxPowerDbm
                                  ? `Rx ${ap.rxPowerDbm} dBm`
                                  : "—"}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          未检测到 FTTR 从光猫
                        </div>
                      )}

                      {data.lanPorts.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {data.lanPorts.map((port) => (
                            <div
                              key={port.port}
                              className="rounded-md border px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-medium">
                                  LAN{port.port}
                                </span>
                                <Badge
                                  variant={
                                    port.linked ? "secondary" : "outline"
                                  }
                                >
                                  {port.linked ? "已连" : "空闲"}
                                </Badge>
                              </div>
                              <div className="mt-0.5 font-mono text-muted-foreground">
                                {port.speed}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </section>

                <section className="flex flex-col gap-2">
                  <h2 className="text-sm font-medium">常用控制</h2>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <Card className="min-w-0">
                      <CardContent className="flex flex-col gap-3 p-4">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="size-4" />
                          <span className="text-sm font-medium">
                            IPv4 防火墙
                          </span>
                          <Badge
                            variant={
                              data.security.ipv4FirewallLevel === "off"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {data.security.ipv4FirewallLevel
                              ? FIREWALL_LEVEL_LABELS[
                                  data.security.ipv4FirewallLevel
                                ]
                              : "未知"}
                          </Badge>
                        </div>
                        <Select
                          value={data.security.ipv4FirewallLevel ?? ""}
                          disabled={
                            busy || data.security.ipv4FirewallLevel === null
                          }
                          onValueChange={(value) => {
                            if (
                              value === "off" ||
                              value === "on" ||
                              value === "dos"
                            ) {
                              if (value === data.security.ipv4FirewallLevel) {
                                return
                              }
                              setPendingAction({
                                kind: "ipv4-fw",
                                nextLevel: value,
                              })
                            }
                          }}
                        >
                          <SelectTrigger aria-label="IPv4 防火墙等级">
                            <SelectValue placeholder="选择等级">
                              {data.security.ipv4FirewallLevel
                                ? FIREWALL_LEVEL_LABELS[
                                    data.security.ipv4FirewallLevel
                                  ]
                                : "未知"}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="off">关闭</SelectItem>
                            <SelectItem value="on">开启（标准）</SelectItem>
                            <SelectItem value="dos">
                              开启（含 DoS 保护）
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </CardContent>
                    </Card>

                    <Card className="min-w-0">
                      <CardContent className="flex items-start justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <ShieldAlert className="size-4" />
                            <span className="text-sm font-medium">
                              IPv6 防火墙
                            </span>
                            <Badge
                              variant={
                                data.security.ipv6FirewallEnabled
                                  ? "secondary"
                                  : "outline"
                              }
                            >
                              {data.security.ipv6FirewallEnabled === null
                                ? "未知"
                                : data.security.ipv6FirewallEnabled
                                  ? "已开启"
                                  : "已关闭"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            开启时会拦截外网 IPv6
                            入站连接到内网设备（如软路由）。
                          </p>
                        </div>
                        <Switch
                          aria-label="IPv6 防火墙"
                          checked={data.security.ipv6FirewallEnabled === true}
                          disabled={
                            busy || data.security.ipv6FirewallEnabled === null
                          }
                          onCheckedChange={(checked) =>
                            setPendingAction({
                              kind: "ipv6-fw",
                              nextEnabled: Boolean(checked),
                            })
                          }
                        />
                      </CardContent>
                    </Card>

                    <Card className="min-w-0">
                      <CardContent className="flex items-start justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Lightbulb className="size-4" />
                            <span className="text-sm font-medium">
                              面板指示灯
                            </span>
                            <Badge
                              variant={
                                data.security.ledMode === "off"
                                  ? "outline"
                                  : "secondary"
                              }
                            >
                              {data.security.ledMode === "on"
                                ? "开启"
                                : data.security.ledMode === "off"
                                  ? "熄灭"
                                  : data.security.ledMode === "delay"
                                    ? "延时关闭"
                                    : "未知"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            关闭后光猫前面板常亮灯熄灭，不影响网络运行。
                          </p>
                        </div>
                        <Switch
                          aria-label="面板指示灯"
                          checked={data.security.ledMode !== "off"}
                          disabled={busy || data.security.ledMode === null}
                          onCheckedChange={(checked) =>
                            ledMutation.mutate({
                              mode: checked ? "on" : "off",
                            })
                          }
                        />
                      </CardContent>
                    </Card>
                  </div>

                  <Card className="min-w-0">
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-sm font-medium">重启光猫</div>
                        <p className="text-xs text-muted-foreground">
                          发送重启指令后全家宽带与 Wi-Fi 会短暂中断，约 1～2
                          分钟恢复。
                        </p>
                      </div>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => setPendingAction({ kind: "reboot" })}
                      >
                        <Power />
                        重启光猫
                      </Button>
                    </CardContent>
                  </Card>
                </section>
              </>
            ) : null}
          </TabsContent>

          <TabsContent value="dhcp" className="mt-4 flex flex-col gap-4 pb-6">
            {overviewQuery.isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : !data ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>暂未读取到光猫数据</EmptyTitle>
                  <EmptyDescription>
                    请先刷新或检查光猫连接设置。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                <section className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-medium">DHCP 静态绑定</h2>
                      <Badge variant={dhcpFull ? "secondary" : "outline"}>
                        {data.dhcpStatic.bindings.length} /{" "}
                        {data.dhcpStatic.maxCount}
                      </Badge>
                    </div>
                    <Button
                      size="sm"
                      disabled={busy || dhcpFull || !isSuperAdmin}
                      onClick={() =>
                        setDhcpDialog({
                          mode: "add",
                          ipAddress: "192.168.1.",
                          macAddress: "",
                        })
                      }
                    >
                      <Plus />
                      新增绑定
                    </Button>
                  </div>

                  {dhcpFull ? (
                    <Alert>
                      <TriangleAlert />
                      <AlertTitle>静态绑定槽位已满</AlertTitle>
                      <AlertDescription>
                        当前固件硬上限为 {data.dhcpStatic.maxCount}{" "}
                        条，如需新增可先删除或直接编辑现有条目。
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  {data.dhcpStatic.bindings.length === 0 ? (
                    <Empty className="border">
                      <EmptyHeader>
                        <EmptyTitle>暂无静态绑定</EmptyTitle>
                        <EmptyDescription>
                          点击「新增绑定」或在下方设备列表中一键固定。
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <Card className="min-w-0">
                      <CardContent className="divide-y p-0">
                        {data.dhcpStatic.bindings.map((binding) => (
                          <div
                            key={binding.domain}
                            className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                                <span className="font-mono font-medium">
                                  {binding.ipAddress}
                                </span>
                                <span className="text-muted-foreground">↔</span>
                                <span className="break-all font-mono text-xs">
                                  {binding.macAddress}
                                </span>
                                {binding.online === true ? (
                                  <Badge variant="secondary">在线</Badge>
                                ) : binding.online === false ? (
                                  <Badge variant="outline">离线</Badge>
                                ) : null}
                                {binding.isRandomMac ? (
                                  <Badge variant="destructive">随机 MAC</Badge>
                                ) : null}
                              </div>
                              {binding.hostName || binding.brand ? (
                                <div className="mt-0.5 break-all text-xs text-muted-foreground">
                                  {[binding.hostName, binding.brand]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy || !isSuperAdmin}
                                onClick={() =>
                                  setDhcpDialog({
                                    mode: "edit",
                                    domain: binding.domain,
                                    ipAddress: binding.ipAddress,
                                    macAddress: binding.macAddress,
                                  })
                                }
                              >
                                <Pencil />
                                修改
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy || !isSuperAdmin}
                                onClick={() =>
                                  setPendingAction({
                                    kind: "delete-dhcp",
                                    binding,
                                  })
                                }
                              >
                                <Trash2 />
                                删除
                              </Button>
                            </div>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-medium">
                      局域网设备（{filteredDevices.length}）
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={deviceFilter}
                        onChange={(event) =>
                          setDeviceFilter(event.target.value)
                        }
                        placeholder="搜索 IP / MAC / 主机名"
                        className="w-52"
                      />
                      <div className="flex items-center gap-1.5 text-xs">
                        <Switch
                          id="modem-only-online"
                          checked={onlyOnline}
                          onCheckedChange={(checked) =>
                            setOnlyOnline(Boolean(checked))
                          }
                        />
                        <Label htmlFor="modem-only-online">仅在线</Label>
                      </div>
                    </div>
                  </div>

                  {filteredDevices.length === 0 ? (
                    <Empty className="border">
                      <EmptyHeader>
                        <EmptyTitle>没有匹配的设备</EmptyTitle>
                        <EmptyDescription>
                          可关闭「仅在线」或清空搜索条件查看历史设备。
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <Card className="min-w-0">
                      <CardContent className="divide-y p-0">
                        {filteredDevices.slice(0, 60).map((dev) => {
                          const isBound = boundMacSet.has(dev.macAddress)
                          return (
                            <div
                              key={`${dev.ipAddress}-${dev.macAddress}`}
                              className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-sm">
                                  <span className="font-mono font-medium">
                                    {dev.ipAddress}
                                  </span>
                                  <span className="break-all font-mono text-xs text-muted-foreground">
                                    {dev.macAddress}
                                  </span>
                                  <Badge
                                    variant={
                                      dev.online ? "secondary" : "outline"
                                    }
                                  >
                                    {dev.online ? "在线" : "离线"}
                                  </Badge>
                                  {isBound ? (
                                    <Badge variant="outline">已固定</Badge>
                                  ) : null}
                                  {dev.isRandomMac ? (
                                    <Badge variant="destructive">
                                      随机 MAC
                                    </Badge>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 break-all text-xs text-muted-foreground">
                                  {[
                                    dev.hostName || "未命名",
                                    dev.brand,
                                    dev.ipType,
                                    formatLastChanged(dev.lastChanged),
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </div>
                              {!isBound ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busy || dhcpFull || !isSuperAdmin}
                                  onClick={() =>
                                    setDhcpDialog({
                                      mode: "add",
                                      ipAddress: dev.ipAddress,
                                      macAddress: dev.macAddress,
                                    })
                                  }
                                >
                                  <Pin />
                                  固定
                                </Button>
                              ) : null}
                            </div>
                          )
                        })}
                      </CardContent>
                    </Card>
                  )}
                </section>
              </>
            )}
          </TabsContent>

          <TabsContent value="wan" className="mt-4 flex flex-col gap-3 pb-6">
            {configData ? (
              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">
                    宽带拨号信息（PPPoE）
                  </CardTitle>
                  <CardDescription>
                    {configData.pppoeNote || "可在「连接设置」标签页更新"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-muted-foreground">
                      拨号账号
                    </div>
                    <div className="break-all font-mono">
                      {configData.pppoeUsername || "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">
                      拨号密码
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="break-all font-mono">
                        {configData.pppoePassword
                          ? showPppoePassword
                            ? configData.pppoePassword
                            : "••••••••"
                          : "未填写"}
                      </span>
                      {configData.pppoePassword ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={
                            showPppoePassword ? "隐藏拨号密码" : "显示拨号密码"
                          }
                          onClick={() => setShowPppoePassword((prev) => !prev)}
                        >
                          {showPppoePassword ? <EyeOff /> : <Eye />}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : null}
            {overviewQuery.isLoading ? (
              <Skeleton className="h-44 w-full" />
            ) : !data || data.wanConnections.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>没有读取到 WAN 连接</EmptyTitle>
                  <EmptyDescription>
                    请确认当前账号权限及光猫连接状态后刷新重试。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              data.wanConnections.map((item) => (
                <WanCard key={item.domain} item={item} />
              ))
            )}
          </TabsContent>

          <TabsContent
            value="forward"
            className="mt-4 flex flex-col gap-4 pb-6"
          >
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">DMZ 主机</h2>
              {!data || data.dmzRules.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>未配置 DMZ</EmptyTitle>
                    <EmptyDescription>
                      当前光猫未开启任何 DMZ 转发规则。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Card>
                  <CardContent className="divide-y p-0">
                    {data.dmzRules.map((rule) => (
                      <div
                        key={rule.domain}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={rule.enabled ? "secondary" : "outline"}
                          >
                            {rule.enabled ? "启用" : "停用"}
                          </Badge>
                          <span>{rule.wanName}</span>
                        </div>
                        <span className="font-mono">{rule.hostIp}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">IPv4 端口映射</h2>
              {!data || data.portMappings.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>未配置端口映射</EmptyTitle>
                    <EmptyDescription>
                      当前光猫没有 IPv4
                      虚拟服务器规则。需要新增或修改时可先通过「打开原生后台」操作。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Card>
                  <CardContent className="divide-y p-0">
                    {data.portMappings.map((rule) => (
                      <div
                        key={rule.domain}
                        className="flex flex-col gap-1 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={rule.enabled ? "secondary" : "outline"}
                          >
                            {rule.enabled ? "启用" : "停用"}
                          </Badge>
                          <Badge variant="outline">{rule.protocol}</Badge>
                          <span>{rule.description || rule.wanName}</span>
                        </div>
                        <div className="break-all font-mono text-xs text-muted-foreground">
                          外部 {rule.externalPort} → {rule.internalClient}:
                          {rule.internalPort}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
          </TabsContent>

          <TabsContent value="settings" className="mt-4 pb-6">
            <Card className="max-w-xl">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">光猫连接设置</CardTitle>
                <CardDescription>
                  凭据保存在服务端设置库中，前端不回传明文密码。若电信后台轮换了超密，可在此更新。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="modem-name">设备名称</Label>
                  <Input
                    id="modem-name"
                    value={name}
                    onChange={(event) => setNameDraft(event.target.value)}
                    placeholder="主光猫 HN8156XR-10"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="modem-url">管理地址</Label>
                  <Input
                    id="modem-url"
                    value={baseUrl}
                    onChange={(event) => setBaseUrlDraft(event.target.value)}
                    placeholder="http://192.168.1.1:8080"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="modem-username">登录账号</Label>
                  <Input
                    id="modem-username"
                    value={username}
                    onChange={(event) => setUsernameDraft(event.target.value)}
                    placeholder="telecomadmin"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="modem-password">登录密码</Label>
                  <Input
                    id="modem-password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={
                      configData?.hasPassword
                        ? "已保存密码，留空保持不变"
                        : "请输入光猫管理密码"
                    }
                    autoComplete="new-password"
                  />
                </div>
                <div className="flex flex-col gap-3 border-t pt-3">
                  <div className="text-sm font-medium">
                    宽带拨号信息（PPPoE）
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="modem-pppoe-user">拨号账号</Label>
                    <Input
                      id="modem-pppoe-user"
                      value={pppoeUsername}
                      onChange={(event) =>
                        setPppoeUsernameDraft(event.target.value)
                      }
                      placeholder="029017231148"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="modem-pppoe-pass">拨号密码</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="modem-pppoe-pass"
                        type={showPppoePassword ? "text" : "password"}
                        value={pppoePassword}
                        onChange={(event) =>
                          setPppoePasswordDraft(event.target.value)
                        }
                        placeholder="留空或通过 10000 / 电信 App 获取后填入"
                        autoComplete="off"
                      />
                      <Button
                        size="icon-sm"
                        variant="outline"
                        aria-label={
                          showPppoePassword ? "隐藏拨号密码" : "显示拨号密码"
                        }
                        onClick={() => setShowPppoePassword((prev) => !prev)}
                      >
                        {showPppoePassword ? <EyeOff /> : <Eye />}
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="modem-pppoe-note">备注</Label>
                    <Input
                      id="modem-pppoe-note"
                      value={pppoeNote}
                      onChange={(event) =>
                        setPppoeNoteDraft(event.target.value)
                      }
                      placeholder="例如：电信客服重置时间 / 业务来源"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    disabled={
                      busy ||
                      !name.trim() ||
                      !baseUrl.trim() ||
                      !username.trim()
                    }
                    onClick={handleSaveConfig}
                  >
                    保存配置
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !baseUrl.trim() || !username.trim()}
                    onClick={handleTestConfig}
                  >
                    测试连接
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog
        open={dhcpDialog !== null}
        onOpenChange={(open) => {
          if (!open) setDhcpDialog(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dhcpDialog?.mode === "edit"
                ? "修改 DHCP 静态绑定"
                : "新增 DHCP 静态绑定"}
            </DialogTitle>
            <DialogDescription>
              填写固定 IPv4 地址与设备真实 MAC 地址；修改后在设备上重连 Wi-Fi
              生效。
            </DialogDescription>
          </DialogHeader>
          {dhcpDialog ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="modem-dhcp-ip">IPv4 地址</Label>
                <Input
                  id="modem-dhcp-ip"
                  value={dhcpDialog.ipAddress}
                  onChange={(event) =>
                    setDhcpDialog({
                      ...dhcpDialog,
                      ipAddress: event.target.value,
                    })
                  }
                  placeholder="192.168.1.87"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="modem-dhcp-mac">MAC 地址</Label>
                <Input
                  id="modem-dhcp-mac"
                  value={dhcpDialog.macAddress}
                  onChange={(event) =>
                    setDhcpDialog({
                      ...dhcpDialog,
                      macAddress: event.target.value,
                    })
                  }
                  placeholder="74:81:14:5a:50:bd"
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDhcpDialog(null)}
              disabled={busy}
            >
              取消
            </Button>
            <Button
              onClick={handleSubmitDhcpDialog}
              disabled={
                busy ||
                !dhcpDialog?.ipAddress.trim() ||
                !dhcpDialog?.macAddress.trim()
              }
            >
              {dhcpDialog?.mode === "edit" ? "保存修改" : "添加绑定"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.kind === "reboot"
                ? "确认重启光猫？"
                : pendingAction?.kind === "delete-dhcp"
                  ? `确认删除 ${pendingAction.binding.ipAddress} 绑定？`
                  : pendingAction?.kind === "ipv6-fw"
                    ? pendingAction.nextEnabled
                      ? "确认开启 IPv6 防火墙？"
                      : "确认关闭 IPv6 防火墙？"
                    : pendingAction?.kind === "ipv4-fw"
                      ? `确认将 IPv4 防火墙设为「${FIREWALL_LEVEL_LABELS[pendingAction.nextLevel]}」？`
                      : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.kind === "reboot"
                ? "重启后全家宽带、IPTV 与 Wi-Fi 将中断约 1～2 分钟，请确认当前没有关键任务依赖外网连接。"
                : pendingAction?.kind === "delete-dhcp"
                  ? `将移除 ${pendingAction.binding.ipAddress} ↔ ${pendingAction.binding.macAddress} 的静态绑定，释放 1 个槽位。`
                  : pendingAction?.kind === "ipv6-fw"
                    ? pendingAction.nextEnabled
                      ? "开启后光猫会拦截外网主动发起的 IPv6 入站连接。"
                      : "关闭后具备公网 IPv6 地址的内网设备将可直接被外网访问，请确保软路由与各主机防火墙规则正确。"
                    : pendingAction?.kind === "ipv4-fw"
                      ? "修改会立即下发到光猫并生效，如设置错误可能影响入站或局域网访问策略。"
                      : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmAction}>
              {pendingAction?.kind === "reboot"
                ? "重启光猫"
                : pendingAction?.kind === "delete-dhcp"
                  ? "删除"
                  : pendingAction?.kind === "ipv6-fw"
                    ? pendingAction.nextEnabled
                      ? "开启"
                      : "关闭"
                    : "确认修改"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
