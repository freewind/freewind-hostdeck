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
import { Radio, RotateCw, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useWireguard } from "./queries"
import {
  explainInbound,
  HostTuningSection,
  serviceBadgeVariant,
  serviceStateLabel,
} from "./shared"

export const XrayPage = () => {
  const { overviewQuery, refresh, restartXrayMutation } = useWireguard()
  const [confirmRestart, setConfirmRestart] = useState(false)
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Radio className="size-4" />
          <PageHeader title="Xray 节点" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <Badge variant={serviceBadgeVariant(data.xray.serviceState)}>
                {serviceStateLabel(data.xray.serviceState)}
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
          查看当前主机的 Xray 代理节点状态与脱敏入站摘要（不显示 UUID、私钥或
          ShortId）。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载 Xray 状态失败</AlertTitle>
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

        {data ? (
          <>
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Radio className="size-4" />
                        Xray 服务
                      </CardTitle>
                      {data.xray.installed ? (
                        <SplitButton
                          size="sm"
                          variant={
                            data.xray.serviceState === "active"
                              ? "default"
                              : data.xray.serviceState === "failed"
                                ? "destructive-soft"
                                : "secondary"
                          }
                          disabled={restartXrayMutation.isPending}
                          menuClassName="w-max min-w-28"
                          menuAriaLabel="操作 Xray 服务"
                          menu={
                            <DropdownMenuItem
                              onClick={() => setConfirmRestart(true)}
                            >
                              <RotateCw className="size-3.5" />
                              重启 Xray
                            </DropdownMenuItem>
                          }
                        >
                          {serviceStateLabel(data.xray.serviceState)}
                        </SplitButton>
                      ) : (
                        <Badge
                          variant={serviceBadgeVariant(data.xray.serviceState)}
                        >
                          {serviceStateLabel(data.xray.serviceState)}
                        </Badge>
                      )}
                    </div>
                    <CardDescription>
                      {data.xray.version ?? "未检测到 Xray 二进制版本信息。"}
                    </CardDescription>
                    {data.xray.accessLog || data.xray.logLevel ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {data.xray.logLevel ? (
                          <Badge variant="outline">
                            loglevel: {data.xray.logLevel}
                          </Badge>
                        ) : null}
                        {data.xray.accessLog ? (
                          <Badge
                            variant={
                              data.xray.accessLog === "none"
                                ? "outline"
                                : "secondary"
                            }
                          >
                            access log: {data.xray.accessLog}
                          </Badge>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <AlertDialog
                    open={confirmRestart}
                    onOpenChange={setConfirmRestart}
                  >
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>确认重启 Xray？</AlertDialogTitle>
                        <AlertDialogDescription>
                          正在经该 Xray 服务转发的连接会短暂中断约 1～3
                          秒后自动重连。
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => restartXrayMutation.mutate()}
                        >
                          确认重启
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {!data.xray.installed ? (
                  <Empty className="py-6">
                    <EmptyHeader>
                      <EmptyTitle>此主机未部署 Xray</EmptyTitle>
                      <EmptyDescription>
                        当前主机未安装 Xray 服务。
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : data.xray.inbounds.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    已安装 Xray，但未能读取入站配置摘要（请确认免密 sudo
                    权限）。
                  </p>
                ) : (
                  data.xray.inbounds.map((inbound, idx) => (
                    <div
                      key={inbound.tag ?? `${inbound.protocol}-${idx}`}
                      className="space-y-2 rounded-lg border p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {inbound.tag ?? inbound.protocol}
                        </span>
                        <Badge variant="outline" className="uppercase">
                          {inbound.protocol}
                        </Badge>
                        {inbound.security ? (
                          <Badge variant="secondary">{inbound.security}</Badge>
                        ) : null}
                        <Badge variant="outline" className="font-mono">
                          {inbound.listen ?? "*"}:{inbound.port ?? "?"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {explainInbound(inbound)}
                      </p>
                      {inbound.serverNames.length > 0 ||
                      inbound.minClientVer ? (
                        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                          {inbound.serverNames.length > 0 ? (
                            <span>
                              伪装域名 (SNI)：
                              <code className="rounded bg-subtle px-1">
                                {inbound.serverNames.join(", ")}
                              </code>
                            </span>
                          ) : null}
                          {inbound.minClientVer ? (
                            <span>
                              minClientVer：
                              <code className="rounded bg-subtle px-1">
                                {inbound.minClientVer}
                              </code>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <HostTuningSection
              tuning={data.networkTuning}
              journald={data.journald}
            />

            <Card>
              <CardHeader>
                <CardTitle className="text-base">说明</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>
                  <strong className="text-foreground">
                    为什么安全强度高于普通密码？
                  </strong>{" "}
                  VLESS + REALITY 使用随机 UUID、256 位 X25519 密钥对与随机
                  Short ID 联合校验，缺任一项直接静默回源到伪装域名。
                </p>
                <p>
                  <strong className="text-foreground">
                    Xray 26.x 兼容性提示：
                  </strong>{" "}
                  若使用 mihomo 客户端连接 REALITY，服务端需配置{" "}
                  <code className="rounded bg-subtle px-1">
                    minClientVer: &quot;0.0.0&quot;
                  </code>
                  ，客户端需开启{" "}
                  <code className="rounded bg-subtle px-1">
                    support-x25519mlkem768: true
                  </code>
                  。
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  )
}
