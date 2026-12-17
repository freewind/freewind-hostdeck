import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual"
import { Button } from "@web/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@web/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Folder, MoreHorizontal } from "lucide-react"
import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  MediaDirectoryContextMenuItems,
  MediaDirectoryDropdownMenuItems,
} from "./MediaDirectoryMenuItems"
import { MediaThumbPausedContext } from "./thumbLoader"

const MAX_VIEWPORT_WINDOW_ITEMS = 500

const useViewportWindowItems = <T,>(options: {
  items: readonly T[]
  startIndex: number
  endIndex: number
  isScrolling: boolean
  onViewportWindowItems?: (windowItems: readonly T[]) => void
}) => {
  const { items, startIndex, endIndex, isScrolling, onViewportWindowItems } =
    options
  useEffect(() => {
    if (!onViewportWindowItems || isScrolling || items.length === 0) return
    if (startIndex < 0 || endIndex < startIndex) return
    const clampedEnd = Math.min(
      items.length - 1,
      endIndex,
      startIndex + MAX_VIEWPORT_WINDOW_ITEMS - 1
    )
    onViewportWindowItems(items.slice(startIndex, clampedEnd + 1))
  }, [endIndex, isScrolling, items, onViewportWindowItems, startIndex])
}

const FALLBACK_VIEWPORT = { width: 800, height: 600 }

const observeScrollElementRect = <T extends Element>(
  instance: Virtualizer<T, Element>,
  cb: (rect: { width: number; height: number }) => void
) => {
  const el = instance.scrollElement
  if (!el) return

  let lastWidth = el.getBoundingClientRect().width
  const emit = () => {
    const rect = el.getBoundingClientRect()
    const widthChanged = Math.abs(rect.width - lastWidth) >= 1
    lastWidth = rect.width
    cb({
      width: rect.width > 0 ? rect.width : FALLBACK_VIEWPORT.width,
      height: rect.height > 0 ? rect.height : FALLBACK_VIEWPORT.height,
    })
    if (widthChanged) {
      instance.measure()
    }
  }

  emit()

  if (typeof ResizeObserver === "undefined") return
  const observer = new ResizeObserver(() => {
    emit()
  })
  observer.observe(el)
  return () => observer.disconnect()
}

type VirtualMediaGridProps<T> = {
  items: readonly T[]
  columns: number
  gap?: number
  estimateRowHeight: (columnWidth: number) => number
  getItemKey: (item: T) => string
  onViewportWindowItems?: (windowItems: readonly T[]) => void
  renderItem: (item: T, index: number) => ReactNode
  overscan?: number
  scrollKey?: string
  layoutKey?: string
}

