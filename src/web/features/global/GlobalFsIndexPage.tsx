import { PageHeader } from "@freewind-ui/components/page-header"
import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import type {
  FsIndexMountDecision,
  FsIndexMountInfo,
  GlobalFsIndexHost,
} from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import {
  MountPreviewDialog,
  type MountPreviewTarget,
} from "@web/components/custom/MountPreviewDialog"
import {
  ArrowUpRight,
  Ban,
  Check,
  Database,
  Eject,
  Eye,
  Laptop,
  RotateCcw,
  Server,
  TriangleAlert,
  Unplug,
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
  MatrixLines,
  SkippedHostsAlert,
} from "./components"
import { useGlobalFsIndex } from "./queries"

type ViewSection = "all" | "mounts" | "rules" | "status"
type MountDecisionFilter = "all" | FsIndexMountDecision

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

const freshnessBadge = (host: GlobalFsIndexHost) => {
  const status = host.status
  if (!status) return <span className="text-muted-foreground">—</span>
  switch (status.freshness) {
    case "fresh":
      return (
        <Badge
          variant="outline"
          className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
        >
          最新
        </Badge>
      )
    case "syncing":
      return (
        <Badge
          variant="outline"
          className="border-blue-500/40 text-blue-700 dark:text-blue-400"
        >
          同步中
        </Badge>
      )
    case "stale":
      return (
        <Badge
          variant="outline"
          className="border-amber-500/40 text-amber-700 dark:text-amber-400"
          title={status.staleReason ?? undefined}
        >
          已过期
        </Badge>
      )
    case "not_ready":
      return <Badge variant="secondary">未建立</Badge>
  }
}

