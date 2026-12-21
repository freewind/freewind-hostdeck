import type {
  FsIndexMountDecision,
  FsIndexMountInfo,
  GlobalFsIndexHost,
} from "@shared/api-contract"
import type { FeatureKey } from "@shared/features"
import { formatBytes, formatTimestamp } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  ArrowUpRight,
  Database,
  Laptop,
  Server,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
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
} from "./components"
import { useGlobalFsIndex } from "./queries"

type ViewSection = "all" | "mounts" | "rules" | "status"
type MountDecisionFilter = "all" | FsIndexMountDecision

type MountMatrixRow = {
  key: string
  displayPath: string
  byHost: Map<string, FsIndexMountInfo[]>
  hasPending: boolean
  hasDecisionConflict: boolean
  hasAnyDiff: boolean
}

type ExcludeRuleRow = {
  rule: string
  presentHosts: Set<string>
}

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

const joinOrDash = (items: string[]): string =>
  items.length > 0 ? items.join("\n") : "—"

const parseExcludeRules = (exclude: string): string[] => {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of exclude.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    if (!seen.has(line)) {
      seen.add(line)
      result.push(line)
    }
  }
  return result
}

const mountSignature = (items: FsIndexMountInfo[] | undefined): string => {
  if (!items || items.length === 0) return "absent"
  return items
    .map(
      (m) => `${m.decision}:${m.mounted ? "m" : "u"}:${m.indexed ? "i" : "n"}`
    )
    .sort()
    .join("|")
}

