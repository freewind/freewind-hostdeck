import {
  DEFAULT_MEDIA_THUMB_SIZE,
  MAX_MEDIA_THUMB_SIZE,
  type MediaThumbCacheItem,
  MIN_MEDIA_THUMB_SIZE,
} from "@shared/api-contract"
import { mediaThumbCacheFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Input } from "@web/components/ui/input"
import { Switch } from "@web/components/ui/switch"
import {
  useClearMediaThumbs,
  useDeleteMediaThumbFile,
  useMediaSettingsQuery,
  useMediaThumbsQuery,
  useStartMediaThumbsPrewarm,
  useStopMediaThumbsPrewarm,
  useUpdateMediaSettings,
} from "@web/features/media/queries"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { Play, Save, Square, Trash2 } from "lucide-react"
import { type FormEvent, useMemo, useState } from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { MediaThumbImage } from "./MediaThumbImage"
import { VirtualMediaGrid } from "./VirtualMediaView"

const EDGE_FILTER_ALL = "all"

export const MediaThumbsPanel = () => {
  const isDesktop = useIsDesktop()
  const [draftThumbSize, setDraftThumbSize] = useState<string | null>(null)
  const [edgeFilter, setEdgeFilter] = useState<string>(EDGE_FILTER_ALL)
  const [previewItem, setPreviewItem] = useState<MediaThumbCacheItem | null>(
    null
  )
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)

  const settingsQuery = useMediaSettingsQuery()
  const thumbsQuery = useMediaThumbsQuery()
  const updateSettingsMutation = useUpdateMediaSettings()
  const clearThumbsMutation = useClearMediaThumbs()
  const deleteThumbMutation = useDeleteMediaThumbFile()
  const startPrewarmMutation = useStartMediaThumbsPrewarm()
  const stopPrewarmMutation = useStopMediaThumbsPrewarm()
  const prewarm = thumbsQuery.data?.prewarm
  const thumbCacheEnabled = settingsQuery.data?.thumbCacheEnabled ?? false

  const currentThumbSize =
    settingsQuery.data?.thumbSize ?? DEFAULT_MEDIA_THUMB_SIZE
  const thumbSizeInput = draftThumbSize ?? String(currentThumbSize)
  const parsedThumbSize = Number(thumbSizeInput.trim())
  const isThumbSizeValid =
    Number.isInteger(parsedThumbSize) &&
    parsedThumbSize >= MIN_MEDIA_THUMB_SIZE &&
    parsedThumbSize <= MAX_MEDIA_THUMB_SIZE

  const allItems = thumbsQuery.data?.items ?? []

  const availableEdges = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of allItems) {
      const key = item.edge !== null ? String(item.edge) : "unknown"
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => Number(b[0]) - Number(a[0]))
  }, [allItems])

  const filteredItems = useMemo(() => {
    if (edgeFilter === EDGE_FILTER_ALL) return allItems
    if (edgeFilter === "unknown") {
      return allItems.filter((item) => item.edge === null)
    }
    const targetEdge = Number(edgeFilter)
    return allItems.filter((item) => item.edge === targetEdge)
  }, [allItems, edgeFilter])

  const handleSaveThumbSize = (event: FormEvent) => {
    event.preventDefault()
    if (!isThumbSizeValid) return
    updateSettingsMutation.mutate(
      { thumbSize: parsedThumbSize },
      {
        onSuccess: () => {
          setDraftThumbSize(null)
        },
      }
    )
  }

  const columns = isDesktop ? 6 : 3

  return (
    <div className="flex h-full flex-col overflow-hidden p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-3 rounded-md border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-medium">
              {thumbsQuery.data
                ? `已缓存 ${thumbsQuery.data.fileCount.toLocaleString()} 张缩略图 · ${formatBytes(thumbsQuery.data.totalBytes)}`
                : "正在读取缩略图缓存…"}
            </div>
            {thumbsQuery.data ? (
              <div className="break-all text-xs text-muted-foreground">
                缓存目录：{thumbsQuery.data.dir}
              </div>
            ) : null}
            {prewarm ? (
              <div className="text-xs text-muted-foreground">
                {prewarm.running
                  ? `后台自动预热中（${prewarm.thumbSize}px）：${prewarm.done.toLocaleString()} / ${prewarm.total.toLocaleString()}（新生成 ${prewarm.generated.toLocaleString()}，已跳过 ${prewarm.skipped.toLocaleString()}）`
                  : prewarm.total > 0
                    ? `上次预热完成（${prewarm.thumbSize}px）：共 ${prewarm.total.toLocaleString()} 项（新生成 ${prewarm.generated.toLocaleString()}，跳过 ${prewarm.skipped.toLocaleString()}）`
                    : "后台自动预热空闲中（扫描或修改边长后会自动补齐缺失缩略图）"}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="media-thumb-cache-enabled-switch"
              className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium select-none"
            >
              <Switch
                id="media-thumb-cache-enabled-switch"
                size="sm"
                aria-label="开启缩略图预生成"
                checked={thumbCacheEnabled}
                disabled={updateSettingsMutation.isPending}
                onCheckedChange={(checked) =>
                  updateSettingsMutation.mutate({ thumbCacheEnabled: checked })
                }
              />
              <span>{thumbCacheEnabled ? "预生成缓存" : "实时内存生成"}</span>
            </label>
            {prewarm?.running ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={stopPrewarmMutation.isPending}
                onClick={() => stopPrewarmMutation.mutate()}
              >
                <Square className="size-3.5" />
                停止预热
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!thumbCacheEnabled || startPrewarmMutation.isPending}
                onClick={() => startPrewarmMutation.mutate()}
              >
                <Play className="size-3.5" />
                预热全部
              </Button>
            )}
            <form
              onSubmit={handleSaveThumbSize}
              className="flex flex-wrap items-center gap-1.5"
            >
              <label
                htmlFor="media-thumbs-tab-size"
                className="text-xs text-muted-foreground"
              >
                最大边长(px)
              </label>
              <Input
                id="media-thumbs-tab-size"
                type="number"
                min={MIN_MEDIA_THUMB_SIZE}
                max={MAX_MEDIA_THUMB_SIZE}
                step={1}
                value={thumbSizeInput}
                onChange={(e) => setDraftThumbSize(e.target.value)}
                className="w-24"
              />
              <ActionButton
                type="submit"
                size="sm"
                variant="outline"
                disabled={
                  !isThumbSizeValid || parsedThumbSize === currentThumbSize
                }
                busy={updateSettingsMutation.isPending}
                busyLabel="保存中…"
              >
                <Save className="size-3.5" />
                保存
              </ActionButton>
            </form>

            <RefreshButton
              onRefresh={() => {
                void thumbsQuery.refetch()
                void settingsQuery.refetch()
              }}
              refreshing={thumbsQuery.isFetching || settingsQuery.isFetching}
              disabled={thumbsQuery.isFetching}
            />

            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={clearThumbsMutation.isPending || allItems.length === 0}
              onClick={() => setConfirmClearOpen(true)}
            >
              <Trash2 className="size-3.5" />
              清空全部
            </Button>
          </div>
        </div>

        {!isThumbSizeValid ? (
          <p className="text-xs text-destructive">
            请输入 {MIN_MEDIA_THUMB_SIZE} 到 {MAX_MEDIA_THUMB_SIZE}{" "}
            之间的整数像素值
          </p>
        ) : null}

        {availableEdges.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5 text-xs">
            <span className="text-muted-foreground">按边长筛选：</span>
            <Button
              type="button"
              size="xs"
              variant={edgeFilter === EDGE_FILTER_ALL ? "secondary" : "ghost"}
              onClick={() => setEdgeFilter(EDGE_FILTER_ALL)}
            >
              全部（{allItems.length}）
            </Button>
            {availableEdges.map(([key, count]) => (
              <Button
                key={key}
                type="button"
                size="xs"
                variant={edgeFilter === key ? "secondary" : "ghost"}
                onClick={() => setEdgeFilter(key)}
              >
                {key === "unknown" ? "其他" : `${key}px`}（{count}）
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {thumbsQuery.isPending ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          正在加载缩略图缓存…
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>当前没有已生成的缩略图缓存</p>
          <p className="text-xs">
            浏览媒体库时会自动按 {currentThumbSize}px 最大边长生成并缓存到这里
          </p>
        </div>
      ) : (
        <VirtualMediaGrid
          items={filteredItems}
          columns={columns}
          gap={10}
          estimateRowHeight={(colWidth) => colWidth + 46}
          getItemKey={(item) => item.name}
          scrollKey={edgeFilter}
          renderItem={(item) => (
            <div className="group flex flex-col overflow-hidden rounded-md border bg-card">
              <div className="relative aspect-square overflow-hidden bg-muted/30">
                <button
                  type="button"
                  aria-label={`查看缩略图 ${item.name}`}
                  onClick={() => setPreviewItem(item)}
                  className="block size-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MediaThumbImage
                    url={mediaThumbCacheFileUrl(item.name)}
                    alt={item.name}
                    className="size-full object-contain bg-black/5"
                  />
                </button>
                {item.edge !== null ? (
                  <Badge
                    variant="secondary"
                    className="pointer-events-none absolute top-1.5 left-1.5 bg-black/65 text-[10px] text-white"
                  >
                    {item.edge}px
                  </Badge>
                ) : null}
                <Button
                  type="button"
                  variant="destructive"
                  size="icon-xs"
                  aria-label={`删除缩略图 ${item.name}`}
                  disabled={deleteThumbMutation.isPending}
                  onClick={() => deleteThumbMutation.mutate(item.name)}
                  className="absolute top-1.5 right-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
              <div className="flex items-center justify-between gap-1 border-t px-2 py-1.5 text-[11px] text-muted-foreground">
                <span className="truncate font-mono" title={item.name}>
                  {item.kind === "videos" ? "视频" : "图片"} ·{" "}
                  {formatBytes(item.size)}
                </span>
              </div>
            </div>
          )}
        />
      )}

      <Dialog
        open={previewItem !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null)
        }}
      >
        <DialogContent className="max-w-xl">
          {previewItem ? (
            <>
              <DialogHeader>
                <DialogTitle className="break-all text-sm">
                  {previewItem.name}
                </DialogTitle>
                <DialogDescription>
                  {previewItem.edge !== null
                    ? `最大边长 ${previewItem.edge}px`
                    : "缩略图"}{" "}
                  · {formatBytes(previewItem.size)} · 生成于{" "}
                  {formatTimestamp(Math.floor(previewItem.mtimeMs / 1000))}
                </DialogDescription>
              </DialogHeader>
              <div className="flex max-h-[65vh] items-center justify-center overflow-auto rounded-md bg-black/90 p-4">
                <img
                  src={mediaThumbCacheFileUrl(previewItem.name)}
                  alt={previewItem.name}
                  className="max-h-[60vh] max-w-full object-contain"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleteThumbMutation.isPending}
                  onClick={() => {
                    const target = previewItem.name
                    deleteThumbMutation.mutate(target, {
                      onSuccess: () => {
                        setPreviewItem(null)
                      },
                    })
                  }}
                >
                  <Trash2 className="size-3.5" />
                  删除此缩略图
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空全部缩略图缓存？</AlertDialogTitle>
            <AlertDialogDescription>
              将删除磁盘上已生成的{" "}
              {thumbsQuery.data?.fileCount.toLocaleString() ?? 0} 个缩略图文件
              （约 {formatBytes(thumbsQuery.data?.totalBytes ?? 0)}
              ），不会影响任何原始媒体文件；下次浏览时会按当前边长（
              {currentThumbSize}px）自动重新生成。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={clearThumbsMutation.isPending}
              onClick={() => {
                clearThumbsMutation.mutate(undefined, {
                  onSuccess: () => {
                    setConfirmClearOpen(false)
                  },
                })
              }}
            >
              清空全部缩略图
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
