import type {
  FsIndexMountDecision,
  FsIndexMountInfo,
} from "@shared/api-contract"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { WideDialogContent } from "@web/components/custom/WideDialog"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { Checkbox } from "@web/components/ui/checkbox"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Eye,
  File,
  Folder,
  HardDrive,
  LoaderCircle,
  RotateCcw,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useFsIndexMountPreviewQuery,
  useFsIndexMountsQuery,
  useSetFsIndexMountDecisionMutation,
} from "./queries"

const categoryLabel = (category: string): string => {
  switch (category) {
    case "fuse":
      return "FUSE / 网盘"
    case "network":
      return "网络挂载"
    case "external":
      return "外置 / 镜像"
    case "internal":
      return "本地分区"
    case "virtual":
      return "虚拟文件系统"
    case "offline":
      return "当前离线"
    default:
      return category
  }
}

const decisionBadge = (decision: FsIndexMountDecision) => {
  switch (decision) {
    case "allow":
      return <Badge variant="default">已允许</Badge>
    case "deny":
      return <Badge variant="secondary">已禁止</Badge>
    case "pending":
      return (
        <Badge
          variant="outline"
          className="border-amber-500/40 text-amber-700 dark:text-amber-400"
        >
          待确认
        </Badge>
      )
  }
}

const buildPreviewCrumbs = (
  mountPath: string,
  currentPath: string
): { label: string; path: string }[] => {
  const base = mountPath.replace(/\/+$/, "") || "/"
  const cur = currentPath.replace(/\/+$/, "") || "/"
  const crumbs: { label: string; path: string }[] = [
    { label: base, path: base },
  ]
  if (cur === base || !cur.startsWith(base)) return crumbs
  const rest = cur.slice(base.length).split("/").filter(Boolean)
  let acc = base
  for (const part of rest) {
    acc = `${acc === "/" ? "" : acc}/${part}`
    crumbs.push({ label: part, path: acc })
  }
  return crumbs
}

type MountsTabProps = {
  enabled: boolean
}

