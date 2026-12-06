/**
 * Sidebar 纯函数状态机与视图派生（SSOT）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  clampSidebarWidth,
  filterSidebarItems,
  SIDEBAR_GROUPS,
  SIDEBAR_ITEMS,
  SIDEBAR_LIMITS,
  type SidebarGroupId,
  type SidebarNavItemSpec,
} from "./storage"

export type SidebarState = {
  readonly open: boolean
  readonly widthPx: number
  readonly searchQuery: string
  readonly collapsedGroups: readonly SidebarGroupId[]
  readonly activeFeature: string
}

export type SidebarEvent =
  | { readonly type: "SET_OPEN"; readonly open: boolean }
  | { readonly type: "TOGGLE_OPEN" }
  | { readonly type: "SET_WIDTH"; readonly widthPx: number }
  | { readonly type: "SET_SEARCH"; readonly query: string }
  | { readonly type: "CLEAR_SEARCH" }
  | { readonly type: "TOGGLE_GROUP"; readonly group: SidebarGroupId }
  | { readonly type: "SELECT_FEATURE"; readonly feature: string }

export const createInitialSidebarState = (
  overrides?: Partial<SidebarState>
): SidebarState => ({
  open: true,
  widthPx: SIDEBAR_LIMITS.defaultWidthPx,
  searchQuery: "",
  collapsedGroups: SIDEBAR_GROUPS.filter((g) => !g.defaultOpen).map(
    (g) => g.id
  ),
  activeFeature: "overview",
  ...overrides,
})

export const transitionSidebar = createStateTable<
  SidebarState,
  SidebarEvent,
  "ready"
>({
  getMode: () => "ready",
  states: {
    ready: {
      SET_OPEN: (state, event) =>
        state.open === event.open ? state : { ...state, open: event.open },
      TOGGLE_OPEN: (state) => ({ ...state, open: !state.open }),
      SET_WIDTH: (state, event) => {
        const nextWidth = clampSidebarWidth(event.widthPx)
        return state.widthPx === nextWidth
          ? state
          : { ...state, widthPx: nextWidth }
      },
      SET_SEARCH: (state, event) =>
        state.searchQuery === event.query
          ? state
          : { ...state, searchQuery: event.query },
      CLEAR_SEARCH: (state) =>
        state.searchQuery === "" ? state : { ...state, searchQuery: "" },
      TOGGLE_GROUP: (state, event) => {
        const spec = SIDEBAR_GROUPS.find((g) => g.id === event.group)
        if (!spec?.collapsible) return state
        const exists = state.collapsedGroups.includes(event.group)
        const next = exists
          ? state.collapsedGroups.filter((id) => id !== event.group)
          : [...state.collapsedGroups, event.group]
        return { ...state, collapsedGroups: next }
      },
      SELECT_FEATURE: (state, event) =>
        state.activeFeature === event.feature
          ? state
          : { ...state, activeFeature: event.feature },
    },
  },
})

export const createSidebarStore = (
  initial?: Partial<SidebarState>
): StateStore<SidebarState, SidebarEvent> =>
  createStore(createInitialSidebarState(initial), transitionSidebar)

export type SidebarGroupView = {
  readonly id: SidebarGroupId
  readonly label: string
  readonly collapsible: boolean
  readonly expanded: boolean
  readonly items: readonly SidebarNavItemSpec[]
}

export type SidebarView = {
  readonly open: boolean
  readonly widthPx: number
  readonly searchActive: boolean
  readonly groups: readonly SidebarGroupView[]
  readonly matchCount: number
}

export const deriveSidebarView = (state: SidebarState): SidebarView => {
  const searchActive = state.searchQuery.trim().length > 0
  const matched = filterSidebarItems(SIDEBAR_ITEMS, state.searchQuery)
  const groups: SidebarGroupView[] = []

  for (const group of SIDEBAR_GROUPS) {
    const items = matched.filter((item) => item.group === group.id)
    if (searchActive && items.length === 0) continue
    groups.push({
      id: group.id,
      label: group.label,
      collapsible: group.collapsible,
      expanded:
        searchActive ||
        !group.collapsible ||
        !state.collapsedGroups.includes(group.id),
      items,
    })
  }

  return {
    open: state.open,
    widthPx: state.widthPx,
    searchActive,
    groups,
    matchCount: matched.length,
  }
}
