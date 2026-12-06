import { applyRangeSelection } from "@shared/media"
import { useCallback, useMemo, useState } from "react"

export type MediaSelectOptions = {
  shiftKey?: boolean
  metaOrCtrlKey?: boolean
  /** 勾选框等显式多选入口：始终按开关单个或 Shift 范围处理。 */
  forceMulti?: boolean
}

export const useMediaSelection = (orderedIds: string[]) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [anchorId, setAnchorId] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)

  const orderedSet = useMemo(() => new Set(orderedIds), [orderedIds])

  const visibleSelectedIds = useMemo(
    () => selectedIds.filter((id) => orderedSet.has(id)),
    [selectedIds, orderedSet]
  )

  const selectedSet = useMemo(
    () => new Set(visibleSelectedIds),
    [visibleSelectedIds]
  )

  const toggleItem = useCallback(
    (id: string, opts: MediaSelectOptions = {}) => {
      const result = applyRangeSelection({
        orderedIds,
        selectedIds: visibleSelectedIds,
        anchorId,
        targetId: id,
        shiftKey: Boolean(opts.shiftKey),
        toggleKey: Boolean(
          opts.forceMulti || opts.metaOrCtrlKey || selectionMode
        ),
      })
      setSelectedIds(result.selectedIds)
      setAnchorId(result.anchorId)
    },
    [anchorId, orderedIds, selectionMode, visibleSelectedIds]
  )

  const selectAll = useCallback(() => {
    setSelectedIds(orderedIds)
    setAnchorId(orderedIds[0] ?? null)
  }, [orderedIds])

  const clearSelection = useCallback(() => {
    setSelectedIds([])
    setAnchorId(null)
  }, [])

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((prev) => !prev)
  }, [])

  return {
    selectedIds: visibleSelectedIds,
    selectedSet,
    selectionMode,
    toggleSelectionMode,
    toggleItem,
    selectAll,
    clearSelection,
  }
}
