import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Skeleton } from "@web/components/ui/skeleton"
import { Ban, TriangleAlert } from "lucide-react"
import { useWireguard } from "./queries"
import { serviceBadgeVariant, serviceStateLabel } from "./shared"

export const Fail2banPage = () => {
  const { overviewQuery, refresh, unbanMutation } = useWireguard()
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Ban className="size-4" />
          <PageHeader
            title="fail2ban 防爆破"
            loading={overviewQuery.isLoading}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <Badge variant={serviceBadgeVariant(data.fail2ban.serviceState)}>
                {serviceStateLabel(data.fail2ban.serviceState)}
              </Badge>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          查看 fail2ban 自动拉黑的攻击 IP
          与失败统计，误封自己的网络时可在此一键解封。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载 fail2ban 状态失败</AlertTitle>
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
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Ban className="size-4" />
                    监控规则（Jail）与封禁列表
                  </CardTitle>
                  <CardDescription>
                    连续认证失败超过阈值会自动拉黑来源
                    IP，可在下方查看统计并一键解封误封地址。
                  </CardDescription>
                </div>
                <Badge
                  variant={serviceBadgeVariant(data.fail2ban.serviceState)}
                >
                  {serviceStateLabel(data.fail2ban.serviceState)}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {!data.fail2ban.installed ? (
                <Empty className="py-6">
                  <EmptyHeader>
                    <EmptyTitle>此主机未安装 fail2ban</EmptyTitle>
                    <EmptyDescription>
                      当前主机未安装 fail2ban 服务。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : data.fail2ban.jails.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {data.sudoReadAvailable
                    ? "当前没有启用的监控规则（jail）。"
                    : "需要免密 sudo 权限读取 fail2ban 封禁详情。"}
                </p>
              ) : (
                data.fail2ban.jails.map((jail) => (
                  <div
                    key={jail.name}
                    className="space-y-2 rounded-lg border p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">规则：{jail.name}</span>
                      <Badge variant="outline">
                        当前封禁 {jail.currentlyBanned}
                      </Badge>
                      <Badge variant="secondary">
                        累计封禁 {jail.totalBanned}
                      </Badge>
                      <Badge variant="secondary">
                        累计失败 {jail.totalFailed}
                      </Badge>
                    </div>
                    {jail.bannedIps.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        当前没有被封禁的 IP。
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {jail.bannedIps.map((ip) => (
                          <div
                            key={ip}
                            className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-xs"
                          >
                            <span className="font-mono">{ip}</span>
                            <AlertDialog>
                              <AlertDialogTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={unbanMutation.isPending}
                                  >
                                    解封
                                  </Button>
                                }
                              />
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>
                                    确认解封 {ip}？
                                  </AlertDialogTitle>
                                  <AlertDialogDescription>
                                    解封后该 IP 会立即恢复访问 {jail.name}{" "}
                                    对应端口，请确认这是误封的自己的网络地址。
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>取消</AlertDialogCancel>
                                  <AlertDialogAction
                                    onClick={() =>
                                      unbanMutation.mutate({
                                        jail: jail.name,
                                        ip,
                                      })
                                    }
                                  >
                                    确认解封
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
