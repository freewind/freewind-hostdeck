/**
 * Pi 页面纯函数状态机类型定义：State / Overlay / Event（SSOT）。
 *
 * 约定：
 * - 不存储可派生的布尔值（如 busyBenchmarkKeys、labBusy、assistantSelectionValid），
 *   统一由 derivePiView 推导。
 * - 所有弹窗、抽屉与全部测速确认浮层纳入互斥的 PiOverlay 联合类型。
 * - 只使用 `type`，禁用 `interface` 与 `enum`。
 */

import type {
  PiBenchmarkRecord,
  PiLabMode,
  PiLabRunSummary,
  PiProviderEntry,
  PiTab,
  PiThinkingLevel,
} from "./protocol"
import type { PiSettingsDocument } from "./storage"

export type PiLoadStatus = "idle" | "loading" | "ready" | "error"

export type PiProviderViewMode = "card" | "row"

export type PiThinkingOption = "__default__" | PiThinkingLevel

export type PiProviderDraft = {
  readonly providerId: string
  readonly name: string
  readonly baseUrl: string
  readonly api: string
  readonly apiKey: string
  readonly clearApiKey: boolean
  readonly modelsJson: string
}

export type PiModelDraft = {
  readonly providerId: string
  readonly editingModelId: string | null
  readonly id: string
  readonly name: string
  readonly contextWindow: string
  readonly maxTokens: string
  readonly json: string
  readonly reasoning: boolean
  readonly inputText: boolean
  readonly inputImage: boolean
  readonly thinkingLevelMapJson: string
}

export type PiSettingsDraft = {
  readonly defaultProvider: string
  readonly defaultModel: string
  readonly defaultThinkingLevel: PiThinkingLevel
  readonly theme: string
  readonly retryEnabled: boolean
  readonly maxRetries: number
  readonly baseDelayMs: number
  readonly compactionEnabled: boolean
  readonly reserveTokens: number
  readonly keepRecentTokens: number
}

export type AiAssistantSettings = {
  readonly providerId?: string
  readonly modelId?: string
  readonly thinkingLevel?: PiThinkingLevel
  readonly systemPrompt?: string
}

export type AiAssistantDraft = {
  readonly providerId: string
  readonly modelId: string
  readonly thinkingLevel: PiThinkingOption
  readonly systemPrompt: string
}

export type PiPlaygroundTarget = {
  readonly provider: string
  readonly model: string
  readonly runId?: string
}

export type PiOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "providerDraft"
      readonly editingId: string | null
      readonly draft: PiProviderDraft
      readonly submitting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "modelDraft"
      readonly draft: PiModelDraft
      readonly submitting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "deleteProvider"
      readonly providerId: string
      readonly deleting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "deleteModel"
      readonly providerId: string
      readonly modelId: string
      readonly deleting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "playgroundDrawer"
      readonly target: PiPlaygroundTarget
    }
  | { readonly kind: "benchmarkAllConfirm" }

export type PiState = {
  readonly activeTab: PiTab
  readonly nowMs: number
  /** Provider 与模型配置（models.json） */
  readonly modelsStatus: PiLoadStatus
  readonly modelsError: string | null
  readonly providers: readonly PiProviderEntry[]
  readonly modelsSignature: string | null
  readonly providerKeyword: string
  readonly providerView: PiProviderViewMode
  /** 首字测速与历史（pi_benchmark_record） */
  readonly benchmarksStatus: PiLoadStatus
  readonly benchmarksError: string | null
  readonly benchmarks: readonly PiBenchmarkRecord[]
  readonly pendingBenchmarkKeys: readonly string[]
  readonly deletingBenchmarkIds: readonly string[]
  /** Pi 全局设置（settings.json） */
  readonly piSettingsStatus: PiLoadStatus
  readonly piSettingsError: string | null
  readonly piSettings: PiSettingsDocument | null
  readonly piSettingsSignature: string | null
  readonly piSettingsDraft: PiSettingsDraft | null
  readonly piSettingsResetAll: boolean
  readonly piSettingsSaving: boolean
  readonly piSettingsSaveError: string | null
  /** 能力探测与 Playground（pi_lab_run） */
  readonly labMode: PiLabMode
  readonly labProviderId: string
  readonly labModelId: string
  readonly labSessionId: string
  readonly labPrompt: string
  readonly labSystemPrompt: string
  readonly labThinking: PiThinkingLevel
  readonly labMaxTokens: number
  readonly labTokenCandidatesText: string
  readonly labThinkingCandidatesText: string
  readonly labAdvancedOpen: boolean
  readonly labMobileView: "form" | "result"
  readonly labActiveRunId: string | null
  readonly labActiveRun: PiLabRunSummary | null
  readonly labRunsStatus: PiLoadStatus
  readonly labRuns: readonly PiLabRunSummary[]
  readonly labSubmitting: boolean
  readonly labCancelling: boolean
  readonly labClearing: boolean
  readonly labError: string | null
  /** AI 助手设置（settings.sqlite3 -> ai_assistant_settings） */
  readonly assistantStatus: PiLoadStatus
  readonly assistantError: string | null
  readonly assistantSettings: AiAssistantSettings | null
  readonly assistantSignature: string | null
  readonly assistantDefaultSystemPrompt: string
  readonly assistantDraft: AiAssistantDraft | null
  readonly assistantSaving: boolean
  readonly assistantSaveError: string | null
  /** 互斥弹窗 / 抽屉 / 确认浮层 */
  readonly overlay: PiOverlay
}

