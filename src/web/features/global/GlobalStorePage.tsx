import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import type {
  GlobalStoreHost,
  StoreApp,
  StoreAppKind,
  StoreLocalInstallState,
} from "@shared/api-contract"
import {
  ApiRequestError,
  installStoreRelease,
  updateStoreConfig,
} from "@shared/client-api"
import type { FeatureKey } from "@shared/features"
import { describeError, formatBytes } from "@shared/format"
import {
  AppWindow,
  ArrowDownToLine,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Globe,
  Laptop,
  Search,
  Server,
  Smartphone,
  Store,
  Terminal,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  formatSampleTime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  SkippedHostsAlert,
} from "./components"
import { useGlobalStore } from "./queries"

const KIND_LABELS: Record<StoreAppKind, string> = {
  "macos-app": "macOS",
  "android-apk": "Android",
  cli: "CLI",
  web: "Web",
}

const KIND_ORDER: Record<StoreAppKind, number> = {
  "macos-app": 0,
  "android-apk": 1,
  cli: 2,
  web: 3,
}

type CellOutcome = {
  status: "running" | "succeeded" | "failed" | "unknown"
  message: string
}

type InstallTask = {
  host: GlobalStoreHost
  app: StoreApp
  state: StoreLocalInstallState
  releaseId: string
  isUpdate: boolean
}

const renderKindIcon = (kind: StoreAppKind) => {
  switch (kind) {
    case "macos-app":
      return <AppWindow className="size-3.5 shrink-0" aria-hidden="true" />
    case "android-apk":
      return <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
    case "cli":
      return <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
    case "web":
      return <Globe className="size-3.5 shrink-0" aria-hidden="true" />
  }
}

const renderHostIcon = (host: GlobalStoreHost) => {
  if (host.localStatus?.platform === "android") {
    return (
      <Smartphone
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    )
  }
  if (host.isLocal) {
    return (
      <Laptop
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    )
  }
  return (
    <Server
      className="size-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
  )
}

const isUnknownOutcomeError = (error: unknown): boolean => {
  if (error instanceof ApiRequestError) return error.resultUnknown
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return true
    }
    return /fetch|network|timeout|abort|econnreset/i.test(error.message)
  }
  return false
}

const cellSignature = (
  host: GlobalStoreHost,
  item: StoreLocalInstallState | undefined
): string => {
  if (!host.reachable || host.error || host.sourceMode === "unconfigured") {
    return "unknown"
  }
  if (!item || (!item.latestRelease && !item.installed)) return "na"
  if (item.hasUpdate) return `update:${item.installedVersion ?? ""}`
  if (item.installed) return `installed:${item.installedVersion ?? ""}`
  return "missing"
}

const buildItemMap = (
  host: GlobalStoreHost
): Map<string, StoreLocalInstallState> => {
  const map = new Map<string, StoreLocalInstallState>()
  for (const item of host.localStatus?.items ?? []) {
    map.set(item.appId, item)
  }
  return map
}

const matchesAppKeyword = (
  app: StoreApp,
  normalizedNeedle: string
): boolean => {
  if (!normalizedNeedle) return true
  return [
    app.name,
    app.id,
    app.description,
    app.bundleId ?? "",
    app.packageName ?? "",
    app.cliName ?? "",
    app.webUrl ?? "",
    KIND_LABELS[app.kind],
  ]
    .join(" ")
    .toLowerCase()
    .includes(normalizedNeedle)
}

