import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { SplitButton } from "@freewind-ui/components/split-button"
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
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type {
  WireguardInterface,
  WireguardPeer,
  WireguardPingResult,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { Activity, Network, RotateCw, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useWireguard } from "./queries"
import { formatAge, HostTuningSection, serviceStateLabel } from "./shared"

const guessPingIp = (allowedIps: string[]): string | null => {
  const first = allowedIps.find((cidr) => cidr.endsWith("/32"))
  if (!first) return null
  return first.slice(0, -3)
}

const PeerRowActions = ({
  peer,
  pingingTarget,
  onPing,
  lastResult,
}: {
  peer: WireguardPeer
  pingingTarget: string | null
  onPing: (ip: string) => void
  lastResult: WireguardPingResult | null
}) => {
  const ip = guessPingIp(peer.allowedIps)
  if (!ip) return <span className="text-xs text-muted-foreground">—</span>
  const isBusy = pingingTarget === ip
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={pingingTarget !== null}
        onClick={() => onPing(ip)}
      >
        <Activity className="size-3.5" />
        {isBusy ? "测速中…" : `测 ${ip}`}
      </Button>
      {lastResult?.target === ip ? (
        <span
          className={
            lastResult.reachable
              ? "text-xs text-emerald-600 dark:text-emerald-400"
              : "text-xs text-destructive"
          }
        >
          {lastResult.reachable ? `${lastResult.avgMs ?? "?"} ms` : "超时/丢包"}
        </span>
      ) : null}
    </div>
  )
}

