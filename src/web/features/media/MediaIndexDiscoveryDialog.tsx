import {
  type DirectoryEntry,
  FileBrowser,
} from "@freewind-ui/components/file-browser"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Progress } from "@freewind-ui/primitives/progress"
import type { MediaDiscoverDir } from "@shared/api-contract"
import { addMediaFolder, scanMediaLibrary } from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import { ActionButton } from "@web/components/custom/ActionButton"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { AlertTriangle, FolderSearch } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { toast } from "sonner"
import { mediaKeys, useDiscoverMediaFoldersQuery } from "./queries"

type MediaIndexDiscoveryDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const MediaIndexDiscoveryDialog = ({
  open,
  onOpenChange,
}: MediaIndexDiscoveryDialogProps) => {
  const queryClient = useQueryClient()
  const query = useDiscoverMediaFoldersQuery(open)
  const [filterText, setFilterText] = useState("")
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)

  const dirs = query.data?.dirs ?? []
  const filter = filterText.trim().toLowerCase()

  const {
    childrenByParent,
    visibleSet,
    dirByPath,
    topEntries,
    defaultExpandedPaths,
  } = useMemo(() => {
    const map = new Map<string, MediaDiscoverDir>()
    const children = new Map<string | null, MediaDiscoverDir[]>()
    for (const dir of dirs) {
      map.set(dir.path, dir)
      const list = children.get(dir.parentPath) ?? []
      list.push(dir)
      children.set(dir.parentPath, list)
    }

    let visible: Set<string> | null = null
    if (filter) {
      visible = new Set<string>()
      for (const dir of dirs) {
        if (dir.path.toLowerCase().includes(filter)) {
          let cursor: string | null = dir.path
          while (cursor !== null) {
            visible.add(cursor)
            cursor = map.get(cursor)?.parentPath ?? null
          }
        }
      }
    }

    const filterList = (list: MediaDiscoverDir[]) =>
      visible ? list.filter((d) => visible.has(d.path)) : list

    const rootNodes = children.get(null) ?? []
    // 跳过合成的根 "/" 节点（总数已在上方摘要行展示），直接从第一层目录开始展示。
    const top =
      rootNodes.length === 1 && rootNodes[0]?.path === "/"
        ? filterList(children.get("/") ?? [])
        : filterList(rootNodes)

    const expanded: string[] = []
    if (visible) {
      for (const path of visible) {
        if (path === "/") continue
        if (filterList(children.get(path) ?? []).length > 0) {
          expanded.push(path)
        }
      }
    } else {
      for (const node of top) {
        if ((children.get(node.path)?.length ?? 0) > 0) {
          expanded.push(node.path)
        }
      }
    }

    return {
      childrenByParent: children,
      visibleSet: visible,
      dirByPath: map,
      topEntries: top,
      defaultExpandedPaths: expanded,
    }
  }, [dirs, filter])

  const loadDiscoveryEntries = useCallback(
    (dirPath: string): DirectoryEntry[] => {
      const filterList = (list: MediaDiscoverDir[]) =>
        visibleSet ? list.filter((d) => visibleSet.has(d.path)) : list
      const raw =
        dirPath === "/"
          ? topEntries
          : filterList(childrenByParent.get(dirPath) ?? [])
      return raw.map((dir) => ({
        name: dir.name,
        path: dir.path,
        type: "directory",
        size: dir.totalSize,
        itemCount: dir.totalCount,
        meta: formatBytes(dir.totalSize),
        hasChildren:
          filterList(childrenByParent.get(dir.path) ?? []).length > 0,
        disabled: dir.alreadyAdded || dir.path === "/",
        checked: dir.alreadyAdded ? true : undefined,
      }))
    },
    [childrenByParent, topEntries, visibleSet]
  )

  const handleAddSelected = async (scanAfterAdd: boolean) => {
    const targets = selectedPaths.filter((p) => !dirByPath.get(p)?.alreadyAdded)
    if (targets.length === 0) return
    setSubmitting(true)
    let added = 0
    try {
      for (const targetPath of targets) {
        await addMediaFolder({ path: targetPath })
        added += 1
      }
      if (scanAfterAdd && added > 0) {
        const result = await scanMediaLibrary()
        toast.success(
          `已添加 ${added} 个目录并完成扫描（共 ${result.scannedCount} 项）`
        )
      } else {
        toast.success(`已添加 ${added} 个媒体目录`)
      }
      setSelectedPaths([])
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      onOpenChange(false)
    } catch (error) {
      toast.error(describeError(error))
      if (added > 0) {
        void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(nextOpen, details) => {
        if (
          !nextOpen &&
          (details?.reason === "outside-press" ||
            details?.reason === "escape-key")
        ) {
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="flex! max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>从全盘索引发现媒体目录</DialogTitle>
          <DialogDescription>
            直接从统一文件索引（fs-index）中筛选包含图片、视频或音乐文件的目录，勾选需要纳入媒体库的目录，不会自动加入全部文件。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="筛选目录路径…"
            className="flex-1"
          />
          <RefreshButton
            label="重新查找"
            onRefresh={() => void query.refetch()}
            refreshing={query.isFetching}
            disabled={query.isFetching}
          />
        </div>

        {query.data ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              共发现 {query.data.totalFiles.toLocaleString()} 个媒体文件，分布在{" "}
              {query.data.totalDirs} 个目录
              {query.data.truncated ? "（已达单次展示上限）" : ""}
            </span>
            {query.data.indexedAt ? (
              <span>索引更新于 {formatTimestamp(query.data.indexedAt)}</span>
            ) : null}
          </div>
        ) : null}

        {query.isFetching && !query.isLoading ? (
          <div className="space-y-1.5 rounded-md border bg-muted/30 p-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">
                {query.progress?.stage === "aggregating"
                  ? "正在汇总目录树…"
                  : "正在从已有文件索引中重新筛选…"}
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                {query.progress?.percent ?? 0}%
              </span>
            </div>
            <Progress value={query.progress?.percent ?? 0} className="h-2" />
          </div>
        ) : null}

        <div className="flex min-h-60 flex-1 flex-col overflow-hidden rounded-md border">
          {query.isLoading ? (
            <div className="flex h-full min-h-52 flex-col items-center justify-center gap-3 px-6">
              <div className="flex w-full max-w-md items-center justify-between text-xs">
                <span className="font-medium">
                  {query.progress?.stage === "aggregating"
                    ? "正在汇总目录树…"
                    : "正在从已有文件索引中筛选…"}
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {query.progress?.percent ?? 0}%
                </span>
              </div>
              <Progress
                value={query.progress?.percent ?? 0}
                className="h-2 w-full max-w-md"
              />
              <p className="font-mono text-xs text-muted-foreground tabular-nums">
                {query.progress && query.progress.totalNodes > 0
                  ? `已扫描 ${query.progress.scannedNodes.toLocaleString()} / ${query.progress.totalNodes.toLocaleString()} 个索引节点 · 已发现 ${query.progress.matchedFiles.toLocaleString()} 个媒体文件`
                  : "正在读取索引元数据，请稍候…"}
              </p>
            </div>
          ) : query.isError ? (
            <Alert variant="destructive" className="m-2">
              <AlertTriangle className="size-4" />
              <AlertTitle>无法从全盘索引查找</AlertTitle>
              <AlertDescription>{describeError(query.error)}</AlertDescription>
            </Alert>
          ) : topEntries.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderSearch />
                </EmptyMedia>
                <EmptyTitle>
                  {filter ? "未找到匹配的目录" : "索引中未找到媒体文件"}
                </EmptyTitle>
                <EmptyDescription>
                  {filter
                    ? "请尝试更换筛选关键词。"
                    : "请确认全盘索引已重建，或媒体文件不在索引排除路径内。"}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <FileBrowser
              key={filter ? `f:${filter}` : `r:${query.dataUpdatedAt}`}
              rootPath="/"
              loadEntries={loadDiscoveryEntries}
              directoriesOnly
              mode="tree"
              checkable
              checkStrictly
              selectedPaths={selectedPaths}
              onSelectionChange={setSelectedPaths}
              defaultExpandedPaths={defaultExpandedPaths}
              showPathBar={false}
              showNavigation={false}
              showCount={false}
              showSearch={false}
              showParentEntry={false}
              showBuiltInActions={false}
              maxHeight="100%"
              renderActions={(entry) =>
                dirByPath.get(entry.path)?.alreadyAdded ? (
                  <Badge variant="secondary">已添加</Badge>
                ) : null
              }
              className="flex-1 bg-transparent p-1.5"
            />
          )}
        </div>

        <DialogFooter className="flex-wrap items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">
            已选 {selectedPaths.length} 个新目录
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <ActionButton
              type="button"
              variant="outline"
              busy={submitting}
              disabled={selectedPaths.length === 0}
              onClick={() => void handleAddSelected(false)}
            >
              添加选中目录
            </ActionButton>
            <ActionButton
              type="button"
              busy={submitting}
              disabled={selectedPaths.length === 0}
              onClick={() => void handleAddSelected(true)}
            >
              添加并扫描
            </ActionButton>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