const mountDecisionSignature = (
  items: FsIndexMountInfo[] | undefined
): string => {
  if (!items || items.length === 0) return "absent"
  return [...new Set(items.map((m) => m.decision))].sort().join("|")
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
    id: "exclude-raw",
    label: "exclude 规则原文",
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
  const { fsIndexQuery, refresh } = useGlobalFsIndex()
  const [section, setSection] = useState<ViewSection>("all")
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [mountFilter, setMountFilter] = useState<MountDecisionFilter>("all")

  const data = fsIndexQuery.data
  const hosts = data?.hosts ?? []

  const hostsWithWarnings = useMemo(
    () => hosts.filter((h) => h.warnings.length > 0),
    [hosts]
  )

  const mountRows = useMemo<MountMatrixRow[]>(() => {
    const map = new Map<string, MountMatrixRow>()
    const hostsWithMounts = hosts.filter(
      (h) => h.reachable && h.mounts !== null
    )

    for (const host of hosts) {
      if (!host.mounts) continue
      for (const mount of host.mounts.mounts) {
        const key = mount.path || mount.id
        let row = map.get(key)
        if (!row) {
          row = {
            key,
            displayPath: mount.path || mount.id,
            byHost: new Map(),
            hasPending: false,
            hasDecisionConflict: false,
            hasAnyDiff: false,
          }
          map.set(key, row)
        }
        const list = row.byHost.get(host.id) ?? []
        list.push(mount)
        row.byHost.set(host.id, list)
        if (mount.decision === "pending") {
          row.hasPending = true
        }
      }
    }

    for (const row of map.values()) {
      if (hostsWithMounts.length > 1) {
        const statusSigs = new Set(
          hostsWithMounts.map((h) => mountSignature(row.byHost.get(h.id)))
        )
        const decisionSigs = new Set(
          hostsWithMounts.map((h) =>
            mountDecisionSignature(row.byHost.get(h.id))
          )
        )
        row.hasAnyDiff = statusSigs.size > 1
        row.hasDecisionConflict = decisionSigs.size > 1
      }
    }

    return [...map.values()]
      .filter((row) => {
        if (onlyDiff && !row.hasAnyDiff) return false
        if (mountFilter === "all") return true
        for (const list of row.byHost.values()) {
          if (list.some((m) => m.decision === mountFilter)) return true
        }
        return false
      })
      .sort((a, b) => {
        if (a.hasPending !== b.hasPending) return a.hasPending ? -1 : 1
        if (a.hasDecisionConflict !== b.hasDecisionConflict) {
          return a.hasDecisionConflict ? -1 : 1
        }
        return a.displayPath.localeCompare(b.displayPath)
      })
  }, [hosts, onlyDiff, mountFilter])

  const excludeRuleRows = useMemo<ExcludeRuleRow[]>(() => {
    const map = new Map<string, Set<string>>()
    const hostsWithSettings = hosts.filter(
      (h) => h.reachable && h.settings !== null
    )
    for (const host of hostsWithSettings) {
      const rules = parseExcludeRules(host.settings?.exclude ?? "")
      for (const rule of rules) {
        let set = map.get(rule)
        if (!set) {
          set = new Set()
          map.set(rule, set)
        }
        set.add(host.id)
      }
    }

    return [...map.entries()]
      .map(([rule, presentHosts]) => ({ rule, presentHosts }))
      .filter((row) => {
        if (!onlyDiff) return true
        if (hostsWithSettings.length <= 1) return false
        return row.presentHosts.size < hostsWithSettings.length
      })
      .sort((a, b) => {
        const diffA = hostsWithSettings.length - a.presentHosts.size
        const diffB = hostsWithSettings.length - b.presentHosts.size
        if (diffA !== diffB) return diffB - diffA
        return a.rule.localeCompare(b.rule)
      })
  }, [hosts, onlyDiff])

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
              refreshing={fsIndexQuery.isFetching}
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

        {hostsWithWarnings.length > 0 ? (
          <Alert>
            <TriangleAlert className="size-4" />
            <AlertTitle>部分主机索引信息未完全获取</AlertTitle>
            <AlertDescription className="text-xs">
              {hostsWithWarnings
                .map((h) => `${h.name}：${h.warnings.join("；")}`)
                .join(" | ")}
            </AlertDescription>
          </Alert>
        ) : null}

        {fsIndexQuery.isLoading ? <Skeleton className="h-96 w-full" /> : null}

        {data ? (
          <div className={MATRIX_CARD_CLASS}>
            <div className={MATRIX_SCROLL_CLASS}>
              <table className={MATRIX_TABLE_CLASS}>
                <thead className={MATRIX_THEAD_CLASS}>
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
                            <span
                              role="img"
                              className={
                                host.reachable && !host.error
                                  ? "inline-block size-2 shrink-0 rounded-full bg-emerald-500"
                                  : "inline-block size-2 shrink-0 rounded-full bg-destructive"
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
                </thead>
                <tbody>
                  {showMounts ? (
                    <>
                      {renderSectionBanner(
                        "挂载点 (mounts)",
                        <Badge variant="outline" className="text-[10px]">
                          {mountRows.length} 项
                        </Badge>
                      )}
                      <tr className={MATRIX_TR_CLASS}>
                        <td className={MATRIX_ROW_TD_CLASS}>挂载点决策汇总</td>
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
                                <Badge variant="default">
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
                      {mountRows.length === 0 ? (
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
                      ) : (
                        mountRows.map((row) => (
                          <tr key={row.key} className={MATRIX_TR_CLASS}>
                            <td
                              className={`${MATRIX_ROW_TD_CLASS} max-w-64`}
                              title={row.displayPath}
                            >
                              <div className="flex flex-col gap-0.5">
                                <span className="truncate font-mono text-xs">
                                  {row.displayPath}
                                </span>
                                {row.hasDecisionConflict ? (
                                  <span className="text-[10px] font-normal text-amber-700 dark:text-amber-400">
                                    各主机决策/存在状态不一致
                                  </span>
                                ) : null}
                              </div>
                            </td>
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
                              const items = row.byHost.get(host.id)
                              if (!items || items.length === 0) {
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
                                <td key={host.id} className={MATRIX_CELL_CLASS}>
                                  <div className="flex flex-col gap-2">
                                    {items.map((mount) => (
                                      <div
                                        key={mount.id}
                                        className="flex flex-col gap-1"
                                      >
                                        <div className="flex flex-wrap items-center gap-1">
                                          {decisionBadge(mount.decision)}
                                          <Badge
                                            variant="outline"
                                            className="text-[10px]"
                                          >
                                            {categoryLabel(mount.category)}
                                          </Badge>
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
                                        <div
                                          className="truncate font-mono text-[11px] text-muted-foreground"
                                          title={`${mount.source ? `${mount.source} · ` : ""}ID: ${mount.id}`}
                                        >
                                          {mount.source
                                            ? `${mount.source} · `
                                            : ""}
                                          {mount.id}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              )
                            })}
                          </tr>
                        ))
                      )}
                    </>
                  ) : null}

                  {showRules ? (
                    <>
                      {renderSectionBanner(
                        "exclude 规则逐条对比",
                        <Badge variant="outline" className="text-[10px]">
                          {excludeRuleRows.length} 条
                        </Badge>
                      )}
                      {excludeRuleRows.length === 0 ? (
                        <tr className={MATRIX_TR_CLASS}>
                          <td
                            colSpan={colSpan}
                            className="px-3 py-4 text-center text-xs text-muted-foreground"
                          >
                            {onlyDiff
                              ? "各主机 exclude 规则完全一致"
                              : "未配置自定义 exclude 规则"}
                          </td>
                        </tr>
                      ) : (
                        excludeRuleRows.map((row) => (
                          <tr key={row.rule} className={MATRIX_TR_CLASS}>
                            <td
                              className={`${MATRIX_ROW_TD_CLASS} max-w-64 font-mono`}
                              title={row.rule}
                            >
                              <div className="truncate">{row.rule}</div>
                            </td>
                            {hosts.map((host) => {
                              if (!host.reachable || !host.settings) {
                                return (
                                  <td
                                    key={host.id}
                                    className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                  >
                                    —
                                  </td>
                                )
                              }
                              const present = row.presentHosts.has(host.id)
                              return (
                                <td key={host.id} className={MATRIX_CELL_CLASS}>
                                  {present ? (
                                    <Badge
                                      variant="outline"
                                      className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                                    >
                                      已配置
                                    </Badge>
                                  ) : (
                                    <span className="text-muted-foreground">
                                      缺失
                                    </span>
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                        ))
                      )}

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
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
