/**
 * Pi 页面无副作用视图派生（SSOT）。
 *
 * 从权威 PiState 实时投影各语义组件的可见性、禁用态、加载态、确认框状态与衍生计算值。
 */

import {
  type BenchmarkTarget,
  getAllBenchmarkTargets,
  getBusyBenchmarkKeys,
  isAssistantSelectionValid,
  isLabBusy,
  isLabTimedOut,
  isPiSettingsValid,
} from "./piMachine"
import {
  filterProvidersByKeyword,
  type PiBenchmarkRecord,
  type PiProviderEntry,
  type PiTab,
  type PiThinkingLevel,
  resolveEffectiveThinking,
} from "./protocol"
import { PI_LIMITS } from "./storage"
import type { PiState } from "./types"

export type PiView = {
  readonly activeTab: PiTab
  readonly visibleProviders: readonly PiProviderEntry[]
  readonly allBenchmarkTargets: readonly BenchmarkTarget[]
  readonly busyBenchmarkKeys: readonly string[]
  readonly effectiveThinking: PiThinkingLevel
  readonly labBusy: boolean
  readonly labTimedOut: boolean
  readonly assistantSelectionValid: boolean
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly PiTabNav: {
    readonly activeTab: PiTab
  }
  readonly ModelsToolbar: {
    readonly visible: boolean
  }
  readonly ProviderSearchInput: {
    readonly visible: boolean
    readonly keyword: string
  }
  readonly ProviderViewToggleButton: {
    readonly visible: boolean
    readonly view: "card" | "row"
  }
  readonly BenchmarkAllButton: {
    readonly visible: boolean
    readonly targetCount: number
    readonly busy: boolean
    readonly disabled: boolean
    readonly confirmOpen: boolean
  }
  readonly AddProviderButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly ProviderListRegion: {
    readonly visible: boolean
    readonly empty: boolean
    readonly noMatch: boolean
    readonly view: "card" | "row"
    readonly visibleCount: number
    readonly totalCount: number
  }
  readonly BenchmarkHistoryPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly count: number
    readonly latestRecords: readonly PiBenchmarkRecord[]
  }
  readonly PiSettingsPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly dirty: boolean
    readonly valid: boolean
    readonly saveError: string | null
  }
  readonly SavePiSettingsButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly ProbeLabPanel: {
    readonly visible: boolean
    readonly active: boolean
  }
  readonly PlaygroundHistoryPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly chatRunCount: number
  }
  readonly AiAssistantSettingsPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly selectionValid: boolean
    readonly saveError: string | null
  }
  readonly SaveAiAssistantSettingsButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly LabSubmitButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly LabCancelButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly LabClearSessionButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly LabProgressBanner: {
    readonly visible: boolean
    readonly timedOut: boolean
    readonly completedSamples: number
    readonly totalSamples: number
    readonly remainSeconds: number
  }
  readonly ProviderDraftDialog: {
    readonly open: boolean
    readonly mode: "create" | "edit" | null
    readonly editingId: string | null
    readonly submitting: boolean
    readonly canSave: boolean
    readonly canDismiss: boolean
    readonly error: string | null
  }
  readonly ModelDraftDialog: {
    readonly open: boolean
    readonly editingModelId: string | null
    readonly providerId: string | null
    readonly submitting: boolean
    readonly canSubmit: boolean
    readonly canDismiss: boolean
    readonly error: string | null
  }
  readonly DeleteProviderConfirmDialog: {
    readonly open: boolean
    readonly targetProviderId: string | null
    readonly deleting: boolean
    readonly canDismiss: boolean
    readonly error: string | null
  }
  readonly DeleteModelConfirmDialog: {
    readonly open: boolean
    readonly providerId: string | null
    readonly modelId: string | null
    readonly deleting: boolean
    readonly canDismiss: boolean
    readonly error: string | null
  }
  readonly PlaygroundDrawerSheet: {
    readonly open: boolean
    readonly providerId: string | null
    readonly modelId: string | null
    readonly runId: string | null
  }
}

