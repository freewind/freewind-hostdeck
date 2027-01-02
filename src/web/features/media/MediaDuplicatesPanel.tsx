import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Progress } from "@freewind-ui/primitives/progress"
import { Switch } from "@freewind-ui/primitives/switch"
import { ToggleGroup, ToggleGroupItem } from "@freewind-ui/primitives/toggle"
import type {
  MediaDedupGroup,
  MediaDedupItem,
  MediaDedupMatchKind,
  MediaDedupRootSource,
} from "@shared/api-contract"
import { mediaStreamUrl, mediaThumbUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { formatDurationSec } from "@shared/media"
import { useQueryClient } from "@tanstack/react-query"
import {
  mediaKeys,
  useDeleteMediaItems,
  useMediaDedupRootsQuery,
  useMediaDedupStatusQuery,
  useSetMediaTrashed,
  useStartMediaDedupScan,
  useStopMediaDedupScan,
} from "@web/features/media/queries"
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Eye,
  Film,
  FolderCheck,
  Images,
  RotateCcw,
  ShieldCheck,
  Square,
  Star,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import { MediaThumbImage } from "./MediaThumbImage"

type MatchFilter = "all" | MediaDedupMatchKind
type KindFilter = "all" | "photos" | "videos"

const SOURCE_LABELS: Record<MediaDedupRootSource, string> = {
  media: "媒体库",
  file_sync_source: "重要资料源",
  file_sync_target: "重要资料目标",
}

const MATCH_BADGE_VARIANTS: Record<
  MediaDedupMatchKind,
  "default" | "secondary" | "outline"
> = {
  exact: "default",
  visual_high: "secondary",
  visual_medium: "outline",
}

const PHOTO_THRESHOLD_PRESETS = [
  { value: 4, label: "严格 (4)" },
  { value: 8, label: "均衡 (8)" },
  { value: 12, label: "宽松 (12)" },
] as const

const VIDEO_THRESHOLD_PRESETS = [
  { value: 6, label: "严格 (6)" },
  { value: 10, label: "均衡 (10)" },
  { value: 14, label: "宽松 (14)" },
] as const

const formatResolution = (item: MediaDedupItem): string =>
  item.width && item.height ? `${item.width}×${item.height}` : "未知"

const formatBitrate = (bitrate: number | null): string | null => {
  if (!bitrate || bitrate <= 0) return null
  if (bitrate >= 1_000_000) return `${(bitrate / 1_000_000).toFixed(1)} Mbps`
  return `${Math.round(bitrate / 1_000)} kbps`
}

export const MediaDuplicatesPanel = () => {
  const queryClient = useQueryClient()
  const rootsQuery = useMediaDedupRootsQuery()
  const statusQuery = useMediaDedupStatusQuery()
  const startMutation = useStartMediaDedupScan()
  const stopMutation = useStopMediaDedupScan()
  const trashMutation = useSetMediaTrashed()
  const deleteMutation = useDeleteMediaItems()

  const roots = rootsQuery.data?.items ?? []
  const status = statusQuery.data

  const [selectedRoots, setSelectedRoots] = useState<string[] | null>(null)
  const [primaryRoots, setPrimaryRoots] = useState<string[] | null>(null)
  const [includePhotos, setIncludePhotos] = useState(true)
  const [includeVideos, setIncludeVideos] = useState(true)
  const [enableExact, setEnableExact] = useState(true)
  const [enableVisual, setEnableVisual] = useState(true)
  const [photoMaxDistance, setPhotoMaxDistance] = useState(8)
  const [videoMaxDistance, setVideoMaxDistance] = useState(10)
  const [forceRehash, setForceRehash] = useState(false)

  const [matchFilter, setMatchFilter] = useState<MatchFilter>("all")
  const [kindFilter, setKindFilter] = useState<KindFilter>("all")
  const [previewItem, setPreviewItem] = useState<MediaDedupItem | null>(null)
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<MediaDedupItem | null>(null)
  const [pendingBatchTrash, setPendingBatchTrash] = useState<{
    ids: string[]
    bytes: number
    label: string
  } | null>(null)

  const activeSelectedRoots = useMemo(() => {
    if (selectedRoots !== null) return selectedRoots
    return roots.filter((r) => r.exists).map((r) => r.path)
  }, [selectedRoots, roots])

  const activePrimaryRoots = useMemo(() => {
    if (primaryRoots !== null) return primaryRoots
    return roots
      .filter(
        (r) =>
          r.exists && (r.source === "media" || r.source === "file_sync_source")
      )
      .map((r) => r.path)
  }, [primaryRoots, roots])

  const filteredGroups = useMemo(() => {
    const groups = status?.groups ?? []
    return groups.filter((group) => {
      if (matchFilter !== "all" && group.matchKind !== matchFilter) return false
      if (kindFilter !== "all" && group.kind !== kindFilter) return false
      return true
    })
  }, [status?.groups, matchFilter, kindFilter])

  const nonKeepCandidates = useMemo(() => {
    const seen = new Set<string>()
    const items: MediaDedupItem[] = []
    for (const group of filteredGroups) {
      for (const item of group.items) {
        if (item.recommendedKeep || item.trashed || seen.has(item.id)) continue
        seen.add(item.id)
        items.push(item)
      }
    }
    const bytes = items.reduce((sum, item) => sum + item.size, 0)
    return { items, bytes }
  }, [filteredGroups])

  const refreshAfterMutation = () => {
    void queryClient.invalidateQueries({ queryKey: mediaKeys.dedupStatus() })
  }

  const toggleRoot = (rootPath: string) => {
    setSelectedRoots((prev) => {
      const current = prev ?? activeSelectedRoots
      return current.includes(rootPath)
        ? current.filter((p) => p !== rootPath)
        : [...current, rootPath]
    })
  }

  const togglePrimary = (rootPath: string) => {
    setPrimaryRoots((prev) => {
      const current = prev ?? activePrimaryRoots
      return current.includes(rootPath)
        ? current.filter((p) => p !== rootPath)
        : [...current, rootPath]
    })
  }

  const handleStart = () => {
    startMutation.mutate({
      roots: activeSelectedRoots,
      primaryRoots: activePrimaryRoots,
      includePhotos,
      includeVideos,
      enableExact,
      enableVisual,
      photoMaxDistance,
      videoMaxDistance,
      forceRehash,
    })
  }

  const handleTrashItems = (ids: string[], trashed: boolean) => {
    if (ids.length === 0) return
    trashMutation.mutate(
      { ids, trashed },
      {
        onSuccess: refreshAfterMutation,
      }
    )
  }

  const handleConfirmPermanentDelete = () => {
    if (!pendingDeleteItem) return
    const target = pendingDeleteItem
    setPendingDeleteItem(null)
    deleteMutation.mutate(
      { ids: [target.id], permanent: true },
      {
        onSuccess: refreshAfterMutation,
      }
    )
  }

  const handleConfirmBatchTrash = () => {
    if (!pendingBatchTrash) return
    const target = pendingBatchTrash
    setPendingBatchTrash(null)
    handleTrashItems(target.ids, true)
  }

  const handleGroupTrashExtras = (group: MediaDedupGroup) => {
    const extras = group.items.filter(
      (item) => !item.recommendedKeep && !item.trashed
    )
    if (extras.length === 0) return
    const bytes = extras.reduce((sum, item) => sum + item.size, 0)
    setPendingBatchTrash({
      ids: extras.map((item) => item.id),
      bytes,
      label: `该组除推荐保留项外的 ${extras.length} 个文件`,
    })
  }

  const progressPct =
    status && status.progressTotal > 0
      ? Math.min(
          100,
          Math.round((status.progressDone / status.progressTotal) * 100)
        )
      : 0

  const missingCapabilities = status
    ? [
        !status.capabilities.sharp ? "sharp" : null,
        !status.capabilities.ffmpeg ? "ffmpeg" : null,
        !status.capabilities.ffprobe ? "ffprobe" : null,
      ].filter((x): x is string => x !== null)
    : []

  const canStart =
    !status?.running &&
    !startMutation.isPending &&
    activeSelectedRoots.length > 0 &&
    (includePhotos || includeVideos) &&
    (enableExact || enableVisual)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 space-y-3 border-b px-3 py-3 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CopyCheck
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="text-sm font-medium">
              跨目录查重（精确文件 + 压缩视觉相似）
            </span>
            {missingCapabilities.length > 0 ? (
              <Badge variant="outline" className="gap-1 text-amber-600">
                <AlertTriangle className="size-3" aria-hidden="true" />
                缺少 {missingCapabilities.join("/")}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RefreshButton
              onRefresh={() => {
                void rootsQuery.refetch()
                void statusQuery.refetch()
              }}
              loading={rootsQuery.isFetching || statusQuery.isFetching}
              aria-label="刷新查重状态"
            />
            {status?.running ? (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => stopMutation.mutate()}
                disabled={stopMutation.isPending}
              >
                <Square className="size-3.5" aria-hidden="true" />
                停止查重
              </Button>
            ) : (
              <Button size="sm" onClick={handleStart} disabled={!canStart}>
                <CopyCheck className="size-3.5" aria-hidden="true" />
                开始查重
              </Button>
            )}
          </div>
        </div>

        {/* 目录范围与主目录优先级 */}
        <div className="space-y-1.5">
          <div className="text-xs text-muted-foreground">
            勾选要扫描的目录（点击星标设为“主目录”，重复时优先保留）：
          </div>
          {rootsQuery.isLoading ? (
            <div className="text-xs text-muted-foreground">
              正在加载目录列表…
            </div>
          ) : roots.length === 0 ? (
            <div className="text-xs text-muted-foreground">
              暂无可扫描目录，请先在「媒体库」或「重要资料」中添加本机目录。
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {roots.map((root) => {
                const checked = activeSelectedRoots.includes(root.path)
                const isPrimary = activePrimaryRoots.includes(root.path)
                const checkboxId = `dedup-root-${root.id}`
                return (
                  <div
                    key={root.id}
                    className={`flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
                      root.exists
                        ? checked
                          ? "border-primary/40 bg-primary/5"
                          : "bg-background"
                        : "opacity-50"
                    }`}
                  >
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      disabled={!root.exists || status?.running}
                      onCheckedChange={() => toggleRoot(root.path)}
                    />
                    <label
                      htmlFor={checkboxId}
                      className="flex min-w-0 cursor-pointer items-center gap-1.5 select-none"
                      title={root.path}
                    >
                      <Badge
                        variant="secondary"
                        className="shrink-0 text-[10px]"
                      >
                        {SOURCE_LABELS[root.source]}
                      </Badge>
                      <span className="truncate font-medium">
                        {root.spaceName
                          ? `${root.spaceName} / ${root.label}`
                          : root.label}
                      </span>
                      {!root.exists ? (
                        <span className="shrink-0 text-destructive">
                          不存在
                        </span>
                      ) : null}
                    </label>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={
                        isPrimary ? "取消主目录优先级" : "设为优先保留的主目录"
                      }
                      title={
                        isPrimary
                          ? "主目录（重复时优先保留）"
                          : "点击设为主目录"
                      }
                      disabled={!root.exists || status?.running}
                      onClick={() => togglePrimary(root.path)}
                    >
                      <Star
                        className={`size-3.5 ${
                          isPrimary
                            ? "fill-amber-400 text-amber-500"
                            : "text-muted-foreground"
                        }`}
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* 扫描开关与视觉阈值 */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <label
            htmlFor="dedup-opt-photos"
            className="flex cursor-pointer items-center gap-1.5 select-none"
          >
            <Switch
              id="dedup-opt-photos"
              checked={includePhotos}
              disabled={status?.running}
              onCheckedChange={setIncludePhotos}
              aria-label="扫描图片"
            />
            <Images
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>图片</span>
          </label>
          <label
            htmlFor="dedup-opt-videos"
            className="flex cursor-pointer items-center gap-1.5 select-none"
          >
            <Switch
              id="dedup-opt-videos"
              checked={includeVideos}
              disabled={status?.running}
              onCheckedChange={setIncludeVideos}
              aria-label="扫描视频"
            />
            <Film
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>视频</span>
          </label>
          <span className="h-3.5 w-px bg-border" aria-hidden="true" />
          <label
            htmlFor="dedup-opt-exact"
            className="flex cursor-pointer items-center gap-1.5 select-none"
          >
            <Switch
              id="dedup-opt-exact"
              checked={enableExact}
              disabled={status?.running}
              onCheckedChange={setEnableExact}
              aria-label="精确查重"
            />
            <ShieldCheck
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>精确查重</span>
          </label>
          <label
            htmlFor="dedup-opt-visual"
            className="flex cursor-pointer items-center gap-1.5 select-none"
          >
            <Switch
              id="dedup-opt-visual"
              checked={enableVisual}
              disabled={status?.running}
              onCheckedChange={setEnableVisual}
              aria-label="视觉查重"
            />
            <Eye
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>视觉查重（防压缩）</span>
          </label>
          <label
            htmlFor="dedup-opt-rehash"
            className="flex cursor-pointer items-center gap-1.5 select-none"
          >
            <Switch
              id="dedup-opt-rehash"
              checked={forceRehash}
              disabled={status?.running}
              onCheckedChange={setForceRehash}
              aria-label="忽略指纹缓存重新计算"
            />
            <span>忽略缓存重算</span>
          </label>

          {enableVisual ? (
            <div className="flex flex-wrap items-center gap-3">
              {includePhotos ? (
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground">照片距离≤</span>
                  {PHOTO_THRESHOLD_PRESETS.map((preset) => (
                    <Button
                      key={preset.value}
                      size="sm"
                      variant={
                        photoMaxDistance === preset.value
                          ? "default"
                          : "outline"
                      }
                      disabled={status?.running}
                      onClick={() => setPhotoMaxDistance(preset.value)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              ) : null}
              {includeVideos ? (
                <div className="flex items-center gap-1">
                  <span className="text-muted-foreground">视频距离≤</span>
                  {VIDEO_THRESHOLD_PRESETS.map((preset) => (
                    <Button
                      key={preset.value}
                      size="sm"
                      variant={
                        videoMaxDistance === preset.value
                          ? "default"
                          : "outline"
                      }
                      disabled={status?.running}
                      onClick={() => setVideoMaxDistance(preset.value)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 进度条 */}
        {status?.running ? (
          <div className="space-y-1.5 rounded-md border bg-subtle/30 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium">{status.stageLabel}</span>
              <span className="tabular-nums text-muted-foreground">
                {status.progressTotal > 0
                  ? `${status.progressDone} / ${status.progressTotal} (${progressPct}%)`
                  : `${status.progressDone}`}
              </span>
            </div>
            <Progress value={progressPct} />
            {status.currentFile ? (
              <div className="truncate text-[11px] text-muted-foreground">
                当前：{status.currentFile}
              </div>
            ) : null}
          </div>
        ) : null}

        {status?.stage === "failed" && status.error ? (
          <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>查重失败：{status.error}</span>
          </div>
        ) : null}

        {/* 汇总与筛选 */}
        {status && status.stage !== "idle" ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="outline">
                扫描 {status.summary.scannedFiles} 个
              </Badge>
              <Badge variant="default">
                精确 {status.summary.exactGroupCount} 组
              </Badge>
              <Badge variant="secondary">
                视觉 {status.summary.visualGroupCount} 组
              </Badge>
              <Badge variant="outline">
                预计可释放 {formatBytes(status.summary.reclaimableBytes)}
              </Badge>
              {status.summary.cacheHits > 0 ? (
                <Badge variant="outline" className="text-muted-foreground">
                  缓存命中 {status.summary.cacheHits}
                </Badge>
              ) : null}
              {status.summary.failedFiles > 0 ? (
                <Badge variant="outline" className="text-amber-600">
                  跳过/失败 {status.summary.failedFiles}
                </Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                value={[matchFilter]}
                onValueChange={(next) => {
                  const picked = next[0]
                  if (picked) setMatchFilter(picked as MatchFilter)
                }}
              >
                <ToggleGroupItem value="all" size="sm">
                  全部
                </ToggleGroupItem>
                <ToggleGroupItem value="exact" size="sm">
                  精确
                </ToggleGroupItem>
                <ToggleGroupItem value="visual_high" size="sm">
                  高置信
                </ToggleGroupItem>
                <ToggleGroupItem value="visual_medium" size="sm">
                  中置信
                </ToggleGroupItem>
              </ToggleGroup>
              <ToggleGroup
                value={[kindFilter]}
                onValueChange={(next) => {
                  const picked = next[0]
                  if (picked) setKindFilter(picked as KindFilter)
                }}
              >
                <ToggleGroupItem value="all" size="sm">
                  全部类型
                </ToggleGroupItem>
                <ToggleGroupItem value="photos" size="sm">
                  图片
                </ToggleGroupItem>
                <ToggleGroupItem value="videos" size="sm">
                  视频
                </ToggleGroupItem>
              </ToggleGroup>
              {!status.running && nonKeepCandidates.items.length > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={trashMutation.isPending}
                  onClick={() =>
                    setPendingBatchTrash({
                      ids: nonKeepCandidates.items.map((i) => i.id),
                      bytes: nonKeepCandidates.bytes,
                      label: `当前筛选出的 ${nonKeepCandidates.items.length} 个非保留重复文件`,
                    })
                  }
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  一键回收多余项（{nonKeepCandidates.items.length}）
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* 结果列表 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
        {!status || status.stage === "idle" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <CopyCheck className="size-8 opacity-40" aria-hidden="true" />
            <p>选择上方目录后点击「开始查重」</p>
            <p className="max-w-md text-xs">
              精确查重通过「大小 → 抽样哈希 → 全量 SHA-256」找出 100%
              一致的文件； 视觉查重通过照片 dHash 和视频多帧 dHash 找出经 Google
              Photos 等压缩/转码后的相似文件。
            </p>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="size-8 opacity-40" aria-hidden="true" />
            <p>
              {status.running
                ? "正在扫描计算指纹，请稍候…"
                : "当前筛选条件下没有发现重复组"}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredGroups.map((group) => {
              const extraCount = group.items.filter(
                (i) => !i.recommendedKeep && !i.trashed
              ).length
              return (
                <section
                  key={group.id}
                  className="rounded-lg border bg-surface p-3 shadow-sm"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {group.kind === "photos" ? (
                        <Images
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      ) : (
                        <Film
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <Badge variant={MATCH_BADGE_VARIANTS[group.matchKind]}>
                        {group.label}
                      </Badge>
                      <span className="text-xs font-medium">
                        {group.items.length} 个文件
                      </span>
                      <span className="text-xs text-muted-foreground">
                        可释放 {formatBytes(group.reclaimableBytes)}
                      </span>
                      {group.matchKind !== "exact" &&
                      group.maxDistance !== null ? (
                        <span className="text-xs text-muted-foreground">
                          最大距离 {group.maxDistance}
                        </span>
                      ) : null}
                    </div>
                    {extraCount > 0 ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={trashMutation.isPending}
                        onClick={() => handleGroupTrashExtras(group)}
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                        回收其余 {extraCount} 个
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {group.items.map((item) => {
                      const bitrateText = formatBitrate(item.bitrate)
                      return (
                        <article
                          key={item.id}
                          className={`flex flex-col overflow-hidden rounded-md border ${
                            item.recommendedKeep
                              ? "border-emerald-500/50 bg-emerald-500/5"
                              : item.trashed
                                ? "opacity-60"
                                : "bg-background"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="relative aspect-video w-full overflow-hidden bg-subtle text-left"
                            aria-label={`预览 ${item.name}`}
                          >
                            <MediaThumbImage
                              url={mediaThumbUrl(item.id, item.mtimeMs)}
                              alt={item.name}
                              ignoreScrollPause
                              className="h-full w-full object-contain"
                            />
                            <div className="absolute top-1.5 left-1.5 flex flex-wrap gap-1">
                              {item.recommendedKeep ? (
                                <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                                  推荐保留
                                </Badge>
                              ) : null}
                              {item.trashed ? (
                                <Badge variant="destructive">已回收</Badge>
                              ) : null}
                              {item.inPrimaryRoot ? (
                                <Badge variant="secondary" className="gap-1">
                                  <FolderCheck
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  主目录
                                </Badge>
                              ) : null}
                            </div>
                          </button>

                          <div className="flex flex-1 flex-col gap-1.5 p-2.5 text-xs">
                            <div
                              className="truncate font-medium"
                              title={item.name}
                            >
                              {item.name}
                            </div>
                            <div
                              className="truncate text-[11px] text-muted-foreground"
                              title={item.path}
                            >
                              {item.dirPath}
                            </div>

                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                              <span>大小：{formatBytes(item.size)}</span>
                              <span>分辨率：{formatResolution(item)}</span>
                              {item.kind === "videos" ? (
                                <>
                                  <span>
                                    时长：
                                    {item.durationSec !== null
                                      ? formatDurationSec(item.durationSec)
                                      : "未知"}
                                  </span>
                                  <span>
                                    编码：{item.videoCodec ?? "未知"}
                                    {item.fps ? ` · ${item.fps}fps` : ""}
                                  </span>
                                  {bitrateText ? (
                                    <span>码率：{bitrateText}</span>
                                  ) : null}
                                </>
                              ) : (
                                <>
                                  <span>
                                    EXIF：
                                    {item.hasExif === true
                                      ? "有"
                                      : item.hasExif === false
                                        ? "无"
                                        : "未知"}
                                  </span>
                                  <span>格式：{item.ext.toUpperCase()}</span>
                                </>
                              )}
                              {item.takenAtMs ? (
                                <span className="col-span-2">
                                  拍摄：{formatTimestamp(item.takenAtMs)}
                                </span>
                              ) : (
                                <span className="col-span-2">
                                  修改：{formatTimestamp(item.mtimeMs)}
                                </span>
                              )}
                              {item.hammingDistance !== null &&
                              group.matchKind !== "exact" ? (
                                <span className="col-span-2">
                                  指纹距离：{item.hammingDistance}
                                </span>
                              ) : null}
                            </div>

                            {item.recommendedKeep &&
                            item.keepReasons.length > 0 ? (
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                保留建议：{item.keepReasons.join(" · ")}
                              </div>
                            ) : null}

                            <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPreviewItem(item)}
                              >
                                <Eye className="size-3" aria-hidden="true" />
                                预览
                              </Button>
                              {item.trashed ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={trashMutation.isPending}
                                  onClick={() =>
                                    handleTrashItems([item.id], false)
                                  }
                                >
                                  <RotateCcw
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  恢复
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={trashMutation.isPending}
                                  onClick={() =>
                                    handleTrashItems([item.id], true)
                                  }
                                >
                                  <Trash2
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  移入回收站
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                disabled={deleteMutation.isPending}
                                onClick={() => setPendingDeleteItem(item)}
                              >
                                永久删除
                              </Button>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>

      {/* 预览弹窗 */}
      <Dialog
        open={previewItem !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null)
        }}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate">{previewItem?.name}</DialogTitle>
          </DialogHeader>
          {previewItem ? (
            <div className="space-y-2">
              {previewItem.kind === "videos" ? (
                <video
                  src={mediaStreamUrl(previewItem.id)}
                  controls
                  autoPlay
                  className="max-h-[70vh] w-full rounded-md bg-black"
                >
                  <track kind="captions" />
                </video>
              ) : (
                <img
                  src={mediaStreamUrl(previewItem.id)}
                  alt={previewItem.name}
                  className="max-h-[70vh] w-full rounded-md object-contain"
                />
              )}
              <div className="break-all text-xs text-muted-foreground">
                {previewItem.path}（{formatBytes(previewItem.size)} ·{" "}
                {formatResolution(previewItem)}）
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 永久删除确认 */}
      <AlertDialog
        open={pendingDeleteItem !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteItem(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>永久删除文件</AlertDialogTitle>
            <AlertDialogDescription>
              即将从磁盘永久删除{" "}
              <strong className="font-medium text-foreground">
                {pendingDeleteItem?.name}
              </strong>
              （{pendingDeleteItem ? formatBytes(pendingDeleteItem.size) : ""}
              ），路径：{pendingDeleteItem?.path}。此操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmPermanentDelete}>
              永久删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 批量回收确认 */}
      <AlertDialog
        open={pendingBatchTrash !== null}
        onOpenChange={(open) => {
          if (!open) setPendingBatchTrash(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>批量移入回收站</AlertDialogTitle>
            <AlertDialogDescription>
              即将把 {pendingBatchTrash?.label}（共{" "}
              {pendingBatchTrash ? formatBytes(pendingBatchTrash.bytes) : ""}）
              标记移入回收站。此操作不会立即删除原文件，可随时在回收站恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmBatchTrash}>
              确认回收
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
