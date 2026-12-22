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
import { LOCAL_HOST_ID, sortByHostOrder } from "@shared/hosts"
import { HostIcon } from "@web/components/custom/HostIcon"
import { PageHeader } from "@web/components/custom/PageHeader"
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

const pairKey = (a: string, b: string): string => `${a}->${b}`

const buildPairs = (hosts: HostOption[]): TestPair[] => {
  const pairs: TestPair[] = []
  for (let i = 0; i < hosts.length; i += 1) {
    for (let j = i + 1; j < hosts.length; j += 1) {
      const source = hosts[i]
      const target = hosts[j]
      if (!source || !target) continue
      pairs.push({
        key: pairKey(source.id, target.id),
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
      <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-muted">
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
            isLocal: false,
          })),
        ],
        hostOrder
      ).map(({ id, name, address, icon, iconColor, isLocal }) => ({
        id,
        name,
        address,
        icon,
        iconColor,
        isLocal,
      })),
    [local, remotes, hostOrder]
  )

  const [selectedIds, setSelectedIds] = useState<string[] | null>(null)
  const [sizeBytes, setSizeBytes] = useState<number>(100 * 1024 * 1024)
  const [running, setRunning] = useState(false)
  const [modeLabel, setModeLabel] = useState<"full" | "ping">("full")
  const [currentPairKey, setCurrentPairKey] = useState<string | null>(null)
  const [totalPairs, setTotalPairs] = useState(0)
  const [doneCount, setDoneCount] = useState(0)
  const [results, setResults] = useState<GlobalSpeedtestResult[]>([])
  const [sortBy, setSortBy] = useState<SortKey>("order")
  const cancelRef = useRef(false)

  const effectiveSelectedIds = useMemo(() => {
    const valid = new Set(allHosts.map((h) => h.id))
    if (selectedIds === null) return allHosts.map((h) => h.id)
    return selectedIds.filter((id) => valid.has(id))
  }, [allHosts, selectedIds])

  const selectedSet = useMemo(
    () => new Set(effectiveSelectedIds),
    [effectiveSelectedIds]
  )

  const selectedHosts = useMemo(
    () => allHosts.filter((h) => selectedSet.has(h.id)),
    [allHosts, selectedSet]
  )

  const plannedPairs = useMemo(() => buildPairs(selectedHosts), [selectedHosts])

  const hostById = useMemo(
    () => new Map(allHosts.map((h) => [h.id, h])),
    [allHosts]
  )

  const toggleHost = (id: string, checked: boolean): void => {
    const base = new Set(effectiveSelectedIds)
    if (checked) base.add(id)
    else base.delete(id)
    setSelectedIds(allHosts.map((h) => h.id).filter((hid) => base.has(hid)))
  }

  const handleRun = async (pingOnly: boolean): Promise<void> => {
    if (plannedPairs.length === 0) {
      toast.error("至少选择 2 台主机才能互测")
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
      setCurrentPairKey(pair.key)
      try {
        const res = await runGlobalSpeedtest({
          sourceHostId: pair.source.id,
          targetHostId: pair.target.id,
          bytes: sizeBytes,
          pingCount: 5,
          pingOnly,
        })
        setResults((prev) => [...prev, res])
      } catch (error) {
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
            <CardTitle className="text-sm font-medium">
              选择主机（{selectedHosts.length}/{allHosts.length}）
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => setSelectedIds(allHosts.map((h) => h.id))}
              >
                全选
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => setSelectedIds([])}
              >
                清空
              </Button>
            </div>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {allHosts.map((host) => {
              const checked = selectedSet.has(host.id)
              const checkboxId = `speedtest-host-${host.id}`
              return (
                <label
                  key={host.id}
                  htmlFor={checkboxId}
                  className={
                    checked
                      ? "flex cursor-pointer items-center gap-2.5 rounded-md border border-primary/50 bg-primary/5 px-3 py-2 text-xs transition-colors"
                      : "flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-xs transition-colors hover:bg-muted/40"
                  }
                >
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={running}
                    onCheckedChange={(next) =>
                      toggleHost(host.id, next === true)
                    }
                  />
                  <HostIcon
                    icon={host.icon}
                    iconColor={host.iconColor}
                    isLocal={host.isLocal}
                    className="size-4 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {host.name}
                      {host.isLocal ? (
                        <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                          本机
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {host.address}
                    </div>
                  </div>
                </label>
              )
            })}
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
                              <HostIcon
                                icon={src?.icon}
                                iconColor={src?.iconColor}
                                isLocal={src?.isLocal}
                                className="size-4 shrink-0"
                              />
                              <span>{item.sourceName}</span>
                              <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" />
                              <HostIcon
                                icon={dst?.icon}
                                iconColor={dst?.iconColor}
                                isLocal={dst?.isLocal}
                                className="size-4 shrink-0"
                              />
                              <span>{item.targetName}</span>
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
                      <TableRow className="bg-muted/30">
                        <TableCell>
                          <div className="flex items-center gap-2 text-sm font-medium whitespace-nowrap">
                            <HostIcon
                              icon={currentPair.source.icon}
                              iconColor={currentPair.source.iconColor}
                              isLocal={currentPair.source.isLocal}
                              className="size-4 shrink-0"
                            />
                            <span>{currentPair.source.name}</span>
                            <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" />
                            <HostIcon
                              icon={currentPair.target.icon}
                              iconColor={currentPair.target.iconColor}
                              isLocal={currentPair.target.isLocal}
                              className="size-4 shrink-0"
                            />
                            <span>{currentPair.target.name}</span>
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
