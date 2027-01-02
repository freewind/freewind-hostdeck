import { CopyButton } from "@freewind-ui/components/copy-button"
import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type {
  RouteTraceMode,
  RouteTraceProtocol,
  RouteTraceQuickTarget,
  RouteTraceResult,
} from "@shared/api-contract"
import { runRouteTrace } from "@shared/client-api"
import { describeError } from "@shared/format"
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Globe,
  History,
  Radar,
  Route,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { GlossarySheet } from "./GlossarySheet"
import {
  useClearRouteTraceHistory,
  useProbeRouteTraceExit,
  useRouteTraceHistory,
  useRouteTraceOverview,
  useRunRouteTrace,
} from "./queries"
import { RouteTraceResultCard } from "./RouteTraceResultCard"

const GROUP_LABELS = {
  internal: "内网 / HostDeck 主机",
  domestic: "国内三网",
  global: "全球节点",
} as const

type MatrixRow = {
  target: RouteTraceQuickTarget
  status: "pending" | "running" | "done" | "error"
  result?: RouteTraceResult
  error?: string
}

export const RouteTracePage = () => {
  const overviewQuery = useRouteTraceOverview()
  const historyQuery = useRouteTraceHistory()
  const runMutation = useRunRouteTrace()
  const exitMutation = useProbeRouteTraceExit()
  const clearHistoryMutation = useClearRouteTraceHistory()

  const [target, setTarget] = useState("1.1.1.1")
  const [selectedQuick, setSelectedQuick] =
    useState<RouteTraceQuickTarget | null>(null)
  const [mode, setMode] = useState<RouteTraceMode>("trace")
  const [protocol, setProtocol] = useState<RouteTraceProtocol>("icmp")
  const [activeResult, setActiveResult] = useState<RouteTraceResult | null>(
    null
  )
  const [reverseResult, setReverseResult] = useState<RouteTraceResult | null>(
    null
  )
  const [reverseError, setReverseError] = useState<string | null>(null)
  const [bidirectionalPending, setBidirectionalPending] = useState(false)

  const [matrixOpen, setMatrixOpen] = useState(false)
  const [matrixRunning, setMatrixRunning] = useState(false)
  const [matrixRows, setMatrixRows] = useState<MatrixRow[]>([])

  const [historyOpen, setHistoryOpen] = useState(false)
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const [glossaryId, setGlossaryId] = useState<string | null>(null)

  const overview = overviewQuery.data
  const exitInfo = exitMutation.data?.ipv4 ?? overview?.cachedExit ?? null
  const exitIpv6 = exitMutation.data?.ipv6 ?? null

  const groupedTargets = useMemo(() => {
    const groups: Record<
      "internal" | "domestic" | "global",
      RouteTraceQuickTarget[]
    > = {
      internal: [],
      domestic: [],
      global: [],
    }
    for (const item of overview?.quickTargets ?? []) {
      groups[item.group].push(item)
    }
    return groups
  }, [overview?.quickTargets])

  const openGlossary = (id: string | null) => {
    setGlossaryId(id)
    setGlossaryOpen(true)
  }

  const handleSelectQuick = (item: RouteTraceQuickTarget) => {
    setSelectedQuick(item)
    setTarget(item.target)
  }

  const handleRunSingle = async () => {
    const cleanTarget = target.trim()
    if (!cleanTarget || runMutation.isPending || bidirectionalPending) return
    setReverseResult(null)
    setReverseError(null)
    try {
      const res = await runMutation.mutateAsync({
        target: cleanTarget,
        mode,
        protocol,
        maxHops: 24,
        count: mode === "mtr" ? 8 : 3,
      })
      setActiveResult(res)
      toast.success(`探测完成：${res.summary.totalHops} 跳`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleRunBidirectional = async () => {
    if (
      !selectedQuick?.hostId ||
      bidirectionalPending ||
      runMutation.isPending
    ) {
      return
    }
    const localIpCandidate =
      overview?.localIps.find((ip) => !ip.includes(":")) ?? null
    if (!localIpCandidate) {
      toast.error("未获取到本机 IP，无法发起回程测试")
      return
    }
    setBidirectionalPending(true)
    setReverseResult(null)
    setReverseError(null)
    try {
      const [forwardOutcome, reverseOutcome] = await Promise.allSettled([
        runRouteTrace({
          target: selectedQuick.target,
          mode,
          protocol,
          maxHops: 24,
          count: mode === "mtr" ? 6 : 3,
        }),
        runRouteTrace(
          {
            target: localIpCandidate,
            mode,
            protocol,
            maxHops: 24,
            count: mode === "mtr" ? 6 : 3,
          },
          { hostId: selectedQuick.hostId }
        ),
      ])
      if (forwardOutcome.status === "fulfilled") {
        setActiveResult(forwardOutcome.value)
      } else {
        toast.error(`去程探测失败：${describeError(forwardOutcome.reason)}`)
      }
      if (reverseOutcome.status === "fulfilled") {
        setReverseResult(reverseOutcome.value)
      } else {
        setReverseError(describeError(reverseOutcome.reason))
      }
      void historyQuery.refetch()
    } finally {
      setBidirectionalPending(false)
    }
  }

  const handleRunMatrix = async () => {
    if (matrixRunning || !overview) return
    const candidates = [
      ...groupedTargets.internal.filter((t) => t.isGateway).slice(0, 1),
      ...groupedTargets.domestic.slice(0, 3),
      ...groupedTargets.global.filter((t) => !t.hostId).slice(0, 4),
    ]
    if (candidates.length === 0) return

    setMatrixOpen(true)
    setMatrixRunning(true)
    setMatrixRows(candidates.map((t) => ({ target: t, status: "pending" })))

    for (let i = 0; i < candidates.length; i += 1) {
      const item = candidates[i]
      if (!item) continue
      setMatrixRows((prev) =>
        prev.map((row, idx) =>
          idx === i ? { ...row, status: "running" } : row
        )
      )
      try {
        const res = await runRouteTrace({
          target: item.target,
          mode: "trace",
          protocol,
          maxHops: 20,
          count: 3,
        })
        setMatrixRows((prev) =>
          prev.map((row, idx) =>
            idx === i ? { ...row, status: "done", result: res } : row
          )
        )
      } catch (error) {
        setMatrixRows((prev) =>
          prev.map((row, idx) =>
            idx === i
              ? { ...row, status: "error", error: describeError(error) }
              : row
          )
        )
      }
    }
    setMatrixRunning(false)
    void historyQuery.refetch()
    toast.success("多点快测矩阵完成")
  }

  const recommendedEngine = overview?.engines.find((e) => e.id === "nexttrace")
  const historyItems = historyQuery.data?.items ?? []

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Route className="size-4" aria-hidden="true" />
          <PageHeader title="线路诊断" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {overview?.primaryEngine ? (
              <Badge variant="secondary" className="font-mono">
                引擎：{overview.primaryEngine}
              </Badge>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={() => openGlossary(null)}
            >
              <BookOpen aria-hidden="true" />
              线路百科
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setHistoryOpen((prev) => !prev)}
            >
              <History aria-hidden="true" />
              历史（{historyItems.length}）
            </Button>
            <RefreshButton
              onRefresh={() => {
                void overviewQuery.refetch()
                void historyQuery.refetch()
              }}
              loading={overviewQuery.isFetching || historyQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          在当前主机上实测内网、国内与全球路径，把跳数、AS
          号与假丢包翻译成人话。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>读取线路诊断状态失败</AlertTitle>
            <AlertDescription>
              {describeError(overviewQuery.error)}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : null}

        {overview?.note ? (
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>{overview.note}</span>
              {recommendedEngine && !recommendedEngine.available ? (
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  <code className="rounded bg-subtle px-1.5 py-0.5">
                    {recommendedEngine.installHint}
                  </code>
                  <CopyButton value={recommendedEngine.installHint} />
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {/* 本机网络出口与底细摘要 */}
        {overview ? (
          <Card size="sm">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Globe className="size-4" aria-hidden="true" />
                    本机线路画像（{overview.hostname}）
                  </CardTitle>
                  <CardDescription>
                    网关、隧道与当前公网出口摘要（点击右侧按钮实时查询出口
                    IP）。
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exitMutation.isPending}
                  onClick={() => void exitMutation.mutateAsync()}
                >
                  <Radar aria-hidden="true" />
                  {exitMutation.isPending ? "查询中…" : "探测出口 IP"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <div className="text-muted-foreground">默认网关</div>
                <div className="font-mono">
                  {overview.defaultGateways.length > 0
                    ? overview.defaultGateways.join("、")
                    : "未识别"}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-muted-foreground">隧道网卡</div>
                <div className="flex flex-wrap gap-1">
                  {overview.tunnelInterfaces.length > 0 ? (
                    overview.tunnelInterfaces.map((name) => (
                      <Badge
                        key={name}
                        variant="outline"
                        className="font-mono text-[11px]"
                      >
                        {name}
                      </Badge>
                    ))
                  ) : (
                    <span>无活动隧道</span>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-muted-foreground">公网 IPv4 出口</div>
                {exitInfo?.ip ? (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono">
                      <span>{exitInfo.ip}</span>
                      {exitInfo.lineTag ? (
                        <button
                          type="button"
                          className="rounded border px-1.5 py-0 text-[11px] hover:bg-subtle"
                          onClick={() => {
                            if (exitInfo.lineTag) {
                              openGlossary(exitInfo.lineTag.glossaryId)
                            }
                          }}
                        >
                          {exitInfo.lineTag.label}
                        </button>
                      ) : null}
                    </div>
                    <div className="text-muted-foreground">
                      {[
                        exitInfo.countryCode ?? exitInfo.country,
                        exitInfo.city,
                        exitInfo.asn,
                        exitInfo.org,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </div>
                  </div>
                ) : exitInfo?.error ? (
                  <span className="text-destructive">{exitInfo.error}</span>
                ) : (
                  <span className="text-muted-foreground">未探测</span>
                )}
              </div>
              <div className="space-y-1">
                <div className="text-muted-foreground">公网 IPv6 出口</div>
                {exitIpv6?.ip ? (
                  <div className="break-all font-mono">{exitIpv6.ip}</div>
                ) : (
                  <span className="text-muted-foreground">
                    {exitIpv6?.error ? "无 IPv6 或查询失败" : "未探测"}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* 探测控制台 */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">发起路径实测</CardTitle>
            <CardDescription>
              先点选下方快捷目标或输入任意 IP / 域名。选中其他 HostDeck
              主机时可一键做「去程 + 回程」双向对比。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* 快捷目标分组 */}
            {(["internal", "domestic", "global"] as const).map((groupKey) => {
              const items = groupedTargets[groupKey]
              if (items.length === 0) return null
              return (
                <div key={groupKey} className="space-y-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    {GROUP_LABELS[groupKey]}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((item) => {
                      const active = target.trim() === item.target
                      return (
                        <Button
                          key={item.id}
                          size="sm"
                          variant={active ? "default" : "outline"}
                          onClick={() => handleSelectQuick(item)}
                          title={item.description}
                        >
                          {item.label}
                        </Button>
                      )
                    })}
                  </div>
                </div>
              )
            })}

            {/* 自定义目标与选项 */}
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <div className="space-y-1">
                <Label htmlFor="route-trace-target">目标 IP 或域名</Label>
                <Input
                  id="route-trace-target"
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value)
                    setSelectedQuick(null)
                  }}
                  placeholder="例如 1.1.1.1、192.168.1.2、google.com"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="route-trace-mode">模式</Label>
                <Select
                  value={mode}
                  onValueChange={(val) =>
                    setMode(val === "mtr" ? "mtr" : "trace")
                  }
                >
                  <SelectTrigger
                    id="route-trace-mode"
                    className="w-full sm:w-[130px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="trace">单次 Trace</SelectItem>
                    <SelectItem value="mtr">持续 MTR</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="route-trace-protocol">协议</Label>
                <Select
                  value={protocol}
                  onValueChange={(val) =>
                    setProtocol(
                      val === "tcp" ? "tcp" : val === "udp" ? "udp" : "icmp"
                    )
                  }
                >
                  <SelectTrigger
                    id="route-trace-protocol"
                    className="w-full sm:w-[110px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="icmp">ICMP</SelectItem>
                    <SelectItem value="udp">UDP</SelectItem>
                    <SelectItem value="tcp">TCP</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <Button
                  disabled={
                    runMutation.isPending ||
                    bidirectionalPending ||
                    !target.trim() ||
                    !overview?.primaryEngine
                  }
                  onClick={() => void handleRunSingle()}
                >
                  <Activity aria-hidden="true" />
                  {runMutation.isPending ? "追踪中…" : "开始追踪"}
                </Button>
                {selectedQuick?.hostId ? (
                  <Button
                    variant="outline"
                    disabled={
                      bidirectionalPending ||
                      runMutation.isPending ||
                      !overview?.primaryEngine
                    }
                    onClick={() => void handleRunBidirectional()}
                  >
                    <ArrowLeftRight aria-hidden="true" />
                    {bidirectionalPending ? "互测中…" : "双向互测"}
                  </Button>
                ) : null}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 实测结果（单向或双向并排对照） */}
        {activeResult ? (
          <div
            className={
              reverseResult || reverseError
                ? "grid gap-4 xl:grid-cols-2"
                : "space-y-4"
            }
          >
            <RouteTraceResultCard
              result={activeResult}
              directionLabel={
                reverseResult || reverseError
                  ? "去程（当前 → 对端）"
                  : undefined
              }
              onOpenGlossary={(id) => openGlossary(id)}
            />
            {reverseResult ? (
              <RouteTraceResultCard
                result={reverseResult}
                directionLabel="回程（对端 → 当前）"
                onOpenGlossary={(id) => openGlossary(id)}
              />
            ) : reverseError ? (
              <Alert variant="destructive">
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>回程探测失败</AlertTitle>
                <AlertDescription>{reverseError}</AlertDescription>
              </Alert>
            ) : null}
          </div>
        ) : null}

        {/* 多点快测矩阵（默认折叠） */}
        <Card size="sm">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">多点快测矩阵</CardTitle>
                <CardDescription>
                  一次跑遍默认网关、国内三网和主要海外方向，快速判断整体路线质量。
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={matrixRunning || !overview?.primaryEngine}
                  onClick={() => void handleRunMatrix()}
                >
                  <Radar aria-hidden="true" />
                  {matrixRunning ? "测试中…" : "一键快测"}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={matrixOpen ? "收起矩阵" : "展开矩阵"}
                  onClick={() => setMatrixOpen((prev) => !prev)}
                >
                  {matrixOpen ? <ChevronUp /> : <ChevronDown />}
                </Button>
              </div>
            </div>
          </CardHeader>
          {matrixOpen ? (
            <CardContent>
              {matrixRows.length === 0 ? (
                <p className="py-3 text-xs text-muted-foreground">
                  点击右上角「一键快测」开始对内网网关、国内三网与全球代表节点逐一追踪。
                </p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>节点</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>一句话结论</TableHead>
                        <TableHead className="whitespace-nowrap">
                          延迟
                        </TableHead>
                        <TableHead className="whitespace-nowrap">
                          操作
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {matrixRows.map((row) => (
                        <TableRow key={row.target.id}>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="font-medium">
                              {row.target.label}
                            </div>
                            <div className="font-mono text-muted-foreground">
                              {row.target.target}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            {row.status === "pending" ? (
                              <Badge variant="outline">排队中</Badge>
                            ) : row.status === "running" ? (
                              <Badge variant="secondary">探测中…</Badge>
                            ) : row.status === "error" ? (
                              <Badge variant="destructive">失败</Badge>
                            ) : row.result?.summary.reachedTarget ? (
                              <Badge variant="default">已抵达</Badge>
                            ) : (
                              <Badge variant="outline">未抵达</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.result
                              ? row.result.summary.headline
                              : (row.error ?? "—")}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                            {row.result?.summary.finalLatencyMs !== null &&
                            row.result?.summary.finalLatencyMs !== undefined
                              ? `${row.result.summary.finalLatencyMs} ms`
                              : "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {row.result ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (row.result) {
                                    setActiveResult(row.result)
                                    setReverseResult(null)
                                    setReverseError(null)
                                  }
                                }}
                              >
                                看详情
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          ) : null}
        </Card>

        {/* 历史记录 */}
        {historyOpen ? (
          <Card size="sm">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm">本机实测历史</CardTitle>
                {historyItems.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={clearHistoryMutation.isPending}
                    onClick={() => void clearHistoryMutation.mutateAsync()}
                  >
                    <Trash2 aria-hidden="true" />
                    清空历史
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {historyItems.length === 0 ? (
                <p className="py-2 text-xs text-muted-foreground">
                  暂无历史记录。
                </p>
              ) : (
                historyItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors hover:bg-subtle/60"
                    onClick={() => {
                      setActiveResult(item)
                      setReverseResult(null)
                      setReverseError(null)
                    }}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-mono font-medium">
                        {item.target}
                        <span className="ml-2 font-sans font-normal text-muted-foreground">
                          {new Date(item.executedAt * 1000).toLocaleString(
                            "zh-CN"
                          )}
                        </span>
                      </div>
                      <div className="truncate text-muted-foreground">
                        {item.summary.headline}
                      </div>
                    </div>
                    <Badge variant="outline" className="font-mono">
                      {item.engine}
                    </Badge>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <GlossarySheet
        open={glossaryOpen}
        onOpenChange={setGlossaryOpen}
        activeId={glossaryId}
        onSelectId={setGlossaryId}
      />
    </div>
  )
}