const decisionBadge = (decision: FsIndexMountDecision) => {
  switch (decision) {
    case "allow":
      return (
        <Badge
          variant="outline"
          className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
        >
          已允许
        </Badge>
      )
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

const joinOrDash = (items: string[]): string =>
  items.length > 0 ? items.join("\n") : "—"

const sortMounts = (items: FsIndexMountInfo[]): FsIndexMountInfo[] =>
  [...items].sort((a, b) => {
    const byPath = (a.path || a.id).localeCompare(b.path || b.id)
    if (byPath !== 0) return byPath
    return a.id.localeCompare(b.id)
  })

const hostMountsSignature = (items: FsIndexMountInfo[]): string => {
  if (items.length === 0) return "absent"
  return items
    .map(
      (m) =>
        `${m.path || m.id}:${m.decision}:${m.mounted ? "m" : "u"}:${m.indexed ? "i" : "n"}`
    )
    .sort()
    .join("|")
}

const sectionRowClass =
  "border-y bg-muted/50 text-[11px] font-semibold tracking-wide text-muted-foreground"

type RuleRowSpec = {
  id: string
  label: string
  mono?: boolean
  readText: (host: GlobalFsIndexHost) => string
}

const RULE_ROWS: readonly RuleRowSpec[] = [
  {
    id: "roots",
    label: "配置根目录 (roots)",
    mono: true,
    readText: (h) =>
      h.settings
        ? joinOrDash(h.settings.roots)
        : h.status
          ? joinOrDash(h.status.configRoots)
          : "—",
  },
  {
    id: "respect-gitignore",
    label: "遵守 .gitignore",
    readText: (h) =>
      h.settings ? (h.settings.respectGitignore ? "开启" : "关闭") : "—",
  },
  {
    id: "workers",
    label: "扫描并发 (workers)",
    mono: true,
    readText: (h) =>
      h.settings
        ? h.settings.workers === 0
          ? "自动 (0)"
          : String(h.settings.workers)
        : "—",
  },
  {
    id: "default-search-limit",
    label: "默认搜索上限",
    mono: true,
    readText: (h) => (h.settings ? String(h.settings.defaultSearchLimit) : "—"),
  },
  {
    id: "config-drift",
    label: "配置漂移提示",
    readText: (h) => {
      if (!h.status) return "—"
      const flags: string[] = []
      if (h.status.configRootsChanged) flags.push("roots 已变更")
      if (h.status.configExcludeChanged) flags.push("exclude/gitignore 已变更")
      return flags.length > 0 ? flags.join(" · ") : "与索引一致"
    },
  },
  {
    id: "allow-mounts-config",
    label: "配置允许挂载 (allowMounts)",
    mono: true,
    readText: (h) => (h.settings ? joinOrDash(h.settings.allowMounts) : "—"),
  },
  {
    id: "deny-mounts-config",
    label: "配置禁止挂载 (denyMounts)",
    mono: true,
    readText: (h) => (h.settings ? joinOrDash(h.settings.denyMounts) : "—"),
  },
  {
    id: "exclude",
    label: "exclude",
    mono: true,
    readText: (h) => {
      if (!h.settings) return "—"
      const trimmed = h.settings.exclude.trim()
      return trimmed.length > 0 ? trimmed : "（空）"
    },
  },
]

const STATUS_ROWS: readonly {
  id: string
  label: string
  mono?: boolean
  readText: (host: GlobalFsIndexHost) => string
  render?: (host: GlobalFsIndexHost) => React.ReactNode
}[] = [
  {
    id: "freshness",
    label: "索引新鲜度",
    readText: (h) => h.status?.freshness ?? "—",
    render: (h) => freshnessBadge(h),
  },
  {
    id: "watch",
    label: "自动监听 (watch)",
    readText: (h) => {
      const s = h.status
      if (!s) return "—"
      if (s.watchRunning) {
        return s.watchPid ? `运行中 (PID ${s.watchPid})` : "运行中"
      }
      return s.watchInstalled ? "已安装未运行" : "未安装"
    },
  },
  {
    id: "counts",
    label: "目录 / 文件数",
    mono: true,
    readText: (h) =>
      h.status
        ? `${h.status.dirCount.toLocaleString()} 目录 / ${h.status.fileCount.toLocaleString()} 文件`
        : "—",
  },
  {
    id: "sizes",
    label: "总大小 / 索引文件",
    mono: true,
    readText: (h) =>
      h.status
        ? `${formatBytes(h.status.totalSize)} / ${formatBytes(h.status.indexSizeBytes)}`
        : "—",
  },
  {
    id: "skipped",
    label: "跳过路径数",
    mono: true,
    readText: (h) => (h.status ? h.status.skippedCount.toLocaleString() : "—"),
  },
  {
    id: "updated-at",
    label: "最近更新 / 游标滞后",
    mono: true,
    readText: (h) => {
      const s = h.status
      if (!s) return "—"
      const updated = s.updatedAt ? formatTimestamp(s.updatedAt) : "未构建"
      const lag = s.eventLag !== null ? ` · 滞后 ${s.eventLag}` : ""
      return `${updated}${lag}`
    },
  },
  {
    id: "platform-config",
    label: "平台 / 配置文件",
    mono: true,
    readText: (h) =>
      h.status ? `${h.status.platform}\n${h.status.configPath}` : "—",
  },
]

const hasRowDiff = (
  hosts: GlobalFsIndexHost[],
  read: (host: GlobalFsIndexHost) => string,
  eligible: (host: GlobalFsIndexHost) => boolean
): boolean => {
  const candidates = hosts.filter(eligible)
  if (candidates.length <= 1) return false
  return new Set(candidates.map(read)).size > 1
}

export const GlobalFsIndexPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { fsIndexQuery, refresh, mountDecisionMutation } = useGlobalFsIndex()
  const [section, setSection] = useState<ViewSection>("all")
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [mountFilter, setMountFilter] = useState<MountDecisionFilter>("all")
  const [busyMountKey, setBusyMountKey] = useState<string | null>(null)
  const [pendingDecision, setPendingDecision] = useState<{
    host: GlobalFsIndexHost
    mount: FsIndexMountInfo
    decision: FsIndexMountDecision
  } | null>(null)
  const [previewTarget, setPreviewTarget] = useState<MountPreviewTarget | null>(
    null
  )

  const handleMountDecision = async (
    host: GlobalFsIndexHost,
    mount: FsIndexMountInfo,
    decision: FsIndexMountDecision
  ) => {
    const key = `${host.id}:${mount.id}`
    const targetLabel = `${host.name} · ${mount.path || mount.id}`
    setBusyMountKey(key)
    try {
      const res = await mountDecisionMutation.mutateAsync({
        hostId: host.id,
        body: {
          id: mount.id,
          path: mount.path || undefined,
          decision,
          apply: true,
        },
      })
      if (decision === "allow") {
        toast.success(
          res.action === "scanned_mount"
            ? `已允许并完成挂载目录扫描：${targetLabel}`
            : `已允许挂载：${targetLabel}`
        )
      } else if (decision === "deny") {
        const extra = res.pruned?.removedEntries
          ? `（已清理 ${res.pruned.removedEntries} 项索引）`
          : ""
        toast.success(`已禁止索引：${targetLabel}${extra}`)
      } else {
        toast.success(`已重置为待确认：${targetLabel}`)
      }
    } catch (error) {
      toast.error(`${targetLabel}：${describeError(error)}`)
    } finally {
      setBusyMountKey(null)
    }
  }

  const data = fsIndexQuery.data
  const hosts = data?.hosts ?? []

  const mountData = useMemo(() => {
    const byHost = new Map<string, FsIndexMountInfo[]>()
    const uniqueKeys = new Set<string>()
    const hostsWithMounts = hosts.filter(
      (h) => h.reachable && h.mounts !== null
    )

    for (const host of hostsWithMounts) {
      const filtered = (host.mounts?.mounts ?? []).filter(
        (m) => mountFilter === "all" || m.decision === mountFilter
      )
      const sorted = sortMounts(filtered)
      byHost.set(host.id, sorted)
      for (const mount of sorted) {
        uniqueKeys.add(mount.path || mount.id)
      }
    }

    const hasDiff =
      hostsWithMounts.length > 1 &&
      new Set(
        hostsWithMounts.map((h) => hostMountsSignature(byHost.get(h.id) ?? []))
      ).size > 1

    return {
      byHost,
      uniqueCount: uniqueKeys.size,
      hasDiff,
    }
  }, [hosts, mountFilter])

  const showMountSummaryRow = useMemo(
    () =>
      !onlyDiff ||
      hasRowDiff(
        hosts,
        (h) =>
          h.mounts
            ? `${h.mounts.pendingCount}:${h.mounts.allowedCount}:${h.mounts.deniedCount}`
            : "—",
        (h) => h.reachable && h.mounts !== null
      ),
    [hosts, onlyDiff]
  )

  const showMountRow =
    mountData.uniqueCount > 0 && (!onlyDiff || mountData.hasDiff)

  const visibleRuleRows = useMemo(
    () =>
      RULE_ROWS.filter((row) => {
        if (!onlyDiff) return true
        return hasRowDiff(
          hosts,
          row.readText,
          (h) => h.reachable && (h.settings !== null || h.status !== null)
        )
      }),
    [hosts, onlyDiff]
  )

  const visibleStatusRows = useMemo(
    () =>
      STATUS_ROWS.filter((row) => {
        if (!onlyDiff) return true
        return hasRowDiff(
          hosts,
          row.readText,
          (h) => h.reachable && h.status !== null
        )
      }),
    [hosts, onlyDiff]
  )

  const showMounts = section === "all" || section === "mounts"
  const showRules = section === "all" || section === "rules"
  const showStatus = section === "all" || section === "status"

  const colSpan = Math.max(2, hosts.length + 1)

  const renderSectionBanner = (title: string, extra?: React.ReactNode) => (
    <tr className={sectionRowClass}>
      <td colSpan={colSpan} className="px-3 py-1.5">
        <div className="sticky left-3 inline-flex items-center gap-2">
          <span>{title}</span>
          {extra}
        </div>
      </td>
    </tr>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Database className="size-4" />
          <PageHeader title="索引对比" loading={fsIndexQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              variant={onlyDiff ? "default" : "outline"}
              size="sm"
              onClick={() => setOnlyDiff((prev) => !prev)}
            >
              {onlyDiff ? "显示全部项" : "仅看差异项"}
            </Button>
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={fsIndexQuery.isFetching}
              disabled={fsIndexQuery.isFetching}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "全部对比"],
                ["mounts", "挂载点 (mounts)"],
                ["rules", "规则与 exclude"],
                ["status", "索引状态"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                variant={section === key ? "default" : "outline"}
                size="sm"
                onClick={() => setSection(key)}
              >
                {label}
              </Button>
            ))}
          </div>
          {showMounts ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs text-muted-foreground">
                挂载筛选：
              </span>
              {(
                [
                  ["all", "全部"],
                  ["pending", "待确认"],
                  ["allow", "已允许"],
                  ["deny", "已禁止"],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  variant={mountFilter === key ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setMountFilter(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      <div className={MATRIX_BODY_CLASS}>
        {fsIndexQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载索引对比失败</AlertTitle>
            <AlertDescription>
              {fsIndexQuery.error instanceof Error
                ? fsIndexQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        <SkippedHostsAlert hosts={hosts} />

        {fsIndexQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <Table className={MATRIX_TABLE_CLASS}>
                <TableHeader className={MATRIX_THEAD_CLASS}>
                  <tr>
                    <th className={`${MATRIX_CORNER_TH_CLASS} min-w-44`}>
                      对比项
                    </th>
                    {hosts.map((host) => (
                      <th
                        key={host.id}
                        className={`${MATRIX_COL_TH_CLASS} min-w-56`}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenHostFeature(host.id, "fs-index")}
                          className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <StatusDot
                              role="img"
                              tone={
                                host.reachable && !host.error
                                  ? "success"
                                  : "destructive"
                              }
                              aria-label={host.reachable ? "在线" : "不可达"}
                            />
                            {host.isLocal ? (
                              <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Server className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate">{host.name}</span>
                            <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                          </span>
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            {host.error
                              ? host.error
                              : (host.hostAddress ?? "本地控制端")}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </TableHeader>
                <TableBody>
                  {showMounts ? (
                    <>
                      {renderSectionBanner(
                        "挂载点 (mounts)",
                        <Badge variant="outline" className="text-[10px]">
                          {mountData.uniqueCount} 项
                        </Badge>
                      )}
                      {showMountSummaryRow ? (
                        <tr className={MATRIX_TR_CLASS}>
                          <td className={MATRIX_ROW_TD_CLASS}>
                            挂载点决策汇总
                          </td>
                          {hosts.map((host) => (
                            <td key={host.id} className={MATRIX_CELL_CLASS}>
                              {host.mounts ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {host.mounts.pendingCount > 0 ? (
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/40 text-amber-700 dark:text-amber-400"
                                    >
                                      待确认 {host.mounts.pendingCount}
                                    </Badge>
                                  ) : (
                                    <Badge variant="outline">待确认 0</Badge>
                                  )}
                                  <Badge
                                    variant="outline"
                                    className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                                  >
                                    已允许 {host.mounts.allowedCount}
                                  </Badge>
                                  <Badge variant="secondary">
                                    已禁止 {host.mounts.deniedCount}
                                  </Badge>
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ) : null}
                      {showMountRow ? (
                        <tr className={MATRIX_TR_CLASS}>
                          <td className={MATRIX_ROW_TD_CLASS}>挂载点</td>
                          {hosts.map((host) => {
                            if (!host.reachable || !host.mounts) {
                              return (
                                <td
                                  key={host.id}
                                  className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                >
                                  —
                                </td>
                              )
                            }
                            const items = mountData.byHost.get(host.id) ?? []
                            if (items.length === 0) {
                              return (
                                <td
                                  key={host.id}
                                  className={`${MATRIX_CELL_CLASS} text-muted-foreground/50`}
                                >
                                  —
                                </td>
                              )
                            }
                            return (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} max-w-72`}
                              >
                                <div className="flex flex-col gap-2.5">
                                  {items.map((mount) => {
                                    const displayPath = mount.path || mount.id
                                    const isMountBusy =
                                      busyMountKey === `${host.id}:${mount.id}`
                                    const metaParts: string[] = []
                                    if (mount.source)
                                      metaParts.push(mount.source)
                                    if (mount.id && mount.id !== displayPath) {
                                      metaParts.push(mount.id)
                                    }
                                    const meta = metaParts.join(" · ")
                                    return (
                                      <div
                                        key={mount.id}
                                        className="flex flex-col gap-1 border-b pb-2.5 last:border-b-0 last:pb-0"
                                      >
                                        <div
                                          className="overflow-x-auto whitespace-nowrap font-mono text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                                          title={
                                            meta
                                              ? `${displayPath} (${meta})`
                                              : displayPath
                                          }
                                        >
                                          {displayPath}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1">
                                          {decisionBadge(mount.decision)}
                                          <Badge
                                            variant="outline"
                                            className="text-[10px]"
                                          >
                                            {mount.internal === true &&
                                            mount.category === "external"
                                              ? "本地分区"
                                              : categoryLabel(mount.category)}
                                          </Badge>
                                          {mount.canEject === true ? (
                                            <Badge
                                              variant="outline"
                                              className="gap-1 text-[10px]"
                                              title="外置磁盘/镜像，支持卸载和推出"
                                            >
                                              <Eject className="size-2.5" />
                                              可推出
                                            </Badge>
                                          ) : mount.canUnmount === true ? (
                                            <Badge
                                              variant="outline"
                                              className="gap-1 text-[10px]"
                                              title="仅支持卸载，不支持推出"
                                            >
                                              <Unplug className="size-2.5" />
                                              {mount.internal === true
                                                ? "内置卷"
                                                : "仅可卸载"}
                                            </Badge>
                                          ) : null}
                                          {mount.fstype ? (
                                            <Badge
                                              variant="secondary"
                                              className="font-mono text-[10px]"
                                            >
                                              {mount.fstype}
                                            </Badge>
                                          ) : null}
                                          {mount.indexed ? (
                                            <Badge
                                              variant="outline"
                                              className="text-[10px]"
                                            >
                                              已索引
                                            </Badge>
                                          ) : null}
                                          {!mount.mounted ? (
                                            <Badge
                                              variant="secondary"
                                              className="text-[10px]"
                                            >
                                              未挂载
                                            </Badge>
                                          ) : null}
                                        </div>
                                        {meta ? (
                                          <div
                                            className="overflow-x-auto whitespace-nowrap font-mono text-[11px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                                            title={meta}
                                          >
                                            {meta}
                                          </div>
                                        ) : null}
                                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                          {mount.mounted && mount.path ? (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isMountBusy}
                                              onClick={() =>
                                                setPreviewTarget({
                                                  hostId: host.id,
                                                  hostName: host.name,
                                                  mountPath: mount.path,
                                                })
                                              }
                                            >
                                              <Eye className="size-3" />
                                              查看文件
                                            </Button>
                                          ) : null}
                                          {mount.decision !== "allow" ? (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isMountBusy}
                                              onClick={() =>
                                                setPendingDecision({
                                                  host,
                                                  mount,
                                                  decision: "allow",
                                                })
                                              }
                                            >
                                              {isMountBusy ? (
                                                <Spinner
                                                  decorative
                                                  className="size-3"
                                                />
                                              ) : (
                                                <Check className="size-3" />
                                              )}
                                              允许索引
                                            </Button>
                                          ) : null}
                                          {mount.decision !== "deny" ? (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isMountBusy}
                                              onClick={() =>
                                                setPendingDecision({
                                                  host,
                                                  mount,
                                                  decision: "deny",
                                                })
                                              }
                                            >
                                              {isMountBusy ? (
                                                <Spinner
                                                  decorative
                                                  className="size-3"
                                                />
                                              ) : (
                                                <Ban className="size-3" />
                                              )}
                                              禁止
                                            </Button>
                                          ) : null}
                                          {mount.decision !== "pending" ? (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isMountBusy}
                                              onClick={() =>
                                                setPendingDecision({
                                                  host,
                                                  mount,
                                                  decision: "pending",
                                                })
                                              }
                                            >
                                              <RotateCcw className="size-3" />
                                              重置
                                            </Button>
                                          ) : null}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              </td>
                            )
                          })}
                        </tr>
                      ) : (
                        <tr className={MATRIX_TR_CLASS}>
                          <td
                            colSpan={colSpan}
                            className="px-3 py-4 text-center text-xs text-muted-foreground"
                          >
                            {onlyDiff
                              ? "各主机挂载点状态一致（或无符合筛选的挂载点）"
                              : "当前筛选下无非根挂载点"}
                          </td>
                        </tr>
                      )}
                    </>
                  ) : null}

                  {showRules ? (
                    <>
                      {renderSectionBanner("索引规则与配置")}
                      {visibleRuleRows.length === 0 ? (
                        <tr className={MATRIX_TR_CLASS}>
                          <td
                            colSpan={colSpan}
                            className="px-3 py-4 text-center text-xs text-muted-foreground"
                          >
                            各主机规则配置完全一致
                          </td>
                        </tr>
                      ) : (
                        visibleRuleRows.map((row) => (
                          <tr key={row.id} className={MATRIX_TR_CLASS}>
                            <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                            {hosts.map((host) => (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} max-w-72`}
                              >
                                <MatrixLines
                                  text={row.readText(host)}
                                  mono={row.mono}
                                />
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </>
                  ) : null}

                  {showStatus ? (
                    <>
                      {renderSectionBanner("索引运行状态")}
                      {visibleStatusRows.length === 0 ? (
                        <tr className={MATRIX_TR_CLASS}>
                          <td
                            colSpan={colSpan}
                            className="px-3 py-4 text-center text-xs text-muted-foreground"
                          >
                            各主机状态一致
                          </td>
                        </tr>
                      ) : (
                        visibleStatusRows.map((row) => (
                          <tr key={row.id} className={MATRIX_TR_CLASS}>
                            <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                            {hosts.map((host) => (
                              <td
                                key={host.id}
                                className={`${MATRIX_CELL_CLASS} max-w-72`}
                              >
                                {row.render ? (
                                  row.render(host)
                                ) : (
                                  <MatrixLines
                                    text={row.readText(host)}
                                    mono={row.mono}
                                  />
                                )}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>

      <MountPreviewDialog
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />

      <ConfirmMenu
        open={pendingDecision !== null}
        onOpenChange={(open) => {
          if (!open && busyMountKey === null) setPendingDecision(null)
        }}
        title={
          pendingDecision
            ? pendingDecision.decision === "allow"
              ? `确认允许索引「${pendingDecision.host.name} · ${pendingDecision.mount.path || pendingDecision.mount.id}」？`
              : pendingDecision.decision === "deny"
                ? `确认禁止索引「${pendingDecision.host.name} · ${pendingDecision.mount.path || pendingDecision.mount.id}」？${pendingDecision.mount.indexed ? "（将清理已有索引）" : ""}`
                : `确认将「${pendingDecision.host.name} · ${pendingDecision.mount.path || pendingDecision.mount.id}」重置为待确认？`
            : undefined
        }
        actionLabel={
          pendingDecision?.decision === "allow"
            ? "允许索引"
            : pendingDecision?.decision === "deny"
              ? "禁止索引"
              : "重置"
        }
        busy={busyMountKey !== null}
        onConfirm={async () => {
          if (!pendingDecision) return
          const { host, mount, decision } = pendingDecision
          await handleMountDecision(host, mount, decision)
          setPendingDecision(null)
        }}
      />
    </div>
  )
}
