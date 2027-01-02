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
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Copy, RotateCw, TriangleAlert, Zap } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useWireguard } from "./queries"
import {
  formatBufferBytes,
  HostTuningSection,
  serviceBadgeVariant,
  serviceStateLabel,
} from "./shared"

export const Hysteria2Page = () => {
  const { overviewQuery, refresh, restartHysteria2Mutation } = useWireguard()
  const [confirmRestart, setConfirmRestart] = useState(false)
  const data = overviewQuery.data
  const hy2 = data?.hysteria2

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`已复制${label}`)
    } catch {
      toast.error(`复制${label}失败`)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Zap className="size-4" />
          <PageHeader
            title="Hysteria2 节点"
            loading={overviewQuery.isLoading}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {hy2 ? (
              <Badge variant={serviceBadgeVariant(hy2.serviceState)}>
                {serviceStateLabel(hy2.serviceState)}
              </Badge>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          查看当前主机的 Hysteria2（QUIC / UDP）抗丢包代理服务、带宽配置、QUIC
          窗口与证书指纹（不显示密码或私钥）。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载 Hysteria2 状态失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查当前主机是否在线"}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? <Skeleton className="h-44 w-full" /> : null}

        {data?.warnings.map((warning) => (
          <Alert key={warning}>
            <TriangleAlert className="size-4" />
            <AlertTitle>提示</AlertTitle>
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        ))}

        {data && !hy2 ? (
          <Alert>
            <TriangleAlert className="size-4" />
            <AlertTitle>当前主机 HostDeck 版本较旧</AlertTitle>
            <AlertDescription>
              未返回 Hysteria2 状态数据，请先将该主机的 HostDeck
              更新到最新版本后再刷新。
            </AlertDescription>
          </Alert>
        ) : null}

        {hy2 ? (
          <>
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Zap className="size-4" />
                        Hysteria2 服务
                      </CardTitle>
                      {hy2.installed ? (
                        <SplitButton
                          size="sm"
                          variant={
                            hy2.serviceState === "active"
                              ? "default"
                              : hy2.serviceState === "failed"
                                ? "destructive-soft"
                                : "secondary"
                          }
                          disabled={restartHysteria2Mutation.isPending}
                          menuClassName="w-max min-w-32"
                          menuAriaLabel="操作 Hysteria2 服务"
                          menu={
                            <DropdownMenuItem
                              onClick={() => setConfirmRestart(true)}
                            >
                              <RotateCw className="size-3.5" />
                              重启 Hysteria2
                            </DropdownMenuItem>
                          }
                        >
                          {serviceStateLabel(hy2.serviceState)}
                        </SplitButton>
                      ) : (
                        <Badge variant={serviceBadgeVariant(hy2.serviceState)}>
                          {serviceStateLabel(hy2.serviceState)}
                        </Badge>
                      )}
                      <Badge variant="outline">QUIC / UDP</Badge>
                    </div>
                    <CardDescription>
                      {hy2.version
                        ? `Hysteria2 ${hy2.version}`
                        : "未检测到 Hysteria2 版本信息。"}
                    </CardDescription>
                  </div>
                  <AlertDialog
                    open={confirmRestart}
                    onOpenChange={setConfirmRestart}
                  >
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          确认重启 Hysteria2？
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          正在经该 Hysteria2 节点转发的 QUIC 连接会短暂中断约
                          1～3 秒后自动重连。
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => restartHysteria2Mutation.mutate()}
                        >
                          确认重启
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {!hy2.installed ? (
                  <Empty className="py-6">
                    <EmptyHeader>
                      <EmptyTitle>此主机未部署 Hysteria2</EmptyTitle>
                      <EmptyDescription>
                        当前主机未安装 Hysteria2 服务端（hysteria-server）。
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5 rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">
                        监听地址
                      </div>
                      <div className="font-mono text-sm break-all">
                        {hy2.listen ?? "未读取（请确认免密 sudo 权限）"}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        可与 Xray 共享 443 端口（UDP 与 TCP 互不冲突）。
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">
                        伪装回源（Masquerade）
                      </div>
                      <div className="font-mono text-sm break-all">
                        {hy2.masqueradeUrl ?? "未配置"}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        未通过认证的探测请求将透明反代至伪装站点。
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">
                        服务端带宽声明（上行 / 下行）
                      </div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
                        <span>
                          {hy2.bandwidthUp ?? "自动"} /{" "}
                          {hy2.bandwidthDown ?? "自动"}
                        </span>
                        {hy2.ignoreClientBandwidth !== null ? (
                          <Badge variant="secondary">
                            {hy2.ignoreClientBandwidth
                              ? "强制忽略客户端带宽"
                              : "允许客户端协商 Brutal"}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        配合 Brutal
                        拥塞控制，在高丢包跨境链路上可显著提升单线程下载速度。
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">
                        QUIC 接收窗口（流 / 连接）
                      </div>
                      <div className="font-mono text-sm">
                        流：{formatBufferBytes(hy2.quicInitStreamReceiveWindow)}{" "}
                        → {formatBufferBytes(hy2.quicMaxStreamReceiveWindow)}
                      </div>
                      <div className="font-mono text-sm">
                        连接：{formatBufferBytes(hy2.quicInitConnReceiveWindow)}{" "}
                        → {formatBufferBytes(hy2.quicMaxConnReceiveWindow)}
                      </div>
                    </div>

                    {hy2.tlsFingerprint ? (
                      <div className="space-y-1.5 rounded-lg border p-3 md:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground">
                            TLS 证书 SHA256 指纹（用于客户端 fingerprint
                            固定校验）
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void copyText(
                                "证书指纹",
                                hy2.tlsFingerprint ?? ""
                              )
                            }
                          >
                            <Copy className="size-3.5" />
                            复制指纹
                          </Button>
                        </div>
                        <div className="font-mono text-xs break-all">
                          {hy2.tlsFingerprint}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </CardContent>
            </Card>

            <HostTuningSection
              tuning={data?.networkTuning}
              journald={data?.journald}
            />

            <Card>
              <CardHeader>
                <CardTitle className="text-base">说明</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>
                  <strong className="text-foreground">
                    为什么普通直连线路建议叠加 Hysteria2？
                  </strong>{" "}
                  电信普通 163（AS4134）等线路在高 RTT 与 6%～18%
                  丢包下会严重压制单条 TCP 吞吐；Hysteria2 基于 UDP/QUIC 与
                  Brutal 速率控制，通常可把单线程速度提升 2 倍以上。
                </p>
                <p>
                  <strong className="text-foreground">与 Xray 共存：</strong>{" "}
                  Xray 占用{" "}
                  <code className="rounded bg-subtle px-1">443/tcp</code>
                  ，Hysteria2 占用{" "}
                  <code className="rounded bg-subtle px-1">443/udp</code>
                  ，客户端可配置{" "}
                  <code className="rounded bg-subtle px-1">url-test</code> 或{" "}
                  <code className="rounded bg-subtle px-1">fallback</code>{" "}
                  互为备胎。
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  )
}