export const VirtualMediaGrid = <T,>({
  items,
  columns,
  gap = 8,
  estimateRowHeight,
  getItemKey,
  onViewportWindowItems,
  renderItem,
  overscan = 4,
  scrollKey,
  layoutKey,
}: VirtualMediaGridProps<T>) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const safeColumns = Math.max(1, columns)
  const rowCount = Math.ceil(items.length / safeColumns)

  const computeEstimatedRowHeight = useCallback(() => {
    const containerWidth = scrollRef.current?.clientWidth || 0
    const effectiveWidth =
      containerWidth > 0 ? containerWidth : FALLBACK_VIEWPORT.width
    const colWidth = Math.max(
      80,
      (effectiveWidth - gap * (safeColumns - 1)) / safeColumns
    )
    return estimateRowHeight(colWidth)
  }, [estimateRowHeight, gap, safeColumns])

  useEffect(() => {
    if (scrollKey !== undefined && scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [scrollKey])

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => computeEstimatedRowHeight() + gap,
    overscan,
    isScrollingResetDelay: 100,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const height = element.getBoundingClientRect().height
      return (height > 0 ? height : computeEstimatedRowHeight()) + gap
    },
  })

  useEffect(() => {
    void safeColumns
    void layoutKey
    virtualizer.measure()
  }, [layoutKey, safeColumns, virtualizer])

  const virtualRows = virtualizer.getVirtualItems()
  const firstRow = virtualRows[0]
  const lastRow = virtualRows[virtualRows.length - 1]
  const visibleStartIndex = firstRow ? firstRow.index * safeColumns : -1
  const visibleEndIndex = lastRow
    ? Math.min(items.length - 1, (lastRow.index + 1) * safeColumns - 1)
    : -1

  useViewportWindowItems({
    items,
    startIndex: visibleStartIndex,
    endIndex: visibleEndIndex,
    isScrolling: virtualizer.isScrolling,
    onViewportWindowItems,
  })

  return (
    <MediaThumbPausedContext.Provider value={virtualizer.isScrolling}>
      <div
        ref={scrollRef}
        data-virtual-scroll="grid"
        className="min-h-0 flex-1 overflow-y-auto px-0.5"
      >
        <div
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const startIndex = virtualRow.index * safeColumns
            const rowItems = items.slice(startIndex, startIndex + safeColumns)
            return (
              <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className="grid"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                  gridTemplateColumns: `repeat(${safeColumns}, minmax(0, 1fr))`,
                  gap: `${gap}px`,
                }}
              >
                {rowItems.map((item, colIndex) => (
                  <Fragment key={getItemKey(item)}>
                    {renderItem(item, startIndex + colIndex)}
                  </Fragment>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </MediaThumbPausedContext.Provider>
  )
}

export type MediaDirectoryGroup<T> = {
  dirPath: string
  title: string
  subtitle: string
  items: readonly T[]
}

type VirtualDirectoryEntry<T> =
  | {
      type: "header"
      key: string
      group: MediaDirectoryGroup<T>
      isFirst: boolean
    }
  | {
      type: "row"
      key: string
      items: readonly T[]
      startIndex: number
      endIndex: number
    }

const DirectoryGroupHeader = ({
  title,
  subtitle,
  count,
  onRefresh,
  onUpdateData,
  updating = false,
  onGenerateVideoSamples,
  generatingSamples = false,
  onRecycle,
  onPermanentDelete,
  deleteDisabled = false,
}: {
  title: string
  subtitle: string
  count: number
  onRefresh?: () => void
  onUpdateData?: () => void
  updating?: boolean
  onGenerateVideoSamples?: () => void
  generatingSamples?: boolean
  onRecycle?: () => void
  onPermanentDelete?: () => void
  deleteDisabled?: boolean
}) => {
  const hasDeleteActions = Boolean(onRecycle || onPermanentDelete)
  const hasMenu = Boolean(
    onRefresh || onUpdateData || onGenerateVideoSamples || hasDeleteActions
  )
  const headerRow = (
    <div
      title={subtitle}
      className="flex items-start justify-between gap-2 rounded-md border bg-muted/40 px-3 py-1.5"
    >
      <div className="flex min-w-0 items-start gap-2">
        <Folder
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="break-all text-xs font-semibold leading-snug">
          {title}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Badge variant="secondary" className="shrink-0 text-[11px]">
          {count} 项
        </Badge>
        {hasMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`目录 ${title} 更多操作`}
                />
              }
            >
              <MoreHorizontal className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <MediaDirectoryDropdownMenuItems
                onRefresh={onRefresh}
                onUpdateData={onUpdateData}
                updating={updating}
                onGenerateVideoSamples={onGenerateVideoSamples}
                generatingSamples={generatingSamples}
                onRecycle={onRecycle}
                onPermanentDelete={onPermanentDelete}
                deleteDisabled={deleteDisabled}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  )

  if (!hasMenu) return headerRow

  return (
    <ContextMenu>
      <ContextMenuTrigger>{headerRow}</ContextMenuTrigger>
      <ContextMenuContent>
        <MediaDirectoryContextMenuItems
          onRefresh={onRefresh}
          onUpdateData={onUpdateData}
          updating={updating}
          onGenerateVideoSamples={onGenerateVideoSamples}
          generatingSamples={generatingSamples}
          onRecycle={onRecycle}
          onPermanentDelete={onPermanentDelete}
          deleteDisabled={deleteDisabled}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

type VirtualMediaDirectoryGridProps<T> = {
  groups: readonly MediaDirectoryGroup<T>[]
  columns: number
  gap?: number
  estimateRowHeight: (columnWidth: number) => number
  getItemKey: (item: T) => string
  renderItem: (item: T) => ReactNode
  onRefreshDirectory?: (group: MediaDirectoryGroup<T>) => void
  onUpdateDirectoryData?: (group: MediaDirectoryGroup<T>) => void
  updatingDirPath?: string | null
  onGenerateDirectoryVideoSamples?: (group: MediaDirectoryGroup<T>) => void
  generatingSamplesDirPath?: string | null
  onDeleteDirectory?: (
    group: MediaDirectoryGroup<T>,
    permanent: boolean
  ) => void
  canDeleteDirectory?: (group: MediaDirectoryGroup<T>) => boolean
  overscan?: number
  scrollKey?: string
  layoutKey?: string
  onViewportWindowItems?: (windowItems: readonly T[]) => void
}

export const VirtualMediaDirectoryGrid = <T,>({
  groups,
  columns,
  gap = 8,
  estimateRowHeight,
  getItemKey,
  onViewportWindowItems,
  renderItem,
  onRefreshDirectory,
  onUpdateDirectoryData,
  updatingDirPath,
  onGenerateDirectoryVideoSamples,
  generatingSamplesDirPath,
  onDeleteDirectory,
  canDeleteDirectory,
  overscan = 4,
  scrollKey,
  layoutKey,
}: VirtualMediaDirectoryGridProps<T>) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const safeColumns = Math.max(1, columns)

  const { entries, flatItems } = useMemo<{
    entries: VirtualDirectoryEntry<T>[]
    flatItems: T[]
  }>(() => {
    const list: VirtualDirectoryEntry<T>[] = []
    const flattened: T[] = []
    for (const group of groups) {
      if (group.items.length === 0) continue
      list.push({
        type: "header",
        key: `header:${group.dirPath}`,
        group,
        isFirst: list.length === 0,
      })
      for (let i = 0; i < group.items.length; i += safeColumns) {
        const rowItems = group.items.slice(i, i + safeColumns)
        const startIndex = flattened.length
        flattened.push(...rowItems)
        list.push({
          type: "row",
          key: `row:${group.dirPath}:${i}`,
          items: rowItems,
          startIndex,
          endIndex: flattened.length - 1,
        })
      }
    }
    return { entries: list, flatItems: flattened }
  }, [groups, safeColumns])

  const computeEstimatedRowHeight = useCallback(() => {
    const containerWidth = scrollRef.current?.clientWidth || 0
    const effectiveWidth =
      containerWidth > 0 ? containerWidth : FALLBACK_VIEWPORT.width
    const colWidth = Math.max(
      80,
      (effectiveWidth - gap * (safeColumns - 1)) / safeColumns
    )
    return estimateRowHeight(colWidth)
  }, [estimateRowHeight, gap, safeColumns])

  useEffect(() => {
    if (scrollKey !== undefined && scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [scrollKey])

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const entry = entries[index]
      if (entry?.type === "header") {
        return entry.isFirst ? 44 : 56
      }
      return computeEstimatedRowHeight() + gap
    },
    overscan,
    isScrollingResetDelay: 100,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const index = Number(element.getAttribute("data-index"))
      const entry = entries[index]
      const height = element.getBoundingClientRect().height
      if (entry?.type === "header") {
        return height > 0 ? height : entry.isFirst ? 44 : 56
      }
      return (height > 0 ? height : computeEstimatedRowHeight()) + gap
    },
  })

  useEffect(() => {
    void safeColumns
    void layoutKey
    void entries.length
    virtualizer.measure()
  }, [entries.length, layoutKey, safeColumns, virtualizer])

  const virtualRows = virtualizer.getVirtualItems()
  let visibleStartIndex = -1
  let visibleEndIndex = -1
  for (const virtualRow of virtualRows) {
    const entry = entries[virtualRow.index]
    if (entry?.type === "row") {
      if (visibleStartIndex === -1) visibleStartIndex = entry.startIndex
      visibleEndIndex = entry.endIndex
    }
  }

  useViewportWindowItems({
    items: flatItems,
    startIndex: visibleStartIndex,
    endIndex: visibleEndIndex,
    isScrolling: virtualizer.isScrolling,
    onViewportWindowItems,
  })

  return (
    <MediaThumbPausedContext.Provider value={virtualizer.isScrolling}>
      <div
        ref={scrollRef}
        data-virtual-scroll="folders"
        className="min-h-0 flex-1 overflow-y-auto px-0.5"
      >
        <div
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const entry = entries[virtualRow.index]
            if (!entry) return null
            if (entry.type === "header") {
              return (
                <div
                  key={entry.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={entry.isFirst ? "pb-2" : "pt-4 pb-2"}
                >
                  <DirectoryGroupHeader
                    title={entry.group.title}
                    subtitle={entry.group.subtitle}
                    count={entry.group.items.length}
                    onRefresh={
                      onRefreshDirectory
                        ? () => onRefreshDirectory(entry.group)
                        : undefined
                    }
                    onUpdateData={
                      onUpdateDirectoryData
                        ? () => onUpdateDirectoryData(entry.group)
                        : undefined
                    }
                    updating={Boolean(
                      updatingDirPath && updatingDirPath === entry.group.dirPath
                    )}
                    onGenerateVideoSamples={
                      onGenerateDirectoryVideoSamples
                        ? () => onGenerateDirectoryVideoSamples(entry.group)
                        : undefined
                    }
                    generatingSamples={Boolean(
                      generatingSamplesDirPath &&
                        generatingSamplesDirPath === entry.group.dirPath
                    )}
                    onRecycle={
                      onDeleteDirectory
                        ? () => onDeleteDirectory(entry.group, false)
                        : undefined
                    }
                    onPermanentDelete={
                      onDeleteDirectory
                        ? () => onDeleteDirectory(entry.group, true)
                        : undefined
                    }
                    deleteDisabled={
                      canDeleteDirectory
                        ? !canDeleteDirectory(entry.group)
                        : false
                    }
                  />
                </div>
              )
            }

            return (
              <div
                key={entry.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className="grid"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                  gridTemplateColumns: `repeat(${safeColumns}, minmax(0, 1fr))`,
                  gap: `${gap}px`,
                }}
              >
                {entry.items.map((item) => (
                  <Fragment key={getItemKey(item)}>{renderItem(item)}</Fragment>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </MediaThumbPausedContext.Provider>
  )
}

type VirtualMediaListProps<T> = {
  items: readonly T[]
  estimateItemHeight: number
  getItemKey: (item: T) => string
  onViewportWindowItems?: (windowItems: readonly T[]) => void
  renderItem: (item: T, index: number) => ReactNode
  overscan?: number
  scrollKey?: string
}

export const VirtualMediaList = <T,>({
  items,
  estimateItemHeight,
  getItemKey,
  onViewportWindowItems,
  renderItem,
  overscan = 8,
  scrollKey,
}: VirtualMediaListProps<T>) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (scrollKey !== undefined && scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [scrollKey])

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateItemHeight,
    overscan,
    isScrollingResetDelay: 100,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const height = element.getBoundingClientRect().height
      return height > 0 ? height : estimateItemHeight
    },
  })

  const virtualItems = virtualizer.getVirtualItems()
  const visibleStartIndex = virtualItems[0]?.index ?? -1
  const visibleEndIndex = virtualItems[virtualItems.length - 1]?.index ?? -1

  useViewportWindowItems({
    items,
    startIndex: visibleStartIndex,
    endIndex: visibleEndIndex,
    isScrolling: virtualizer.isScrolling,
    onViewportWindowItems,
  })

  return (
    <MediaThumbPausedContext.Provider value={virtualizer.isScrolling}>
      <div
        ref={scrollRef}
        data-virtual-scroll="list"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <ul
          className="relative w-full overflow-hidden rounded-md border"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualItems.map((virtualItem) => {
            const item = items[virtualItem.index]
            if (!item) return null
            return (
              <li
                key={getItemKey(item)}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
                className={
                  virtualItem.index < items.length - 1 ? "border-b" : undefined
                }
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualItem.start}px)`,
                }}
              >
                {renderItem(item, virtualItem.index)}
              </li>
            )
          })}
        </ul>
      </div>
    </MediaThumbPausedContext.Provider>
  )
}

type VirtualDirectoryListEntry<T> =
  | {
      type: "header"
      key: string
      group: MediaDirectoryGroup<T>
      isFirst: boolean
    }
  | {
      type: "item"
      key: string
      item: T
      flatIndex: number
      indexInGroup: number
      isFirstInGroup: boolean
      isLastInGroup: boolean
    }

type VirtualMediaDirectoryListProps<T> = {
  groups: readonly MediaDirectoryGroup<T>[]
  estimateItemHeight: number
  getItemKey: (item: T) => string
  onViewportWindowItems?: (windowItems: readonly T[]) => void
  renderItem: (item: T, index: number) => ReactNode
  onRefreshDirectory?: (group: MediaDirectoryGroup<T>) => void
  onUpdateDirectoryData?: (group: MediaDirectoryGroup<T>) => void
  updatingDirPath?: string | null
  onGenerateDirectoryVideoSamples?: (group: MediaDirectoryGroup<T>) => void
  generatingSamplesDirPath?: string | null
  onDeleteDirectory?: (
    group: MediaDirectoryGroup<T>,
    permanent: boolean
  ) => void
  canDeleteDirectory?: (group: MediaDirectoryGroup<T>) => boolean
  overscan?: number
  scrollKey?: string
}

export const VirtualMediaDirectoryList = <T,>({
  groups,
  estimateItemHeight,
  getItemKey,
  onViewportWindowItems,
  renderItem,
  onRefreshDirectory,
  onUpdateDirectoryData,
  updatingDirPath,
  onGenerateDirectoryVideoSamples,
  generatingSamplesDirPath,
  onDeleteDirectory,
  canDeleteDirectory,
  overscan = 8,
  scrollKey,
}: VirtualMediaDirectoryListProps<T>) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const { entries, flatItems } = useMemo<{
    entries: VirtualDirectoryListEntry<T>[]
    flatItems: T[]
  }>(() => {
    const list: VirtualDirectoryListEntry<T>[] = []
    const flattened: T[] = []
    for (const group of groups) {
      if (group.items.length === 0) continue
      list.push({
        type: "header",
        key: `header:${group.dirPath}`,
        group,
        isFirst: list.length === 0,
      })
      group.items.forEach((item, indexInGroup) => {
        const flatIndex = flattened.length
        flattened.push(item)
        list.push({
          type: "item",
          key: getItemKey(item),
          item,
          flatIndex,
          indexInGroup,
          isFirstInGroup: indexInGroup === 0,
          isLastInGroup: indexInGroup === group.items.length - 1,
        })
      })
    }
    return { entries: list, flatItems: flattened }
  }, [getItemKey, groups])

  useEffect(() => {
    if (scrollKey !== undefined && scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [scrollKey])

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const entry = entries[index]
      if (entry?.type === "header") {
        return entry.isFirst ? 44 : 56
      }
      return estimateItemHeight
    },
    overscan,
    isScrollingResetDelay: 100,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const index = Number(element.getAttribute("data-index"))
      const entry = entries[index]
      const height = element.getBoundingClientRect().height
      if (entry?.type === "header") {
        return height > 0 ? height : entry.isFirst ? 44 : 56
      }
      return height > 0 ? height : estimateItemHeight
    },
  })

  useEffect(() => {
    void entries.length
    virtualizer.measure()
  }, [entries.length, virtualizer])

  const virtualItems = virtualizer.getVirtualItems()
  let visibleStartIndex = -1
  let visibleEndIndex = -1
  for (const virtualItem of virtualItems) {
    const entry = entries[virtualItem.index]
    if (entry?.type === "item") {
      if (visibleStartIndex === -1) visibleStartIndex = entry.flatIndex
      visibleEndIndex = entry.flatIndex
    }
  }

  useViewportWindowItems({
    items: flatItems,
    startIndex: visibleStartIndex,
    endIndex: visibleEndIndex,
    isScrolling: virtualizer.isScrolling,
    onViewportWindowItems,
  })

  return (
    <MediaThumbPausedContext.Provider value={virtualizer.isScrolling}>
      <div
        ref={scrollRef}
        data-virtual-scroll="list-folders"
        className="min-h-0 flex-1 overflow-y-auto px-0.5"
      >
        <ul
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualItems.map((virtualItem) => {
            const entry = entries[virtualItem.index]
            if (!entry) return null
            if (entry.type === "header") {
              return (
                <li
                  key={entry.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  className={entry.isFirst ? "pb-2" : "pt-4 pb-2"}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <DirectoryGroupHeader
                    title={entry.group.title}
                    subtitle={entry.group.subtitle}
                    count={entry.group.items.length}
                    onRefresh={
                      onRefreshDirectory
                        ? () => onRefreshDirectory(entry.group)
                        : undefined
                    }
                    onUpdateData={
                      onUpdateDirectoryData
                        ? () => onUpdateDirectoryData(entry.group)
                        : undefined
                    }
                    updating={Boolean(
                      updatingDirPath && updatingDirPath === entry.group.dirPath
                    )}
                    onGenerateVideoSamples={
                      onGenerateDirectoryVideoSamples
                        ? () => onGenerateDirectoryVideoSamples(entry.group)
                        : undefined
                    }
                    generatingSamples={Boolean(
                      generatingSamplesDirPath &&
                        generatingSamplesDirPath === entry.group.dirPath
                    )}
                    onRecycle={
                      onDeleteDirectory
                        ? () => onDeleteDirectory(entry.group, false)
                        : undefined
                    }
                    onPermanentDelete={
                      onDeleteDirectory
                        ? () => onDeleteDirectory(entry.group, true)
                        : undefined
                    }
                    deleteDisabled={
                      canDeleteDirectory
                        ? !canDeleteDirectory(entry.group)
                        : false
                    }
                  />
                </li>
              )
            }

            const borderClasses = [
              "border-x",
              entry.isFirstInGroup ? "rounded-t-md border-t" : "",
              entry.isLastInGroup ? "rounded-b-md border-b" : "border-b",
            ]
              .filter(Boolean)
              .join(" ")

            return (
              <li
                key={entry.key}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
                className={borderClasses}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualItem.start}px)`,
                }}
              >
                {renderItem(entry.item, entry.indexInGroup)}
              </li>
            )
          })}
        </ul>
      </div>
    </MediaThumbPausedContext.Provider>
  )
}