export const GlobalStorePage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { storeQuery, refresh } = useGlobalStore()
  const [keyword, setKeyword] = useState("")
  const [kindFilter, setKindFilter] = useState<"all" | StoreAppKind>("all")
  const [onlyUpdatable, setOnlyUpdatable] = useState(false)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [deselectedHostIds, setDeselectedHostIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [cellOutcomes, setCellOutcomes] = useState<Record<string, CellOutcome>>(
    {}
  )
  const [configuringHostIds, setConfiguringHostIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [customSourceUrl, setCustomSourceUrl] = useState<string | null>(null)

  const data = storeQuery.data
  const hosts = useMemo(() => data?.hosts ?? [], [data])
  const allApps = useMemo(() => data?.apps ?? [], [data])

  const hostItemMaps = useMemo(() => {
    const maps = new Map<string, Map<string, StoreLocalInstallState>>()
    for (const host of hosts) {
      maps.set(host.id, buildItemMap(host))
    }
    return maps
  }, [hosts])

  const sourceHost = useMemo(
    () =>
      data?.sourceHostId
        ? (hosts.find((host) => host.id === data.sourceHostId) ?? null)
        : null,
    [data, hosts]
  )

  const suggestedSourceUrl = useMemo(() => {
    if (data?.sourceUrl) return data.sourceUrl
    if (
      sourceHost?.isLocal &&
      typeof window !== "undefined" &&
      window.location.origin
    ) {
      return window.location.origin
    }
    return ""
  }, [data, sourceHost])

  const effectiveSourceUrl = (customSourceUrl ?? suggestedSourceUrl).trim()

  const unconfiguredHosts = useMemo(
    () =>
      hosts.filter(
        (host) =>
          host.reachable && !host.error && host.sourceMode === "unconfigured"
      ),
    [hosts]
  )

  const activeConfiguredHosts = useMemo(
    () =>
      hosts.filter(
        (host) =>
          host.reachable &&
          !host.error &&
          host.sourceMode !== null &&
          host.sourceMode !== "unconfigured"
      ),
    [hosts]
  )

  const isHostSelected = (host: GlobalStoreHost): boolean =>
    host.reachable &&
    !host.error &&
    host.sourceMode !== "unconfigured" &&
    !deselectedHostIds.has(host.id)

  const selectedHosts = useMemo(
    () =>
      activeConfiguredHosts.filter((host) => !deselectedHostIds.has(host.id)),
    [activeConfiguredHosts, deselectedHostIds]
  )

  const toggleHostSelected = (hostId: string, checked: boolean): void => {
    setDeselectedHostIds((prev) => {
      const next = new Set(prev)
      if (checked) {
        next.delete(hostId)
      } else {
        next.add(hostId)
      }
      return next
    })
  }

  const normalizedNeedle = keyword.trim().toLowerCase()

  const matrixApps = useMemo(() => {
    if (kindFilter === "web") return []
    return allApps
      .filter((app) => {
        if (app.kind === "web") return false
        if (kindFilter !== "all" && app.kind !== kindFilter) return false
        if (!matchesAppKeyword(app, normalizedNeedle)) return false

        if (onlyUpdatable) {
          const hasUpd = activeConfiguredHosts.some((host) => {
            const item = hostItemMaps.get(host.id)?.get(app.id)
            return Boolean(item?.hasUpdate)
          })
          if (!hasUpd) return false
        }

        if (onlyMissing) {
          const hasMiss = activeConfiguredHosts.some((host) => {
            const item = hostItemMaps.get(host.id)?.get(app.id)
            return Boolean(item?.latestRelease && !item.installed)
          })
          if (!hasMiss) return false
        }

        if (onlyDiff) {
          const sigs = new Set(
            activeConfiguredHosts
              .map((host) =>
                cellSignature(host, hostItemMaps.get(host.id)?.get(app.id))
              )
              .filter((sig) => sig !== "unknown")
          )
          if (sigs.size <= 1) return false
        }

        return true
      })
      .sort((a, b) => {
        const diff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
        if (diff !== 0) return diff
        return a.name.localeCompare(b.name)
      })
  }, [
    allApps,
    kindFilter,
    normalizedNeedle,
    onlyUpdatable,
    onlyMissing,
    onlyDiff,
    activeConfiguredHosts,
    hostItemMaps,
  ])

  const webApps = useMemo(() => {
    if (kindFilter !== "all" && kindFilter !== "web") return []
    return allApps
      .filter(
        (app) => app.kind === "web" && matchesAppKeyword(app, normalizedNeedle)
      )
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [allApps, kindFilter, normalizedNeedle])

  const allUpdatableTasks = useMemo<InstallTask[]>(() => {
    const tasks: InstallTask[] = []
    for (const app of allApps) {
      if (app.kind === "web") continue
      for (const host of activeConfiguredHosts) {
        const state = hostItemMaps.get(host.id)?.get(app.id)
        const latest = state?.latestRelease
        if (state && latest && state.hasUpdate) {
          tasks.push({
            host,
            app,
            state,
            releaseId: latest.id,
            isUpdate: true,
          })
        }
      }
    }
    return tasks
  }, [allApps, activeConfiguredHosts, hostItemMaps])

  const selectedUpdatableTasks = useMemo(
    () =>
      allUpdatableTasks.filter((task) => !deselectedHostIds.has(task.host.id)),
    [allUpdatableTasks, deselectedHostIds]
  )

  const isRunningAnyInstall = useMemo(
    () =>
      Object.values(cellOutcomes).some((entry) => entry.status === "running"),
    [cellOutcomes]
  )

  const runInstallTasks = async (
    tasks: readonly InstallTask[],
    label: string
  ): Promise<void> => {
    if (tasks.length === 0) return

    const idleTasks = tasks.filter((task) => {
      const key = `${task.host.id}:${task.app.id}`
      return cellOutcomes[key]?.status !== "running"
    })
    if (idleTasks.length === 0) return

    setCellOutcomes((prev) => {
      const next = { ...prev }
      for (const task of idleTasks) {
        next[`${task.host.id}:${task.app.id}`] = {
          status: "running",
          message: task.isUpdate ? "更新中…" : "安装中…",
        }
      }
      return next
    })

    let succeeded = 0
    let failed = 0
    let unknown = 0

    await Promise.allSettled(
      idleTasks.map(async (task) => {
        const key = `${task.host.id}:${task.app.id}`
        try {
          const result = await installStoreRelease(
            {
              appId: task.app.id,
              releaseId: task.releaseId,
              relaunch: task.app.kind === "macos-app",
            },
            task.host.isLocal ? undefined : task.host.id
          )
          succeeded += 1
          setCellOutcomes((prev) => ({
            ...prev,
            [key]: { status: "succeeded", message: result.message },
          }))
          if (idleTasks.length === 1) {
            toast.success(`${task.host.name}：${result.message}`)
          }
        } catch (error) {
          const isUnknown = isUnknownOutcomeError(error)
          const message = isUnknown
            ? "连接中断，结果未知，请稍后刷新确认"
            : describeError(error)
          if (isUnknown) {
            unknown += 1
          } else {
            failed += 1
          }
          setCellOutcomes((prev) => ({
            ...prev,
            [key]: {
              status: isUnknown ? "unknown" : "failed",
              message,
            },
          }))
          if (idleTasks.length === 1) {
            if (isUnknown) {
              toast.message(`${task.host.name}：${task.app.name} ${message}`)
            } else {
              toast.error(
                `${task.host.name}：${task.app.name} 失败：${message}`
              )
            }
          }
        }
      })
    )

    if (idleTasks.length > 1) {
      const parts: string[] = [`成功 ${succeeded}`]
      if (failed > 0) parts.push(`失败 ${failed}`)
      if (unknown > 0) parts.push(`未知 ${unknown}`)
      const summary = `${label}完成：${parts.join("，")}`
      if (failed > 0) {
        toast.error(summary)
      } else if (unknown > 0) {
        toast.warning(summary)
      } else {
        toast.success(summary)
      }
    }

    refresh()
  }

  const configureHostsSourceUrl = async (
    targets: readonly GlobalStoreHost[]
  ): Promise<void> => {
    if (!effectiveSourceUrl) {
      toast.error("请先填入商店源站地址，例如 http://192.168.1.2:51510")
      return
    }
    const pending = targets.filter((host) => !configuringHostIds.has(host.id))
    if (pending.length === 0) return

    setConfiguringHostIds((prev) => {
      const next = new Set(prev)
      for (const host of pending) next.add(host.id)
      return next
    })

    let succeeded = 0
    let failed = 0

    await Promise.allSettled(
      pending.map(async (host) => {
        try {
          await updateStoreConfig(
            {
              isSource: false,
              sourceUrl: effectiveSourceUrl,
            },
            host.isLocal ? undefined : host.id
          )
          succeeded += 1
        } catch (error) {
          failed += 1
          toast.error(`${host.name} 配置源站失败：${describeError(error)}`)
        }
      })
    )

    setConfiguringHostIds((prev) => {
      const next = new Set(prev)
      for (const host of pending) next.delete(host.id)
      return next
    })

    if (succeeded > 0) {
      toast.success(
        failed > 0
          ? `已为 ${succeeded} 台主机配置源站，${failed} 台失败`
          : `已为 ${succeeded} 台主机配置源站地址`
      )
      refresh()
    }
  }

  const getRowBatchAction = (
    app: StoreApp
  ): { label: string; tasks: InstallTask[] } | null => {
    const updateTasks: InstallTask[] = []
    const installTasks: InstallTask[] = []
    for (const host of selectedHosts) {
      const state = hostItemMaps.get(host.id)?.get(app.id)
      const latest = state?.latestRelease
      if (!state || !latest) continue
      if (state.hasUpdate) {
        updateTasks.push({
          host,
          app,
          state,
          releaseId: latest.id,
          isUpdate: true,
        })
      } else if (!state.installed) {
        installTasks.push({
          host,
          app,
          state,
          releaseId: latest.id,
          isUpdate: false,
        })
      }
    }
    if (updateTasks.length > 0) {
      return { label: `更新所选 (${updateTasks.length})`, tasks: updateTasks }
    }
    if (installTasks.length > 0) {
      return { label: `安装所选 (${installTasks.length})`, tasks: installTasks }
    }
    return null
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Store className="size-4" />
          <PageHeader title="应用商店" loading={storeQuery.isLoading} />
          {sourceHost ? (
            <Badge variant="secondary">
              源站：{sourceHost.name}
              {data?.storageStatus?.freeBytes != null
                ? ` · 可用 ${formatBytes(data.storageStatus.freeBytes)}`
                : ""}
            </Badge>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            {selectedUpdatableTasks.length > 0 ? (
              <Button
                size="sm"
                disabled={isRunningAnyInstall}
                onClick={() =>
                  void runInstallTasks(selectedUpdatableTasks, "批量更新")
                }
              >
                <ArrowDownToLine className="size-3.5" />
                全部更新 ({selectedUpdatableTasks.length})
              </Button>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={storeQuery.isFetching}
              disabled={storeQuery.isFetching}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            startAddon={<Search aria-hidden="true" />}
            className="h-8 w-full sm:w-64"
            aria-label="搜索应用"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索名称 / ID / 包名…"
            inputClassName="text-xs"
          />

          <Select
            value={kindFilter}
            onValueChange={(value) => {
              if (value) setKindFilter(value as "all" | StoreAppKind)
            }}
          >
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue>
                {kindFilter === "all" ? "全部类型" : KIND_LABELS[kindFilter]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部类型</SelectItem>
              <SelectItem value="macos-app">macOS</SelectItem>
              <SelectItem value="android-apk">Android</SelectItem>
              <SelectItem value="cli">CLI</SelectItem>
              <SelectItem value="web">Web</SelectItem>
            </SelectContent>
          </Select>

          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant={onlyUpdatable ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyUpdatable((prev) => !prev)}
            >
              仅看可更新
            </Button>
            <Button
              type="button"
              variant={onlyMissing ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyMissing((prev) => !prev)}
            >
              仅看未安装
            </Button>
            <Button
              type="button"
              variant={onlyDiff ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyDiff((prev) => !prev)}
            >
              {onlyDiff ? "显示全部项" : "仅看差异项"}
            </Button>
          </div>
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {storeQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载全局应用商店失败</AlertTitle>
            <AlertDescription>
              {describeError(storeQuery.error)}
            </AlertDescription>
          </Alert>
        ) : null}

        {data?.storageStatus?.message ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>源站存储状态异常</AlertTitle>
            <AlertDescription>{data.storageStatus.message}</AlertDescription>
          </Alert>
        ) : null}

        {unconfiguredHosts.length > 0 ? (
          <Alert>
            <Store className="size-4" />
            <AlertTitle>
              有 {unconfiguredHosts.length} 台主机尚未配置商店源站
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs">
                {unconfiguredHosts.map((host) => host.name).join("、")}
              </span>
              <Input
                className="h-8 w-full sm:w-64"
                inputClassName="font-mono text-xs"
                aria-label="批量源站地址"
                value={customSourceUrl ?? suggestedSourceUrl}
                onChange={(event) => setCustomSourceUrl(event.target.value)}
                placeholder="http://192.168.1.2:51510"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!effectiveSourceUrl || configuringHostIds.size > 0}
                onClick={() => void configureHostsSourceUrl(unconfiguredHosts)}
              >
                批量设为源站 ({unconfiguredHosts.length})
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {storeQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data && kindFilter !== "web" ? (
          allApps.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>尚未发现应用商店目录</EmptyTitle>
                <EmptyDescription>
                  请先在 router 主机的「应用商店」设置中开启源站模式并发布应用。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className={MATRIX_CARD_CLASS}>
              <div className={MATRIX_SCROLL_CLASS}>
                <Table className={MATRIX_TABLE_CLASS}>
                  <TableHeader className={MATRIX_THEAD_CLASS}>
                    <tr>
                      <th className={`${MATRIX_CORNER_TH_CLASS} min-w-64`}>
                        应用（{matrixApps.length}）
                      </th>
                      {hosts.map((host) => {
                        const configurable =
                          host.reachable &&
                          !host.error &&
                          host.sourceMode === "unconfigured"
                        const selectable =
                          host.reachable &&
                          !host.error &&
                          host.sourceMode !== null &&
                          host.sourceMode !== "unconfigured"
                        const items = host.localStatus?.items ?? []
                        const installedCount = items.filter(
                          (item) => item.installed
                        ).length
                        const updatableCount = items.filter(
                          (item) => item.hasUpdate
                        ).length
                        const configuring = configuringHostIds.has(host.id)

                        return (
                          <th
                            key={host.id}
                            className={`${MATRIX_COL_TH_CLASS} min-w-44`}
                          >
                            <div className="flex flex-col items-start gap-1">
                              <div className="flex w-full items-center gap-1.5">
                                <Checkbox
                                  aria-label={`选择主机 ${host.name}`}
                                  checked={isHostSelected(host)}
                                  disabled={!selectable}
                                  onCheckedChange={(checked) =>
                                    toggleHostSelected(
                                      host.id,
                                      checked === true
                                    )
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenHostFeature(host.id, "store")
                                  }
                                  className="flex min-w-0 cursor-pointer items-center gap-1 font-semibold hover:text-primary"
                                >
                                  <StatusDot
                                    role="img"
                                    tone={
                                      host.reachable && !host.error
                                        ? "success"
                                        : "destructive"
                                    }
                                    aria-label={
                                      host.reachable ? "在线" : "不可达"
                                    }
                                  />
                                  {renderHostIcon(host)}
                                  <span className="truncate">{host.name}</span>
                                  <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-1 pl-6 text-[11px] font-normal text-muted-foreground">
                                {host.localStatus ? (
                                  <span className="font-mono">
                                    {host.localStatus.platform}/
                                    {host.localStatus.arch}
                                  </span>
                                ) : host.error ? (
                                  <span className="truncate">{host.error}</span>
                                ) : (
                                  <span>—</span>
                                )}
                                {host.sourceMode === "local" ? (
                                  <Badge variant="secondary">源站</Badge>
                                ) : host.sourceMode === "remote" ? (
                                  <Badge variant="outline">远程源</Badge>
                                ) : host.sourceMode === "unconfigured" ? (
                                  <Badge variant="outline">未配置</Badge>
                                ) : null}
                              </div>

                              {selectable ? (
                                <span className="pl-6 font-mono text-[11px] font-normal text-muted-foreground">
                                  已装 {installedCount}
                                  {updatableCount > 0
                                    ? ` · 可更 ${updatableCount}`
                                    : ""}
                                </span>
                              ) : configurable ? (
                                <div className="pl-6 pt-0.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      !effectiveSourceUrl || configuring
                                    }
                                    onClick={() =>
                                      void configureHostsSourceUrl([host])
                                    }
                                  >
                                    {configuring ? "配置中…" : "设为源站"}
                                  </Button>
                                </div>
                              ) : null}
                            </div>
                          </th>
                        )
                      })}
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {matrixApps.length === 0 ? (
                      <tr>
                        <td
                          colSpan={hosts.length + 1}
                          className="px-4 py-8 text-center text-xs text-muted-foreground"
                        >
                          没有符合条件的应用记录
                        </td>
                      </tr>
                    ) : (
                      matrixApps.map((app) => {
                        const rowBatch = getRowBatchAction(app)
                        return (
                          <tr key={app.id} className={MATRIX_TR_CLASS}>
                            <td className={MATRIX_ROW_TD_CLASS}>
                              <div className="flex max-w-80 flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  {renderKindIcon(app.kind)}
                                  <span className="truncate font-semibold">
                                    {app.name}
                                  </span>
                                  <Badge variant="outline">
                                    {KIND_LABELS[app.kind]}
                                  </Badge>
                                </div>
                                <span className="truncate font-mono text-[11px] font-normal text-muted-foreground">
                                  {app.bundleId ??
                                    app.packageName ??
                                    app.cliName ??
                                    app.id}
                                </span>
                                {rowBatch ? (
                                  <div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isRunningAnyInstall}
                                      onClick={() =>
                                        void runInstallTasks(
                                          rowBatch.tasks,
                                          app.name
                                        )
                                      }
                                    >
                                      <ArrowDownToLine className="size-3" />
                                      {rowBatch.label}
                                    </Button>
                                  </div>
                                ) : null}
                              </div>
                            </td>

                            {hosts.map((host) => {
                              if (
                                !host.reachable ||
                                host.error ||
                                !host.localStatus
                              ) {
                                return (
                                  <td
                                    key={host.id}
                                    className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                  >
                                    —
                                  </td>
                                )
                              }
                              if (host.sourceMode === "unconfigured") {
                                return (
                                  <td
                                    key={host.id}
                                    className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                  >
                                    未配置
                                  </td>
                                )
                              }

                              const state = hostItemMaps
                                .get(host.id)
                                ?.get(app.id)
                              const latest = state?.latestRelease ?? null
                              if (!state || (!latest && !state.installed)) {
                                return (
                                  <td
                                    key={host.id}
                                    className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                  >
                                    不适用
                                  </td>
                                )
                              }

                              const cellKey = `${host.id}:${app.id}`
                              const outcome = cellOutcomes[cellKey]
                              const running = outcome?.status === "running"

                              return (
                                <td key={host.id} className={MATRIX_CELL_CLASS}>
                                  <div className="flex flex-col items-start gap-1">
                                    {running ? (
                                      <div className="flex items-center gap-1.5 text-muted-foreground">
                                        <Spinner
                                          decorative
                                          className="size-3"
                                          aria-hidden="true"
                                        />
                                        <span>{outcome.message}</span>
                                      </div>
                                    ) : state.hasUpdate ? (
                                      <>
                                        <div className="flex items-center gap-1.5">
                                          <Badge>可更新</Badge>
                                          <span className="font-mono text-[11px] text-muted-foreground">
                                            {state.installedVersion ?? "?"} →{" "}
                                            {latest?.version ?? "?"}
                                          </span>
                                        </div>
                                        {latest ? (
                                          <Button
                                            type="button"
                                            size="sm"
                                            disabled={running}
                                            onClick={() =>
                                              void runInstallTasks(
                                                [
                                                  {
                                                    host,
                                                    app,
                                                    state,
                                                    releaseId: latest.id,
                                                    isUpdate: true,
                                                  },
                                                ],
                                                `${host.name} · ${app.name}`
                                              )
                                            }
                                          >
                                            <ArrowDownToLine className="size-3" />
                                            更新
                                          </Button>
                                        ) : null}
                                      </>
                                    ) : state.installed ? (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <CheckCircle2
                                          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                          aria-hidden="true"
                                        />
                                        <span className="font-mono">
                                          {state.installedVersion ?? "已安装"}
                                        </span>
                                        {latest ? (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            disabled={running}
                                            onClick={() =>
                                              void runInstallTasks(
                                                [
                                                  {
                                                    host,
                                                    app,
                                                    state,
                                                    releaseId: latest.id,
                                                    isUpdate: false,
                                                  },
                                                ],
                                                `${host.name} · ${app.name}`
                                              )
                                            }
                                          >
                                            重装
                                          </Button>
                                        ) : null}
                                      </div>
                                    ) : (
                                      <>
                                        <div className="flex items-center gap-1.5">
                                          <Badge variant="outline">
                                            未安装
                                          </Badge>
                                          {latest ? (
                                            <span className="font-mono text-[11px] text-muted-foreground">
                                              {latest.version}
                                            </span>
                                          ) : null}
                                        </div>
                                        {latest ? (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={running}
                                            onClick={() =>
                                              void runInstallTasks(
                                                [
                                                  {
                                                    host,
                                                    app,
                                                    state,
                                                    releaseId: latest.id,
                                                    isUpdate: false,
                                                  },
                                                ],
                                                `${host.name} · ${app.name}`
                                              )
                                            }
                                          >
                                            <ArrowDownToLine className="size-3" />
                                            安装
                                          </Button>
                                        ) : null}
                                      </>
                                    )}

                                    {outcome && outcome.status !== "running" ? (
                                      <span
                                        className={
                                          outcome.status === "failed"
                                            ? "max-w-44 truncate text-[10px] text-destructive"
                                            : outcome.status === "unknown"
                                              ? "max-w-44 truncate text-[10px] text-amber-600 dark:text-amber-400"
                                              : "max-w-44 truncate text-[10px] text-emerald-600 dark:text-emerald-400"
                                        }
                                        title={outcome.message}
                                      >
                                        {outcome.message}
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )
        ) : null}

        {data && webApps.length > 0 ? (
          <div className="flex shrink-0 flex-col gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Globe className="size-3.5" aria-hidden="true" />
              <span>Web 入口（{webApps.length}）</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {webApps.map((app) => (
                <Card key={app.id}>
                  <CardContent className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {app.name}
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {app.webUrl ?? app.id}
                      </p>
                    </div>
                    {app.webUrl ? (
                      <Button
                        size="sm"
                        variant="outline"
                        render={
                          <a
                            href={app.webUrl}
                            target="_blank"
                            rel="noreferrer"
                          />
                        }
                      >
                        <ExternalLink className="size-3.5" />
                        打开
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
