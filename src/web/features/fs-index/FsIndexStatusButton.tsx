import { Button } from "@freewind-ui/primitives/button"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { FsIndexStatus } from "@shared/api-contract"
import { formatTimestamp } from "@shared/format"
import { Database } from "lucide-react"
import { useFsIndexStatusQuery } from "./queries"
import { formatAge, syncPhaseLabel } from "./status"

type FsIndexStatusButtonProps = {
  onOpen: () => void
}

type StatusKind =
  | "loading"
  | "error"
  | "not_ready"
  | "syncing"
  | "stale"
  | "fresh"

const resolveStatusKind = (
  status: FsIndexStatus | undefined,
  isLoading: boolean,
  isError: boolean
): StatusKind => {
  if (isLoading) return "loading"
  if (isError) return "error"
  if (!status?.ready || status.freshness === "not_ready") {
    return "not_ready"
  }
  if (status.updating || status.freshness === "syncing") return "syncing"
  if (status.stale || status.freshness === "stale") return "stale"
  return "fresh"
}

const statusLabel = (kind: StatusKind): string => {
  switch (kind) {
    case "loading":
      return "读取中"
    case "error":
      return "异常"
    case "not_ready":
      return "未建立"
    case "syncing":
      return "同步中"
    case "stale":
      return "已过期"
    case "fresh":
      return "最新"
  }
}

const statusDotClass = (kind: StatusKind): string => {
  switch (kind) {
    case "fresh":
      return "bg-emerald-500"
    case "stale":
    case "error":
      return "bg-destructive"
    case "syncing":
      return "bg-sky-500"
    default:
      return "bg-muted-foreground/50"
  }
}

const progressSummary = (status: FsIndexStatus): string | null => {
  const progress = status.syncProgress
  if (!progress) return null
  const phase = syncPhaseLabel(progress.phase, progress.mode)
  if (progress.changedDirsTotal !== null && progress.changedDirsDone !== null) {
    return `${phase} ${progress.changedDirsDone}/${progress.changedDirsTotal}`
  }
  if (progress.files > 0) {
    return `${phase} · ${progress.files.toLocaleString()} 文件`
  }
  return phase
}

/** 顶栏右侧的索引状态入口：随时展示索引新鲜度与同步进度，点击进入索引页。 */
export const FsIndexStatusButton = ({ onOpen }: FsIndexStatusButtonProps) => {
  const query = useFsIndexStatusQuery()
  const status = query.data
  const kind = resolveStatusKind(status, query.isLoading, query.isError)
  const label = statusLabel(kind)
  const age =
    kind === "fresh" || kind === "stale"
      ? formatAge(status?.ageMs ?? null)
      : null
  const progress = kind === "syncing" && status ? progressSummary(status) : null
  const secondary =
    progress ?? (age ? age : null) ?? (kind === "not_ready" ? "点击建立" : null)

  const titleLines = [
    `文件索引：${label}${secondary ? `（${secondary}）` : ""}`,
    status?.updatedAt
      ? `最近更新：${formatTimestamp(status.updatedAt)}`
      : status
        ? "最近更新：从未更新"
        : null,
    status
      ? `目录 ${status.dirCount.toLocaleString()} · 文件 ${status.fileCount.toLocaleString()}`
      : null,
    status
      ? status.watchRunning
        ? "自动监听运行中"
        : status.watchInstalled
          ? "自动监听未运行"
          : "未安装自动监听"
      : null,
    status?.pendingMountsCount
      ? `待确认挂载：${status.pendingMountsCount} 个（默认不索引）`
      : null,
    status?.configExcludeChanged ? "排除规则已变更，待裁剪" : null,
    status?.staleReason ? `原因：${status.staleReason}` : null,
    query.isError ? `读取失败：${query.error.message}` : null,
    "点击打开文件索引",
  ].filter(Boolean)

  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0 gap-1.5 px-2.5"
      aria-label={`索引状态：${label}${secondary ? `，${secondary}` : ""}`}
      title={titleLines.join("\n")}
      onClick={onOpen}
    >
      <Database aria-hidden="true" />
      <span>索引</span>
      {kind === "loading" || kind === "syncing" ? (
        <Spinner decorative aria-hidden="true" className="size-3" />
      ) : (
        <span
          aria-hidden="true"
          className={`size-1.5 rounded-full ${statusDotClass(kind)}`}
        />
      )}
      <span className="text-xs font-medium">{label}</span>
      {status?.pendingMountsCount ? (
        <span className="rounded bg-amber-500/15 px-1 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-400">
          {status.pendingMountsCount} 挂载待确认
        </span>
      ) : null}
      {secondary ? (
        <span className="hidden max-w-40 truncate text-xs font-normal text-muted-foreground md:inline">
          {secondary}
        </span>
      ) : null}
    </Button>
  )
}
