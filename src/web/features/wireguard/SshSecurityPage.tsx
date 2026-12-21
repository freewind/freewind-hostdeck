import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { Skeleton } from "@web/components/ui/skeleton"
import { Lock, TriangleAlert } from "lucide-react"
import { useWireguard } from "./queries"
import { SecurityCheckRow, serviceStateLabel } from "./shared"

export const SshSecurityPage = () => {
  const { overviewQuery, refresh } = useWireguard()
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Lock className="size-4" />
          <PageHeader title="SSH 安全" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? <Badge variant="secondary">{data.hostname}</Badge> : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          查看 SSH
          登录加固策略、自动安全更新与内核转发状态；防火墙规则请到侧栏「防火墙」管理。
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
          <>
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
                  <code className="rounded bg-muted px-1">sudo -i</code>{" "}
                  即可获得 root shell；如需重新放开 root SSH，将{" "}
                  <code className="rounded bg-muted px-1">
                    /etc/ssh/sshd_config.d/99-hardening.conf
                  </code>{" "}
                  中的 <code>PermitRootLogin</code> 改回{" "}
                  <code>prohibit-password</code> 并执行{" "}
                  <code className="rounded bg-muted px-1">
                    sudo sshd -t && sudo systemctl reload ssh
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
