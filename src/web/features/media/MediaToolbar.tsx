import type { MediaFolder, MediaItem } from "@shared/api-contract"
import { mediaBatchDownloadUrl, mediaStreamUrl } from "@shared/client-api"
import {
  ALL_MEDIA_EXTENSIONS,
  clampGridColumns,
  MEDIA_GRID_LIMITS,
} from "@shared/media"
import { ActionButton } from "@web/components/custom/ActionButton"
import { RecycleActionButton } from "@web/components/custom/RecycleActionButton"
import { Button } from "@web/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Switch } from "@web/components/ui/switch"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import {
  CheckSquare,
  ChevronDown,
  DatabaseZap,
  Download,
  FolderCog,
  FolderSearch,
  FolderTree,
  LayoutGrid,
  List,
  type LucideIcon,
  Minus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import { useRef, useState } from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { MediaDirectoryDropdownMenuItems } from "./MediaDirectoryMenuItems"
import {
  isMediaItemInDir,
  MediaDirectoryTreePicker,
} from "./MediaDirectoryTreePicker"
import { MediaIndexDiscoveryDialog } from "./MediaIndexDiscoveryDialog"

export type MediaViewMode = "grid" | "list"
export type MediaSortBy =
  | "mtime-desc"
  | "mtime-asc"
  | "name-asc"
  | "name-desc"
  | "size-desc"
  | "size-asc"
  | "duration-desc"

const SORT_OPTIONS: readonly { key: MediaSortBy; label: string }[] = [
  { key: "mtime-desc", label: "最新修改" },
  { key: "mtime-asc", label: "最早修改" },
  { key: "name-asc", label: "名称 A-Z" },
  { key: "name-desc", label: "名称 Z-A" },
  { key: "size-desc", label: "文件最大" },
  { key: "size-asc", label: "文件最小" },
  { key: "duration-desc", label: "时长最长" },
]

const VIEW_MODE_OPTIONS: readonly {
  key: MediaViewMode
  label: string
  icon: LucideIcon
}[] = [
  { key: "grid", label: "多格", icon: LayoutGrid },
  { key: "list", label: "列表", icon: List },
]

type MediaToolbarProps = {
  trashMode?: boolean
  folders: MediaFolder[]
  allItems: MediaItem[]
  selectedDirPath: string
  onSelectedDirPathChange: (next: string) => void
  searchQuery: string
  onSearchQueryChange: (next: string) => void
  sortBy?: MediaSortBy
  onSortByChange?: (next: MediaSortBy) => void
  viewMode?: MediaViewMode
  onViewModeChange?: (next: MediaViewMode) => void
  groupByDirectory?: boolean
  onGroupByDirectoryChange?: (next: boolean) => void
  columns?: number
  onColumnsChange?: (next: number) => void
  refreshing?: boolean
  onRefresh: () => void
  scanning: boolean
  onUpdateData: () => void
  generatingSamples?: boolean
  onGenerateCurrentDirVideoSamples?: () => void
  onRecycleCurrentDir?: () => void
  onPermanentDeleteCurrentDir?: () => void
  canDeleteCurrentDir?: boolean
  onOpenFolders: () => void
  uploading: boolean
  onUploadFiles: (folderId: string, files: File[]) => void
  selectedItems: MediaItem[]
  totalCount: number
  selectionMode: boolean
  onToggleSelectionMode: () => void
  onSelectAll: () => void
  onClearSelection: () => void
  onRequestRecycle: () => void
  onRequestPermanentDelete: () => void
}

const ACCEPT_EXTENSIONS = ALL_MEDIA_EXTENSIONS.map((ext) => `.${ext}`).join(",")

