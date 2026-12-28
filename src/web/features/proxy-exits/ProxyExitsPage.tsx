import { CopyButton } from "@freewind-ui/components/copy-button"
import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
import type { ProxyExit, UpsertProxyExitBody } from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  AlertTriangle,
  Copy,
  Globe,
  Pencil,
  Plus,
  Radar,
  Send,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { ExitAccountStatsCard } from "./ExitAccountStatsCard"
import { ProxyExitDialog } from "./ProxyExitDialog"
import {
  useAccountsExitStatsQuery,
  useApplyProxyExits,
  useCheckProxyExits,
  useDeleteProxyExit,
  useProbeProxyExits,
  useProxyExitsQuery,
  useUpsertProxyExit,
} from "./queries"

const formatCheckedAt = (ts: number | null): string => {
  if (!ts) return "未探测"
  return new Date(ts * 1000).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export const ProxyExitsPage = () => {
  const overviewQuery = useProxyExitsQuery()
  const statsQuery = useAccountsExitStatsQuery()
  const upsertMutation = useUpsertProxyExit()
  const deleteMutation = useDeleteProxyExit()
  const probeMutation = useProbeProxyExits()
  const checkMutation = useCheckProxyExits()
  const applyMutation = useApplyProxyExits()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ProxyExit | null>(null)
  const [deleting, setDeleting] = useState<ProxyExit | null>(null)
  const [probingAll, setProbingAll] = useState(false)
  const [probingIds, setProbingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [checkingAll, setCheckingAll] = useState(false)
  const [checkingIds, setCheckingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )

  const overview = overviewQuery.data
  const exits = overview?.exits ?? []
  const records = statsQuery.data?.records ?? []

  const accountCountByExit = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of records) {
      if (!r.exitId) continue
      map.set(r.exitId, (map.get(r.exitId) ?? 0) + 1)
    }
    return map
  }, [records])

  const suggestedPort = useMemo(() => {
    if (exits.length === 0) return 10001
    const maxPort = Math.max(...exits.map((item) => item.port))
    return Math.min(65535, Math.max(10001, maxPort + 1))
  }, [exits])

  const proxyListText = useMemo(
    () => exits.map((item) => item.proxyUrl).join("\n"),
    [exits]
  )

  const handleSave = async (body: UpsertProxyExitBody) => {
    await upsertMutation.mutateAsync(body)
    toast.success(`已保存出口「${body.name}」，记得点「应用到引擎」生效`)
  }

  const handleDelete = async () => {
    if (!deleting || deleteMutation.isPending) return
    try {
      const result = await deleteMutation.mutateAsync(deleting.id)
      toast.success(result.message)
      setDeleting(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleProbe = async (id?: string) => {
    if (id) {
      if (probingAll || probingIds.has(id)) return
      setProbingIds((prev) => new Set(prev).add(id))
    } else {
      if (probingAll) return
      setProbingAll(true)
    }
    try {
      const res = await probeMutation.mutateAsync(id ? { id } : {})
      const okCount = res.results.filter((item) => item.ok).length
      toast.success(
        `探测完成：成功 ${okCount}/${res.results.length}${
          res.conflicts.length > 0
            ? `，发现 ${res.conflicts.length} 组同 IP 冲突`
            : ""
        }`
      )
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      if (id) {
        setProbingIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      } else {
        setProbingAll(false)
      }
    }
  }

  const handleCheck = async (id?: string) => {
    if (id) {
      if (checkingAll || checkingIds.has(id)) return
      setCheckingIds((prev) => new Set(prev).add(id))
    } else {
      if (checkingAll) return
      setCheckingAll(true)
    }
    try {
      const res = await checkMutation.mutateAsync(id ? { id } : {})
      const okCount = res.results.filter((item) => item.ok).length
      if (id) {
        const item = res.results[0]
        if (item?.ok) {
          toast.success(
            `Google 可用（HTTP ${item.statusCode ?? "—"} · ${item.latencyMs ?? "—"} ms）`
          )
        } else {
          toast.error(`Google 不可用：${item?.error ?? "未知错误"}`)
        }
      } else {
        toast.success(`Google 可用性测试完成：${okCount}/${res.results.length}`)
      }
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      if (id) {
        setCheckingIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      } else {
        setCheckingAll(false)
      }
    }
  }

  const handleApply = async () => {
    if (applyMutation.isPending) return
    try {
      const res = await applyMutation.mutateAsync()
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader title="代理出口" loading={overviewQuery.isLoading} />
          {overview?.activeProfileName ? (
            <Badge variant="secondary" className="text-xs">
              当前方案：{overview.activeProfileName}
            </Badge>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <RefreshButton
              onRefresh={() => {
                void overviewQuery.refetch()
                void statsQuery.refetch()
              }}
              loading={overviewQuery.isFetching || statsQuery.isFetching}
            />
            {proxyListText ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(proxyListText)
                    .then(() =>
                      toast.success("已复制代理列表，可直接粘贴到 AliasMode")
                    )
                    .catch(() => toast.error("复制失败，请手动复制"))
                }}
              >
                <Copy aria-hidden="true" />
                复制代理列表
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={probingAll || exits.length === 0}
              onClick={() => void handleProbe()}
            >
              <Radar aria-hidden="true" />
              {probingAll ? "探测中…" : "全部测 IP"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={checkingAll || exits.length === 0}
              onClick={() => void handleCheck()}
            >
              <Globe aria-hidden="true" />
              {checkingAll ? "测试中…" : "全部测可用"}
            </Button>
            {overview?.engineSupported ? (
              <Button
                variant="outline"
                size="sm"
                disabled={applyMutation.isPending}
                onClick={() => void handleApply()}
              >
                <Send aria-hidden="true" />
                {applyMutation.isPending ? "应用中…" : "应用到引擎"}
              </Button>
            ) : null}
            <Button
              size="sm"
              onClick={() => {
                setEditing(null)
                setDialogOpen(true)
              }}
            >
              <Plus aria-hidden="true" />
              新增出口
            </Button>
          </div>
        </div>
      </header>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
        <div className="space-y-4">
          {overviewQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                读取代理出口失败：{describeError(overviewQuery.error)}
              </AlertDescription>
            </Alert>
          ) : null}

          {overview && !overview.engineSupported ? (
            <Alert>
              <AlertDescription>
                当前主机未运行可托管的代理引擎（Mihomo）。请在软路由主机上管理出口监听与测
                IP。
              </AlertDescription>
            </Alert>
          ) : null}

          {overview && overview.conflicts.length > 0 ? (
            <Alert variant="destructive">
              <AlertTriangle aria-hidden="true" />
              <AlertDescription>
                检测到同 IP 撞车：
                {overview.conflicts
                  .map((c) => `${c.ip}（${c.exitIds.join(" / ")}）`)
                  .join("；")}
                。请勿误当成独立 IP 注册同一站点多号。
              </AlertDescription>
            </Alert>
          ) : null}

          <Card size="sm" className="min-w-0">
            <CardHeader>
              <CardTitle>出口清单（{exits.length}）</CardTitle>
              <CardDescription>
                对外提供稳定的 <code className="font-mono">socks5</code>{" "}
                端口（远端解析 DNS 防泄漏）；底层引擎替换或切换节点时，AliasMode
                无需改地址。
              </CardDescription>
            </CardHeader>
            <CardContent>
              {exits.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  暂无代理出口，点击右上角「新增出口」创建固定端口与策略组映射。
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          出口
                        </th>
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          对外代理地址
                        </th>
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          绑定线路
                        </th>
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          实测真实 IP
                        </th>
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          Google 可用性
                        </th>
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">
                          关联账号
                        </th>
                        <th className="py-2 text-right font-medium whitespace-nowrap">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {exits.map((exit) => {
                        const count = accountCountByExit.get(exit.id) ?? 0
                        return (
                          <tr
                            key={exit.id}
                            className="border-b last:border-b-0"
                          >
                            <td className="py-2.5 pr-3 align-top whitespace-nowrap">
                              <div className="font-medium">{exit.name}</div>
                              <div className="font-mono text-muted-foreground">
                                {exit.id}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 align-top">
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span className="font-mono">
                                  {exit.proxyUrl}
                                </span>
                                <CopyButton value={exit.proxyUrl} />
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 align-top whitespace-nowrap">
                              <Badge variant="outline">
                                {exit.engineTarget}
                              </Badge>
                            </td>
                            <td className="py-2.5 pr-3 align-top">
                              {exit.lastIp ? (
                                <div>
                                  <span className="font-mono font-medium">
                                    {exit.lastIp}
                                  </span>
                                  <div className="text-muted-foreground">
                                    {[
                                      exit.lastCountryCode,
                                      exit.lastCity,
                                      exit.lastOrg,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ") || "—"}
                                  </div>
                                  <div className="text-muted-foreground">
                                    {formatCheckedAt(exit.lastCheckedAt)}
                                  </div>
                                </div>
                              ) : exit.lastError ? (
                                <span className="text-destructive">
                                  探测失败：{exit.lastError}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">
                                  未探测
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 align-top whitespace-nowrap">
                              {exit.lastCheckOk === true ? (
                                <div>
                                  <Badge variant="default">
                                    可用 · {exit.lastCheckLatencyMs ?? "—"} ms
                                  </Badge>
                                  <div className="mt-0.5 text-muted-foreground">
                                    HTTP {exit.lastCheckStatus ?? "—"} ·{" "}
                                    {formatCheckedAt(exit.lastCheckAt)}
                                  </div>
                                </div>
                              ) : exit.lastCheckOk === false ? (
                                <div>
                                  <Badge variant="destructive">不可用</Badge>
                                  <div className="mt-0.5 max-w-[200px] whitespace-normal text-destructive">
                                    {exit.lastCheckError ?? "访问失败"}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">
                                  未测试
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 align-top whitespace-nowrap">
                              <Badge
                                variant={count > 0 ? "default" : "secondary"}
                              >
                                {count} 个
                              </Badge>
                            </td>
                            <td className="py-2.5 text-right align-top whitespace-nowrap">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={
                                    checkingAll || checkingIds.has(exit.id)
                                  }
                                  onClick={() => void handleCheck(exit.id)}
                                  aria-label={`测试 ${exit.name} 访问 Google`}
                                >
                                  {checkingAll || checkingIds.has(exit.id)
                                    ? "测试中…"
                                    : "测可用"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={
                                    probingAll || probingIds.has(exit.id)
                                  }
                                  onClick={() => void handleProbe(exit.id)}
                                  aria-label={`探测 ${exit.name} 出口 IP`}
                                >
                                  {probingAll || probingIds.has(exit.id)
                                    ? "探测中…"
                                    : "测 IP"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditing(exit)
                                    setDialogOpen(true)
                                  }}
                                  aria-label={`编辑 ${exit.name}`}
                                >
                                  <Pencil aria-hidden="true" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDeleting(exit)}
                                  aria-label={`删除 ${exit.name}`}
                                >
                                  <Trash2 aria-hidden="true" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <ExitAccountStatsCard
            exits={exits}
            records={records}
            isLoading={statsQuery.isLoading}
            isError={statsQuery.isError}
          />
        </div>
      </main>

      <ProxyExitDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        availableTargets={overview?.availableTargets ?? []}
        suggestedPort={suggestedPort}
        isPending={upsertMutation.isPending}
        onSubmit={handleSave}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除代理出口？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除出口「{deleting?.name}（{deleting?.id}，端口{" "}
              {deleting?.port}
              ）」。删除后需再点「应用到引擎」才会关闭对应监听端口。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()}>
              删除出口
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
