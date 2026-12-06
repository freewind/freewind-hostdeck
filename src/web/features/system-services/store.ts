import type { ServiceDomain, ServiceState } from "@shared/api-contract"
import { subscribeActiveHostId } from "@shared/client-api"
import { create } from "zustand"

export type StateFilter = "all" | ServiceState
export type ScopeFilter = "all" | "mine" | "writable" | "system"
export type ServiceSortBy = "smart" | "name" | "state"
export type InspectorTab = "overview" | "logs" | "plist"

export type InspectedServiceTarget = {
  filePath: string
  label: string
  domain: ServiceDomain
  tab: InspectorTab
}

type SystemServicesLocalState = {
  inspected: InspectedServiceTarget | null
  keyword: string
  stateFilter: StateFilter
  scopeFilter: ScopeFilter
  sortBy: ServiceSortBy

  openInspector: (
    target: { filePath: string; label: string; domain: ServiceDomain },
    tab?: InspectorTab
  ) => void
  toggleInspector: (target: {
    filePath: string
    label: string
    domain: ServiceDomain
  }) => void
  setInspectorTab: (tab: InspectorTab) => void
  closeInspector: () => void
  setKeyword: (keyword: string) => void
  setStateFilter: (filter: StateFilter) => void
  setScopeFilter: (filter: ScopeFilter) => void
  setSortBy: (sortBy: ServiceSortBy) => void
}

export const useSystemServicesLocalStore = create<SystemServicesLocalState>(
  (set) => ({
    inspected: null,
    keyword: "",
    stateFilter: "all",
    scopeFilter: "all",
    sortBy: "smart",

    openInspector: (target, tab = "overview") =>
      set((state) => {
        if (
          state.inspected?.filePath === target.filePath &&
          state.inspected.tab === tab
        ) {
          return { inspected: null }
        }
        return {
          inspected: {
            filePath: target.filePath,
            label: target.label,
            domain: target.domain,
            tab,
          },
        }
      }),
    toggleInspector: (target) =>
      set((state) =>
        state.inspected?.filePath === target.filePath
          ? { inspected: null }
          : {
              inspected: {
                filePath: target.filePath,
                label: target.label,
                domain: target.domain,
                tab: "overview",
              },
            }
      ),
    setInspectorTab: (tab) =>
      set((state) =>
        state.inspected ? { inspected: { ...state.inspected, tab } } : state
      ),
    closeInspector: () => set({ inspected: null }),
    setKeyword: (keyword) => set({ keyword }),
    setStateFilter: (stateFilter) => set({ stateFilter }),
    setScopeFilter: (scopeFilter) => set({ scopeFilter }),
    setSortBy: (sortBy) => set({ sortBy }),
  })
)

subscribeActiveHostId(() => {
  useSystemServicesLocalStore.setState({ inspected: null })
})