const WireguardInterfaceCard = ({
  iface,
  pingingTarget,
  lastPingResult,
  restarting,
  onPing,
  onRestart,
}: {
  iface: WireguardInterface
  pingingTarget: string | null
  lastPingResult: WireguardPingResult | null
  restarting: boolean
  onPing: (ip: string) => void
  onRestart: (name: string) => void
}) => {
  const [confirmRestart, setConfirmRestart] = useState(false)
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Network className="size-4" />
                {iface.name}
              </CardTitle>
              <SplitButton
                size="sm"
                variant={
                  iface.serviceState === "active"
                    ? "default"
                    : iface.serviceState === "failed"
                      ? "destructive-soft"
                      : "secondary"
                }
                disabled={restarting}
                menuClassName="w-max min-w-28"
                menuAriaLabel={`操作 ${iface.name}`}
                menu={
                  <DropdownMenuItem onClick={() => setConfirmRestart(true)}>
                    <RotateCw className="size-3.5" />
                    重启 {iface.name}
                  </DropdownMenuItem>
                }
              >
                {serviceStateLabel(iface.serviceState)}
              </SplitButton>
              {iface.address ? (
                <Badge variant="outline" className="font-mono">
                  {iface.address}
                </Badge>
              ) : null}
              {iface.listenPort ? (
                <Badge variant="secondary" className="font-mono">
                  UDP {iface.listenPort}
                </Badge>
              ) : null}
            </div>
            <CardDescription>
              WireGuard 加密虚拟网卡（仅展示公钥指纹与状态，不返回私钥）。
            </CardDescription>
          </div>

          <AlertDialog open={confirmRestart} onOpenChange={setConfirmRestart}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>确认重启 {iface.name}？</AlertDialogTitle>
                <AlertDialogDescription>
                  这会执行 systemctl restart wg-quick@{iface.name}
                  。经该隧道连接的设备会短暂断开约 2～5
                  秒后自动重新握手；如果你当前正通过该隧道访问这台机器，页面可能会短暂重连。
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>取消</AlertDialogCancel>
                <AlertDialogAction onClick={() => onRestart(iface.name)}>
                  确认重启
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardHeader>

      <CardContent>
        {iface.peers.length === 0 ? (
          <Empty className="py-6">
            <EmptyHeader>
              <EmptyTitle>暂无对端节点（Peer）详情</EmptyTitle>
              <EmptyDescription>
                可能是该主机尚未配置对端，或当前用户缺少免密 sudo 权限读取 wg
                实时状态。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>节点 / 状态</TableHead>
                  <TableHead>对端地址 (Endpoint)</TableHead>
                  <TableHead>允许网段 (AllowedIPs)</TableHead>
                  <TableHead>最近握手</TableHead>
                  <TableHead>流量 (收 / 发)</TableHead>
                  <TableHead>连通性</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {iface.peers.map((peer) => (
                  <TableRow key={peer.publicKey}>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <StatusDot
                            role="img"
                            tone={peer.online ? "success" : "neutral"}
                            aria-label={peer.online ? "在线" : "离线或未握手"}
                          />
                          <span className="font-medium">
                            {peer.label ?? "未命名节点"}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-muted-foreground">
                          {peer.publicKey.slice(0, 12)}…
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {peer.endpoint ?? "尚未连入"}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {peer.allowedIps.map((cidr) => (
                          <Badge
                            key={cidr}
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {cidr}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {formatAge(peer.handshakeAgeSec)}
                    </TableCell>
                    <TableCell className="font-mono text-xs whitespace-nowrap">
                      {formatBytes(peer.rxBytes)} / {formatBytes(peer.txBytes)}
                    </TableCell>
                    <TableCell>
                      <PeerRowActions
                        peer={peer}
                        pingingTarget={pingingTarget}
                        onPing={onPing}
                        lastResult={lastPingResult}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export const WireguardPage = () => {
  const { overviewQuery, refresh, pingMutation, restartInterfaceMutation } =
    useWireguard()
  const [customIp, setCustomIp] = useState("")

  const data = overviewQuery.data
  const pingingTarget = pingMutation.isPending ? pingMutation.variables : null
  const lastPingResult = pingMutation.data ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Network className="size-4" />
          <PageHeader
            title="WireGuard 组网"
            loading={overviewQuery.isLoading}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? <Badge variant="secondary">{data.hostname}</Badge> : null}
            <RefreshButton
              onRefresh={refresh}
              loading={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          查看与管理当前主机的 WireGuard
          加密隧道、对端握手状态、流量与延迟测试（不显示私钥）。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载 WireGuard 状态失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查当前主机是否在线或升级到最新版本"}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : null}

        {data?.warnings.map((warning) => (
          <Alert key={warning}>
            <TriangleAlert className="size-4" />
            <AlertTitle>提示</AlertTitle>
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        ))}

        {data ? (
          <>
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">
                  快捷连通测试（Ping）
                </CardTitle>
                <CardDescription>
                  输入目标 IPv4 或 IPv6 地址，发送 3 个 ICMP 包测试延迟与丢包。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  aria-label="Ping 目标 IP"
                  value={customIp}
                  onChange={(e) => setCustomIp(e.target.value)}
                  placeholder="输入 IPv4 或 IPv6 地址"
                  className="font-mono sm:max-w-xs"
                />
                <Button
                  disabled={pingMutation.isPending || customIp.trim() === ""}
                  onClick={() => pingMutation.mutate(customIp.trim())}
                >
                  <Activity className="size-4" />
                  {pingMutation.isPending ? "测试中…" : "测试连通性"}
                </Button>
                {lastPingResult ? (
                  <span
                    className={
                      lastPingResult.reachable
                        ? "text-xs text-emerald-600 dark:text-emerald-400"
                        : "text-xs text-destructive"
                    }
                  >
                    {lastPingResult.target}：{lastPingResult.rawSummary}
                  </span>
                ) : null}
              </CardContent>
            </Card>

            {data.interfaces.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>
                    {data.wireguardInstalled
                      ? "未发现运行中的 WireGuard 接口"
                      : "此主机未安装 WireGuard"}
                  </EmptyTitle>
                  <EmptyDescription>
                    当前主机没有处于运行状态的 WireGuard 接口。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              data.interfaces.map((iface) => (
                <WireguardInterfaceCard
                  key={iface.name}
                  iface={iface}
                  pingingTarget={pingingTarget}
                  lastPingResult={lastPingResult}
                  restarting={restartInterfaceMutation.isPending}
                  onPing={(ip) => pingMutation.mutate(ip)}
                  onRestart={(name) =>
                    restartInterfaceMutation.mutate({ name })
                  }
                />
              ))
            )}

            <HostTuningSection
              tuning={data.networkTuning}
              journald={data.journald}
            />

            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    AllowedIPs 有什么作用？
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    <code className="rounded bg-subtle px-1">AllowedIPs</code>{" "}
                    决定哪些网段的数据会走对应
                    Peer，既用于路由也用于源地址校验。
                  </p>
                  <p>
                    将虚拟网段与本地局域网分开，可以防止外部节点默认访问整片内网，只在需要时按网段显式放行。
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    握手与 Keepalive 说明
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    WireGuard 仅在有流量时握手，近 180
                    秒内完成过握手标记为在线。
                  </p>
                  <p>
                    位于 NAT 后的客户端建议开启{" "}
                    <code className="rounded bg-subtle px-1">
                      PersistentKeepalive = 25
                    </code>{" "}
                    以维持连接；连接与隧道网段重叠的本地 Wi-Fi
                    时建议先关闭客户端隧道避免冲突。
                  </p>
                </CardContent>
              </Card>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
