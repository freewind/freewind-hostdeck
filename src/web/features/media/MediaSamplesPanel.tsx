import {
  type MediaSampleGroup,
  type MediaVideoSamplesBody,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  generateMediaVideoSamples,
  mediaSampleThumbUrl,
} from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { mediaVideoSamplesTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ActionButton } from "@web/components/custom/ActionButton"
import { RefreshButton } from "@web/components/custom/RefreshButton"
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
import { Input } from "@web/components/ui/input"
import { Switch } from "@web/components/ui/switch"
import {
  mediaKeys,
  useCleanupOrphanMediaSamples,
  useClearMediaSamples,
  useDeleteMediaSampleGroup,
  useMediaSamplesQuery,
  useMediaSettingsQuery,
  useRelinkMediaSamples,
  useUpdateMediaSettings,
} from "@web/features/media/queries"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { Clapperboard, Link2, Search, Sparkles, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  MediaSamplePreviewDialog,
  type MediaSamplePreviewState,
} from "./MediaSamplePreviewDialog"
import { MediaThumbImage } from "./MediaThumbImage"
import { MediaVideoSamplesDialog } from "./MediaVideoSamplesDialog"

type FilterMode = "all" | "orphan"

export const MediaSamplesPanel = () => {
  const [keyword, setKeyword] = useState("")
  const [filterMode, setFilterMode] = useState<FilterMode>("all")
  const [previewState, setPreviewState] =
    useState<MediaSamplePreviewState | null>(null)
  const [pendingDeleteGroup, setPendingDeleteGroup] =
    useState<MediaSampleGroup | null>(null)
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const queryClient = useQueryClient()

  const samplesQuery = useMediaSamplesQuery()
  const settingsQuery = useMediaSettingsQuery()
  const updateSettingsMutation = useUpdateMediaSettings()
  const relinkMutation = useRelinkMediaSamples()
  const cleanupMutation = useCleanupOrphanMediaSamples()
  const clearMutation = useClearMediaSamples()
  const deleteGroupMutation = useDeleteMediaSampleGroup()
  const sampleCacheEnabled = settingsQuery.data?.sampleCacheEnabled ?? false

  useEffect(
    () =>
      registerTaskCompletion(TASK_KINDS.mediaVideoSamples, () => {
        void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      }),
    [queryClient]
  )

  const videoSamplesAction = useTaskAction<
    Awaited<ReturnType<typeof generateMediaVideoSamples>> extends infer E
      ? E extends { kind: "completed"; body: infer B }
        ? B
        : never
      : never,
    MediaVideoSamplesBody
  >({
    kind: TASK_KINDS.mediaVideoSamples,
    target: (payload) =>
      mediaVideoSamplesTaskTarget(payload.dirPath ?? "__all__"),
    run: (requestId, payload) => generateMediaVideoSamples(requestId, payload),
    onCompleted: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      if (result.failVideos > 0) {
        toast.warning(result.message)
      } else {
        toast.success(result.message)
      }
    },
    onAccepted: () => {
      toast("已交给后台生成视频样图，可在任务中心查看进度")
    },
  })

  const data = samplesQuery.data
  const allItems = data?.items ?? []

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return allItems.filter((item) => {
      if (filterMode === "orphan" && !item.orphan) return false
      if (!q) return true
      return (
        item.videoName.toLowerCase().includes(q) ||
        item.videoPath.toLowerCase().includes(q) ||
        item.fingerprint.toLowerCase().includes(q)
      )
    })
  }, [allItems, filterMode, keyword])

  const virtualizer = useVirtualizer({
    count: filteredItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 168,
    overscan: 6,
  })

  return (
    <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-3 rounded-md border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-medium">
              {data
                ? `已托管 ${data.groupCount.toLocaleString()} 个视频 · ${data.fileCount.toLocaleString()} 张样图 · ${formatBytes(data.totalBytes)}`
                : "正在读取视频样图…"}
            </div>
            {data ? (
              <div className="break-all font-mono text-[11px] text-muted-foreground">
                {data.dir}
                {data.orphanCount > 0 ? (
                  <span className="ml-2 font-sans text-amber-600 dark:text-amber-400">
                    （含 {data.orphanCount} 个未找到原视频的孤儿样图组）
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="media-sample-cache-enabled-switch"
              className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium select-none"
            >
              <Switch
                id="media-sample-cache-enabled-switch"
                size="sm"
                aria-label="开启视频样图预生成"
                checked={sampleCacheEnabled}
                disabled={updateSettingsMutation.isPending}
                onCheckedChange={(checked) =>
                  updateSettingsMutation.mutate({ sampleCacheEnabled: checked })
                }
              />
              <span>{sampleCacheEnabled ? "预生成缓存" : "实时内存截帧"}</span>
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!sampleCacheEnabled || videoSamplesAction.busy}
              onClick={() => setGenerateDialogOpen(true)}
            >
              <Clapperboard className="size-3.5" aria-hidden="true" />
              {videoSamplesAction.busy ? "生成中…" : "生成全部样图"}
            </Button>
            <RefreshButton
              refreshing={samplesQuery.isFetching}
              onRefresh={() => void samplesQuery.refetch()}
            />
            <ActionButton
              type="button"
              variant="outline"
              size="sm"
              busy={relinkMutation.isPending}
              busyLabel="关联中…"
              disabled={!data || data.orphanCount === 0}
              onClick={() => relinkMutation.mutate()}
            >
              <Link2 className="size-3.5" aria-hidden="true" />
              重新关联
            </ActionButton>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                !data || data.orphanCount === 0 || cleanupMutation.isPending
              }
              onClick={() => setConfirmCleanupOpen(true)}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              清理孤儿
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={
                !data || data.fileCount === 0 || clearMutation.isPending
              }
              onClick={() => setConfirmClearOpen(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              清空全部
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="按文件名、路径或指纹筛选…"
              aria-label="筛选视频样图"
              className="pl-8"
            />
          </div>
          <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5">
            <Button
              type="button"
              size="xs"
              variant={filterMode === "all" ? "secondary" : "ghost"}
              aria-pressed={filterMode === "all"}
              onClick={() => setFilterMode("all")}
            >
              全部 ({allItems.length})
            </Button>
            <Button
              type="button"
              size="xs"
              variant={filterMode === "orphan" ? "secondary" : "ghost"}
              aria-pressed={filterMode === "orphan"}
              onClick={() => setFilterMode("orphan")}
            >
              仅失联 ({data?.orphanCount ?? 0})
            </Button>
          </div>
        </div>
      </div>

      {samplesQuery.isError ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          读取视频样图失败：
          {samplesQuery.error instanceof Error
            ? samplesQuery.error.message
            : "未知错误"}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          {samplesQuery.isLoading
            ? "正在加载托管样图…"
            : allItems.length === 0
              ? "还没有托管的视频样图。可在媒体库目录菜单中点击「生成视频样图」。"
              : "当前筛选条件下没有匹配的样图组。"}
        </div>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pr-1">
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              position: "relative",
              width: "100%",
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const group = filteredItems[virtualRow.index]
              if (!group) return null
              return (
                <div
                  key={group.fingerprint}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="pb-2.5"
                >
                  <div className="rounded-md border bg-card p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">
                            {group.videoName}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {group.count} 张
                          </Badge>
                          <Badge variant="outline" className="text-[10px]">
                            {formatBytes(group.totalBytes)}
                          </Badge>
                          {group.orphan ? (
                            <Badge
                              variant="destructive"
                              className="text-[10px]"
                            >
                              原视频未找到
                            </Badge>
                          ) : null}
                        </div>
                        <div className="break-all font-mono text-[11px] text-muted-foreground">
                          {group.videoPath}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          指纹{" "}
                          <span className="font-mono">{group.fingerprint}</span>
                          {" · "}视频大小 {formatBytes(group.size)}
                          {" · "}更新于 {formatTimestamp(group.updatedAt)}
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`删除 ${group.videoName} 的样图`}
                        onClick={() => setPendingDeleteGroup(group)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>

                    <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
                      {group.files.map((fileName, idx) => (
                        <button
                          key={fileName}
                          type="button"
                          aria-label={`预览 ${group.videoName} 样图 ${idx + 1}`}
                          onClick={() =>
                            setPreviewState({
                              title: group.videoName,
                              subtitle: group.videoPath,
                              source: {
                                kind: "stored",
                                fingerprint: group.fingerprint,
                                files: group.files,
                              },
                              index: idx,
                            })
                          }
                          className="h-16 w-24 shrink-0 cursor-pointer overflow-hidden rounded border bg-muted/30 transition hover:ring-2 hover:ring-primary"
                        >
                          <MediaThumbImage
                            url={mediaSampleThumbUrl(
                              group.fingerprint,
                              fileName
                            )}
                            alt={`${group.videoName} 样图 ${idx + 1}`}
                            className="size-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <MediaSamplePreviewDialog
        state={previewState}
        onChange={setPreviewState}
      />

      <MediaVideoSamplesDialog
        open={generateDialogOpen}
        title="全部目录"
        dirPath=""
        busy={videoSamplesAction.busy}
        onOpenChange={setGenerateDialogOpen}
        onConfirm={async (values) => {
          const ok = await videoSamplesAction.run({
            count: values.count,
            maxWidth: values.maxWidth,
            overwrite: values.overwrite,
          })
          if (ok) {
            setGenerateDialogOpen(false)
          }
        }}
      />

      <AlertDialog
        open={pendingDeleteGroup !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteGroup(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该视频的全部样图？</AlertDialogTitle>
            <AlertDialogDescription>
              将从媒体库托管目录中永久删除{" "}
              <span className="font-medium text-foreground">
                {pendingDeleteGroup?.videoName}
              </span>{" "}
              的 {pendingDeleteGroup?.count ?? 0} 张样图（释放{" "}
              {formatBytes(pendingDeleteGroup?.totalBytes ?? 0)}
              ），原视频文件不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!pendingDeleteGroup) return
                const fp = pendingDeleteGroup.fingerprint
                setPendingDeleteGroup(null)
                deleteGroupMutation.mutate(fp)
              }}
            >
              删除样图
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmCleanupOpen}
        onOpenChange={setConfirmCleanupOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清理未找到原视频的孤儿样图？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除 {data?.orphanCount ?? 0}{" "}
              个原视频路径不存在的样图组。如果你只是移动或重命名了视频目录，建议先点击「重新关联」。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmCleanupOpen(false)
                cleanupMutation.mutate()
              }}
            >
              确认清理
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空全部托管视频样图？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除全部 {data?.groupCount ?? 0} 个视频组的{" "}
              {data?.fileCount ?? 0} 张样图（释放{" "}
              {formatBytes(data?.totalBytes ?? 0)}），原视频文件不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmClearOpen(false)
                clearMutation.mutate()
              }}
            >
              清空全部样图
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