export const derivePiView = (state: PiState): PiView => {
  const visibleProviders = filterProvidersByKeyword(
    state.providers,
    state.providerKeyword
  )
  const allBenchmarkTargets = getAllBenchmarkTargets(state.providers)
  const busySet = getBusyBenchmarkKeys(state)
  const busyBenchmarkKeys = [...busySet].sort()

  const selectedProvider = state.providers.find(
    (entry) => entry.id === state.labProviderId
  )
  const selectedModel = selectedProvider?.models.find(
    (model) => model.id === state.labModelId
  )
  const effectiveThinking = resolveEffectiveThinking(
    state.labThinking,
    selectedModel?.thinkingLevelMap
  )

  const labBusy = isLabBusy(state)
  const labTimedOut = isLabTimedOut(state)
  const labActive =
    state.activeTab === "probe" || state.overlay.kind === "playgroundDrawer"
  const staleMs = state.labActiveRun
    ? Math.max(0, state.nowMs - state.labActiveRun.updatedAt)
    : 0
  const remainSeconds = Math.max(
    0,
    Math.ceil((PI_LIMITS.labStaleLimitMs - staleMs) / 1000)
  )

  const piSettingsValid = isPiSettingsValid(state)
  const assistantSelectionValid = isAssistantSelectionValid(state)
  const piSettingsDirty = state.piSettingsDraft !== null

  const chatRuns = state.labRuns.filter((run) => run.mode === "chat")

  const providerDraftOpen = state.overlay.kind === "providerDraft"
  const modelDraftOpen = state.overlay.kind === "modelDraft"
  const deleteProviderOpen = state.overlay.kind === "deleteProvider"
  const deleteModelOpen = state.overlay.kind === "deleteModel"
  const playgroundDrawerOpen = state.overlay.kind === "playgroundDrawer"
  const benchmarkAllConfirmOpen = state.overlay.kind === "benchmarkAllConfirm"

  const isModelsTab = state.activeTab === "models"

  return {
    activeTab: state.activeTab,
    visibleProviders,
    allBenchmarkTargets,
    busyBenchmarkKeys,
    effectiveThinking,
    labBusy,
    labTimedOut,
    assistantSelectionValid,
    PageHeaderRegion: {
      loading: state.modelsStatus === "loading",
    },
    PiTabNav: {
      activeTab: state.activeTab,
    },
    ModelsToolbar: {
      visible: isModelsTab,
    },
    ProviderSearchInput: {
      visible: isModelsTab,
      keyword: state.providerKeyword,
    },
    ProviderViewToggleButton: {
      visible: isModelsTab,
      view: state.providerView,
    },
    BenchmarkAllButton: {
      visible: isModelsTab,
      targetCount: allBenchmarkTargets.length,
      busy: busyBenchmarkKeys.length > 0,
      disabled:
        allBenchmarkTargets.length === 0 || busyBenchmarkKeys.length > 0,
      confirmOpen: benchmarkAllConfirmOpen,
    },
    AddProviderButton: {
      visible: isModelsTab,
      disabled: false,
    },
    ProviderListRegion: {
      visible: isModelsTab,
      empty: state.providers.length === 0,
      noMatch: state.providers.length > 0 && visibleProviders.length === 0,
      view: state.providerView,
      visibleCount: visibleProviders.length,
      totalCount: state.providers.length,
    },
    BenchmarkHistoryPanel: {
      visible: state.activeTab === "history",
      loading: state.benchmarksStatus === "loading",
      count: state.benchmarks.length,
      latestRecords: state.benchmarks,
    },
    PiSettingsPanel: {
      visible: state.activeTab === "settings",
      loading:
        state.piSettingsStatus === "loading" ||
        state.modelsStatus === "loading",
      dirty: piSettingsDirty,
      valid: piSettingsValid,
      saveError: state.piSettingsSaveError,
    },
    SavePiSettingsButton: {
      visible: state.activeTab === "settings",
      busy: state.piSettingsSaving,
      disabled: state.piSettingsSaving || !piSettingsValid,
    },
    ProbeLabPanel: {
      visible: state.activeTab === "probe",
      active: state.activeTab === "probe",
    },
    PlaygroundHistoryPanel: {
      visible: state.activeTab === "chat",
      loading: state.labRunsStatus === "loading",
      chatRunCount: chatRuns.length,
    },
    AiAssistantSettingsPanel: {
      visible: state.activeTab === "assistant",
      loading:
        state.assistantStatus === "loading" || state.modelsStatus === "loading",
      selectionValid: assistantSelectionValid,
      saveError: state.assistantSaveError,
    },
    SaveAiAssistantSettingsButton: {
      visible: state.activeTab === "assistant",
      busy: state.assistantSaving,
      disabled:
        state.assistantSaving ||
        !assistantSelectionValid ||
        state.assistantStatus !== "ready",
    },
    LabSubmitButton: {
      visible: labActive,
      busy: state.labSubmitting || labBusy,
      disabled: labBusy || state.labSubmitting,
    },
    LabCancelButton: {
      visible: labActive,
      busy: state.labCancelling,
      disabled: !labBusy || state.labCancelling,
    },
    LabClearSessionButton: {
      visible: labActive,
      busy: state.labClearing,
      disabled: labBusy || state.labClearing,
    },
    LabProgressBanner: {
      visible: labActive && labBusy,
      timedOut: labTimedOut,
      completedSamples: state.labActiveRun?.samples.length ?? 0,
      totalSamples: state.labMode === "probe" ? 4 : 1,
      remainSeconds,
    },
    ProviderDraftDialog: {
      open: providerDraftOpen,
      mode:
        state.overlay.kind === "providerDraft"
          ? state.overlay.editingId === null
            ? "create"
            : "edit"
          : null,
      editingId:
        state.overlay.kind === "providerDraft" ? state.overlay.editingId : null,
      submitting:
        state.overlay.kind === "providerDraft"
          ? state.overlay.submitting
          : false,
      canSave: state.modelsStatus === "ready" && state.modelsSignature !== null,
      canDismiss:
        state.overlay.kind !== "providerDraft" || !state.overlay.submitting,
      error:
        state.overlay.kind === "providerDraft" ? state.overlay.error : null,
    },
    ModelDraftDialog: {
      open: modelDraftOpen,
      editingModelId:
        state.overlay.kind === "modelDraft"
          ? state.overlay.draft.editingModelId
          : null,
      providerId:
        state.overlay.kind === "modelDraft"
          ? state.overlay.draft.providerId
          : null,
      submitting:
        state.overlay.kind === "modelDraft" ? state.overlay.submitting : false,
      canSubmit:
        state.overlay.kind === "modelDraft" &&
        !state.overlay.submitting &&
        (state.overlay.draft.json.trim() !== "" ||
          state.overlay.draft.id.trim() !== ""),
      canDismiss:
        state.overlay.kind !== "modelDraft" || !state.overlay.submitting,
      error: state.overlay.kind === "modelDraft" ? state.overlay.error : null,
    },
    DeleteProviderConfirmDialog: {
      open: deleteProviderOpen,
      targetProviderId:
        state.overlay.kind === "deleteProvider"
          ? state.overlay.providerId
          : null,
      deleting:
        state.overlay.kind === "deleteProvider"
          ? state.overlay.deleting
          : false,
      canDismiss:
        state.overlay.kind !== "deleteProvider" || !state.overlay.deleting,
      error:
        state.overlay.kind === "deleteProvider" ? state.overlay.error : null,
    },
    DeleteModelConfirmDialog: {
      open: deleteModelOpen,
      providerId:
        state.overlay.kind === "deleteModel" ? state.overlay.providerId : null,
      modelId:
        state.overlay.kind === "deleteModel" ? state.overlay.modelId : null,
      deleting:
        state.overlay.kind === "deleteModel" ? state.overlay.deleting : false,
      canDismiss:
        state.overlay.kind !== "deleteModel" || !state.overlay.deleting,
      error: state.overlay.kind === "deleteModel" ? state.overlay.error : null,
    },
    PlaygroundDrawerSheet: {
      open: playgroundDrawerOpen,
      providerId:
        state.overlay.kind === "playgroundDrawer"
          ? state.overlay.target.provider
          : null,
      modelId:
        state.overlay.kind === "playgroundDrawer"
          ? state.overlay.target.model
          : null,
      runId:
        state.overlay.kind === "playgroundDrawer"
          ? (state.overlay.target.runId ?? null)
          : null,
    },
  }
}