export type PiEvent =
  | { readonly type: "TICK_CLOCK"; readonly nowMs: number }
  | { readonly type: "SELECT_TAB"; readonly tab: PiTab }
  | { readonly type: "SET_PROVIDER_KEYWORD"; readonly keyword: string }
  | {
      readonly type: "TOGGLE_PROVIDER_VIEW"
      readonly view?: PiProviderViewMode
    }
  /** Models */
  | { readonly type: "FETCH_MODELS_START" }
  | {
      readonly type: "FETCH_MODELS_OK"
      readonly providers: readonly PiProviderEntry[]
      readonly signature: string
    }
  | { readonly type: "FETCH_MODELS_ERR"; readonly message: string }
  /** Provider & Model CRUD */
  | { readonly type: "OPEN_CREATE_PROVIDER" }
  | { readonly type: "OPEN_EDIT_PROVIDER"; readonly providerId: string }
  | {
      readonly type: "UPDATE_PROVIDER_DRAFT"
      readonly patch: Partial<PiProviderDraft>
    }
  | { readonly type: "SUBMIT_PROVIDER_DRAFT" }
  | { readonly type: "SUBMIT_PROVIDER_OK" }
  | { readonly type: "SUBMIT_PROVIDER_ERR"; readonly message: string }
  | { readonly type: "OPEN_CREATE_MODEL"; readonly providerId: string }
  | {
      readonly type: "OPEN_EDIT_MODEL"
      readonly providerId: string
      readonly modelId: string
    }
  | {
      readonly type: "UPDATE_MODEL_DRAFT"
      readonly patch: Partial<PiModelDraft>
    }
  | { readonly type: "SUBMIT_MODEL_DRAFT" }
  | { readonly type: "SUBMIT_MODEL_OK" }
  | { readonly type: "SUBMIT_MODEL_ERR"; readonly message: string }
  | { readonly type: "OPEN_DELETE_PROVIDER"; readonly providerId: string }
  | { readonly type: "CONFIRM_DELETE_PROVIDER" }
  | { readonly type: "DELETE_PROVIDER_OK" }
  | { readonly type: "DELETE_PROVIDER_ERR"; readonly message: string }
  | {
      readonly type: "OPEN_DELETE_MODEL"
      readonly providerId: string
      readonly modelId: string
    }
  | { readonly type: "CONFIRM_DELETE_MODEL" }
  | { readonly type: "DELETE_MODEL_OK" }
  | { readonly type: "DELETE_MODEL_ERR"; readonly message: string }
  /** Benchmark */
  | { readonly type: "FETCH_BENCHMARKS_START" }
  | {
      readonly type: "FETCH_BENCHMARKS_OK"
      readonly benchmarks: readonly PiBenchmarkRecord[]
    }
  | { readonly type: "FETCH_BENCHMARKS_ERR"; readonly message: string }
  | { readonly type: "OPEN_BENCHMARK_ALL_CONFIRM" }
  | { readonly type: "CONFIRM_BENCHMARK_ALL" }
  | {
      readonly type: "START_BENCHMARK_TARGETS"
      readonly targets: readonly {
        readonly providerId: string
        readonly modelId: string
      }[]
    }
  | {
      readonly type: "BENCHMARK_SUBMIT_COMPLETED"
      readonly providerId: string
      readonly modelId: string
      readonly record: PiBenchmarkRecord
    }
  | {
      readonly type: "BENCHMARK_SUBMIT_ACCEPTED"
      readonly providerId: string
      readonly modelId: string
      readonly record: PiBenchmarkRecord
    }
  | {
      readonly type: "BENCHMARK_SUBMIT_ERR"
      readonly providerId: string
      readonly modelId: string
    }
  | { readonly type: "DELETE_BENCHMARK_START"; readonly id: string }
  | { readonly type: "DELETE_BENCHMARK_DONE"; readonly id: string }
  /** Pi Settings */
  | { readonly type: "FETCH_PI_SETTINGS_START" }
  | {
      readonly type: "FETCH_PI_SETTINGS_OK"
      readonly settings: PiSettingsDocument
      readonly signature: string
    }
  | { readonly type: "FETCH_PI_SETTINGS_ERR"; readonly message: string }
  | {
      readonly type: "UPDATE_PI_SETTINGS_DRAFT"
      readonly patch: Partial<PiSettingsDraft>
    }
  | { readonly type: "RESET_PI_SETTINGS_DRAFT" }
  | { readonly type: "SAVE_PI_SETTINGS_START" }
  | {
      readonly type: "SAVE_PI_SETTINGS_OK"
      readonly settings: PiSettingsDocument
      readonly signature: string
    }
  | { readonly type: "SAVE_PI_SETTINGS_ERR"; readonly message: string }
  /** Lab & Playground */
  | {
      readonly type: "OPEN_PLAYGROUND_DRAWER"
      readonly target: PiPlaygroundTarget
    }
  | { readonly type: "FETCH_LAB_RUNS_START" }
  | {
      readonly type: "FETCH_LAB_RUNS_OK"
      readonly runs: readonly PiLabRunSummary[]
    }
  | {
      readonly type: "SELECT_LAB_PROVIDER"
      readonly providerId: string
      readonly nextSessionId: string
    }
  | {
      readonly type: "SELECT_LAB_MODEL"
      readonly modelId: string
      readonly nextSessionId: string
    }
  | { readonly type: "SET_LAB_PROMPT"; readonly prompt: string }
  | { readonly type: "SET_LAB_SYSTEM_PROMPT"; readonly systemPrompt: string }
  | { readonly type: "SET_LAB_THINKING"; readonly thinking: PiThinkingLevel }
  | { readonly type: "SET_LAB_MAX_TOKENS"; readonly maxTokens: number }
  | { readonly type: "SET_LAB_TOKEN_CANDIDATES"; readonly text: string }
  | { readonly type: "SET_LAB_THINKING_CANDIDATES"; readonly text: string }
  | { readonly type: "TOGGLE_LAB_ADVANCED"; readonly open?: boolean }
  | { readonly type: "SET_LAB_MOBILE_VIEW"; readonly view: "form" | "result" }
  | {
      readonly type: "SELECT_LAB_HISTORY_RUN"
      readonly runId: string
    }
  | { readonly type: "LAB_SUBMIT_START"; readonly requestId: string }
  | {
      readonly type: "LAB_SUBMIT_OK"
      readonly run?: PiLabRunSummary
    }
  | { readonly type: "LAB_SUBMIT_UNKNOWN" }
  | { readonly type: "LAB_SUBMIT_ERR"; readonly message: string }
  | { readonly type: "LAB_RUN_POLL_OK"; readonly run: PiLabRunSummary }
  | { readonly type: "LAB_RUN_POLL_ERR"; readonly message: string }
  | { readonly type: "LAB_CANCEL_START" }
  | { readonly type: "LAB_CANCEL_OK" }
  | { readonly type: "LAB_CANCEL_ERR"; readonly message: string }
  | { readonly type: "LAB_CLEAR_SESSION_START" }
  | { readonly type: "LAB_CLEAR_SESSION_OK"; readonly nextSessionId: string }
  | { readonly type: "LAB_CLEAR_SESSION_ERR"; readonly message: string }
  /** AI Assistant Settings */
  | { readonly type: "FETCH_ASSISTANT_START" }
  | {
      readonly type: "FETCH_ASSISTANT_OK"
      readonly settings: AiAssistantSettings
      readonly signature: string
      readonly defaultSystemPrompt: string
    }
  | { readonly type: "FETCH_ASSISTANT_ERR"; readonly message: string }
  | {
      readonly type: "UPDATE_ASSISTANT_DRAFT"
      readonly patch: Partial<AiAssistantDraft>
    }
  | { readonly type: "RESTORE_ASSISTANT_DEFAULT_PROMPT" }
  | { readonly type: "SAVE_ASSISTANT_START" }
  | {
      readonly type: "SAVE_ASSISTANT_OK"
      readonly settings: AiAssistantSettings
      readonly signature: string
    }
  | { readonly type: "SAVE_ASSISTANT_ERR"; readonly message: string }
  /** Overlay close */
  | { readonly type: "CLOSE_OVERLAY" }
