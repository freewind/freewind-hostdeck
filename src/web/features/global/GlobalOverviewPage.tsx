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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { GlobalHostDisk, GlobalHostSnapshot } from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { formatBytes } from "@shared/format"
import { computeExpiryCountdown } from "@shared/hosts"
import { ExpiryBadge } from "@web/components/custom/ExpiryBadge"
import { HostIcon } from "@web/components/custom/HostIcon"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import {
  Activity,
  ArrowUpRight,
  Ban,
  CalendarClock,
  HardDrive,
  LayoutGrid,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react"
import { useState } from "react"
import { DiskBar, formatSampleTime, formatUptime } from "./components"
import type { GlobalPageKey } from "./pages"
import { useGlobalOverview } from "./queries"

type GlobalOverviewPageProps = {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
  onSelectGlobalPage: (page: GlobalPageKey) => void
}

const HostSecurityBadges = ({
  host,
  onOpenHostFeature,
}: {
  host: GlobalHostSnapshot
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  if (!host.reachable) {
    return <span className="text-xs text-muted-foreground">—</span>
  }
  const versionBadge =
    host.versionStatus === "outdated" ? (
      <Badge variant="outline" className="text-xs">
        {host.version ? `旧版本 ${host.version}` : "未上报版本"}
      </Badge>
    ) : host.versionStatus === "newer" ? (
      <Badge variant="secondary" className="text-xs">
        新于控制端 {host.version}
      </Badge>
    ) : host.versionStatus === "mismatch" ? (
      <Badge variant="outline" className="text-xs">
        版本不同 {host.version}
      </Badge>
    ) : null
  const sec = host.security
  if (!sec) {
    return (
      versionBadge ?? (
        <span className="text-xs text-muted-foreground">未采集</span>
      )
    )
  }
  return (
    <div className="flex flex-wrap gap-1">
      {versionBadge}
      {sec.wireguardInterfaces > 0 ? (
        <Badge
          variant={
            sec.wireguardActive === sec.wireguardInterfaces
              ? "outline"
              : "destructive"
          }
          className="cursor-pointer text-xs"
          onClick={() => onOpenHostFeature(host.id, "wireguard")}
        >
          WG {sec.wireguardActive}/{sec.wireguardInterfaces}
          {sec.wireguardPeersTotal > 0
            ? ` · ${sec.wireguardPeersOnline}/${sec.wireguardPeersTotal}`
            : ""}
        </Badge>
      ) : null}
      {sec.xrayServiceState ? (
        <Badge
          variant={
            sec.xrayServiceState === "active" ? "outline" : "destructive"
          }
          className="cursor-pointer text-xs"
          onClick={() => onOpenHostFeature(host.id, "xray")}
        >
          Xray{" "}
          {sec.xrayServiceState === "active" ? "正常" : sec.xrayServiceState}
        </Badge>
      ) : null}
      {sec.fail2banBannedCount > 0 ? (
        <Badge
          variant="destructive"
          className="cursor-pointer text-xs"
          onClick={() => onOpenHostFeature(host.id, "ssh-security")}
        >
          <Ban className="mr-1 size-3" />
          封禁 {sec.fail2banBannedCount}
        </Badge>
      ) : sec.fail2banServiceState === "active" ? (
        <Badge
          variant="outline"
          className="cursor-pointer text-xs"
          onClick={() => onOpenHostFeature(host.id, "ssh-security")}
        >
          f2b 正常
        </Badge>
      ) : null}
      {sec.sshPasswordAuth === "yes" || sec.sshPermitRootLogin === "yes" ? (
        <Badge
          variant="secondary"
          className="cursor-pointer text-xs"
          onClick={() => onOpenHostFeature(host.id, "ssh-security")}
        >
          SSH 待加固
        </Badge>
      ) : null}
    </div>
  )
}

const HostMobileCard = ({
  host,
  onOpenHostFeature,
}: {
  host: GlobalHostSnapshot
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const tightestDisk = host.disks[0]
    ? [...host.disks].sort((a, b) => b.usedPercent - a.usedPercent)[0]
    : null

  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <span
              role="img"
              className={
                host.reachable
                  ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                  : "inline-block size-2 shrink-0 rounded-full bg-destructive"
              }
              aria-label={host.reachable ? "在线" : "不可达"}
            />
            <HostIcon
              icon={host.icon}
              iconColor={host.iconColor}
              isLocal={host.isLocal}
            />
            <span className="truncate text-sm font-medium">{host.name}</span>
            {host.isLocal ? <Badge variant="secondary">本机</Badge> : null}
            <ExpiryBadge expiresAt={host.expiresAt} short />
          </div>
          <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            {host.hostAddress ? (
              <span className="font-mono">{host.hostAddress}</span>
            ) : null}
            {host.latencyMs !== null ? (
              <span className="font-mono">{host.latencyMs} ms</span>
            ) : null}
            {host.platform ? <span>{host.platform}</span> : null}
            {host.uptimeSeconds !== null ? (
              <span>已运行 {formatUptime(host.uptimeSeconds)}</span>
            ) : null}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onOpenHostFeature(host.id, "overview")}
        >
          进入
          <ArrowUpRight className="size-3.5" />
        </Button>
      </div>

      {!host.reachable ? (
        <p className="text-xs text-destructive">{host.error ?? "主机不可达"}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded bg-muted/40 p-2">
              <div className="text-muted-foreground">CPU 负载</div>
              <div className="font-mono font-medium">
                {host.cpuLoad1 !== null ? host.cpuLoad1.toFixed(2) : "—"}
                {host.cpuCoreCount ? ` / ${host.cpuCoreCount} 核` : ""}
              </div>
            </div>
            <div className="rounded bg-muted/40 p-2">
              <div className="text-muted-foreground">内存使用</div>
              <div className="font-mono font-medium">
                {host.memoryUsedPercent !== null
                  ? `${host.memoryUsedPercent.toFixed(0)}%`
                  : "—"}
                {host.memoryTotalBytes
                  ? ` (${formatBytes(host.memoryTotalBytes)})`
                  : ""}
              </div>
            </div>
            <div className="col-span-2 rounded bg-muted/40 p-2">
              <div className="mb-1 flex items-center justify-between text-muted-foreground">
                <span>
                  最紧张磁盘{tightestDisk ? `（${tightestDisk.mount}）` : ""}
                </span>
                {tightestDisk ? (
                  <span className="font-mono">
                    剩 {formatBytes(tightestDisk.freeBytes)}
                  </span>
                ) : null}
              </div>
              {tightestDisk ? (
                <DiskBar
                  percent={tightestDisk.usedPercent}
                  level={tightestDisk.level}
                />
              ) : (
                <span className="text-muted-foreground">无磁盘数据</span>
              )}
            </div>
          </div>
          <HostSecurityBadges
            host={host}
            onOpenHostFeature={onOpenHostFeature}
          />
        </>
      )}
    </div>
  )
}

export const GlobalOverviewPage = ({
  onOpenHostFeature,
  onSelectGlobalPage,
}: GlobalOverviewPageProps) => {
  const { overviewQuery, refresh } = useGlobalOverview()
  const [hostFilter, setHostFilter] = useState<"all" | "online" | "offline">(
    "all"
  )

  const data = overviewQuery.data
  const filteredHosts = (data?.hosts ?? []).filter((host) => {
    if (hostFilter === "online") return host.reachable
    if (hostFilter === "offline") return !host.reachable
    return true
  })

  const soonestExpiring = (data?.hosts ?? [])
    .map((host) => ({
      host,
      expiry: computeExpiryCountdown(host.expiresAt),
    }))
    .filter(
      (
        item
      ): item is {
        host: GlobalHostSnapshot
        expiry: NonNullable<ReturnType<typeof computeExpiryCountdown>>
      } => item.expiry !== null
    )
    .sort((a, b) => a.expiry.daysRemaining - b.expiry.daysRemaining)[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <LayoutGrid className="size-4" />
          <PageHeader title="主机总览" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载全局总览失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
            <Skeleton className="h-56 w-full" />
          </div>
        ) : null}

        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="flex items-center gap-1.5">
                    <Activity className="size-3.5" />
                    主机在线状态
                  </CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {data.summary.onlineHosts} / {data.summary.totalHosts}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {data.summary.offlineHosts > 0
                    ? `${data.summary.offlineHosts} 台不可达`
                    : "全部主机在线"}
                  {data.summary.outdatedHosts > 0
                    ? ` · ${data.summary.outdatedHosts} 台版本较旧`
                    : ""}
                </CardContent>
              </Card>

              <Card
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() => onSelectGlobalPage("disks")}
              >
                <CardHeader className="pb-2">
                  <CardDescription className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <HardDrive className="size-3.5" />
                      总磁盘使用量
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {formatBytes(data.summary.usedDiskBytes)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  共 {formatBytes(data.summary.totalDiskBytes)} · 剩余{" "}
                  {formatBytes(data.summary.freeDiskBytes)}
                  {data.summary.maxDiskUsedPercent !== null
                    ? ` · 最高 ${data.summary.maxDiskUsedPercent.toFixed(0)}%`
                    : ""}
                </CardContent>
              </Card>

              <Card
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() => onSelectGlobalPage("alerts")}
              >
                <CardHeader className="pb-2">
                  <CardDescription className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <ShieldAlert className="size-3.5" />
                      待关注告警
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {data.summary.criticalAlerts + data.summary.warningAlerts}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  严重 {data.summary.criticalAlerts} · 警告{" "}
                  {data.summary.warningAlerts} · 提示 {data.summary.infoAlerts}
                </CardContent>
              </Card>

              <Card
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() => onSelectGlobalPage("alerts")}
              >
                <CardHeader className="pb-2">
                  <CardDescription className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Ban className="size-3.5" />
                      fail2ban 当前封禁
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {data.summary.totalBannedIps}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {data.summary.totalBannedIps > 0
                    ? "点击进入异常告警定向解封"
                    : "暂无活跃封禁 IP"}
                </CardContent>
              </Card>

              <Card
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() =>
                  soonestExpiring
                    ? onOpenHostFeature(soonestExpiring.host.id, "hosts")
                    : onSelectGlobalPage("alerts")
                }
              >
                <CardHeader className="pb-2">
                  <CardDescription className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <CalendarClock className="size-3.5" />
                      主机到期
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {data.summary.expiringSoonHosts}
                  </CardTitle>
                </CardHeader>
                <CardContent className="truncate text-xs text-muted-foreground">
                  {soonestExpiring
                    ? `最近：${soonestExpiring.host.name}（${soonestExpiring.expiry.label}）`
                    : "未设置到期日期"}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader className="gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base">主机状态矩阵</CardTitle>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        {
                          id: "all",
                          label: `全部 (${data.summary.totalHosts})`,
                        },
                        {
                          id: "online",
                          label: `在线 (${data.summary.onlineHosts})`,
                        },
                        {
                          id: "offline",
                          label: `不可达 (${data.summary.offlineHosts})`,
                        },
                      ] as const
                    ).map((item) => (
                      <Button
                        key={item.id}
                        size="sm"
                        variant={hostFilter === item.id ? "default" : "outline"}
                        onClick={() => setHostFilter(item.id)}
                      >
                        {item.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 md:hidden">
                  {filteredHosts.map((host) => (
                    <HostMobileCard
                      key={host.id}
                      host={host}
                      onOpenHostFeature={onOpenHostFeature}
                    />
                  ))}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>主机 / 延迟</TableHead>
                        <TableHead>到期</TableHead>
                        <TableHead>系统 / 运行时间</TableHead>
                        <TableHead>CPU 负载</TableHead>
                        <TableHead>内存</TableHead>
                        <TableHead>网络 (下 / 上)</TableHead>
                        <TableHead>最紧张磁盘</TableHead>
                        <TableHead>组网与安全</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredHosts.map((host) => {
                        const tightestDisk: GlobalHostDisk | null = host
                          .disks[0]
                          ? [...host.disks].sort(
                              (a, b) => b.usedPercent - a.usedPercent
                            )[0]
                          : null

                        return (
                          <TableRow key={host.id}>
                            <TableCell>
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-2">
                                  <span
                                    role="img"
                                    className={
                                      host.reachable
                                        ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                        : "inline-block size-2 shrink-0 rounded-full bg-destructive"
                                    }
                                    aria-label={
                                      host.reachable ? "在线" : "不可达"
                                    }
                                  />
                                  <HostIcon
                                    icon={host.icon}
                                    iconColor={host.iconColor}
                                    isLocal={host.isLocal}
                                  />
                                  <span className="font-medium">
                                    {host.name}
                                  </span>
                                  {host.isLocal ? (
                                    <Badge variant="secondary">本机</Badge>
                                  ) : null}
                                </div>
                                <span className="font-mono text-xs text-muted-foreground">
                                  {host.hostAddress ?? "本地控制端"}
                                  {host.latencyMs !== null
                                    ? ` · ${host.latencyMs} ms`
                                    : ""}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              {host.expiresAt !== null ? (
                                <ExpiryBadge
                                  expiresAt={host.expiresAt}
                                  showDate
                                />
                              ) : (
                                <span className="text-muted-foreground">
                                  无到期
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              {host.reachable ? (
                                <div className="space-y-0.5">
                                  <div className="max-w-44 truncate">
                                    {host.osVersion ?? host.platform ?? "—"}
                                  </div>
                                  <div className="text-muted-foreground">
                                    {formatUptime(host.uptimeSeconds)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-destructive">
                                  {host.error ?? "不可达"}
                                </span>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {host.cpuLoad1 !== null
                                ? `${host.cpuLoad1.toFixed(2)}${host.cpuCoreCount ? ` / ${host.cpuCoreCount}c` : ""}`
                                : "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {host.memoryUsedPercent !== null ? (
                                <div className="space-y-0.5">
                                  <div>
                                    {host.memoryUsedPercent.toFixed(0)}%
                                  </div>
                                  <div className="text-muted-foreground">
                                    {host.memoryUsedBytes !== null &&
                                    host.memoryTotalBytes !== null
                                      ? `${formatBytes(host.memoryUsedBytes)} / ${formatBytes(host.memoryTotalBytes)}`
                                      : ""}
                                  </div>
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {host.networkDownloadRate !== null &&
                              host.networkUploadRate !== null
                                ? `${formatBytes(host.networkDownloadRate)}/s / ${formatBytes(host.networkUploadRate)}/s`
                                : "—"}
                            </TableCell>
                            <TableCell>
                              {tightestDisk ? (
                                <div className="space-y-0.5">
                                  <DiskBar
                                    percent={tightestDisk.usedPercent}
                                    level={tightestDisk.level}
                                  />
                                  <div className="font-mono text-xs text-muted-foreground">
                                    {tightestDisk.mount} · 剩{" "}
                                    {formatBytes(tightestDisk.freeBytes)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              <HostSecurityBadges
                                host={host}
                                onOpenHostFeature={onOpenHostFeature}
                              />
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  onOpenHostFeature(host.id, "overview")
                                }
                              >
                                进入
                                <ArrowUpRight className="size-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  )
}
