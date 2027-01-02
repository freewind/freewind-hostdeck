import { PageHeader } from "@freewind-ui/components/page-header"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Progress } from "@freewind-ui/primitives/progress"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { GlobalSpeedtestResult } from "@shared/api-contract"
import { runGlobalSpeedtest } from "@shared/client-api"
import { describeError } from "@shared/format"
import {
  HOST_NETWORK_KIND_LABELS,
  type HostNetworkKind,
  LOCAL_HOST_ID,
  sortByHostOrder,
} from "@shared/hosts"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { useHostsQuery } from "@web/features/hosts/queries"
import { Activity, ArrowLeftRight, Gauge, Square, Trash2 } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { toast } from "sonner"

type HostOption = {
  id: string
  name: string
  address: string
  icon: string | null
  iconColor: string | null
  networkKind: HostNetworkKind | null
  isLocal: boolean
}

type TestPair = {
  key: string
  source: HostOption
  target: HostOption
}

type SortKey = "order" | "ping" | "download" | "upload"

const SIZE_OPTIONS = [
  { label: "10 MB", bytes: 10 * 1024 * 1024 },
  { label: "50 MB", bytes: 50 * 1024 * 1024 },
  { label: "100 MB", bytes: 100 * 1024 * 1024 },
] as const

const pingToneClass = (ms: number | null): string => {
  if (ms === null) return "text-destructive"
  if (ms < 20) return "text-emerald-600 dark:text-emerald-400"
  if (ms < 100) return "text-foreground"
  return "text-amber-600 dark:text-amber-400"
}

const pairKey = (a: string, b: string): string =>
  a < b ? `${a}<->${b}` : `${b}<->${a}`

const cellKey = (sourceId: string, targetId: string): string =>
  `${sourceId}->${targetId}`

const parseCellKey = (key: string): [string, string] | null => {
  const idx = key.indexOf("->")
  if (idx <= 0 || idx + 2 >= key.length) return null
  return [key.slice(0, idx), key.slice(idx + 2)]
}

const buildPairs = (hosts: HostOption[]): TestPair[] => {
  const pairs: TestPair[] = []
  for (let i = 0; i < hosts.length; i += 1) {
    for (let j = i + 1; j < hosts.length; j += 1) {
      const source = hosts[i]
      const target = hosts[j]
      if (!source || !target) continue
      pairs.push({
        key: cellKey(source.id, target.id),
        source,
        target,
      })
    }
  }
  return pairs
}

