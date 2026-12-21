import type { FsIndexBrowseKind, FsIndexBrowseMode } from "@shared/api-contract"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Input } from "@web/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { Switch } from "@web/components/ui/switch"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@web/components/ui/tooltip"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { cn } from "@web/lib/utils"
import {
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Eye,
  EyeOff,
  FilePlus,
  FolderHeart,
  FolderPlus,
  FolderTree,
  Laptop,
  Layers,
  LayoutGrid,
  List,
  PanelLeft,
  PanelRight,
  Plus,
  Rows2,
  Search,
  Server,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react"
import type { RefObject } from "react"
import { getLocationTitle } from "./domain"
import type { HostOptionItem } from "./FileHostPane"
import type {
  FinderSearchFilters,
  FinderSortBy,
  FinderSortOrder,
  FinderSplitDirection,
  FinderTab,
  FinderViewMode,
} from "./types"

type Props = {
  tabs: FinderTab[]
  activeTab: FinderTab
  viewMode: FinderViewMode
  sortBy: FinderSortBy
  sortOrder: FinderSortOrder
  foldersFirst: boolean
  showHidden: boolean
  showInspector: boolean
  canGoBack: boolean
  canGoForward: boolean
  canGoParent: boolean
  isDirectory: boolean
  /** 当前为磁盘与卷视图：隐藏仅适用于文件列表的控件。 */
  isDisksView: boolean
  isCurrentDirFavorite: boolean
  includeSubdirs: boolean
  groupByDirectory: boolean
  search: FinderSearchFilters
  searchExpanded: boolean
  searchInputRef: RefObject<HTMLInputElement | null>
  refreshing: boolean
  onToggleSidebar: () => void
  onGoBack: () => void
  onGoForward: () => void
  onGoParent: () => void
  onToggleCurrentFavorite: () => void
  onSwitchTab: (tabId: string) => void
  onCloseTab: (tabId: string) => void
  onNewTab: () => void
  onViewModeChange: (mode: FinderViewMode) => void
  onSortChange: (sortBy: FinderSortBy) => void
  onToggleFoldersFirst: () => void
  onToggleIncludeSubdirs: () => void
  onToggleGroupByDirectory: () => void
  onToggleShowHidden: () => void
  onToggleInspector: () => void
  onCreateDir: () => void
  onCreateFile: () => void
  onUploadClick: () => void
  onOpenGoToFolder: () => void
  onRefresh: () => void
  onSearchChange: (patch: Partial<FinderSearchFilters>) => void
  onClearSearch: () => void
  onToggleSearchExpanded: () => void
  /** 多主机分屏支持：可选添加多个 Host 窗格及切换左右/上下排布。 */
  hostOptions?: HostOptionItem[]
  extraPaneCount?: number
  splitDirection?: FinderSplitDirection
  onAddHostPane?: (hostId: string) => void
  onToggleSplitDirection?: () => void
}

const VIEW_MODE_ITEMS: readonly {
  mode: FinderViewMode
  label: string
  shortcut: string
  icon: typeof LayoutGrid
}[] = [
  { mode: "list", label: "列表", shortcut: "⌘1", icon: List },
  { mode: "icons", label: "相册", shortcut: "⌘2", icon: LayoutGrid },
  { mode: "tree", label: "树形", shortcut: "⌘3", icon: FolderTree },
]

const SORT_LABELS: Record<FinderSortBy, string> = {
  name: "名称",
  size: "大小",
  allocated: "磁盘占用",
  modified: "修改日期",
  kind: "种类",
}

export const FilesToolbar = ({
  tabs,
  activeTab,
  viewMode,
  sortBy,
  sortOrder,
  foldersFirst,
  showHidden,
  showInspector,
  canGoBack,
  canGoForward,
  canGoParent,
  isDirectory,
  isDisksView,
  isCurrentDirFavorite,
  includeSubdirs,
  groupByDirectory,
  search,
  searchExpanded,
  searchInputRef,
  refreshing,
  onToggleSidebar,
  onGoBack,
  onGoForward,
  onGoParent,
  onToggleCurrentFavorite,
  onSwitchTab,
  onCloseTab,
  onNewTab,
  onViewModeChange,
  onSortChange,
  onToggleFoldersFirst,
  onToggleIncludeSubdirs,
  onToggleGroupByDirectory,
  onToggleShowHidden,
  onToggleInspector,
  onCreateDir,
  onCreateFile,
  onUploadClick,
  onOpenGoToFolder,
  onRefresh,
  onSearchChange,
  onClearSearch,
  onToggleSearchExpanded,
  hostOptions = [],
  extraPaneCount = 0,
  splitDirection = "horizontal",
  onAddHostPane,
  onToggleSplitDirection,
}: Props) => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const title = getLocationTitle(activeTab.location)
  const hasSearchFilter =
    search.query.trim().length > 0 ||
    search.ext.trim().length > 0 ||
    search.minSizeMb > 0

  return (
    <div className="flex flex-col border-b bg-muted/25">
      {/* 主工具栏 */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onToggleSidebar}
          aria-label="切换侧边栏"
          title="切换侧边栏"
        >
          <PanelLeft className="size-4" />
        </Button>

        {/* 前进 / 后退 / 上一级 */}
        <div className="flex items-center rounded-md border bg-background/80 p-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!canGoBack}
            onClick={onGoBack}
            aria-label="后退"
            title="后退 (⌘[)"
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!canGoForward}
            onClick={onGoForward}
            aria-label="前进"
            title="前进 (⌘])"
          >
            <ChevronRight className="size-3.5" />
          </Button>
          {isDisksView ? null : (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={!canGoParent}
              onClick={onGoParent}
              aria-label="向上"
              title="向上一级 (⌘↑)"
              className="gap-1 px-1.5"
            >
              <ArrowUp className="size-3.5" />
              <span>向上</span>
            </Button>
          )}
        </div>

        {/* 当前目录标题（点击可前往文件夹） + 收藏当前目录 */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenGoToFolder}
            className="flex max-w-44 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold hover:bg-muted/80"
            title="前往文件夹 (⌘⇧G)"
          >
            <span className="truncate">{title}</span>
          </button>
          {isDirectory ? (
            <Button
              type="button"
              variant={isCurrentDirFavorite ? "secondary" : "ghost"}
              size="xs"
              onClick={onToggleCurrentFavorite}
              aria-label={
                isCurrentDirFavorite
                  ? "移出个人收藏"
                  : "将当前目录添加到个人收藏"
              }
              title={
                isCurrentDirFavorite
                  ? "已添加到个人收藏（点击移出）"
                  : "将当前目录添加到个人收藏"
              }
              className="gap-1 px-1.5"
            >
              <FolderHeart
                className={cn(
                  "size-3.5",
                  isCurrentDirFavorite && "text-rose-500"
                )}
              />
              <span className="hidden sm:inline">
                {isCurrentDirFavorite ? "已收藏" : "收藏"}
              </span>
            </Button>
          ) : null}
        </div>

        {/* 展示模式切换（全局统一：列表 / 相册 / 树形） */}
        {isDisksView ? null : (
          <fieldset
            aria-label="展示模式"
            className="m-0 inline-flex items-center rounded-md border bg-muted/40 p-0.5"
          >
            {VIEW_MODE_ITEMS.map(({ mode, label, shortcut, icon: Icon }) => {
              const active = viewMode === mode
              return (
                <Tooltip key={mode}>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant={active ? "secondary" : "ghost"}
                        size="xs"
                        aria-label={`${label}视图`}
                        aria-pressed={active}
                        onClick={() => onViewModeChange(mode)}
                        className={cn(
                          "gap-1 px-2",
                          active
                            ? "bg-background text-foreground shadow-xs hover:bg-background"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">{label}</span>
                      </Button>
                    }
                  />
                  <TooltipContent>
                    {label}视图 ({shortcut})
                  </TooltipContent>
                </Tooltip>
              )
            })}
          </fieldset>
        )}

        {/* 排序菜单（树形视图自带独立排序条，列表与相册视图显示这里） */}
        {viewMode !== "tree" && !isDisksView ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                >
                  {sortOrder === "asc" ? (
                    <ArrowUpNarrowWide className="size-3.5" />
                  ) : (
                    <ArrowDownWideNarrow className="size-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {SORT_LABELS[sortBy]}
                  </span>
                </Button>
              }
            />
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuLabel>排序方式</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={sortBy}
                onValueChange={(value) => onSortChange(value as FinderSortBy)}
              >
                {(Object.keys(SORT_LABELS) as FinderSortBy[]).map((key) => (
                  <DropdownMenuRadioItem key={key} value={key}>
                    {SORT_LABELS[key]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={foldersFirst}
                onCheckedChange={onToggleFoldersFirst}
              >
                文件夹始终置顶
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {/* 控制选项：含子目录（展开所有子文件和子目录） & 按目录分组（参考媒体库） */}
        {isDirectory ? (
          <label
            htmlFor="files-include-subdirs-switch"
            className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-background/80 px-2 py-1 text-xs font-medium select-none"
            title="展示当前目录下所有子目录和子文件"
          >
            <Switch
              id="files-include-subdirs-switch"
              size="sm"
              aria-label="含子目录"
              checked={includeSubdirs}
              onCheckedChange={() => onToggleIncludeSubdirs()}
            />
            <Layers
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>含子目录</span>
          </label>
        ) : null}

        {viewMode !== "tree" && !isDisksView ? (
          <label
            htmlFor="files-group-by-directory-switch"
            className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-background/80 px-2 py-1 text-xs font-medium select-none"
            title="按所属目录分块展示"
          >
            <Switch
              id="files-group-by-directory-switch"
              size="sm"
              aria-label="按目录分组"
              checked={groupByDirectory}
              onCheckedChange={() => onToggleGroupByDirectory()}
            />
            <FolderTree
              className="size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <span>按目录分组</span>
          </label>
        ) : null}

        {/* 操作按钮 */}
        <div className="flex items-center gap-1">
          {isDirectory ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onCreateDir}
                aria-label="新建文件夹"
                title="新建文件夹"
              >
                <FolderPlus className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onCreateFile}
                aria-label="新建文件"
                title="新建文件"
              >
                <FilePlus className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onUploadClick}
                aria-label="上传文件"
                title="上传文件"
              >
                <Upload className="size-4" />
              </Button>
            </>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onOpenGoToFolder}
            aria-label="前往文件夹"
            title="前往文件夹 (⌘⇧G)"
          >
            <Compass className="size-4" />
          </Button>

          {isDisksView ? null : (
            <Button
              type="button"
              variant={showHidden ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={onToggleShowHidden}
              aria-label={showHidden ? "隐藏隐藏文件" : "显示隐藏文件"}
              title="显示/隐藏隐藏文件 (⌘⇧.)"
            >
              {showHidden ? (
                <Eye className="size-4" />
              ) : (
                <EyeOff className="size-4" />
              )}
            </Button>
          )}

          <RefreshButton
            variant="ghost"
            size="icon-sm"
            onRefresh={onRefresh}
            refreshing={refreshing}
            aria-label="刷新"
            title="刷新当前视图"
          />

          {!isDisksView && onAddHostPane && hostOptions.length > 0 ? (
            hostOptions.length === 1 && extraPaneCount === 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                aria-label="添加分屏窗格"
                title="对当前主机分屏，可同时打开多个目录进行复制、移动与拖拽"
                onClick={() => onAddHostPane(hostOptions[0].id)}
              >
                <Columns2 className="size-3.5" />
                <span className="hidden sm:inline">分屏</span>
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant={extraPaneCount > 0 ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7 gap-1 px-2 text-xs"
                      aria-label={
                        hostOptions.length === 1 ? "分屏操作" : "添加分屏主机"
                      }
                      title={
                        hostOptions.length === 1
                          ? "添加当前主机分屏窗格或切换排列方向"
                          : "添加分屏窗格，可同时打开多个主机目录进行复制、移动与拖拽"
                      }
                    />
                  }
                >
                  <Columns2 className="size-3.5" />
                  <span className="hidden sm:inline">
                    {extraPaneCount > 0
                      ? `分屏(${extraPaneCount + 1})`
                      : "分屏"}
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  {hostOptions.length === 1 ? (
                    <DropdownMenuItem
                      onClick={() => onAddHostPane(hostOptions[0].id)}
                    >
                      <Columns2 className="size-3.5 text-muted-foreground" />
                      <span>新增当前主机窗格</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>添加主机窗格</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {hostOptions.map((item) => (
                        <DropdownMenuItem
                          key={item.id}
                          onClick={() => onAddHostPane(item.id)}
                        >
                          {item.isLocal ? (
                            <Laptop className="size-3.5 text-muted-foreground" />
                          ) : (
                            <Server className="size-3.5 text-muted-foreground" />
                          )}
                          <span className="truncate">{item.name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  )}
                  {extraPaneCount > 0 && onToggleSplitDirection ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={onToggleSplitDirection}>
                        {splitDirection === "horizontal" ? (
                          <>
                            <Rows2 className="size-3.5 text-muted-foreground" />
                            <span>切换为上下排列</span>
                          </>
                        ) : (
                          <>
                            <Columns2 className="size-3.5 text-muted-foreground" />
                            <span>切换为左右排列</span>
                          </>
                        )}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            )
          ) : null}
        </div>

        {/* 右侧：本机索引搜索框 + 检验器按钮 */}
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <InputGroup className="h-7 w-44 sm:w-64">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              autoFocus={autoFocusSearch}
              ref={searchInputRef}
              value={search.query}
              onChange={(event) =>
                onSearchChange({ query: event.target.value })
              }
              placeholder="索引搜索 (⌘F)"
              className="text-xs"
              aria-label="本机索引搜索"
            />
            <InputGroupAddon align="inline-end">
              {hasSearchFilter ? (
                <InputGroupButton
                  size="icon-xs"
                  onClick={onClearSearch}
                  aria-label="清空搜索"
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              ) : null}
              <InputGroupButton
                size="icon-xs"
                variant={
                  searchExpanded || hasSearchFilter ? "secondary" : "ghost"
                }
                onClick={onToggleSearchExpanded}
                aria-label="高级筛选"
                title="展开索引高级筛选"
              >
                <SlidersHorizontal aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>

          {isDisksView ? null : (
            <Button
              type="button"
              variant={showInspector ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={onToggleInspector}
              aria-label="切换预览检验器"
              title="显示/隐藏预览检验器 (⌘I)"
            >
              <PanelRight className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* 高级筛选条（按需展开） */}
      {searchExpanded || hasSearchFilter ? (
        <div className="flex flex-wrap items-center gap-2 border-t bg-background/70 px-3 py-1.5 text-xs">
          <span className="font-medium text-muted-foreground">范围:</span>
          <div className="flex items-center rounded border bg-muted/40 p-0.5">
            <button
              type="button"
              className={cn(
                "cursor-pointer rounded px-2 py-0.5 transition",
                search.scope === "global"
                  ? "bg-background font-medium shadow-2xs"
                  : "text-muted-foreground"
              )}
              onClick={() => onSearchChange({ scope: "global" })}
            >
              整个磁盘
            </button>
            <button
              type="button"
              className={cn(
                "cursor-pointer rounded px-2 py-0.5 transition",
                search.scope === "current"
                  ? "bg-background font-medium shadow-2xs"
                  : "text-muted-foreground"
              )}
              onClick={() => onSearchChange({ scope: "current" })}
            >
              当前目录
            </button>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="xs" className="h-6 text-xs">
                  模式:{" "}
                  {search.mode === "fuzzy"
                    ? "模糊"
                    : search.mode === "substring"
                      ? "子串"
                      : search.mode === "wildcard"
                        ? "通配"
                        : "精确"}
                </Button>
              }
            />
            <DropdownMenuContent>
              {(
                [
                  ["fuzzy", "模糊匹配 (Fuzzy)"],
                  ["substring", "子串包含"],
                  ["wildcard", "通配符 (* ?)"],
                  ["exact", "精确匹配"],
                ] as [FsIndexBrowseMode, string][]
              ).map(([mode, label]) => (
                <DropdownMenuItem
                  key={mode}
                  onClick={() => onSearchChange({ mode })}
                >
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="xs" className="h-6 text-xs">
                  类型:{" "}
                  {search.kind === "all"
                    ? "全部"
                    : search.kind === "file"
                      ? "仅文件"
                      : "仅文件夹"}
                </Button>
              }
            />
            <DropdownMenuContent>
              {(
                [
                  ["all", "全部"],
                  ["file", "仅文件"],
                  ["dir", "仅文件夹"],
                ] as [FsIndexBrowseKind, string][]
              ).map(([kind, label]) => (
                <DropdownMenuItem
                  key={kind}
                  onClick={() => onSearchChange({ kind })}
                >
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Input
            value={search.ext}
            onChange={(event) => onSearchChange({ ext: event.target.value })}
            placeholder="扩展名如 mp4,mov"
            className="h-6 w-36 text-xs"
            aria-label="扩展名筛选"
          />

          <div className="flex items-center gap-1">
            {[
              { label: "不限大小", mb: 0 },
              { label: "≥10MB", mb: 10 },
              { label: "≥100MB", mb: 100 },
              { label: "≥1GB", mb: 1024 },
            ].map((preset) => (
              <Badge
                key={preset.mb}
                variant={search.minSizeMb === preset.mb ? "default" : "outline"}
                className="cursor-pointer px-1.5 py-0 text-[11px]"
                onClick={() => onSearchChange({ minSizeMb: preset.mb })}
              >
                {preset.label}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {/* 多标签页栏 */}
      <div className="flex items-center gap-1 overflow-x-auto border-t bg-muted/35 px-2 py-1">
        {tabs.map((tab) => {
          const active = tab.id === activeTab.id
          const tabTitle = getLocationTitle(tab.location)
          return (
            <div
              key={tab.id}
              className={cn(
                "group flex max-w-44 shrink-0 items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs transition",
                active
                  ? "border-border bg-background font-medium shadow-2xs"
                  : "border-transparent text-muted-foreground hover:bg-background/60"
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="min-w-0 flex-1 cursor-pointer truncate text-left"
                onClick={() => onSwitchTab(tab.id)}
              >
                {tabTitle}
              </button>
              {tabs.length > 1 ? (
                <button
                  type="button"
                  aria-label={`关闭标签页 ${tabTitle}`}
                  className="rounded p-0.5 opacity-60 hover:bg-muted hover:opacity-100"
                  onClick={() => onCloseTab(tab.id)}
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </div>
          )
        })}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 shrink-0"
          onClick={onNewTab}
          aria-label="新建标签页"
          title="新建标签页 (⌘T)"
        >
          <Plus className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
