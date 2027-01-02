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
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Empty, EmptyHeader, EmptyTitle } from "@freewind-ui/primitives/empty"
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
import { ApiRequestError, actOnAndroidAdbPackage } from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import {
  CheckCircle2,
  Eraser,
  HelpCircle,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Trash2,
  X,
  XCircle,
} from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import {
  useAndroidAdbInstall,
  useAndroidAdbPackageAction,
  useAndroidAdbPackages,
} from "./queries"

type AdbAppsPanelProps = {
  serial: string
  active: boolean
}

type BatchItemStatus = "succeeded" | "failed" | "unknown"

type BatchItemResult = {
  packageName: string
  label: string | null
  status: BatchItemStatus
  message: string
}

type BatchRunState = {
  running: boolean
  stopped: boolean
  total: number
  done: number
  currentPackage: string | null
  currentLabel: string | null
  succeededCount: number
  failedCount: number
  unknownCount: number
  results: BatchItemResult[]
}

const isUnknownResultError = (error: unknown): boolean => {
  if (error instanceof ApiRequestError) {
    return error.status === 0 || error.status === 504 || error.status === 408
  }
  const msg = describeError(error).toLowerCase()
  return (
    msg.includes("timeout") ||
    msg.includes("network") ||
    msg.includes("failed to fetch") ||
    msg.includes("aborted") ||
    msg.includes("超时") ||
    msg.includes("中断")
  )
}

const truncateMessage = (text: string, max = 90): string =>
  text.length > max ? `${text.slice(0, max)}…` : text

