import type {
  ClearOutdatedTarget,
  PermissionAppRow,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  collectBatchOutdatedTargets,
  filterPermissionRows,
  formatResetAllWarning,
  getPermDefinition,
  hasTccRecord,
  PERM_DEFINITIONS,
  type PermId,
  type PermissionAuthState,
} from "@shared/permissions"
import { PageHeader } from "@web/components/custom/PageHeader"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Button } from "@web/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Input } from "@web/components/ui/input"
import { Skeleton } from "@web/components/ui/skeleton"
import { cn } from "cn"
import {
  AlertTriangle,
  Eye,
  EyeOff,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { AppDetailDialog, AppIconThumb } from "./AppDetailDialog"
import { PermissionCellIcon } from "./PermissionCellIcon"
import {
  useClearOutdatedPermissions,
  useOpenPermissionPanel,
  usePermissionMatrixQuery,
  useResetAllPermissions,
  useResetPermission,
  useRevealPermissionTarget,
} from "./queries"

export const PermissionsPage = () => {
  const query = usePermissionMatrixQuery()
  const openPanelMutation = useOpenPermissionPanel()
  const revealMutation = useRevealPermissionTarget()
  const resetSingleMutation = useResetPermission()
  const resetAllMutation = useResetAllPermissions()
  const clearOutdatedMutation = useClearOutdatedPermissions()

  const [searchText, setSearchText] = useState("")
  const [showPath, setShowPath] = useState(false)
  const [pendingOverrides, setPendingOverrides] = useState<
    Record<string, PermissionAuthState>
  >({})
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [detailRowId, setDetailRowId] = useState<string | null>(null)

  const [pendingResetSingle, setPendingResetSingle] = useState<{
    row: PermissionAppRow
    perm: PermId
  } | null>(null)
  const [pendingResetAll, setPendingResetAll] =
    useState<PermissionAppRow | null>(null)
  const [batchTargetsConfirm, setBatchTargetsConfirm] = useState<
    ClearOutdatedTarget[] | null
  >(null)

  const rows = useMemo(() => query.data?.rows ?? [], [query.data])
  const visibleRows = useMemo(
    () => filterPermissionRows(rows, searchText),
    [rows, searchText]
  )
  const batchOutdatedTargets = useMemo(
    () => collectBatchOutdatedTargets(rows),
    [rows]
  )
  const detailRow = useMemo(
    () => rows.find((item) => item.id === detailRowId) ?? null,
    [rows, detailRowId]
  )

  const handleRescan = async (): Promise<void> => {
    const res = await query.refetch()
    if (res.data) {
      setPendingOverrides({})
      setStatusNote(null)
      toast.success(`扫描完成，共 ${res.data.rows.length} 个应用`)
    } else if (res.error) {
      toast.error(describeError(res.error))
    }
  }

  const handleOpenPanel = async (
    row: PermissionAppRow | null,
    perm: PermId
  ): Promise<void> => {
    try {
      const result = await openPanelMutation.mutateAsync({
        perm,
        path: row?.path || undefined,
        displayPath: row?.displayPath || undefined,
        name: row?.name || undefined,
        launchHelper: true,
      })
      setStatusNote(result.message)
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const copyText = async (text: string, message: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(message)
    } catch {
      toast.error("浏览器剪贴板写入失败")
    }
  }

  const handleReveal = async (row: PermissionAppRow): Promise<void> => {
    if (!row.path) return
    try {
      const res = await revealMutation.mutateAsync({ path: row.path })
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const confirmResetSingle = async (): Promise<void> => {
    if (!pendingResetSingle?.row.bundleId) return
    const { row, perm } = pendingResetSingle
    const bundleId = row.bundleId
    if (!bundleId) return
    try {
      const res = await resetSingleMutation.mutateAsync({ perm, bundleId })
      setPendingOverrides((prev) => ({
        ...prev,
        [`${row.id}|${perm}`]: "none",
      }))
      setPendingResetSingle(null)
      setStatusNote(res.message)
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const confirmResetAll = async (): Promise<void> => {
    if (!pendingResetAll?.bundleId) return
    const row = pendingResetAll
    const bundleId = row.bundleId
    if (!bundleId) return
    try {
      const res = await resetAllMutation.mutateAsync({ bundleId })
      const next: Record<string, PermissionAuthState> = {}
      for (const def of PERM_DEFINITIONS) {
        const state = row.states[def.id] as PermissionAuthState | undefined
        if (state && hasTccRecord(state) && def.canSelfRequest) {
          next[`${row.id}|${def.id}`] = "none"
        }
      }
      setPendingOverrides((prev) => ({ ...prev, ...next }))
      setPendingResetAll(null)
      setStatusNote(res.message)
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const confirmBatchOutdated = async (): Promise<void> => {
    if (!batchTargetsConfirm || batchTargetsConfirm.length === 0) return
    try {
      const res = await clearOutdatedMutation.mutateAsync({
        targets: batchTargetsConfirm,
      })
      const next: Record<string, PermissionAuthState> = {}
      for (const cleared of res.cleared) {
        for (const row of rows) {
          if (row.bundleId === cleared.bundleId) {
            next[`${row.id}|${cleared.perm}`] = "none"
          }
        }
      }
      setPendingOverrides((prev) => ({ ...prev, ...next }))
      setBatchTargetsConfirm(null)
      setStatusNote(res.message)
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <PageHeader
            title="权限矩阵"
            loading={query.isLoading || query.isFetching}
          />
          {query.data ? (
            <Badge variant="outline">
              {rows.length} 个应用 · {PERM_DEFINITIONS.length} 项权限
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="过滤应用"
            placeholder="过滤应用名 / Bundle ID…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className="h-8 w-48 sm:w-56"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowPath((prev) => !prev)}
          >
            {showPath ? (
              <EyeOff aria-hidden="true" />
            ) : (
              <Eye aria-hidden="true" />
            )}
            {showPath ? "隐藏路径" : "显示路径"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void handleRescan()}
          >
            <RefreshCw
              aria-hidden="true"
              className={query.isFetching ? "animate-spin" : undefined}
            />
            重新扫描
          </Button>
        </div>
      </div>

      {query.data?.tccAccess === "denied" ? (
        <div className="border-b px-4 py-2.5">
          <Alert>
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>未获得完全磁盘访问，只显示各应用声明的权限</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>
                给当前运行本服务的应用授予「完全磁盘访问」后重新扫描，即可读取用户级与系统级
                TCC.db 的真实授权状态。
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleOpenPanel(null, "fullDisk")}
              >
                去授权
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <PermissionCellIcon state="allowed" />
          已授权
        </span>
        <span className="inline-flex items-center gap-1.5">
          <PermissionCellIcon state="denied" />
          已拒绝
        </span>
        <span className="inline-flex items-center gap-1.5">
          <PermissionCellIcon state="limited" />
          部分授权
        </span>
        <span className="inline-flex items-center gap-1.5">
          <PermissionCellIcon state="declared" />
          已声明未请求
        </span>
        <span className="inline-flex items-center gap-1.5">
          <PermissionCellIcon state="declared" outdated />
          已失效（签名已变）
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-xs bg-amber-200/70 dark:bg-amber-900/60" />
          刚操作，待刷新确认
        </span>
        <span className="ml-auto hidden lg:inline">
          点击任意格子自动打开系统设置对应面板，并在旁弹出可拖拽小面板
        </span>
      </div>

      {query.isLoading ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : query.isError ? (
        <div className="p-4">
          <Alert variant="destructive">
            <ShieldAlert aria-hidden="true" />
            <AlertTitle>读取权限矩阵失败</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{describeError(query.error)}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void query.refetch()}
              >
                <RefreshCw aria-hidden="true" />
                重试
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : (
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          <table className="w-max min-w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-background shadow-[0_1px_0_0_var(--color-border)]">
              <tr>
                <th className="sticky left-0 z-30 min-w-48 max-w-64 bg-background px-3 py-2 text-left font-medium shadow-[1px_0_0_0_var(--color-border)] sm:min-w-64">
                  应用
                </th>
                {PERM_DEFINITIONS.map((perm) => (
                  <th
                    key={perm.id}
                    title={perm.fullTitle}
                    className="min-w-20 px-1.5 py-1.5 text-center font-normal"
                  >
                    <div className="font-medium text-foreground">
                      {perm.shortTitle}
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground">
                      {perm.englishTitle}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibleRows.map((row) => (
                <tr key={row.id} className="group hover:bg-muted/30">
                  <td className="sticky left-0 z-10 min-w-48 max-w-64 bg-background px-3 py-1.5 shadow-[1px_0_0_0_var(--color-border)] group-hover:bg-muted/30 sm:min-w-64">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline"
                        title={
                          row.isExternal
                            ? `TCC 中没有对应 .app 的记录：${row.id}`
                            : row.displayPath
                        }
                        onClick={() => setDetailRowId(row.id)}
                      >
                        <AppIconThumb
                          appPath={row.path}
                          isExternal={row.isExternal}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              "truncate",
                              showPath
                                ? "font-mono text-[11px] text-muted-foreground"
                                : "font-medium"
                            )}
                          >
                            {showPath ? row.displayPath : row.name}
                          </div>
                          {row.command ? (
                            <div
                              title={row.command}
                              className="truncate font-mono text-[10px] text-muted-foreground"
                            >
                              {row.command}
                            </div>
                          ) : null}
                        </div>
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`${row.name} 操作`}
                              className="size-7 shrink-0"
                            >
                              <MoreHorizontal className="size-3.5" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => setDetailRowId(row.id)}
                          >
                            查看详情与逐项操作
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void copyText(row.displayPath, "路径复制成功")
                            }
                          >
                            复制路径
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void copyText(row.commandLine, "已复制路径与参数")
                            }
                          >
                            复制路径与参数
                          </DropdownMenuItem>
                          {row.path ? (
                            <DropdownMenuItem
                              onClick={() => void handleReveal(row)}
                            >
                              在 Finder 中显示
                            </DropdownMenuItem>
                          ) : null}
                          {row.bundleId ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setPendingResetAll(row)}
                              >
                                重置该应用全部权限…
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>

                  {PERM_DEFINITIONS.map((perm) => {
                    const key = `${row.id}|${perm.id}`
                    const override = pendingOverrides[key]
                    const state =
                      override ??
                      (row.states[perm.id] as
                        | PermissionAuthState
                        | undefined) ??
                      "none"
                    const isOutdated = row.outdated.includes(perm.id)
                    const isPending = override !== undefined
                    const canReset =
                      row.bundleId !== null &&
                      perm.canSelfRequest &&
                      hasTccRecord(state)

                    return (
                      <td
                        key={perm.id}
                        className={cn(
                          "p-0 text-center",
                          isPending && "bg-amber-200/45 dark:bg-amber-900/35"
                        )}
                      >
                        <button
                          type="button"
                          aria-label={`${row.name} - ${perm.fullTitle}`}
                          title={`${row.name} · ${perm.fullTitle}（点击打开系统设置${canReset ? "；右键可清除" : ""}）`}
                          className="flex h-9 w-full items-center justify-center hover:bg-accent/60"
                          onClick={() => void handleOpenPanel(row, perm.id)}
                          onContextMenu={(event) => {
                            if (!canReset) return
                            event.preventDefault()
                            setPendingResetSingle({ row, perm: perm.id })
                          }}
                        >
                          <PermissionCellIcon
                            state={state}
                            outdated={isOutdated}
                          />
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-1.5 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span>已读取 {query.data?.tccRecordCount ?? 0} 条授权记录</span>
          {query.data && query.data.outdatedCount > 0 ? (
            <button
              type="button"
              disabled={batchOutdatedTargets.length === 0}
              className="text-destructive underline disabled:opacity-50"
              onClick={() => setBatchTargetsConfirm(batchOutdatedTargets)}
            >
              {query.data.outdatedCount} 条记录已失效，点击清除
            </button>
          ) : (
            <span>没有失效记录</span>
          )}
        </div>
        {statusNote ? (
          <span className="truncate text-primary">{statusNote}</span>
        ) : null}
      </div>

      <AppDetailDialog
        row={detailRow}
        pendingOverrides={pendingOverrides}
        onOpenChange={(open) => {
          if (!open) setDetailRowId(null)
        }}
        onOpenPanel={(row, perm) => void handleOpenPanel(row, perm)}
        onResetCell={(row, perm) => setPendingResetSingle({ row, perm })}
        onResetAll={(row) => setPendingResetAll(row)}
        onCopyPath={(row) => void copyText(row.displayPath, "路径复制成功")}
        onCopyCommand={(row) =>
          void copyText(row.commandLine, "已复制路径与参数")
        }
        onReveal={(row) => void handleReveal(row)}
      />

      <AlertDialog
        open={pendingResetSingle !== null}
        onOpenChange={(open) => {
          if (!open && !resetSingleMutation.isPending) {
            setPendingResetSingle(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              清除「{pendingResetSingle?.row.name}」的
              {pendingResetSingle
                ? getPermDefinition(pendingResetSingle.perm).fullTitle
                : ""}
              记录？
            </AlertDialogTitle>
            <AlertDialogDescription>
              将执行：tccutil reset{" "}
              {pendingResetSingle
                ? getPermDefinition(pendingResetSingle.perm).tccutilName
                : ""}{" "}
              {pendingResetSingle?.row.bundleId ?? "—"}
              。清除后应用下次用到该权限时会重新弹出授权请求。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetSingleMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={resetSingleMutation.isPending}
              onClick={() => void confirmResetSingle()}
            >
              {resetSingleMutation.isPending ? "清除中…" : "确认清除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingResetAll !== null}
        onOpenChange={(open) => {
          if (!open && !resetAllMutation.isPending) setPendingResetAll(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              重置「{pendingResetAll?.name}」的全部权限？
            </AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-line">
              {pendingResetAll ? formatResetAllWarning(pendingResetAll) : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetAllMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={resetAllMutation.isPending}
              onClick={() => void confirmResetAll()}
            >
              {resetAllMutation.isPending ? "重置中…" : "确认重置"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={batchTargetsConfirm !== null}
        onOpenChange={(open) => {
          if (!open && !clearOutdatedMutation.isPending) {
            setBatchTargetsConfirm(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              清除 {batchTargetsConfirm?.length ?? 0} 条失效记录？
            </AlertDialogTitle>
            <AlertDialogDescription>
              完全磁盘访问、输入监控、开发者工具、应用管理等无法自行重新请求的权限会自动跳过；清除后需要对应应用重新申请。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearOutdatedMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={clearOutdatedMutation.isPending}
              onClick={() => void confirmBatchOutdated()}
            >
              {clearOutdatedMutation.isPending ? "清除中…" : "全部清除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