export const MountsTab = ({ enabled }: MountsTabProps) => {
  const mountsQuery = useFsIndexMountsQuery(enabled)
  const decisionMutation = useSetFsIndexMountDecisionMutation()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [batchProgress, setBatchProgress] = useState<{
    decision: FsIndexMountDecision
    done: number
    total: number
  } | null>(null)
  const [previewState, setPreviewState] = useState<{
    mountPath: string
    path: string
  } | null>(null)

  const previewQuery = useFsIndexMountPreviewQuery(
    previewState?.path ?? null,
    100
  )

  const isBatchBusy = batchProgress !== null

  const toggleMount = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const toggleSection = (items: FsIndexMountInfo[]) => {
    const ids = items.map((m) => m.id)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const allChecked = ids.every((id) => next.has(id))
      if (allChecked) {
        for (const id of ids) next.delete(id)
      } else {
        for (const id of ids) next.add(id)
      }
      return next
    })
  }

  const handleDecision = async (
    mount: FsIndexMountInfo,
    decision: FsIndexMountDecision
  ) => {
    setBusyKey(mount.id)
    try {
      const res = await decisionMutation.mutateAsync({
        id: mount.id,
        path: mount.path || undefined,
        decision,
        apply: true,
      })
      setSelectedIds((prev) => {
        if (!prev.has(mount.id)) return prev
        const next = new Set(prev)
        next.delete(mount.id)
        return next
      })
      if (decision === "allow") {
        toast.success(
          res.action === "scanned_mount"
            ? `已允许并完成挂载目录扫描：${mount.path}`
            : `已允许挂载：${mount.path || mount.id}`
        )
      } else if (decision === "deny") {
        const extra = res.pruned?.removedEntries
          ? `（已清理 ${res.pruned.removedEntries} 项索引）`
          : ""
        toast.success(`已禁止索引：${mount.path || mount.id}${extra}`)
      } else {
        toast.success(`已重置为待确认：${mount.path || mount.id}`)
      }
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBusyKey(null)
    }
  }

  const mounts = mountsQuery.data?.mounts ?? []
  const visibleSelectedIds = new Set(
    mounts.filter((m) => selectedIds.has(m.id)).map((m) => m.id)
  )
  const selectedCount = visibleSelectedIds.size
  const allSelected = mounts.length > 0 && selectedCount === mounts.length
  const pendingMounts = mounts.filter((m) => m.decision === "pending")
  const allowedMounts = mounts.filter((m) => m.decision === "allow")
  const deniedMounts = mounts.filter((m) => m.decision === "deny")

  const handleBatchDecision = async (decision: FsIndexMountDecision) => {
    const targets = mounts.filter((m) => visibleSelectedIds.has(m.id))
    if (targets.length === 0) return
    setBatchProgress({ decision, done: 0, total: targets.length })
    const failedIds = new Set<string>()
    let succeeded = 0
    let lastError: string | null = null

    for (let i = 0; i < targets.length; i++) {
      const mount = targets[i]
      if (!mount) continue
      setBusyKey(mount.id)
      try {
        await decisionMutation.mutateAsync({
          id: mount.id,
          path: mount.path || undefined,
          decision,
          apply: true,
        })
        succeeded += 1
      } catch (error) {
        failedIds.add(mount.id)
        lastError = describeError(error)
      }
      setBatchProgress({ decision, done: i + 1, total: targets.length })
    }

    setBusyKey(null)
    setBatchProgress(null)
    setSelectedIds(failedIds)

    const actionLabel =
      decision === "allow"
        ? "允许索引"
        : decision === "deny"
          ? "禁止索引"
          : "重置为待确认"
    if (failedIds.size === 0) {
      toast.success(`已批量${actionLabel} ${succeeded} 个挂载点`)
    } else {
      toast.error(
        `批量${actionLabel}完成：成功 ${succeeded} 个，失败 ${failedIds.size} 个${lastError ? `（${lastError}）` : ""}，已保留失败项勾选`
      )
    }
  }

  const renderSection = (
    title: string,
    description: string,
    items: FsIndexMountInfo[]
  ) => {
    if (items.length === 0) return null
    const sectionSelected = items.filter((m) =>
      visibleSelectedIds.has(m.id)
    ).length
    const sectionAll = sectionSelected === items.length
    const sectionIndeterminate = sectionSelected > 0 && !sectionAll
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Checkbox
              checked={sectionAll}
              indeterminate={sectionIndeterminate}
              disabled={isBatchBusy}
              aria-label={`全选${title}挂载点`}
              onCheckedChange={() => toggleSection(items)}
            />
            <h3 className="text-sm font-medium">
              {title}（{items.length}）
            </h3>
            {sectionSelected > 0 ? (
              <span className="text-xs text-muted-foreground">
                已选 {sectionSelected}
              </span>
            ) : null}
          </div>
          <span className="text-xs text-muted-foreground">{description}</span>
        </div>
        <div className="flex flex-col gap-2">
          {items.map((mount) => {
            const isRowBusy = busyKey === mount.id
            const isChecked = visibleSelectedIds.has(mount.id)
            return (
              <div
                key={mount.id}
                className="flex flex-col gap-2 rounded-md border p-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Checkbox
                    className="mt-0.5 shrink-0"
                    checked={isChecked}
                    disabled={isBatchBusy || isRowBusy}
                    aria-label={`选择挂载点 ${mount.path || mount.id}`}
                    onCheckedChange={() => toggleMount(mount.id)}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {decisionBadge(mount.decision)}
                      <Badge variant="outline" className="text-[11px]">
                        {categoryLabel(mount.category)}
                      </Badge>
                      {mount.fstype ? (
                        <Badge
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          {mount.fstype}
                        </Badge>
                      ) : null}
                      {mount.indexed ? (
                        <Badge variant="outline" className="text-[11px]">
                          索引中含子项
                        </Badge>
                      ) : null}
                      {!mount.mounted ? (
                        <Badge variant="secondary" className="text-[11px]">
                          未挂载
                        </Badge>
                      ) : null}
                    </div>
                    <div className="break-all font-mono text-xs font-medium">
                      {mount.path || mount.id}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      {mount.source ? <span>来源：{mount.source}</span> : null}
                      <span className="break-all font-mono">
                        ID：{mount.id}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-7 md:pl-0">
                  {mount.mounted && mount.path ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isRowBusy || isBatchBusy}
                      onClick={() =>
                        setPreviewState({
                          mountPath: mount.path,
                          path: mount.path,
                        })
                      }
                    >
                      <Eye className="size-3.5" />
                      查看文件
                    </Button>
                  ) : null}
                  {mount.decision !== "allow" ? (
                    <Button
                      size="sm"
                      variant="default"
                      disabled={isRowBusy || isBatchBusy}
                      onClick={() => void handleDecision(mount, "allow")}
                    >
                      {isRowBusy ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                      允许索引
                    </Button>
                  ) : null}
                  {mount.decision !== "deny" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isRowBusy || isBatchBusy}
                      onClick={() => void handleDecision(mount, "deny")}
                    >
                      {isRowBusy ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Ban className="size-3.5" />
                      )}
                      禁止
                    </Button>
                  ) : null}
                  {mount.decision !== "pending" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isRowBusy || isBatchBusy}
                      onClick={() => void handleDecision(mount, "pending")}
                    >
                      <RotateCcw className="size-3.5" />
                      重置
                    </Button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="size-4 text-muted-foreground" />
              <CardTitle className="text-base">挂载点管理</CardTitle>
              {mountsQuery.data && mountsQuery.data.pendingCount > 0 ? (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 text-amber-700 dark:text-amber-400"
                >
                  {mountsQuery.data.pendingCount} 个待确认
                </Badge>
              ) : null}
            </div>
            <RefreshButton
              variant="ghost"
              onRefresh={() => void mountsQuery.refetch()}
              refreshing={mountsQuery.isFetching}
              disabled={mountsQuery.isFetching}
            />
          </div>
          <CardDescription className="text-xs">
            所有非根挂载（网盘 FUSE、外置硬盘、U
            盘、独立分区等）默认均不索引。点击「查看文件」可按需单层预览（3
            秒超时保护，不写入索引），再决定允许或禁止。
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {mountsQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : mountsQuery.error ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>读取挂载点失败</AlertTitle>
              <AlertDescription className="text-xs">
                {describeError(mountsQuery.error)}
              </AlertDescription>
            </Alert>
          ) : mounts.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HardDrive />
                </EmptyMedia>
                <EmptyTitle>未检测到非根挂载点</EmptyTitle>
                <EmptyDescription>
                  当前主机仅使用根文件系统，无需额外授权。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
                <div className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedCount > 0 && !allSelected}
                    disabled={isBatchBusy}
                    aria-label="全选所有挂载点"
                    onCheckedChange={() => toggleSection(mounts)}
                  />
                  <span className="font-medium">
                    {batchProgress
                      ? `正在批量处理 ${batchProgress.done}/${batchProgress.total}…`
                      : selectedCount > 0
                        ? `已选 ${selectedCount} / ${mounts.length} 个挂载点`
                        : `共 ${mounts.length} 个挂载点，勾选后可批量操作`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedCount > 0 ? (
                    <>
                      <Button
                        size="sm"
                        variant="default"
                        disabled={isBatchBusy}
                        onClick={() => void handleBatchDecision("allow")}
                      >
                        {batchProgress?.decision === "allow" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        批量允许索引
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={isBatchBusy}
                        onClick={() => void handleBatchDecision("deny")}
                      >
                        {batchProgress?.decision === "deny" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Ban className="size-3.5" />
                        )}
                        批量禁止
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBatchBusy}
                        onClick={() => void handleBatchDecision("pending")}
                      >
                        {batchProgress?.decision === "pending" ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="size-3.5" />
                        )}
                        批量重置
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBatchBusy}
                        onClick={() => setSelectedIds(new Set())}
                      >
                        清空选择
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
              {renderSection(
                "待确认",
                "默认不索引，决定后不再重复提示",
                pendingMounts
              )}
              {renderSection(
                "已允许",
                "开启时仅局部扫描该挂载点",
                allowedMounts
              )}
              {renderSection(
                "已禁止",
                "永不索引，也不再提示确认",
                deniedMounts
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={previewState !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewState(null)
        }}
      >
        <WideDialogContent size="lg" layout="flex">
          <DialogHeader>
            <DialogTitle className="text-base">预览挂载目录</DialogTitle>
            <DialogDescription className="text-xs">
              仅单层实时列目录（最多 100 项，3 秒超时保护，不会写入索引）。
            </DialogDescription>
          </DialogHeader>

          {previewState ? (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              {buildPreviewCrumbs(
                previewState.mountPath,
                previewState.path
              ).map((crumb, idx) => (
                <span key={crumb.path} className="flex items-center gap-1">
                  {idx > 0 ? (
                    <ChevronRight className="size-3 text-muted-foreground" />
                  ) : null}
                  <button
                    type="button"
                    className="rounded px-1.5 py-0.5 font-mono hover:bg-muted"
                    onClick={() =>
                      setPreviewState({
                        mountPath: previewState.mountPath,
                        path: crumb.path,
                      })
                    }
                  >
                    {crumb.label}
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-auto rounded-md border">
            {previewQuery.isLoading ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-3/4" />
              </div>
            ) : previewQuery.error ? (
              <div className="p-4">
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>预览失败</AlertTitle>
                  <AlertDescription className="text-xs">
                    {describeError(previewQuery.error)}
                  </AlertDescription>
                </Alert>
              </div>
            ) : previewQuery.data ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>名称</TableHead>
                    <TableHead className="w-24 text-right">大小</TableHead>
                    <TableHead className="hidden w-40 text-right sm:table-cell">
                      修改时间
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewQuery.data.items.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="py-8 text-center text-xs text-muted-foreground"
                      >
                        空目录
                      </TableCell>
                    </TableRow>
                  ) : (
                    previewQuery.data.items.map((item) => (
                      <TableRow key={item.path}>
                        <TableCell className="max-w-xs">
                          <div className="flex items-center gap-2">
                            {item.kind === "dir" ? (
                              <Folder className="size-4 shrink-0 text-amber-500" />
                            ) : (
                              <File className="size-4 shrink-0 text-muted-foreground" />
                            )}
                            {item.kind === "dir" && previewState ? (
                              <button
                                type="button"
                                className="truncate text-left font-medium hover:underline"
                                onClick={() =>
                                  setPreviewState({
                                    mountPath: previewState.mountPath,
                                    path: item.path,
                                  })
                                }
                              >
                                {item.name}
                              </button>
                            ) : (
                              <span className="truncate">{item.name}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {item.kind === "dir" ? "-" : formatBytes(item.size)}
                        </TableCell>
                        <TableCell className="hidden text-right font-mono text-xs text-muted-foreground sm:table-cell">
                          {item.mtime > 0 ? formatTimestamp(item.mtime) : "-"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            ) : null}
          </div>
          {previewQuery.data ? (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                共 {previewQuery.data.totalCount} 项
                {previewQuery.data.truncated
                  ? `（仅显示前 ${previewQuery.data.items.length} 项）`
                  : ""}
              </span>
              <span>耗时 {previewQuery.data.elapsedMs} ms</span>
            </div>
          ) : null}
        </WideDialogContent>
      </Dialog>
    </>
  )
}
