import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type {
  HackintoshCheckStatus,
  HackintoshOverview,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Info,
  MonitorCheck,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"
import { formatKextLabel, lookupKextDescription } from "./kext-catalog"
import { useHackintoshOverview } from "./queries"

const STATUS_META: Record<
  HackintoshCheckStatus,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
    Icon: typeof CheckCircle2
  }
> = {
  pass: { label: "正常", variant: "default", Icon: CheckCircle2 },
  warn: { label: "留意", variant: "secondary", Icon: AlertTriangle },
  fail: { label: "异常", variant: "destructive", Icon: XCircle },
  info: { label: "信息", variant: "outline", Icon: Info },
}

const formatUptime = (seconds: number | null): string => {
  if (seconds === null) return "未知"
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`
  return `${mins} 分钟`
}

const formatReportText = (data: HackintoshOverview): string => {
  const lines = [
    `黑苹果体检报告 (${new Date(data.sampledAt).toLocaleString()})`,
    `macOS: ${data.boot.osVersion ?? "?"} (${data.boot.buildVersion ?? "?"}) / Darwin ${data.boot.kernelVersion ?? "?"}`,
    `OpenCore: ${data.boot.openCoreVersion ?? "未检测到"}`,
    `引导来源: ${data.boot.bootSource} ${data.boot.bootEspUuid ? `(${data.boot.bootEspUuid})` : ""}`,
    `SIP: ${data.boot.sipEnabled === true ? "enabled" : data.boot.sipEnabled === false ? "disabled" : "unknown"}`,
    `boot-args: ${data.boot.bootArgs ?? "—"}`,
    `Safari: ${data.security.safariVersion ?? "?"} (${data.security.safariBuild ?? "?"}) / hosts 屏蔽域名(${data.security.hostsBlockedDomains.length}): ${data.security.hostsBlockedDomains.join(", ") || "无"}`,
    "",
    "=== 体检项 ===",
    ...data.checks.map(
      (c) =>
        `[${c.status.toUpperCase()}] ${c.label}: ${c.value}${c.detail ? ` (${c.detail})` : ""}`
    ),
    "",
    "=== 已加载 Kexts（实时枚举自 kmutil）===",
    ...data.kexts.map(
      (k) =>
        `[${k.isAppleCompat ? "COMPAT" : "3RD"}] ${k.id} (${k.version}) idx=${k.index} refs=${k.refs} size=${formatBytes(k.sizeBytes)}`
    ),
  ]
  return lines.join("\n")
}

export const HackintoshPage = () => {
  const query = useHackintoshOverview()
  const data = query.data

  const handleCopy = async () => {
    if (!data) return
    try {
      await navigator.clipboard.writeText(formatReportText(data))
      toast.success("已复制黑苹果体检报告")
    } catch {
      toast.error("复制失败，请检查浏览器剪贴板权限")
    }
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <MonitorCheck className="size-4" />
        <PageHeader title="黑苹果体检" loading={query.isPending} />
        <Badge variant="outline">纯只读</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!data}
            onClick={() => void handleCopy()}
          >
            <Copy />
            复制报告
          </Button>
          <RefreshButton
            onRefresh={() => void query.refetch()}
            loading={query.isFetching}
            disabled={query.isFetching}
          />
        </div>
      </header>
      <Separator />
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        {query.error ? (
          <Alert variant="destructive" className="mb-3">
            <AlertTitle>执行黑苹果体检失败</AlertTitle>
            <AlertDescription>{query.error.message}</AlertDescription>
          </Alert>
        ) : null}

        {query.isPending ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <Skeleton className="h-24 xl:col-span-2" />
            <Skeleton className="h-56" />
            <Skeleton className="h-56" />
          </div>
        ) : data ? (
          <div className="flex flex-col gap-3">
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={STATUS_META[data.overall].variant}>
                    总评：{STATUS_META[data.overall].label}
                  </Badge>
                  <span className="text-sm font-medium">
                    通过 {data.summary.pass} · 留意 {data.summary.warn} · 异常{" "}
                    {data.summary.fail} · 信息 {data.summary.info}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">
                  采样于 {new Date(data.sampledAt).toLocaleString()} · 已运行{" "}
                  {formatUptime(data.boot.uptimeSeconds)}
                </span>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {data.checks.map((item) => {
                const meta = STATUS_META[item.status]
                const Icon = meta.Icon
                return (
                  <Card key={item.id} className="min-w-0">
                    <CardContent className="flex flex-col gap-1 pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          {item.category} · {item.label}
                        </span>
                        <Badge variant={meta.variant} className="gap-1">
                          <Icon className="size-3" />
                          {meta.label}
                        </Badge>
                      </div>
                      <p className="break-all text-sm font-semibold">
                        {item.value}
                      </p>
                      {item.detail ? (
                        <p className="break-all text-xs text-muted-foreground">
                          {item.detail}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">引导与安全参数</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">系统版本：</span>
                    <span className="font-medium">
                      macOS {data.boot.osVersion ?? "?"} (
                      {data.boot.buildVersion ?? "?"}) · Darwin{" "}
                      {data.boot.kernelVersion ?? "?"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">OpenCore：</span>
                    <span className="font-mono">
                      {data.boot.openCoreVersion ?? "未检测到"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">boot-path：</span>
                    <span className="break-all font-mono">
                      {data.boot.bootPath ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">boot-args：</span>
                    <span className="break-all font-mono">
                      {data.boot.bootArgs ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      Safari / hosts Apple 域名屏蔽：
                    </span>
                    <span className="font-medium">
                      {data.security.safariVersion ?? "?"} (
                      {data.security.safariBuild ?? "?"}) ·{" "}
                      {data.security.hostsBlockedDomains.length > 0
                        ? `已屏蔽 ${data.security.hostsBlockedDomains.length} 个域名`
                        : "未屏蔽"}
                    </span>
                    {data.security.hostsBlockedDomains.length > 0 ? (
                      <p className="mt-1 break-all font-mono text-muted-foreground">
                        {data.security.hostsBlockedDomains.join(", ")}
                      </p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">
                    子系统快照（无线 / 音频 / 虚拟化）
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">Wi-Fi：</span>
                    <span className="font-medium">
                      {data.wifi.interfaceName ?? "—"} ·{" "}
                      {data.wifi.status ?? "—"} ·{" "}
                      {data.wifi.firmware ?? "未检测到"}
                      {data.wifi.channel ? ` · ${data.wifi.channel}` : ""}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">蓝牙：</span>
                    <span className="font-medium">
                      {data.bluetooth.state ?? "—"} ·{" "}
                      {data.bluetooth.firmware ?? "—"} ·{" "}
                      {data.bluetooth.chipset ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">默认音频：</span>
                    <span className="font-medium">
                      输出 {data.audio.defaultOutput ?? "—"} / 输入{" "}
                      {data.audio.defaultInput ?? "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">音频设备：</span>
                    <span className="font-medium">
                      {data.audio.devices.map((d) => d.name).join("、") || "—"}
                    </span>
                  </div>
                  {data.virtualization.svmFeatures.length > 0 ? (
                    <div>
                      <span className="text-muted-foreground">SVM 特性：</span>
                      <span className="font-mono">
                        {data.virtualization.svmFeatures.join(" ")}
                      </span>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>

            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                  <span>已加载内核扩展（Kexts · 实时）</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    共 {data.kexts.length} 项（来源：kmutil showloaded）
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.kexts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    未检测到第三方或兼容栈内核扩展。
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {data.kexts.map((kext) => {
                      const desc = lookupKextDescription(kext.id)
                      const label = formatKextLabel(kext.id, kext.label)
                      return (
                        <div
                          key={kext.id}
                          className="flex min-w-0 items-start justify-between gap-2 overflow-hidden rounded-md border p-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate font-medium">{label}</p>
                              {kext.isAppleCompat ? (
                                <Badge
                                  variant="secondary"
                                  className="shrink-0 text-[10px]"
                                >
                                  兼容栈
                                </Badge>
                              ) : null}
                            </div>
                            {desc ? (
                              <p className="mt-0.5 truncate text-foreground/80">
                                {desc}
                              </p>
                            ) : null}
                            <p className="truncate font-mono text-muted-foreground">
                              {kext.id}
                            </p>
                            <p className="mt-0.5 text-muted-foreground">
                              Idx {kext.index} · Refs {kext.refs} ·{" "}
                              {formatBytes(kext.sizeBytes)}
                            </p>
                          </div>
                          <Badge
                            variant="default"
                            className="shrink-0 font-mono"
                          >
                            {kext.version}
                          </Badge>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  近 24 小时诊断报告（Panic / 关机 / 服务）
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.recentReports.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    近 24 小时无 Panic、关机卡顿或蓝牙/网络服务崩溃记录。
                  </p>
                ) : (
                  <div className="divide-y divide-border text-xs">
                    {data.recentReports.map((rep) => (
                      <div
                        key={`${rep.name}-${rep.modifiedAt}`}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Badge
                            variant={
                              rep.kind === "panic"
                                ? "destructive"
                                : rep.kind === "shutdown_stall"
                                  ? "outline"
                                  : "secondary"
                            }
                          >
                            {rep.kind}
                          </Badge>
                          <span className="truncate font-mono">{rep.name}</span>
                        </div>
                        <span className="text-muted-foreground">
                          {new Date(rep.modifiedAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </main>
  )
}
