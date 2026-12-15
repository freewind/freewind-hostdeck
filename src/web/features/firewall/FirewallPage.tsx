import type { FirewallRule, FirewallToggle } from "@shared/api-contract"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import { Switch } from "@web/components/ui/switch"
import {
  Flame,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useState } from "react"
import { useFirewall } from "./queries"

const BACKEND_LABELS: Record<string, string> = {
  "macos-alf": "macOS 应用防火墙",
  ufw: "UFW",
  firewalld: "firewalld",
  nftables: "nftables",
  iptables: "iptables",
  none: "未检测到",
}

const PROTOCOL_LABELS: Record<string, string> = {
  tcp: "TCP",
  udp: "UDP",
  any: "任意协议",
}

export const FirewallPage = () => {
  const {
    query,
    toggleMutation,
    addRuleMutation,
    deleteRuleMutation,
    reloadMutation,
    refresh,
  } = useFirewall()
  const [pendingToggle, setPendingToggle] = useState<{
    toggle: FirewallToggle
    nextValue: boolean
  } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<FirewallRule | null>(null)
  const [action, setAction] = useState<"allow" | "deny">("allow")
  const [port, setPort] = useState("")
  const [protocol, setProtocol] = useState<"tcp" | "udp" | "any">("tcp")
  const [from, setFrom] = useState("")

  const data = query.data
  const busy =
    toggleMutation.isPending ||
    addRuleMutation.isPending ||
    deleteRuleMutation.isPending ||
    reloadMutation.isPending

  const submitAddRule = () => {
    if (!port.trim()) return
    addRuleMutation.mutate({
      action,
      port: port.trim(),
      protocol,
      ...(from.trim() ? { from: from.trim() } : {}),
    })
    setPort("")
    setFrom("")
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Flame className="size-4" />
          <PageHeader title="防火墙" loading={query.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <Badge variant="secondary">
                {BACKEND_LABELS[data.backend] ?? data.backend}
              </Badge>
            ) : null}
            {data?.capabilities.reload ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => reloadMutation.mutate()}
              >
                <RotateCw
                  className={
                    reloadMutation.isPending ? "animate-spin" : undefined
                  }
                />
                重载规则
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={refresh}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={query.isFetching ? "animate-spin" : undefined}
              />
              刷新
            </Button>
          </div>
        </div>
        {data ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>状态：{data.available ? "可用" : "不可用"}</span>
            <span>规则 {data.rules.length} 条</span>
            {data.rules.length > 0 ? (
              <span>
                允许{" "}
                {data.rules.filter((item) => item.action === "allow").length} ·
                拒绝{" "}
                {data.rules.filter((item) => item.action === "deny").length}
              </span>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {query.isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>读取防火墙信息失败</AlertTitle>
            <AlertDescription>
              <div className="flex flex-wrap items-center gap-2">
                <span>{query.error.message}</span>
                <Button size="sm" variant="outline" onClick={refresh}>
                  重试
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : data ? (
          <>
            {data.note ? (
              <Alert>
                <TriangleAlert />
                <AlertTitle>提示</AlertTitle>
                <AlertDescription>{data.note}</AlertDescription>
              </Alert>
            ) : null}

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">防火墙开关</h2>
              {data.toggles.length === 0 ? (
                <Card>
                  <CardContent className="p-4 text-sm text-muted-foreground">
                    当前后端没有可切换的开关。
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {data.toggles.map((toggle) => (
                    <Card key={toggle.key} className="min-w-0">
                      <CardContent className="flex items-start justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <ShieldCheck className="size-4" />
                            <span className="text-sm font-medium">
                              {toggle.label}
                            </span>
                            <Badge
                              variant={toggle.value ? "secondary" : "outline"}
                            >
                              {toggle.value ? "已开启" : "已关闭"}
                            </Badge>
                          </div>
                          {toggle.description ? (
                            <p className="mt-1 break-words text-xs text-muted-foreground">
                              {toggle.description}
                            </p>
                          ) : null}
                        </div>
                        <Switch
                          aria-label={toggle.label}
                          checked={toggle.value}
                          disabled={busy || !toggle.canToggle}
                          onCheckedChange={(checked) =>
                            setPendingToggle({
                              toggle,
                              nextValue: Boolean(checked),
                            })
                          }
                        />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </section>

            {data.capabilities.addRule ? (
              <Card className="min-w-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">新增端口规则</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="fw-action">动作</Label>
                      <Select
                        value={action}
                        onValueChange={(value) =>
                          setAction(value === "deny" ? "deny" : "allow")
                        }
                      >
                        <SelectTrigger id="fw-action" aria-label="规则动作">
                          <SelectValue>
                            {action === "allow" ? "允许" : "拒绝"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="allow">允许（allow）</SelectItem>
                          <SelectItem value="deny">拒绝（deny）</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="fw-port">端口</Label>
                      <Input
                        id="fw-port"
                        value={port}
                        onChange={(event) => setPort(event.target.value)}
                        placeholder="例如 8080 或 8000:8100"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="fw-protocol">协议</Label>
                      <Select
                        value={protocol}
                        onValueChange={(value) =>
                          setProtocol(
                            value === "udp"
                              ? "udp"
                              : value === "any"
                                ? "any"
                                : "tcp"
                          )
                        }
                      >
                        <SelectTrigger id="fw-protocol" aria-label="规则协议">
                          <SelectValue>{PROTOCOL_LABELS[protocol]}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tcp">TCP</SelectItem>
                          <SelectItem value="udp">UDP</SelectItem>
                          <SelectItem value="any">任意协议</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="fw-from">来源（可选）</Label>
                      <Input
                        id="fw-from"
                        value={from}
                        onChange={(event) => setFrom(event.target.value)}
                        placeholder="例如 192.168.1.0/24"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      disabled={busy || !port.trim()}
                      onClick={submitAddRule}
                    >
                      <Plus />
                      添加规则
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      规则会立即写入当前防火墙并持久化（若后端支持）。
                    </span>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">当前规则</h2>
              {data.rules.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>没有读取到规则</EmptyTitle>
                    <EmptyDescription>
                      {data.available
                        ? "当前防火墙没有自定义规则，或尚未读取到应用级规则。"
                        : "当前系统未安装受支持的防火墙管理工具，或该主机未启用防火墙。"}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Card className="min-w-0">
                  <CardContent className="divide-y p-0">
                    {data.rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="flex flex-col gap-2 px-4 py-2.5 md:flex-row md:items-center md:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                rule.action === "deny"
                                  ? "destructive"
                                  : "secondary"
                              }
                            >
                              {rule.action === "deny" ? "拒绝" : "允许"}
                            </Badge>
                            {rule.port ? (
                              <Badge variant="outline" className="font-mono">
                                {rule.port}
                                {rule.protocol && rule.protocol !== "any"
                                  ? `/${rule.protocol}`
                                  : ""}
                              </Badge>
                            ) : null}
                            {rule.from ? (
                              <span className="font-mono text-xs text-muted-foreground">
                                来源 {rule.from}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 break-all text-xs text-muted-foreground">
                            {rule.description}
                          </div>
                        </div>
                        {data.capabilities.deleteRule ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setPendingDelete(rule)}
                          >
                            <Trash2 />
                            删除
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
          </>
        ) : null}
      </div>

      <AlertDialog
        open={pendingToggle !== null}
        onOpenChange={(open) => !open && setPendingToggle(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingToggle?.nextValue ? "开启" : "关闭"}：
              {pendingToggle?.toggle.label}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingToggle?.toggle.key === "enabled"
                ? pendingToggle?.nextValue
                  ? "开启防火墙会按当前规则过滤入站连接，请确认不会阻断需要的远程访问（如 SSH / 网页管理）。"
                  : "关闭防火墙会使主机暴露于当前网络中的入站连接，请确认你了解影响。"
                : `将${pendingToggle?.nextValue ? "开启" : "关闭"}「${pendingToggle?.toggle.label}」。此操作需要管理员权限。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button
              variant={pendingToggle?.nextValue ? "default" : "destructive"}
              disabled={toggleMutation.isPending}
              onClick={() => {
                if (!pendingToggle) return
                toggleMutation.mutate({
                  key: pendingToggle.toggle.key,
                  value: pendingToggle.nextValue,
                })
                setPendingToggle(null)
              }}
            >
              {toggleMutation.isPending
                ? "执行中…"
                : pendingToggle?.nextValue
                  ? "确认开启"
                  : "确认关闭"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除防火墙规则</AlertDialogTitle>
            <AlertDialogDescription>
              将删除规则：{pendingDelete?.description}
              。删除后对应的端口/来源将不再按该规则处理，请确认不会误拦截或放行流量。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleteRuleMutation.isPending}
              onClick={() => {
                if (!pendingDelete) return
                deleteRuleMutation.mutate({ id: pendingDelete.id })
                setPendingDelete(null)
              }}
            >
              {deleteRuleMutation.isPending ? "删除中…" : "确认删除"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
