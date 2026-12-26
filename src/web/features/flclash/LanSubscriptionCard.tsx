import { CopyButton } from "@freewind-ui/components/copy-button"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@freewind-ui/primitives/collapsible"
import { Input } from "@freewind-ui/primitives/input"
import { fetchHosts, getActiveHostId } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery } from "@tanstack/react-query"
import { ChevronRight, Link2, Power, RefreshCw } from "lucide-react"
import { useMemo } from "react"
import { toast } from "sonner"
import {
  useFlClashLanSubscriptionQuery,
  useUpdateFlClashLanSubscription,
} from "./queries"
import { PlainYaml } from "./yaml-highlight"

export const LanSubscriptionCard = () => {
  const query = useFlClashLanSubscriptionQuery()
  const update = useUpdateFlClashLanSubscription()
  const activeHostId = getActiveHostId()
  const hostsQuery = useQuery({
    queryKey: ["hosts", "overview", "lan-sub-origin"],
    queryFn: ({ signal }) => fetchHosts({ signal }),
    enabled: activeHostId !== "local",
    staleTime: 60_000,
  })

  const baseOrigin = useMemo(() => {
    if (activeHostId !== "local") {
      const target = hostsQuery.data?.hosts.find(
        (item) => item.id === activeHostId
      )
      if (target) return `http://${target.host}:${target.port}`
    }
    return typeof window !== "undefined"
      ? window.location.origin
      : "http://127.0.0.1:51510"
  }, [activeHostId, hostsQuery.data])

  const data = query.data
  const fullUrl =
    data?.enabled && data.subscriptionPath
      ? `${baseOrigin}${data.subscriptionPath}`
      : null

  const runAction = async (action: "enable" | "disable" | "rotate") => {
    if (update.isPending) return
    try {
      await update.mutateAsync({ action })
      toast.success(
        action === "enable"
          ? "已开启局域网统一出口订阅链接"
          : action === "disable"
            ? "已关闭局域网统一出口订阅链接"
            : "已重置订阅链接（旧链接已失效）"
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <Card size="sm" className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-1.5">
              <Link2 aria-hidden="true" className="size-4" />
              局域网统一出口订阅（URL 一键导入）
            </CardTitle>
            {data ? (
              <Badge variant={data.enabled ? "default" : "secondary"}>
                {data.enabled ? "已开启" : "未开启"}
              </Badge>
            ) : null}
          </div>
          <CardDescription>
            生成一个极简 Clash 订阅链接；其他电脑或手机的 FlClash 直接「从 URL
            导入」后切到此配置，即可全部走当前主机的节点与规则。
          </CardDescription>
        </div>

        {data?.allowLan === true ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {data.enabled ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={update.isPending}
                  onClick={() => void runAction("rotate")}
                >
                  <RefreshCw aria-hidden="true" />
                  重置链接
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={update.isPending}
                  onClick={() => void runAction("disable")}
                >
                  <Power aria-hidden="true" />
                  关闭
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={update.isPending || data.proxyPort === null}
                onClick={() => void runAction("enable")}
              >
                <Link2 aria-hidden="true" />
                开启订阅链接
              </Button>
            )}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-3">
        {query.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              读取局域网订阅状态失败：{describeError(query.error)}
            </AlertDescription>
          </Alert>
        ) : data === undefined ? (
          <p className="text-xs text-muted-foreground">
            正在检查局域网订阅状态…
          </p>
        ) : data.allowLan !== true ? (
          <p className="text-xs text-muted-foreground">
            当前主机 Mihomo 的 <code className="font-mono">allow-lan</code>{" "}
            未开启（仅本机可用）；在需要充当统一出口的主机（如 Router）开启{" "}
            <code className="font-mono">allow-lan: true</code>{" "}
            后，即可在此生成可导入的 URL。
          </p>
        ) : data.proxyPort === null ? (
          <p className="text-xs text-muted-foreground">
            未检测到可用的代理端口（mixed-port / socks-port / port）。
          </p>
        ) : fullUrl ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                readOnly
                value={fullUrl}
                aria-label="局域网统一出口订阅 URL"
                className="min-w-0 flex-1 font-mono text-xs"
              />
              <CopyButton
                value={fullUrl}
                size="sm"
                variant="default"
                copyLabel="复制链接"
                onCopy={(_value, ok) => {
                  if (ok) {
                    toast.success(
                      "已复制订阅链接：可直接贴入其他设备 FlClash「从 URL 导入」"
                    )
                  } else {
                    toast.error("复制失败：浏览器拒绝了剪贴板访问")
                  }
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {`出口节点「${data.nodeName}」（${data.proxyType} 端口 ${data.proxyPort}），导入后无需再更新订阅，规则与节点切换均在本页实时完成。`}
            </p>
            <Collapsible>
              <CollapsibleTrigger
                render={
                  <button
                    type="button"
                    className="flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline [&[aria-expanded=true]>svg]:rotate-90"
                  >
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3.5 transition-transform"
                    />
                    预览订阅返回的 YAML 内容
                  </button>
                }
              />
              <CollapsibleContent className="pt-2">
                <PlainYaml content={data.sampleYaml} />
              </CollapsibleContent>
            </Collapsible>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            {`当前主机已开启 allow-lan（${data.proxyType} 端口 ${data.proxyPort}），点击右上角「开启订阅链接」即可生成仅供局域网订阅用的独立 URL（不含 HostDeck 登录密码与机场节点）。`}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
