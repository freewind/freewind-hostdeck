import { formatBytes, formatTimestamp } from "@shared/format"
import { Button } from "@web/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Input } from "@web/components/ui/input"
import { Toggle } from "@web/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import type { EntryAction } from "@web/features/files/actions"
import {
  SEARCH_MAX_FILE_BYTES,
  SEARCH_RESULT_LIMIT,
  SEARCH_SUBTREE_DEPTH,
} from "@web/features/files/queries"
import type { FilesModel } from "@web/features/files/useFiles"
import {
  Database,
  Folder,
  FolderSync,
  LoaderCircle,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react"
import { Fragment } from "react"

type FilesToolbarProps = {
  model: FilesModel
  primaryActions: EntryAction[]
  menuActions: EntryAction[]
  /** 手机上打开目录抽屉；桌面不传，这个入口也就不出现。 */
  onOpenTree?: () => void
}

/** 操作入口的可访问名称带上对象：读屏不会只听到一个笼统的「操作」。
 *  可见文字「操作」始终被包含，满足标签与名称一致。 */
const selectionLabel = (model: FilesModel): string => {
  const selected = model.selectedEntries
  if (selected.length === 1) {
    return `对 ${selected[0]?.name ?? ""} 的操作`
  }
  if (selected.length > 1) {
    return `对选中的 ${selected.length} 个条目的操作`
  }
  return "操作"
}

const describeIndexSummary = (model: FilesModel): string => {
  const status = model.indexStatus
  if (!status?.ready) {
    return "尚未建立文件索引（文件名搜索将回退到实时扫描）"
  }
  const updated =
    status.updatedAt !== null ? formatTimestamp(status.updatedAt) : "—"
  const extras: string[] = []
  if (status.patchCount > 0) extras.push(`${status.patchCount} 个目录补丁`)
  if (status.mutationCount > 0) extras.push(`${status.mutationCount} 条增量`)
  const extraText = extras.length > 0 ? ` · ${extras.join(" / ")}` : ""
  return `已索引 ${status.dirCount.toLocaleString()} 目录 / ${status.fileCount.toLocaleString()} 文件（${formatBytes(status.indexSizeBytes)} · 更新于 ${updated}${extraText}）`
}

/**
 * 待重建目录：体量过大未能在写操作后即时刷新，索引里它们的大小不是当前值。
 * 必须标出来，不能让过期数据冒充当前状态。
 */
const staleDirsOf = (model: FilesModel): string[] =>
  model.indexStatus?.staleDirs ?? []

const describeStaleDirs = (count: number): string =>
  `${count} 个目录体量过大，索引大小已过期，重建后才准确`

/** 页头工具栏：新建类动作直接铺开，行相关动作收进「操作」菜单，索引重建独立入口。 */
export const FilesToolbar = ({
  model,
  primaryActions,
  menuActions,
  onOpenTree,
}: FilesToolbarProps) => (
  <div className="flex flex-wrap items-center gap-2">
    {onOpenTree ? (
      <Button size="sm" variant="outline" onClick={onOpenTree}>
        <Folder />
        目录
      </Button>
    ) : null}

    {primaryActions.map((action) => (
      <Button
        key={action.key}
        size="sm"
        variant="outline"
        disabled={action.disabled}
        onClick={action.run}
      >
        <action.icon />
        {action.label}
      </Button>
    ))}

    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="sm"
            variant="outline"
            aria-label={selectionLabel(model)}
          />
        }
      >
        <MoreHorizontal />
        操作
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {menuActions.map((action, index) => (
          <Fragment key={action.key}>
            {action.destructive && !menuActions[index - 1]?.destructive ? (
              <DropdownMenuSeparator />
            ) : null}
            <DropdownMenuItem
              variant={action.destructive ? "destructive" : "default"}
              disabled={action.disabled}
              onClick={action.run}
            >
              <action.icon />
              {action.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>

    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="sm"
            variant="outline"
            disabled={model.isRebuildingIndex}
          />
        }
      >
        {model.isRebuildingIndex ? (
          <LoaderCircle className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Database />
        )}
        索引
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <div className="px-2 py-1.5 text-xs text-muted-foreground">
          {describeIndexSummary(model)}
        </div>
        {staleDirsOf(model).length > 0 ? (
          <div className="px-2 py-1.5 text-xs text-destructive">
            {describeStaleDirs(staleDirsOf(model).length)}
          </div>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={model.isRebuildingIndex || !model.currentPath}
          onClick={() => void model.rebuildCurrentDirIndex()}
        >
          <FolderSync />
          重建当前目录索引
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={model.isRebuildingIndex}
          onClick={() => void model.rebuildFullIndex()}
        >
          <RefreshCw />
          重建全盘索引（同步磁盘增长）
        </DropdownMenuItem>
        {staleDirsOf(model).length > 0 ? (
          <>
            <DropdownMenuSeparator />
            {staleDirsOf(model).map((dir) => (
              <DropdownMenuItem
                key={dir}
                disabled={model.isRebuildingIndex}
                onClick={() => void model.rebuildDirIndex(dir)}
              >
                <FolderSync />
                <span className="min-w-0 truncate">{dir}</span>
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>

    <Button size="sm" variant="outline" onClick={model.refresh}>
      <RefreshCw />
      刷新
    </Button>

    <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
      <Input
        aria-label="搜索文件名或内容"
        className="w-full md:w-56"
        placeholder="搜索文件名（支持模糊）"
        value={model.search.query}
        onChange={(event) => model.setSearchQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") model.submitSearch()
        }}
      />
      <ToggleGroup
        value={[model.search.scope]}
        onValueChange={(values) => {
          const next = values[0]
          if (next) {
            model.setSearchScope(next as "current" | "subtree" | "global")
          }
        }}
        variant="outline"
        aria-label="搜索范围"
      >
        <ToggleGroupItem value="current">仅当前目录</ToggleGroupItem>
        <ToggleGroupItem value="subtree">含子目录</ToggleGroupItem>
        <ToggleGroupItem value="global">全盘</ToggleGroupItem>
      </ToggleGroup>
      <ToggleGroup
        value={[model.search.mode]}
        onValueChange={(values) => {
          const next = values[0]
          if (next) {
            model.setSearchMode(
              next as "fuzzy" | "substring" | "wildcard" | "exact"
            )
          }
        }}
        variant="outline"
        aria-label="匹配方式"
      >
        <ToggleGroupItem value="fuzzy">模糊</ToggleGroupItem>
        <ToggleGroupItem value="substring">子串</ToggleGroupItem>
        <ToggleGroupItem value="wildcard">通配</ToggleGroupItem>
        <ToggleGroupItem value="exact">精确</ToggleGroupItem>
      </ToggleGroup>
      <Toggle
        pressed={model.search.caseSensitive}
        onPressedChange={model.setSearchCaseSensitive}
        variant="outline"
      >
        区分大小写
      </Toggle>
      <Toggle
        pressed={model.search.searchContent}
        onPressedChange={model.setSearchContent}
        variant="outline"
      >
        搜文件内容
      </Toggle>
      <Button
        size="sm"
        onClick={model.submitSearch}
        disabled={model.search.query.trim().length === 0}
      >
        搜索
      </Button>
      <p className="w-full text-xs text-muted-foreground">
        {model.search.searchContent
          ? `实时内容搜索（最深 ${SEARCH_SUBTREE_DEPTH} 层 · 单文件 ≤ ${Math.round(SEARCH_MAX_FILE_BYTES / (1024 * 1024))} MB · 最多 ${SEARCH_RESULT_LIMIT} 条）`
          : model.indexStatus?.ready
            ? `${describeIndexSummary(model)} · 最多返回 ${SEARCH_RESULT_LIMIT} 条`
            : `尚未建立索引，将实时扫描（最深 ${SEARCH_SUBTREE_DEPTH} 层 · 最多 ${SEARCH_RESULT_LIMIT} 条）；可在「索引」菜单手动重建。`}
      </p>
    </div>
  </div>
)