export const AdbAppsPanel = ({ serial, active }: AdbAppsPanelProps) => {
  const idPrefix = useId()
  const qc = useQueryClient()
  const packageActionMutation = useAndroidAdbPackageAction()
  const installMutation = useAndroidAdbInstall()

  const [pkgScope, setPkgScope] = useState<"third-party" | "all">("third-party")
  const [pkgQuery, setPkgQuery] = useState("")
  const [apkPath, setApkPath] = useState("")
  const [apkReplace, setApkReplace] = useState(true)
  const [apkGrant, setApkGrant] = useState(false)

  const [selectedPackages, setSelectedPackages] = useState<Set<string>>(
    () => new Set()
  )
  const [confirmPkgAction, setConfirmPkgAction] = useState<{
    packageName: string
    action: "clear" | "uninstall"
  } | null>(null)
  const [confirmBatchUninstall, setConfirmBatchUninstall] = useState(false)
  const [batchRun, setBatchRun] = useState<BatchRunState | null>(null)
  const [stopping, setStopping] = useState(false)

  const stopRequestedRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopRequestedRef.current = true
    }
  }, [])

  const packagesQuery = useAndroidAdbPackages(
    {
      serial,
      scope: pkgScope,
      query: pkgQuery.trim() || undefined,
    },
    active
  )

  // 切换应用范围时清空勾选和上次批量结果，避免误卸不可见应用；切换设备由父级 key 重置。
  const handleScopeChange = (next: "third-party" | "all") => {
    setPkgScope(next)
    setSelectedPackages(new Set())
    setBatchRun(null)
    setStopping(false)
    setConfirmBatchUninstall(false)
    setConfirmPkgAction(null)
  }

  const packageLabels = packagesQuery.data?.labels ?? {}
  const formatPackageDisplay = (pkg: string, label?: string | null): string => {
    const resolved = label !== undefined ? label : packageLabels[pkg]
    return resolved && resolved !== pkg ? `${resolved}（${pkg}）` : pkg
  }

  const visiblePackages = useMemo(() => {
    const list = packagesQuery.data?.packages ?? []
    const labels = packagesQuery.data?.labels
    if (!labels) return list
    return [...list].sort((a, b) => {
      const la = labels[a] ?? a
      const lb = labels[b] ?? b
      return la.localeCompare(lb, "zh-CN")
    })
  }, [packagesQuery.data?.packages, packagesQuery.data?.labels])

  const selectedList = useMemo(
    () => [...selectedPackages].sort(),
    [selectedPackages]
  )
  const selectedVisibleCount = useMemo(() => {
    let count = 0
    for (const pkg of visiblePackages) {
      if (selectedPackages.has(pkg)) count += 1
    }
    return count
  }, [visiblePackages, selectedPackages])
  const hiddenSelectedCount = selectedPackages.size - selectedVisibleCount
  const allVisibleSelected =
    visiblePackages.length > 0 &&
    selectedVisibleCount === visiblePackages.length
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < visiblePackages.length

  const isBatchRunning = batchRun?.running === true
  const isBusy = packageActionMutation.isPending || isBatchRunning

  const togglePackage = (pkg: string, checked: boolean) => {
    setSelectedPackages((prev) => {
      const next = new Set(prev)
      if (checked) {
        next.add(pkg)
      } else {
        next.delete(pkg)
      }
      return next
    })
  }

  const toggleAllVisible = (checked: boolean) => {
    setSelectedPackages((prev) => {
      const next = new Set(prev)
      for (const pkg of visiblePackages) {
        if (checked) {
          next.add(pkg)
        } else {
          next.delete(pkg)
        }
      }
      return next
    })
  }

  const clearSelection = () => {
    setSelectedPackages(new Set())
  }

  const handleStopBatch = () => {
    stopRequestedRef.current = true
    setStopping(true)
  }

  const handleConfirmBatchUninstall = async () => {
    const targets = selectedList
    setConfirmBatchUninstall(false)
    if (targets.length === 0) return

    const labelSnapshot = { ...packageLabels }
    stopRequestedRef.current = false
    setStopping(false)

    const initialState: BatchRunState = {
      running: true,
      stopped: false,
      total: targets.length,
      done: 0,
      currentPackage: targets[0] ?? null,
      currentLabel: targets[0] ? (labelSnapshot[targets[0]] ?? null) : null,
      succeededCount: 0,
      failedCount: 0,
      unknownCount: 0,
      results: [],
    }
    setBatchRun(initialState)

    let succeededCount = 0
    let failedCount = 0
    let unknownCount = 0
    let stopped = false
    const results: BatchItemResult[] = []
    const remainingSelected = new Set(targets)

    for (let i = 0; i < targets.length; i += 1) {
      if (stopRequestedRef.current || !mountedRef.current) {
        stopped = true
        break
      }
      const pkg = targets[i] ?? ""
      const label = labelSnapshot[pkg] ?? null

      setBatchRun({
        running: true,
        stopped: false,
        total: targets.length,
        done: i,
        currentPackage: pkg,
        currentLabel: label,
        succeededCount,
        failedCount,
        unknownCount,
        results: [...results],
      })

      try {
        const res = await actOnAndroidAdbPackage({
          serial,
          packageName: pkg,
          action: "uninstall",
        })
        succeededCount += 1
        remainingSelected.delete(pkg)
        results.push({
          packageName: pkg,
          label,
          status: "succeeded",
          message: res.message || "已卸载",
        })
      } catch (error) {
        const unknown = isUnknownResultError(error)
        const rawMessage = describeError(error)
        if (unknown) {
          unknownCount += 1
        } else {
          failedCount += 1
        }
        results.push({
          packageName: pkg,
          label,
          status: unknown ? "unknown" : "failed",
          message: unknown
            ? `${rawMessage}（结果未知，请刷新应用列表核实）`
            : rawMessage,
        })
      }

      if (!mountedRef.current) {
        stopped = true
        break
      }

      setSelectedPackages(new Set(remainingSelected))
      setBatchRun({
        running: true,
        stopped: false,
        total: targets.length,
        done: results.length,
        currentPackage:
          i + 1 < targets.length ? (targets[i + 1] ?? null) : null,
        currentLabel:
          i + 1 < targets.length
            ? (labelSnapshot[targets[i + 1] ?? ""] ?? null)
            : null,
        succeededCount,
        failedCount,
        unknownCount,
        results: [...results],
      })
    }

    if (!mountedRef.current) return

    setStopping(false)
    setBatchRun({
      running: false,
      stopped,
      total: targets.length,
      done: results.length,
      currentPackage: null,
      currentLabel: null,
      succeededCount,
      failedCount,
      unknownCount,
      results,
    })

    void qc.invalidateQueries({
      queryKey: ["android", "adb", "packages", serial],
    })

    const firstProblem = results.find((item) => item.status !== "succeeded")
    const problemHint = firstProblem
      ? `：${truncateMessage(firstProblem.message)}`
      : ""

    if (stopped) {
      toast.warning(
        `已停止批量卸载：已完成 ${results.length}/${targets.length}（成功 ${succeededCount}，失败 ${failedCount}${unknownCount > 0 ? `，未知 ${unknownCount}` : ""}）`
      )
    } else if (failedCount === 0 && unknownCount === 0) {
      toast.success(`已卸载 ${succeededCount} 个应用`)
    } else if (succeededCount === 0) {
      toast.error(
        `批量卸载失败（共 ${failedCount + unknownCount} 个应用）${problemHint}`
      )
    } else {
      toast.warning(
        `已卸载 ${succeededCount} 个，失败 ${failedCount}${unknownCount > 0 ? `，未知 ${unknownCount}` : ""}${problemHint}`
      )
    }
  }

  const handleSingleAction = (
    packageName: string,
    action: "clear" | "uninstall"
  ) => {
    packageActionMutation.mutate(
      {
        serial,
        packageName,
        action,
      },
      {
        onSuccess: () => {
          if (action === "uninstall") {
            setSelectedPackages((prev) => {
              if (!prev.has(packageName)) return prev
              const next = new Set(prev)
              next.delete(packageName)
              return next
            })
          }
        },
      }
    )
  }

  const selectAllId = `${idPrefix}-select-all`
  const problemResults =
    batchRun?.results.filter((item) => item.status !== "succeeded") ?? []
  const errorSummary = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of problemResults) {
      counts.set(item.message, (counts.get(item.message) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [problemResults])
  const progressPercent = batchRun
    ? batchRun.total > 0
      ? Math.round((batchRun.done / batchRun.total) * 100)
      : 0
    : 0
  const hasProblems =
    (batchRun?.failedCount ?? 0) + (batchRun?.unknownCount ?? 0) > 0

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-12 sm:items-end">
        <div className="flex flex-col gap-1.5 sm:col-span-6">
          <Label htmlFor="adb-apk-path">宿主机 APK 文件路径</Label>
          <Input
            id="adb-apk-path"
            value={apkPath}
            onChange={(e) => setApkPath(e.target.value)}
            placeholder="例如 ~/Downloads/app.apk"
          />
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:col-span-4">
          <div className="flex items-center gap-1.5 text-xs">
            <Checkbox
              id="adb-apk-replace"
              checked={apkReplace}
              onCheckedChange={(checked) => setApkReplace(checked === true)}
            />
            <Label htmlFor="adb-apk-replace" className="text-xs">
              覆盖安装 (-r)
            </Label>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <Checkbox
              id="adb-apk-grant"
              checked={apkGrant}
              onCheckedChange={(checked) => setApkGrant(checked === true)}
            />
            <Label htmlFor="adb-apk-grant" className="text-xs">
              自动授权 (-g)
            </Label>
          </div>
        </div>
        <div className="sm:col-span-2">
          <Button
            size="sm"
            className="w-full"
            disabled={installMutation.isPending || isBusy || !apkPath.trim()}
            onClick={() =>
              installMutation.mutate({
                serial,
                apkPath: apkPath.trim(),
                replace: apkReplace,
                grantPermissions: apkGrant,
              })
            }
          >
            安装 APK
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex-1">
          <Input
            aria-label="筛选应用名称或包名"
            value={pkgQuery}
            onChange={(e) => setPkgQuery(e.target.value)}
            placeholder="按应用名称或包名筛选..."
          />
        </div>
        <div className="flex gap-2">
          <Select
            value={pkgScope}
            onValueChange={(value) =>
              handleScopeChange(value === "all" ? "all" : "third-party")
            }
          >
            <SelectTrigger aria-label="应用范围" className="w-32">
              <SelectValue>
                {pkgScope === "all" ? "全部应用" : "第三方应用"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="third-party">第三方应用</SelectItem>
              <SelectItem value="all">全部应用</SelectItem>
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            disabled={packagesQuery.isFetching || isBusy}
            onClick={() => void packagesQuery.refetch()}
          >
            <RefreshCw />
            刷新
          </Button>
        </div>
      </div>

      {batchRun ? (
        <section
          aria-live="polite"
          className={`flex min-w-0 flex-col gap-2.5 rounded-lg border p-3 text-xs ${
            !batchRun.running && hasProblems
              ? "border-destructive/40 bg-destructive/5"
              : "border-border bg-subtle/20"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
              {batchRun.running ? (
                <Loader2 className="size-4 shrink-0 animate-spin" />
              ) : hasProblems ? (
                <XCircle className="size-4 shrink-0 text-destructive" />
              ) : (
                <CheckCircle2 className="size-4 shrink-0 text-primary" />
              )}
              <span>
                {batchRun.running
                  ? `正在卸载（${batchRun.done} / ${batchRun.total}，${progressPercent}%）`
                  : batchRun.stopped
                    ? `已停止批量卸载：已完成 ${batchRun.done} / ${batchRun.total}`
                    : `批量卸载完成：${batchRun.done} / ${batchRun.total}`}
              </span>
              <Badge variant="outline">成功 {batchRun.succeededCount}</Badge>
              {batchRun.failedCount > 0 ? (
                <Badge variant="destructive">失败 {batchRun.failedCount}</Badge>
              ) : null}
              {batchRun.unknownCount > 0 ? (
                <Badge variant="secondary">未知 {batchRun.unknownCount}</Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {batchRun.running ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={stopping}
                  onClick={handleStopBatch}
                >
                  <Square />
                  {stopping ? "正在停止..." : "停止后续"}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBatchRun(null)}
                >
                  <X />
                  关闭结果
                </Button>
              )}
            </div>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className={`h-full transition-all ${
                hasProblems ? "bg-destructive" : "bg-primary"
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {batchRun.running && batchRun.currentPackage ? (
            <p className="min-w-0 break-all text-muted-foreground">
              当前目标：
              <span className="font-medium text-foreground">
                {formatPackageDisplay(
                  batchRun.currentPackage,
                  batchRun.currentLabel
                )}
              </span>
            </p>
          ) : null}

          {errorSummary.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-1 rounded border border-destructive/30 bg-background/70 p-2">
              <div className="font-medium text-destructive">
                失败原因汇总（按次数排序）：
              </div>
              <ul className="flex min-w-0 flex-col gap-1">
                {errorSummary.map(([reason, count]) => (
                  <li
                    key={reason}
                    className="min-w-0 break-all font-mono text-[11px] leading-relaxed whitespace-normal text-foreground"
                  >
                    <span className="mr-1.5 inline-flex rounded bg-destructive/15 px-1.5 py-0.5 font-sans font-medium text-destructive">
                      {count} 个
                    </span>
                    {reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {problemResults.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="text-muted-foreground">
                {batchRun.running
                  ? "已失败/未知的应用（将保留勾选）："
                  : "失败/未知的应用仍保持勾选状态，核对原因后可直接重试："}
              </div>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded border bg-background/60 p-2">
                {problemResults.map((item) => (
                  <li
                    key={item.packageName}
                    className="flex min-w-0 items-start gap-1.5 break-all whitespace-normal"
                  >
                    {item.status === "unknown" ? (
                      <HelpCircle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                    ) : (
                      <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-foreground">
                        {formatPackageDisplay(item.packageName, item.label)}
                      </span>
                      <span className="text-muted-foreground">：</span>
                      <span className="font-mono text-[11px] text-destructive">
                        {item.message}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : !batchRun.running && !batchRun.stopped ? (
            <p className="text-muted-foreground">
              所选应用已全部卸载并刷新列表。
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-subtle/20 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Checkbox
            id={selectAllId}
            checked={allVisibleSelected}
            indeterminate={someVisibleSelected}
            disabled={visiblePackages.length === 0 || isBusy}
            onCheckedChange={(checked) => toggleAllVisible(checked === true)}
          />
          <Label htmlFor={selectAllId} className="cursor-pointer text-xs">
            全选当前列表（{visiblePackages.length}）
          </Label>
          {selectedPackages.size > 0 ? (
            <Badge variant="secondary">
              已选 {selectedPackages.size} 项
              {hiddenSelectedCount > 0
                ? `（其中 ${hiddenSelectedCount} 项被筛选隐藏）`
                : ""}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedPackages.size > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={isBusy}
              onClick={clearSelection}
            >
              清空选择
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="destructive"
            disabled={selectedPackages.size === 0 || isBusy}
            onClick={() => setConfirmBatchUninstall(true)}
          >
            <Trash2 />
            {isBatchRunning
              ? `正在卸载（${batchRun?.done ?? 0}/${batchRun?.total ?? 0}）`
              : `卸载所选${selectedPackages.size > 0 ? `（${selectedPackages.size}）` : ""}`}
          </Button>
        </div>
      </div>

      {packagesQuery.isPending ? (
        <Skeleton className="h-48" />
      ) : packagesQuery.error ? (
        <Alert variant="destructive">
          <AlertTitle>读取应用列表失败</AlertTitle>
          <AlertDescription>{packagesQuery.error.message}</AlertDescription>
        </Alert>
      ) : visiblePackages.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>未匹配到应用</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="max-h-96 overflow-auto rounded-lg border">
          <div className="divide-y">
            {visiblePackages.map((pkg) => {
              const checkboxId = `${idPrefix}-pkg-${pkg}`
              const checked = selectedPackages.has(pkg)
              const label = packageLabels[pkg]
              const hasLabel = Boolean(label && label !== pkg)
              const isCurrent =
                isBatchRunning && batchRun?.currentPackage === pkg
              return (
                <div
                  key={pkg}
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                    isCurrent
                      ? "bg-destructive/10"
                      : checked
                        ? "bg-primary/5"
                        : ""
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      disabled={isBusy}
                      aria-label={`选择 ${hasLabel ? `${label}（${pkg}）` : pkg}`}
                      onCheckedChange={(next) =>
                        togglePackage(pkg, next === true)
                      }
                    />
                    <Label
                      htmlFor={checkboxId}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 font-normal"
                    >
                      {hasLabel ? (
                        <>
                          <span className="max-w-full truncate text-sm font-medium text-foreground">
                            {label}
                          </span>
                          <span className="max-w-full truncate font-mono text-[11px] text-muted-foreground">
                            {pkg}
                          </span>
                        </>
                      ) : (
                        <span className="max-w-full truncate font-mono">
                          {pkg}
                        </span>
                      )}
                    </Label>
                    {isCurrent ? (
                      <Badge variant="outline" className="shrink-0 gap-1">
                        <Loader2 className="size-3 animate-spin" />
                        卸载中
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() =>
                        packageActionMutation.mutate({
                          serial,
                          packageName: pkg,
                          action: "launch",
                        })
                      }
                    >
                      <Play />
                      启动
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() =>
                        packageActionMutation.mutate({
                          serial,
                          packageName: pkg,
                          action: "force-stop",
                        })
                      }
                    >
                      <Square />
                      强停
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmPkgAction({
                          packageName: pkg,
                          action: "clear",
                        })
                      }
                    >
                      <Eraser />
                      清数据
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`卸载 ${pkg}`}
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmPkgAction({
                          packageName: pkg,
                          action: "uninstall",
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <AlertDialog
        open={confirmPkgAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmPkgAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmPkgAction?.action === "uninstall"
                ? `卸载应用 ${formatPackageDisplay(confirmPkgAction.packageName)}？`
                : confirmPkgAction
                  ? `清除应用数据 ${formatPackageDisplay(confirmPkgAction.packageName)}？`
                  : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmPkgAction?.action === "uninstall"
                ? "将从设备上移除该应用及其数据，操作无法撤销。"
                : "将清空该应用的全部缓存与登录/本地数据。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={
                confirmPkgAction?.action === "uninstall"
                  ? "destructive"
                  : "default"
              }
              onClick={() => {
                if (confirmPkgAction) {
                  handleSingleAction(
                    confirmPkgAction.packageName,
                    confirmPkgAction.action
                  )
                }
                setConfirmPkgAction(null)
              }}
            >
              {confirmPkgAction?.action === "uninstall"
                ? "卸载应用"
                : "清除数据"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmBatchUninstall}
        onOpenChange={setConfirmBatchUninstall}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              卸载选中的 {selectedList.length} 个应用？
            </AlertDialogTitle>
            <AlertDialogDescription>
              将从设备 <span className="font-mono">{serial}</span>{" "}
              上按顺序逐个卸载以下应用及其数据（过程中可随时停止后续），操作无法撤销。
              {pkgScope === "all"
                ? " 当前处于「全部应用」视图，请仔细核对列表，避免误卸系统关键应用。"
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-48 list-disc space-y-0.5 overflow-auto rounded border bg-subtle/30 py-2 pr-3 pl-6 text-xs text-foreground">
            {selectedList.map((pkg) => {
              const label = packageLabels[pkg]
              const hasLabel = Boolean(label && label !== pkg)
              return (
                <li key={pkg} className="break-all">
                  {hasLabel ? (
                    <>
                      <span>{label}</span>{" "}
                      <span className="font-mono text-muted-foreground">
                        （{pkg}）
                      </span>
                    </>
                  ) : (
                    <span className="font-mono">{pkg}</span>
                  )}
                </li>
              )
            })}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmBatchUninstall()}
            >
              卸载 {selectedList.length} 个应用
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
