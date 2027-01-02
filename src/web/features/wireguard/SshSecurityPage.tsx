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
  AlertDialogTrigger,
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
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Ban, Lock, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useWireguard } from "./queries"
import {
  SecurityCheckRow,
  serviceBadgeVariant,
  serviceStateLabel,
} from "./shared"

export type SshSecurityTab = "ssh" | "fail2ban"

type SshSecurityPageProps = {
  initialTab?: SshSecurityTab
  onTabChange?: (tab: SshSecurityTab) => void
}

export const SshSecurityPage = ({
  initialTab = "ssh",
  onTabChange,
}: SshSecurityPageProps) => {
  const { overviewQuery, refresh, unbanMutation } = useWireguard()
  const [activeTab, setActiveTab] = useState<SshSecurityTab>(initialTab)
  const data = overviewQuery.data

  const currentTab = onTabChange ? initialTab : activeTab
  const handleTabChange = (value: string) => {
    const next: SshSecurityTab = value === "fail2ban" ? "fail2ban" : "ssh"
    setActiveTab(next)
    onTabChange?.(next)
  }

  const totalBanned =
    data?.fail2ban.jails.reduce((sum, j) => sum + j.currentlyBanned, 0) ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Lock className="size-4" />
          <PageHeader title="SSH 安全" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? <Badge variant="secondary">{data.hostname}</Badge> : null}
            {data?.fail2ban.installed ? (
              <Badge variant={serviceBadgeVariant(data.fail2ban.serviceState)}>
                fail2ban {serviceStateLabel(data.fail2ban.serviceState)}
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
          查看 SSH 登录加固策略、自动安全更新、内核转发与 fail2ban
          防爆破封禁列表；防火墙规则请到侧栏「防火墙」管理。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载 SSH 安全状态失败</AlertTitle>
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
          <Tabs
            value={currentTab}
            onValueChange={handleTabChange}
            className="space-y-4"
          >
            <TabsList>
              <TabsTrigger value="ssh" className="gap-1.5">
                <Lock className="size-3.5" />
                SSH 加固
              </TabsTrigger>
              <TabsTrigger value="fail2ban" className="gap-1.5">
                <Ban className="size-3.5" />
                fail2ban 防爆破
                {totalBanned > 0 ? (
                  <Badge variant="destructive" className="ml-1 px-1.5 py-0">
                    {totalBanned}
                  </Badge>
                ) : null}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="ssh" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Lock className="size-4" />
                    SSH 加固核查
                  </CardTitle>
                  <CardDescription>
                    绿色为推荐加固状态；黄色表示按当前网络环境需要放宽。
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-2">
                  <SecurityCheckRow
                    label="SSH 禁止 root 直接登录"
                    value={data.ssh.permitRootLogin ?? "未读取"}
                    good={
                      data.ssh.available
                        ? data.ssh.permitRootLogin === "no"
                        : null
                    }
                    hint="日常使用普通管理用户登录后再 sudo，避免外部直接撞 root。"
                  />
                  <SecurityCheckRow
                    label="SSH 禁止密码登录"
                    value={data.ssh.passwordAuthentication ?? "未读取"}
                    good={
                      data.ssh.available
                        ? data.ssh.passwordAuthentication === "no"
                        : null
                    }
                    hint="只认密钥文件，公网密码爆破脚本完全无效。"
                  />
                  <SecurityCheckRow
                    label="SSH 协议族"
                    value={data.ssh.addressFamily ?? "未读取"}
                    good={
                      data.ssh.available
                        ? data.ssh.addressFamily === "inet6"
                          ? true
                          : null
                        : null
                    }
                    hint="设为 inet6 表示仅监听 IPv6（可大幅减少 IPv4 公网扫描），any 表示同时监听 IPv4 与 IPv6。"
                  />
                  <SecurityCheckRow
                    label="单次连接最大重试"
                    value={
                      data.ssh.maxAuthTries !== null
                        ? `${data.ssh.maxAuthTries} 次`
                        : "未读取"
                    }
                    good={
                      data.ssh.maxAuthTries !== null
                        ? data.ssh.maxAuthTries <= 3
                        : null
                    }
                    hint="推荐 ≤ 3 次，配合 fail2ban 快速拉黑恶意扫描。"
                  />
                  <SecurityCheckRow
                    label="自动安全更新"
                    value={serviceStateLabel(data.unattendedUpgradesState)}
                    good={data.unattendedUpgradesState === "active"}
                    hint="每天自动安装系统安全补丁（不自动重启，避免中断业务）。"
                  />
                  <SecurityCheckRow
                    label="内核 IPv4 转发"
                    value={
                      data.ipForwardEnabled === null
                        ? "未知"
                        : data.ipForwardEnabled
                          ? "已开启"
                          : "已关闭"
                    }
                    good={data.ipForwardEnabled === true ? true : null}
                    hint="WireGuard 中枢与软路由需要开启，用于在隧道之间转发内网包。"
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">说明</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    <strong className="text-foreground">
                      临时恢复 root 登录：
                    </strong>
                    使用普通管理用户登录后执行{" "}
                    <code className="rounded bg-subtle px-1">sudo -i</code>{" "}
                    即可获得 root shell；如需重新放开 root SSH，将{" "}
                    <code className="rounded bg-subtle px-1">
                      /etc/ssh/sshd_config.d/99-hardening.conf
                    </code>{" "}
                    中的 <code>PermitRootLogin</code> 改回{" "}
                    <code>prohibit-password</code> 并执行{" "}
                    <code className="rounded bg-subtle px-1">
                      sudo sshd -t && sudo systemctl reload ssh
                    </code>
                    。
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="fail2ban">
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
                          <span className="font-semibold">
                            规则：{jail.name}
                          </span>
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
                                className="flex items-center gap-1.5 rounded-md border bg-subtle/40 px-2 py-1 text-xs"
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
                                      <AlertDialogCancel>
                                        取消
                                      </AlertDialogCancel>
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
            </TabsContent>
          </Tabs>
        ) : null}
      </div>
    </div>
  )
}
