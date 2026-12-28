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
  ModemFirewallLevel,
  ModemWanConnection,
} from "@shared/api-contract"
import {
  ExternalLink,
  Lightbulb,
  Power,
  Router,
  ShieldAlert,
  ShieldCheck,
  Signal,
  TriangleAlert,
} from "lucide-react"
import { useState } from "react"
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

const isWeakRxPower = (rxPowerDbm: string | null): boolean => {
  if (!rxPowerDbm) return false
  const val = Number.parseFloat(rxPowerDbm)
  return Number.isFinite(val) && val <= -27
}

const formatTimestamp = (ms: number): string =>
  new Date(ms).toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })

type PendingAction =
  | { kind: "reboot" }
  | { kind: "ipv6-fw"; nextEnabled: boolean }
  | { kind: "ipv4-fw"; nextLevel: ModemFirewallLevel }
  | null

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
    refresh,
  } = useModem()

  const [pendingAction, setPendingAction] = useState<PendingAction>(null)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [baseUrlDraft, setBaseUrlDraft] = useState<string | null>(null)
  const [usernameDraft, setUsernameDraft] = useState<string | null>(null)
  const [password, setPassword] = useState("")

  const configData = configQuery.data ?? overviewQuery.data?.config
  const name = nameDraft ?? configData?.name ?? ""
  const baseUrl = baseUrlDraft ?? configData?.baseUrl ?? ""
  const username = usernameDraft ?? configData?.username ?? ""

  const data = overviewQuery.data
  const busy =
    securityMutation.isPending ||
    ledMutation.isPending ||
    rebootMutation.isPending ||
    updateConfigMutation.isPending ||
    testMutation.isPending

  const isSuperAdmin = data?.role === "telecomadmin"
  const weakOptical = isWeakRxPower(data?.optic.rxPowerDbm ?? null)

  const handleSaveConfig = () => {
    if (!name.trim() || !baseUrl.trim() || !username.trim()) return
    updateConfigMutation.mutate(
      {
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        username: username.trim(),
        password: password.length > 0 ? password : "",
      },
      {
        onSuccess: () => {
          setNameDraft(null)
          setBaseUrlDraft(null)
          setUsernameDraft(null)
          setPassword("")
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
    }
    setPendingAction(null)
  }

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
        <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="w-fit max-w-full overflow-x-auto">
            <TabsTrigger value="overview">概览与控制</TabsTrigger>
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
                {weakOptical ? (
                  <Alert>
                    <Signal />
                    <AlertTitle>光功率偏弱提示</AlertTitle>
                    <AlertDescription>
                      当前接收光功率为 {data.optic.rxPowerDbm} dBm（接近 -27 dBm
                      临界值），如出现偶发掉线或丢包，建议联系装维排查光纤熔接与尾纤弯折。
                    </AlertDescription>
                  </Alert>
                ) : null}

                <section className="grid gap-3 md:grid-cols-2">
                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">设备信息</CardTitle>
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
                          接入模式
                        </div>
                        <div className="font-mono">
                          {data.device.accessType || data.optic.ponMode || "—"}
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
                          软件版本
                        </div>
                        <div className="break-all font-mono text-xs">
                          {data.device.softwareVersion || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          硬件版本
                        </div>
                        <div className="break-all font-mono text-xs">
                          {data.device.hardwareVersion || "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          内核 / 内存
                        </div>
                        <div className="font-mono text-xs">
                          {data.device.sysVersion || "—"}
                          {data.device.memTotalMb
                            ? ` · ${data.device.memTotalMb} MB`
                            : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          编译时间
                        </div>
                        <div className="font-mono text-xs">
                          {data.device.releaseTime || "—"}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">光模块与链路</CardTitle>
                      <CardDescription>
                        实时上行 PON 光功率与累计流量
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-muted-foreground">
                          接收光功率 (Rx)
                        </div>
                        <div
                          className={`font-mono ${weakOptical ? "font-semibold text-amber-600 dark:text-amber-400" : ""}`}
                        >
                          {data.optic.rxPowerDbm
                            ? `${data.optic.rxPowerDbm} dBm`
                            : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          发送光功率 (Tx)
                        </div>
                        <div className="font-mono">
                          {data.optic.txPowerDbm
                            ? `${data.optic.txPowerDbm} dBm`
                            : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">
                          工作温度
                        </div>
                        <div className="font-mono">
                          {data.optic.temperatureC
                            ? `${data.optic.temperatureC} ℃`
                            : "—"}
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

          <TabsContent value="wan" className="mt-4 flex flex-col gap-3 pb-6">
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