const SpeedBar = ({
  value,
  max,
  colorClass,
}: {
  value: number | null | undefined
  max: number
  colorClass: string
}) => {
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground">—</span>
  }
  const pct = max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className="flex min-w-40 items-center gap-2.5">
      <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-subtle">
        <div
          className={`h-full rounded-full ${colorClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-mono text-xs font-medium whitespace-nowrap tabular-nums">
        {value.toFixed(1)} MB/s
      </span>
    </div>
  )
}

export const GlobalSpeedtestPage = () => {
  const hostsQuery = useHostsQuery(true)
  const local = hostsQuery.data?.local
  const remotes = (hostsQuery.data?.hosts ?? []).filter((h) => h.enabled)

  const hostOrder = hostsQuery.data?.hostOrder ?? []
  const allHosts = useMemo<HostOption[]>(
    () =>
      sortByHostOrder(
        [
          ...(local
            ? [
                {
                  id: LOCAL_HOST_ID,
                  instanceId: local.instanceId,
                  name: local.displayName,
                  address: local.primaryIp
                    ? `${local.primaryIp}:${local.port}`
                    : "本机",
                  icon: local.icon,
                  iconColor: local.iconColor,
                  networkKind: local.networkKind,
                  isLocal: true,
                },
              ]
            : []),
          ...remotes.map((r) => ({
            id: r.id,
            instanceId: r.instanceId,
            host: r.host,
            port: r.port,
            name: r.name,
            address: `${r.host}:${r.port}`,
            icon: r.icon,
            iconColor: r.iconColor,
            networkKind: r.networkKind,
            isLocal: false,
          })),
        ],
        hostOrder
      ).map(({ id, name, address, icon, iconColor, networkKind, isLocal }) => ({
        id,
        name,
        address,
        icon,
        iconColor,
        networkKind,
        isLocal,
      })),
    [local, remotes, hostOrder]
  )

  const [selectedPairKeys, setSelectedPairKeys] = useState<string[]>([])
  const [sizeBytes, setSizeBytes] = useState<number>(100 * 1024 * 1024)
  const [running, setRunning] = useState(false)
  const [modeLabel, setModeLabel] = useState<"full" | "ping">("full")
  const [currentPairKey, setCurrentPairKey] = useState<string | null>(null)
  const [totalPairs, setTotalPairs] = useState(0)
  const [doneCount, setDoneCount] = useState(0)
  const [results, setResults] = useState<GlobalSpeedtestResult[]>([])
  const [sortBy, setSortBy] = useState<SortKey>("order")
  const cancelRef = useRef(false)
  const abortControllerRef = useRef<AbortController | null>(null)

  const allPairs = useMemo(() => buildPairs(allHosts), [allHosts])
  const hostById = useMemo(
    () => new Map(allHosts.map((h) => [h.id, h])),
    [allHosts]
  )
  const lanPairKeys = useMemo(
    () =>
      allPairs
        .filter(
          (p) =>
            p.source.networkKind === "lan" && p.target.networkKind === "lan"
        )
        .map((p) => p.key),
    [allPairs]
  )
  const vpsPairKeys = useMemo(
    () =>
      allPairs
        .filter(
          (p) =>
            p.source.networkKind === "vps" && p.target.networkKind === "vps"
        )
        .map((p) => p.key),
    [allPairs]
  )
  const crossPairKeys = useMemo(
    () =>
      allPairs
        .filter(
          (p) =>
            (p.source.networkKind === "lan" &&
              p.target.networkKind === "vps") ||
            (p.source.networkKind === "vps" && p.target.networkKind === "lan")
        )
        .map((p) => p.key),
    [allPairs]
  )
  const hasNetworkKinds = allHosts.some((h) => h.networkKind !== null)

  const effectiveSelectedPairKeys = useMemo(() => {
    const seenPairs = new Set<string>()
    const valid: string[] = []
    for (const key of selectedPairKeys) {
      const parsed = parseCellKey(key)
      if (!parsed) continue
      const [srcId, dstId] = parsed
      if (srcId === dstId || !hostById.has(srcId) || !hostById.has(dstId)) {
        continue
      }
      const undirected = pairKey(srcId, dstId)
      if (seenPairs.has(undirected)) continue
      seenPairs.add(undirected)
      valid.push(key)
    }
    return valid
  }, [selectedPairKeys, hostById])

  const selectedCellSet = useMemo(
    () => new Set(effectiveSelectedPairKeys),
    [effectiveSelectedPairKeys]
  )

  const selectedUndirectedSet = useMemo(() => {
    const set = new Set<string>()
    for (const key of effectiveSelectedPairKeys) {
      const parsed = parseCellKey(key)
      if (parsed) set.add(pairKey(parsed[0], parsed[1]))
    }
    return set
  }, [effectiveSelectedPairKeys])

  const plannedPairs = useMemo<TestPair[]>(() => {
    const list: TestPair[] = []
    for (const key of effectiveSelectedPairKeys) {
      const parsed = parseCellKey(key)
      if (!parsed) continue
      const source = hostById.get(parsed[0])
      const target = hostById.get(parsed[1])
      if (!source || !target) continue
      list.push({ key, source, target })
    }
    return list
  }, [effectiveSelectedPairKeys, hostById])

  const getHostPairKeys = (hostId: string): string[] =>
    allPairs
      .filter((p) => p.source.id === hostId || p.target.id === hostId)
      .map((p) => pairKey(p.source.id, p.target.id))

  const getHostCheckState = (
    hostId: string
  ): { checked: boolean; indeterminate: boolean } => {
    const keys = getHostPairKeys(hostId)
    if (keys.length === 0) return { checked: false, indeterminate: false }
    let count = 0
    for (const key of keys) {
      if (selectedUndirectedSet.has(key)) count += 1
    }
    return {
      checked: count === keys.length,
      indeterminate: count > 0 && count < keys.length,
    }
  }

  const allPairsChecked =
    allPairs.length > 0 && plannedPairs.length === allPairs.length
  const allPairsIndeterminate =
    plannedPairs.length > 0 && plannedPairs.length < allPairs.length

  const togglePair = (
    sourceId: string,
    targetId: string,
    checked: boolean
  ): void => {
    const forward = cellKey(sourceId, targetId)
    const reverse = cellKey(targetId, sourceId)
    const filtered = effectiveSelectedPairKeys.filter(
      (k) => k !== forward && k !== reverse
    )
    setSelectedPairKeys(checked ? [...filtered, forward] : filtered)
  }

  const toggleHostPairs = (
    hostId: string,
    checked: boolean,
    axis: "row" | "col"
  ): void => {
    if (!checked) {
      setSelectedPairKeys(
        effectiveSelectedPairKeys.filter((key) => {
          const parsed = parseCellKey(key)
          if (!parsed) return false
          return parsed[0] !== hostId && parsed[1] !== hostId
        })
      )
      return
    }
    const next = [...effectiveSelectedPairKeys]
    const seen = new Set(selectedUndirectedSet)
    for (const other of allHosts) {
      if (other.id === hostId) continue
      const undirected = pairKey(hostId, other.id)
      if (seen.has(undirected)) continue
      seen.add(undirected)
      next.push(
        axis === "row" ? cellKey(hostId, other.id) : cellKey(other.id, hostId)
      )
    }
    setSelectedPairKeys(next)
  }

  const handleRun = async (pingOnly: boolean): Promise<void> => {
    if (plannedPairs.length === 0) {
      toast.error("至少选择 1 组互测组合")
      return
    }
    cancelRef.current = false
    setRunning(true)
    setModeLabel(pingOnly ? "ping" : "full")
    setTotalPairs(plannedPairs.length)
    setDoneCount(0)
    setResults([])

    let finished = 0
    for (const pair of plannedPairs) {
      if (cancelRef.current) break
      const controller = new AbortController()
      abortControllerRef.current = controller
      setCurrentPairKey(pair.key)
      try {
        const res = await runGlobalSpeedtest(
          {
            sourceHostId: pair.source.id,
            targetHostId: pair.target.id,
            bytes: sizeBytes,
            pingCount: 5,
            pingOnly,
          },
          controller.signal
        )
        if (cancelRef.current) break
        setResults((prev) => [...prev, res])
      } catch (error) {
        if (cancelRef.current || controller.signal.aborted) break
        setResults((prev) => [
          ...prev,
          {
            testedAt: Date.now(),
            sourceHostId: pair.source.id,
            sourceName: pair.source.name,
            targetHostId: pair.target.id,
            targetName: pair.target.name,
            targetAddress: pair.target.address,
            pingSamplesMs: [],
            pingMinMs: null,
            pingAvgMs: null,
            pingMaxMs: null,
            download: null,
            upload: null,
            error: describeError(error),
          },
        ])
      }
      finished += 1
      setDoneCount(finished)
    }

    abortControllerRef.current = null
    setCurrentPairKey(null)
    setRunning(false)
    if (cancelRef.current) {
      toast.info(`已停止，已完成 ${finished}/${plannedPairs.length} 组`)
    } else {
      toast.success(`已完成全部 ${finished} 组互测`)
    }
  }

  const maxSpeed = useMemo(() => {
    let m = 0
    for (const r of results) {
      if (r.download && r.download.mBytesPerSec > m) m = r.download.mBytesPerSec
      if (r.upload && r.upload.mBytesPerSec > m) m = r.upload.mBytesPerSec
    }
    return m
  }, [results])

  const sortedResults = useMemo(() => {
    const list = [...results]
    if (sortBy === "ping") {
      list.sort(
        (a, b) =>
          (a.pingAvgMs ?? Number.POSITIVE_INFINITY) -
          (b.pingAvgMs ?? Number.POSITIVE_INFINITY)
      )
    } else if (sortBy === "download") {
      list.sort(
        (a, b) =>
          (b.download?.mBytesPerSec ?? -1) - (a.download?.mBytesPerSec ?? -1)
      )
    } else if (sortBy === "upload") {
      list.sort(
        (a, b) =>
          (b.upload?.mBytesPerSec ?? -1) - (a.upload?.mBytesPerSec ?? -1)
      )
    }
    return list
  }, [results, sortBy])

  const currentPair = currentPairKey
    ? plannedPairs.find((p) => p.key === currentPairKey)
    : undefined

  const progressPercent =
    totalPairs > 0 ? Math.round((doneCount / totalPairs) * 100) : 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Gauge className="size-4" />
        <PageHeader title="主机测速" loading={hostsQuery.isLoading} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {SIZE_OPTIONS.map((opt) => (
              <Button
                key={opt.bytes}
                type="button"
                size="sm"
                variant={sizeBytes === opt.bytes ? "default" : "outline"}
                disabled={running}
                onClick={() => setSizeBytes(opt.bytes)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
          {running ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                cancelRef.current = true
                abortControllerRef.current?.abort()
              }}
            >
              <Square className="size-3.5" />
              停止
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={plannedPairs.length === 0}
                onClick={() => void handleRun(true)}
              >
                <Activity className="size-3.5" />
                仅测 Ping
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={plannedPairs.length === 0}
                onClick={() => void handleRun(false)}
              >
                <Gauge className="size-3.5" />
                开始互测（{plannedPairs.length} 组）
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <CardTitle className="text-sm font-medium">
                选择互测组合（{plannedPairs.length}/{allPairs.length}）
              </CardTitle>
              <span className="text-xs text-muted-foreground">
                任意单元格可选，选中后对称位置显示 — 表示不可重复选
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {hasNetworkKinds ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={running || lanPairKeys.length === 0}
                    onClick={() => setSelectedPairKeys(lanPairKeys)}
                  >
                    局域网内部（{lanPairKeys.length}）
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={running || vpsPairKeys.length === 0}
                    onClick={() => setSelectedPairKeys(vpsPairKeys)}
                  >
                    VPS 内部（{vpsPairKeys.length}）
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={running || crossPairKeys.length === 0}
                    onClick={() => setSelectedPairKeys(crossPairKeys)}
                  >
                    局域网 ↔ VPS（{crossPairKeys.length}）
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => setSelectedPairKeys(allPairs.map((p) => p.key))}
              >
                全选
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => setSelectedPairKeys([])}
              >
                清空
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {allHosts.length < 2 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                至少需要 2 台启用中的主机才能互测
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-10 min-w-44 bg-surface">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={allPairsChecked}
                            indeterminate={allPairsIndeterminate}
                            disabled={running || allPairs.length === 0}
                            aria-label="全选或清空全部互测组合"
                            onCheckedChange={(next) =>
                              setSelectedPairKeys(
                                next === true ? allPairs.map((p) => p.key) : []
                              )
                            }
                          />
                          <span>主机</span>
                        </div>
                      </TableHead>
                      {allHosts.map((colHost) => {
                        const colState = getHostCheckState(colHost.id)
                        return (
                          <TableHead
                            key={colHost.id}
                            className="min-w-24 text-center"
                          >
                            <div className="flex flex-col items-center gap-1 py-0.5">
                              <HostDisplay
                                hostId={colHost.id}
                                name={colHost.name}
                                icon={colHost.icon}
                                iconColor={colHost.iconColor}
                                isLocal={colHost.isLocal}
                                className="inline-flex items-center gap-1"
                                nameClassName="text-xs font-medium whitespace-nowrap"
                                title={colHost.address}
                              />
                              <Checkbox
                                checked={colState.checked}
                                indeterminate={colState.indeterminate}
                                disabled={running}
                                aria-label={`切换与 ${colHost.name} 相关的全部组合`}
                                onCheckedChange={(next) =>
                                  toggleHostPairs(
                                    colHost.id,
                                    next === true,
                                    "col"
                                  )
                                }
                              />
                            </div>
                          </TableHead>
                        )
                      })}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allHosts.map((rowHost) => {
                      const rowState = getHostCheckState(rowHost.id)
                      return (
                        <TableRow key={rowHost.id}>
                          <TableCell className="sticky left-0 z-10 bg-surface">
                            <div className="flex items-center gap-2">
                              <Checkbox
                                checked={rowState.checked}
                                indeterminate={rowState.indeterminate}
                                disabled={running}
                                aria-label={`切换主机 ${rowHost.name} 的全部组合`}
                                onCheckedChange={(next) =>
                                  toggleHostPairs(
                                    rowHost.id,
                                    next === true,
                                    "row"
                                  )
                                }
                              />
                              <HostDisplay
                                hostId={rowHost.id}
                                name={rowHost.name}
                                icon={rowHost.icon}
                                iconColor={rowHost.iconColor}
                                isLocal={rowHost.isLocal}
                                hideName
                                iconClassName="size-4 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1 text-xs font-medium whitespace-nowrap">
                                  <span>{rowHost.name}</span>
                                  {rowHost.isLocal ? (
                                    <span className="text-[10px] font-normal text-muted-foreground">
                                      本机
                                    </span>
                                  ) : null}
                                  {rowHost.networkKind ? (
                                    <Badge
                                      variant="outline"
                                      className="h-4 px-1 text-[10px] font-normal"
                                    >
                                      {
                                        HOST_NETWORK_KIND_LABELS[
                                          rowHost.networkKind
                                        ]
                                      }
                                    </Badge>
                                  ) : null}
                                </div>
                                <div className="truncate font-mono text-[11px] text-muted-foreground">
                                  {rowHost.address}
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          {allHosts.map((colHost) => {
                            if (colHost.id === rowHost.id) {
                              return (
                                <TableCell
                                  key={colHost.id}
                                  className="bg-subtle/40 text-center text-xs text-muted-foreground"
                                >
                                  —
                                </TableCell>
                              )
                            }
                            const forward = cellKey(rowHost.id, colHost.id)
                            const reverse = cellKey(colHost.id, rowHost.id)
                            const checked = selectedCellSet.has(forward)
                            const blockedByReverse =
                              !checked && selectedCellSet.has(reverse)
                            if (blockedByReverse) {
                              return (
                                <TableCell
                                  key={colHost.id}
                                  className="bg-subtle/40 text-center text-xs text-muted-foreground"
                                  title={`已选择 ${colHost.name} ↔ ${rowHost.name}，取消后可选`}
                                >
                                  —
                                </TableCell>
                              )
                            }
                            const cellId = `speedtest-pair-${rowHost.id}-${colHost.id}`
                            return (
                              <TableCell
                                key={colHost.id}
                                className={
                                  checked
                                    ? "bg-primary/5 p-0 text-center transition-colors"
                                    : "p-0 text-center transition-colors hover:bg-subtle/40"
                                }
                              >
                                <label
                                  htmlFor={cellId}
                                  className="flex h-11 w-full cursor-pointer items-center justify-center"
                                  title={`${rowHost.name} ↔ ${colHost.name}`}
                                >
                                  <Checkbox
                                    id={cellId}
                                    checked={checked}
                                    disabled={running}
                                    aria-label={`互测 ${rowHost.name} 与 ${colHost.name}`}
                                    onCheckedChange={(next) =>
                                      togglePair(
                                        rowHost.id,
                                        colHost.id,
                                        next === true
                                      )
                                    }
                                  />
                                </label>
                              </TableCell>
                            )
                          })}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {running || results.length > 0 ? (
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-2">
              <div className="flex items-center gap-2">
                <CardTitle className="text-sm font-medium">
                  测速结果（{doneCount}/{totalPairs}）
                </CardTitle>
                {running && currentPair ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Spinner className="size-3" />
                    正在{modeLabel === "ping" ? " Ping" : "互测"}{" "}
                    {currentPair.source.name} ↔ {currentPair.target.name}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "order", label: "默认顺序" },
                    { id: "ping", label: "按延迟" },
                    { id: "download", label: "按下载" },
                    { id: "upload", label: "按上传" },
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="sm"
                    variant={sortBy === item.id ? "secondary" : "ghost"}
                    onClick={() => setSortBy(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={running}
                  onClick={() => {
                    setResults([])
                    setTotalPairs(0)
                    setDoneCount(0)
                  }}
                >
                  <Trash2 className="size-3.5" />
                  清空
                </Button>
              </div>
            </CardHeader>

            {running ? (
              <div className="px-4 pb-2">
                <Progress value={progressPercent} className="h-1.5" />
              </div>
            ) : null}

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-52">链路</TableHead>
                      <TableHead className="min-w-28">Ping 延迟</TableHead>
                      <TableHead className="min-w-44">下载（MB/s）</TableHead>
                      <TableHead className="min-w-44">上传（MB/s）</TableHead>
                      <TableHead>状态</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sortedResults.map((item) => {
                      const src = hostById.get(item.sourceHostId)
                      const dst = hostById.get(item.targetHostId)
                      return (
                        <TableRow
                          key={`${item.testedAt}:${item.sourceHostId}:${item.targetHostId}`}
                        >
                          <TableCell>
                            <div className="flex items-center gap-2 text-sm font-medium whitespace-nowrap">
                              <HostDisplay
                                hostId={item.sourceHostId}
                                name={item.sourceName}
                                icon={src?.icon}
                                iconColor={src?.iconColor}
                                isLocal={src?.isLocal}
                                className="inline-flex items-center gap-2"
                                iconClassName="size-4 shrink-0"
                              />
                              <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" />
                              <HostDisplay
                                hostId={item.targetHostId}
                                name={item.targetName}
                                icon={dst?.icon}
                                iconColor={dst?.iconColor}
                                isLocal={dst?.isLocal}
                                className="inline-flex items-center gap-2"
                                iconClassName="size-4 shrink-0"
                              />
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <span
                              className={`font-mono text-sm font-semibold tabular-nums ${pingToneClass(item.pingAvgMs)}`}
                            >
                              {item.pingAvgMs !== null
                                ? `${item.pingAvgMs} ms`
                                : "—"}
                            </span>
                            {item.pingMinMs !== null &&
                            item.pingMaxMs !== null ? (
                              <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                {item.pingMinMs}–{item.pingMaxMs} ms
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <SpeedBar
                              value={item.download?.mBytesPerSec}
                              max={maxSpeed}
                              colorClass="bg-blue-500"
                            />
                          </TableCell>
                          <TableCell>
                            <SpeedBar
                              value={item.upload?.mBytesPerSec}
                              max={maxSpeed}
                              colorClass="bg-emerald-500"
                            />
                          </TableCell>
                          <TableCell className="text-xs">
                            {item.error ? (
                              <Badge
                                variant="destructive"
                                className="max-w-52 truncate"
                                title={item.error}
                              >
                                {item.error}
                              </Badge>
                            ) : (
                              <Badge variant="outline">正常</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}

                    {running && currentPair ? (
                      <TableRow className="bg-subtle/30">
                        <TableCell>
                          <div className="flex items-center gap-2 text-sm font-medium whitespace-nowrap">
                            <HostDisplay
                              hostId={currentPair.source.id}
                              name={currentPair.source.name}
                              icon={currentPair.source.icon}
                              iconColor={currentPair.source.iconColor}
                              isLocal={currentPair.source.isLocal}
                              className="inline-flex items-center gap-2"
                              iconClassName="size-4 shrink-0"
                            />
                            <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" />
                            <HostDisplay
                              hostId={currentPair.target.id}
                              name={currentPair.target.name}
                              icon={currentPair.target.icon}
                              iconColor={currentPair.target.iconColor}
                              isLocal={currentPair.target.isLocal}
                              className="inline-flex items-center gap-2"
                              iconClassName="size-4 shrink-0"
                            />
                          </div>
                        </TableCell>
                        <TableCell
                          colSpan={4}
                          className="text-xs text-muted-foreground"
                        >
                          <span className="flex items-center gap-2">
                            <Spinner className="size-3.5" />
                            正在测速…
                          </span>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