export const MediaToolbar = ({
  trashMode = false,
  folders,
  allItems,
  selectedDirPath,
  onSelectedDirPathChange,
  searchQuery,
  onSearchQueryChange,
  sortBy = "mtime-desc",
  onSortByChange,
  viewMode = "grid",
  onViewModeChange,
  groupByDirectory = false,
  onGroupByDirectoryChange,
  columns,
  onColumnsChange,
  refreshing = false,
  onRefresh,
  scanning,
  onUpdateData,
  generatingSamples = false,
  onGenerateCurrentDirVideoSamples,
  onRecycleCurrentDir,
  onPermanentDeleteCurrentDir,
  canDeleteCurrentDir = false,
  onOpenFolders,
  uploading,
  onUploadFiles,
  selectedItems,
  totalCount,
  selectionMode,
  onToggleSelectionMode,
  onSelectAll,
  onClearSelection,
  onRequestRecycle,
  onRequestPermanentDelete,
}: MediaToolbarProps) => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [discoverOpen, setDiscoverOpen] = useState(false)
  const uploadTargetFolderId =
    (selectedDirPath
      ? folders.find((f) => isMediaItemInDir(selectedDirPath, f.path))?.id
      : undefined) ||
    folders[0]?.id ||
    ""

  const handleDownloadSelected = () => {
    if (selectedItems.length === 0) return
    const url =
      selectedItems.length === 1
        ? mediaStreamUrl(selectedItems[0].id, true)
        : mediaBatchDownloadUrl(selectedItems.map((item) => item.id))
    const link = document.createElement("a")
    link.href = url
    link.download =
      selectedItems.length === 1 ? selectedItems[0].name : "media-batch.zip"
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-44 flex-1 sm:max-w-72">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus={autoFocusSearch}
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="搜索文件名或路径…"
            aria-label="搜索媒体文件"
          />
          {searchQuery ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="清空搜索"
                onClick={() => onSearchQueryChange("")}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>

        {!trashMode ? (
          <div className="inline-flex items-center gap-1">
            <MediaDirectoryTreePicker
              folders={folders}
              items={allItems}
              selectedPath={selectedDirPath}
              onSelectPath={onSelectedDirPathChange}
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={folders.length === 0}
                    aria-label="当前目录更多操作"
                    title={
                      selectedDirPath
                        ? `管理当前目录：${selectedDirPath}`
                        : "当前目录更多操作"
                    }
                  />
                }
              >
                <MoreHorizontal className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <MediaDirectoryDropdownMenuItems
                  onRefresh={onRefresh}
                  refreshing={refreshing}
                  onUpdateData={onUpdateData}
                  updating={scanning}
                  onGenerateVideoSamples={onGenerateCurrentDirVideoSamples}
                  generatingSamples={generatingSamples}
                  videoSamplesDisabled={!selectedDirPath}
                  videoSamplesLabel={
                    selectedDirPath
                      ? "生成视频样图"
                      : "生成视频样图（请先选择目录）"
                  }
                  onRecycle={onRecycleCurrentDir}
                  onPermanentDelete={onPermanentDeleteCurrentDir}
                  deleteDisabled={!selectedDirPath || !canDeleteCurrentDir}
                  recycleLabel={
                    !selectedDirPath
                      ? "回收（请先选择子目录）"
                      : !canDeleteCurrentDir
                        ? "根目录不可回收"
                        : "回收"
                  }
                  permanentLabel={
                    !selectedDirPath
                      ? "删除（请先选择子目录）"
                      : !canDeleteCurrentDir
                        ? "根目录不可删除"
                        : "删除"
                  }
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}

        {onSortByChange ? (
          <Select
            value={sortBy}
            onValueChange={(value) => {
              if (value) onSortByChange(value as MediaSortBy)
            }}
          >
            <SelectTrigger className="w-32" aria-label="排序方式">
              <SelectValue>
                {SORT_OPTIONS.find((o) => o.key === sortBy)?.label ??
                  "最新修改"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.key} value={option.key}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {onViewModeChange ? (
          <fieldset
            aria-label="显示方式"
            className="m-0 inline-flex items-center rounded-md border bg-muted/40 p-0.5"
          >
            {VIEW_MODE_OPTIONS.map((option) => {
              const Icon = option.icon
              const active = viewMode === option.key
              return (
                <Button
                  key={option.key}
                  type="button"
                  variant={active ? "secondary" : "ghost"}
                  size="xs"
                  aria-pressed={active}
                  onClick={() => onViewModeChange(option.key)}
                  className={
                    active
                      ? "bg-background text-foreground shadow-xs hover:bg-background"
                      : "text-muted-foreground hover:text-foreground"
                  }
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span>{option.label}</span>
                </Button>
              )
            })}
          </fieldset>
        ) : null}

        {!trashMode && onGroupByDirectoryChange ? (
          <label
            htmlFor="media-group-by-directory-switch"
            className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium select-none"
          >
            <Switch
              id="media-group-by-directory-switch"
              size="sm"
              aria-label="按目录分组"
              checked={groupByDirectory}
              onCheckedChange={(checked) => onGroupByDirectoryChange(checked)}
            />
            <FolderTree
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>按目录分组</span>
          </label>
        ) : null}

        {typeof columns === "number" && onColumnsChange ? (
          <div className="flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs">
            <span className="hidden text-muted-foreground sm:inline">每行</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="减少每行数量"
              disabled={columns <= MEDIA_GRID_LIMITS.minCols}
              onClick={() => onColumnsChange(clampGridColumns(columns - 1))}
            >
              <Minus className="size-3" />
            </Button>
            <span className="w-5 text-center font-mono tabular-nums">
              {columns}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="增加每行数量"
              disabled={columns >= MEDIA_GRID_LIMITS.maxCols}
              onClick={() => onColumnsChange(clampGridColumns(columns + 1))}
            >
              <Plus className="size-3" />
            </Button>
          </div>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={selectionMode ? "secondary" : "outline"}
            size="sm"
            onClick={onToggleSelectionMode}
          >
            <CheckSquare className="size-3.5" />
            {selectionMode ? "完成多选" : "多选"}
          </Button>

          {!trashMode ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenFolders}
              >
                <FolderCog className="size-3.5" />
                目录 ({folders.length})
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDiscoverOpen(true)}
              >
                <FolderSearch className="size-3.5" />
                扫描全部
              </Button>

              <div className="inline-flex items-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-r-none border-r-0"
                  disabled={folders.length === 0 || refreshing || scanning}
                  onClick={onRefresh}
                  title="从文件索引重新读取当前目录"
                >
                  <RefreshCw
                    className={`size-3.5 ${refreshing || scanning ? "animate-spin" : ""}`}
                  />
                  {scanning ? "更新中…" : "刷新"}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-l-none px-1.5"
                        disabled={folders.length === 0 || scanning}
                        aria-label="更多刷新与更新选项"
                      />
                    }
                  >
                    <ChevronDown className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={refreshing || scanning}
                      onClick={onRefresh}
                    >
                      <RefreshCw />
                      刷新
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={scanning}
                      onClick={onUpdateData}
                    >
                      <DatabaseZap />
                      更新数据
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_EXTENSIONS}
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ""
                  if (files.length > 0 && uploadTargetFolderId) {
                    onUploadFiles(uploadTargetFolderId, files)
                  }
                }}
              />
              <ActionButton
                type="button"
                size="sm"
                busy={uploading}
                busyLabel="上传中…"
                disabled={!uploadTargetFolderId}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-3.5" />
                上传
              </ActionButton>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={onRefresh}
              title="从文件索引重新读取回收站"
            >
              <RefreshCw
                className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              刷新
            </Button>
          )}
        </div>
      </div>

      {selectedItems.length > 0 || selectionMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">已选 {selectedItems.length} 项</Badge>
            <span className="hidden text-muted-foreground sm:inline">
              支持 Shift 连选，桌面端可 Ctrl/Cmd 复选
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={totalCount === 0}
              onClick={onSelectAll}
            >
              全选 ({totalCount})
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={selectedItems.length === 0}
              onClick={onClearSelection}
            >
              取消选择
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={selectedItems.length === 0}
              onClick={handleDownloadSelected}
            >
              <Download className="size-3.5" />
              下载{selectedItems.length > 1 ? " (ZIP)" : ""}
            </Button>
            {trashMode ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={selectedItems.length === 0}
                onClick={onRequestPermanentDelete}
              >
                <Trash2 className="size-3.5" />
                永久删除
              </Button>
            ) : (
              <RecycleActionButton
                variant="destructive"
                size="sm"
                disabled={selectedItems.length === 0}
                onRecycle={onRequestRecycle}
                onPermanentDelete={onRequestPermanentDelete}
              />
            )}
          </div>
        </div>
      ) : null}
      <MediaIndexDiscoveryDialog
        open={discoverOpen}
        onOpenChange={setDiscoverOpen}
      />
    </div>
  )
}
