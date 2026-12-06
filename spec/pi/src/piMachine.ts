/**
 * Pi 页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - 互斥浮层：overlay.kind 同一时刻只有一个激活值。
 * - 首字测速防重与陈旧收口：pendingBenchmarkKeys + 未超 65s 的 running 记录组成 busyBenchmarkKeys；
 *   「全部测速」作用于全量 Provider/模型（不受搜索关键词缩减）。
 * - Lab 会话隔离与防重：切换 Provider 清空模型并轮换 sessionId；切换模型轮换 sessionId；
 *   运行中禁用发送与清空，允许中止（终态记为 unknown）；发送响应未知保留 activeRunId 供核实。
 * - Pi 设置与 AI 助手设置：必须校验 Provider/模型目录一致性，禁止把已删除模型写入配置。
 * - 无意义事件原样返回上一状态引用（nextState === prevState）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  isBenchmarkRunningExpired,
  isLabRunStale,
  isValidPiProviderId,
  PI_THINKING_ORDER,
  type PiBenchmarkRecord,
  type PiProviderEntry,
  type PiTargetKey,
  parseModelJsonDraft,
  piTargetKey,
  resolveEffectiveThinking,
} from "./protocol"
import { PI_LIMITS, PI_SETTINGS_DEFAULTS } from "./storage"
import type {
  AiAssistantDraft,
  PiEvent,
  PiModelDraft,
  PiOverlay,
  PiProviderDraft,
  PiSettingsDraft,
  PiState,
} from "./types"

const DEFAULT_ASSISTANT_SYSTEM_PROMPT =
  "你是 freewind-computer-manager 的 AI 操作助手。"

const emptyProviderDraft = (): PiProviderDraft => ({
  providerId: "",
  name: "",
  baseUrl: "",
  api: "openai-completions",
  apiKey: "",
  clearApiKey: false,
  modelsJson: JSON.stringify(
    [
      {
        id: "",
        name: "",
        reasoning: false,
        input: ["text"],
        contextWindow: 128000,
        maxTokens: 8192,
      },
    ],
    null,
    2
  ),
})

const providerDraftFromEntry = (entry: PiProviderEntry): PiProviderDraft => ({
  providerId: entry.id,
  name: entry.name ?? entry.id,
  baseUrl: entry.baseUrl,
  api: entry.api,
  apiKey: "",
  clearApiKey: false,
  modelsJson: JSON.stringify(entry.models, null, 2),
})

const emptyModelDraft = (providerId: string): PiModelDraft => ({
  providerId,
  editingModelId: null,
  id: "",
  name: "",
  contextWindow: "",
  maxTokens: "",
  json: "",
  reasoning: false,
  inputText: true,
  inputImage: false,
  thinkingLevelMapJson: "",
})

export const createInitialPiState = (initial?: Partial<PiState>): PiState => ({
  activeTab: "models",
  nowMs: 1_700_000_000_000,
  modelsStatus: "idle",
  modelsError: null,
  providers: [],
  modelsSignature: null,
  providerKeyword: "",
  providerView: "card",
  benchmarksStatus: "idle",
  benchmarksError: null,
  benchmarks: [],
  pendingBenchmarkKeys: [],
  deletingBenchmarkIds: [],
  piSettingsStatus: "idle",
  piSettingsError: null,
  piSettings: null,
  piSettingsSignature: null,
  piSettingsDraft: null,
  piSettingsResetAll: false,
  piSettingsSaving: false,
  piSettingsSaveError: null,
  labMode: "probe",
  labProviderId: "",
  labModelId: "",
  labSessionId: "00000000-0000-4000-8000-000000000001",
  labPrompt: "请简短回答：1 + 1 等于多少？",
  labSystemPrompt: "你是一个简洁的对话助手。",
  labThinking: "off",
  labMaxTokens: 512,
  labTokenCandidatesText: "128,512",
  labThinkingCandidatesText: "off,high",
  labAdvancedOpen: false,
  labMobileView: "form",
  labActiveRunId: null,
  labActiveRun: null,
  labRunsStatus: "idle",
  labRuns: [],
  labSubmitting: false,
  labCancelling: false,
  labClearing: false,
  labError: null,
  assistantStatus: "idle",
  assistantError: null,
  assistantSettings: null,
  assistantSignature: null,
  assistantDefaultSystemPrompt: DEFAULT_ASSISTANT_SYSTEM_PROMPT,
  assistantDraft: null,
  assistantSaving: false,
  assistantSaveError: null,
  overlay: { kind: "none" },
  ...initial,
})

export type BenchmarkTarget = {
  readonly providerId: string
  readonly modelId: string
}

export const getAllBenchmarkTargets = (
  providers: readonly PiProviderEntry[]
): readonly BenchmarkTarget[] =>
  providers.flatMap((entry) =>
    entry.models.map((model) => ({
      providerId: entry.id,
      modelId: model.id,
    }))
  )

export const getBusyBenchmarkKeys = (state: PiState): ReadonlySet<string> => {
  const keys = new Set<string>(state.pendingBenchmarkKeys)
  for (const record of state.benchmarks) {
    if (
      record.status === "running" &&
      !isBenchmarkRunningExpired(record, state.nowMs)
    ) {
      keys.add(piTargetKey(record.providerId, record.modelId))
    }
  }
  return keys
}

export const isLabBusy = (state: PiState): boolean =>
  state.labActiveRunId !== null &&
  (state.labActiveRun === null || state.labActiveRun.status === "running")

export const isLabTimedOut = (state: PiState): boolean =>
  isLabBusy(state) &&
  state.labActiveRun !== null &&
  isLabRunStale(state.labActiveRun, state.nowMs)

export const resolveCurrentPiSettingsDraft = (
  state: PiState
): PiSettingsDraft => {
  if (state.piSettingsDraft !== null) return state.piSettingsDraft
  const doc = state.piSettings
  return {
    defaultProvider: doc?.defaultProvider ?? "",
    defaultModel: doc?.defaultModel ?? "",
    defaultThinkingLevel:
      doc?.defaultThinkingLevel ?? PI_SETTINGS_DEFAULTS.defaultThinkingLevel,
    theme: doc?.theme ?? PI_SETTINGS_DEFAULTS.theme,
    retryEnabled: doc?.retry?.enabled ?? PI_SETTINGS_DEFAULTS.retry.enabled,
    maxRetries: doc?.retry?.maxRetries ?? PI_SETTINGS_DEFAULTS.retry.maxRetries,
    baseDelayMs:
      doc?.retry?.baseDelayMs ?? PI_SETTINGS_DEFAULTS.retry.baseDelayMs,
    compactionEnabled:
      doc?.compaction?.enabled ?? PI_SETTINGS_DEFAULTS.compaction.enabled,
    reserveTokens:
      doc?.compaction?.reserveTokens ??
      PI_SETTINGS_DEFAULTS.compaction.reserveTokens,
    keepRecentTokens:
      doc?.compaction?.keepRecentTokens ??
      PI_SETTINGS_DEFAULTS.compaction.keepRecentTokens,
  }
}

export const isPiSettingsValid = (state: PiState): boolean => {
  if (state.piSettingsStatus !== "ready" || state.modelsStatus !== "ready") {
    return false
  }
  const draft = resolveCurrentPiSettingsDraft(state)
  if (draft.defaultProvider !== "") {
    const provider = state.providers.find(
      (item) => item.id === draft.defaultProvider
    )
    if (!provider) return false
    if (
      draft.defaultModel !== "" &&
      !provider.models.some((model) => model.id === draft.defaultModel)
    ) {
      return false
    }
  }
  return true
}

export const resolveCurrentAssistantDraft = (
  state: PiState
): AiAssistantDraft => {
  if (state.assistantDraft !== null) return state.assistantDraft
  const settings = state.assistantSettings
  return {
    providerId: settings?.providerId ?? "",
    modelId: settings?.modelId ?? "",
    thinkingLevel: settings?.thinkingLevel ?? "__default__",
    systemPrompt: settings?.systemPrompt ?? state.assistantDefaultSystemPrompt,
  }
}

export const isAssistantSelectionValid = (state: PiState): boolean => {
  if (state.modelsStatus !== "ready") return false
  const draft = resolveCurrentAssistantDraft(state)
  const provider = state.providers.find((item) => item.id === draft.providerId)
  if (!provider) return false
  return provider.models.some((model) => model.id === draft.modelId)
}

const upsertBenchmarkRecord = (
  records: readonly PiBenchmarkRecord[],
  nextRecord: PiBenchmarkRecord
): readonly PiBenchmarkRecord[] => {
  const filtered = records.filter((item) => item.id !== nextRecord.id)
  return [nextRecord, ...filtered]
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, PI_LIMITS.benchmarkHistoryLimit)
}

const validateProviderDraft = (
  draft: PiProviderDraft,
  editingId: string | null,
  providers: readonly PiProviderEntry[]
): string | null => {
  if (!isValidPiProviderId(draft.providerId)) {
    return "provider 名称格式无效"
  }
  if (
    editingId === null &&
    providers.some((entry) => entry.id === draft.providerId)
  ) {
    return "provider 已存在"
  }
  if (
    editingId !== null &&
    draft.providerId !== editingId &&
    providers.some((entry) => entry.id === draft.providerId)
  ) {
    return "目标 provider 名已存在"
  }
  if (draft.baseUrl.trim() === "" || draft.api.trim() === "") {
    return "Base URL 与 API 协议不能为空"
  }
  if (editingId === null) {
    let parsed: unknown
    try {
      parsed = JSON.parse(draft.modelsJson)
    } catch {
      return "模型列表不是有效 JSON"
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return "模型列表必须是包含至少一个模型的 JSON 数组"
    }
  }
  return null
}

const validateModelDraft = (
  draft: PiModelDraft,
  providers: readonly PiProviderEntry[]
): string | null => {
  const entry = providers.find((item) => item.id === draft.providerId)
  if (!entry) return "请先刷新配置后重试"

  let resolvedId = draft.id.trim()
  if (draft.json.trim() !== "") {
    const parsed = parseModelJsonDraft(draft.json)
    if (!parsed.ok) return parsed.error
    resolvedId = parsed.id
  }
  if (resolvedId === "") return "模型 id 不能为空"
  if (
    entry.models.some(
      (model) => model.id === resolvedId && model.id !== draft.editingModelId
    )
  ) {
    return "该 provider 已有同名模型 id"
  }
  if (draft.thinkingLevelMapJson.trim() !== "") {
    try {
      const map: unknown = JSON.parse(draft.thinkingLevelMapJson)
      if (typeof map !== "object" || map === null || Array.isArray(map)) {
        return "thinkingLevelMap 必须是 JSON 对象"
      }
    } catch {
      return "thinkingLevelMap 不是合法 JSON"
    }
  }
  return null
}

const overlayCloseBlocked = (overlay: PiOverlay): boolean => {
  switch (overlay.kind) {
    case "providerDraft":
    case "modelDraft":
      return overlay.submitting
    case "deleteProvider":
    case "deleteModel":
      return overlay.deleting
    case "playgroundDrawer":
    case "benchmarkAllConfirm":
    case "none":
      return false
  }
}

export const transitionPi = createStateTable<
  PiState,
  PiEvent,
  PiOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      OPEN_CREATE_PROVIDER: (state) => ({
        ...state,
        overlay: {
          kind: "providerDraft",
          editingId: null,
          draft: emptyProviderDraft(),
          submitting: false,
          error: null,
        },
      }),
      OPEN_EDIT_PROVIDER: (state, event) => {
        const entry = state.providers.find(
          (item) => item.id === event.providerId
        )
        if (!entry) return state
        return {
          ...state,
          overlay: {
            kind: "providerDraft",
            editingId: entry.id,
            draft: providerDraftFromEntry(entry),
            submitting: false,
            error: null,
          },
        }
      },
      OPEN_CREATE_MODEL: (state, event) => {
        const entry = state.providers.find(
          (item) => item.id === event.providerId
        )
        if (!entry) return state
        return {
          ...state,
          overlay: {
            kind: "modelDraft",
            draft: emptyModelDraft(entry.id),
            submitting: false,
            error: null,
          },
        }
      },
      OPEN_EDIT_MODEL: (state, event) => {
        const entry = state.providers.find(
          (item) => item.id === event.providerId
        )
        const model = entry?.models.find((item) => item.id === event.modelId)
        if (!entry || !model) return state
        return {
          ...state,
          overlay: {
            kind: "modelDraft",
            draft: {
              providerId: entry.id,
              editingModelId: model.id,
              id: model.id,
              name: model.name ?? "",
              contextWindow:
                model.contextWindow === undefined
                  ? ""
                  : String(model.contextWindow),
              maxTokens:
                model.maxTokens === undefined ? "" : String(model.maxTokens),
              json: "",
              reasoning: model.reasoning === true,
              inputText:
                model.input === undefined || model.input.includes("text"),
              inputImage: model.input?.includes("image") ?? false,
              thinkingLevelMapJson: model.thinkingLevelMap
                ? JSON.stringify(model.thinkingLevelMap, null, 2)
                : "",
            },
            submitting: false,
            error: null,
          },
        }
      },
      OPEN_DELETE_PROVIDER: (state, event) => {
        if (!state.providers.some((item) => item.id === event.providerId)) {
          return state
        }
        return {
          ...state,
          overlay: {
            kind: "deleteProvider",
            providerId: event.providerId,
            deleting: false,
            error: null,
          },
        }
      },
      OPEN_DELETE_MODEL: (state, event) => {
        const entry = state.providers.find(
          (item) => item.id === event.providerId
        )
        if (!entry || entry.models.length <= 1) return state
        if (!entry.models.some((item) => item.id === event.modelId)) {
          return state
        }
        return {
          ...state,
          overlay: {
            kind: "deleteModel",
            providerId: event.providerId,
            modelId: event.modelId,
            deleting: false,
            error: null,
          },
        }
      },
      OPEN_BENCHMARK_ALL_CONFIRM: (state) => {
        const targets = getAllBenchmarkTargets(state.providers)
        if (targets.length === 0 || getBusyBenchmarkKeys(state).size > 0) {
          return state
        }
        return {
          ...state,
          overlay: { kind: "benchmarkAllConfirm" },
        }
      },
      OPEN_PLAYGROUND_DRAWER: (state, event) => ({
        ...state,
        labMode: "chat",
        labProviderId: event.target.provider,
        labModelId: event.target.model,
        labActiveRunId: event.target.runId ?? state.labActiveRunId,
        overlay: {
          kind: "playgroundDrawer",
          target: event.target,
        },
      }),
    },
    providerDraft: {
      UPDATE_PROVIDER_DRAFT: (state, event) => {
        if (
          state.overlay.kind !== "providerDraft" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draft: { ...state.overlay.draft, ...event.patch },
            error: null,
          },
        }
      },
      SUBMIT_PROVIDER_DRAFT: (state) => {
        if (
          state.overlay.kind !== "providerDraft" ||
          state.overlay.submitting
        ) {
          return state
        }
        if (state.modelsSignature === null) {
          const message = "请先加载配置"
          if (state.overlay.error === message) return state
          return {
            ...state,
            overlay: { ...state.overlay, error: message },
          }
        }
        const error = validateProviderDraft(
          state.overlay.draft,
          state.overlay.editingId,
          state.providers
        )
        if (error !== null) {
          if (state.overlay.error === error) return state
          return {
            ...state,
            overlay: { ...state.overlay, error },
          }
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      SUBMIT_PROVIDER_OK: (state) => {
        if (state.overlay.kind !== "providerDraft") return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
      SUBMIT_PROVIDER_ERR: (state, event) => {
        if (state.overlay.kind !== "providerDraft") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    modelDraft: {
      UPDATE_MODEL_DRAFT: (state, event) => {
        if (state.overlay.kind !== "modelDraft" || state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draft: { ...state.overlay.draft, ...event.patch },
            error: null,
          },
        }
      },
      SUBMIT_MODEL_DRAFT: (state) => {
        if (state.overlay.kind !== "modelDraft" || state.overlay.submitting) {
          return state
        }
        if (state.modelsSignature === null) {
          const message = "请先刷新配置后重试"
          if (state.overlay.error === message) return state
          return {
            ...state,
            overlay: { ...state.overlay, error: message },
          }
        }
        const error = validateModelDraft(state.overlay.draft, state.providers)
        if (error !== null) {
          if (state.overlay.error === error) return state
          return {
            ...state,
            overlay: { ...state.overlay, error },
          }
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      SUBMIT_MODEL_OK: (state) => {
        if (state.overlay.kind !== "modelDraft") return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
      SUBMIT_MODEL_ERR: (state, event) => {
        if (state.overlay.kind !== "modelDraft") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    deleteProvider: {
      CONFIRM_DELETE_PROVIDER: (state) => {
        if (state.overlay.kind !== "deleteProvider" || state.overlay.deleting) {
          return state
        }
        if (state.piSettings?.defaultProvider === state.overlay.providerId) {
          const message = "该 provider 是默认项，请先更换默认 provider"
          if (state.overlay.error === message) return state
          return {
            ...state,
            overlay: { ...state.overlay, error: message },
          }
        }
        return {
          ...state,
          overlay: { ...state.overlay, deleting: true, error: null },
        }
      },
      DELETE_PROVIDER_OK: (state) => {
        if (state.overlay.kind !== "deleteProvider") return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
      DELETE_PROVIDER_ERR: (state, event) => {
        if (state.overlay.kind !== "deleteProvider") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            deleting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    deleteModel: {
      CONFIRM_DELETE_MODEL: (state) => {
        const overlay = state.overlay
        if (overlay.kind !== "deleteModel" || overlay.deleting) {
          return state
        }
        const entry = state.providers.find(
          (item) => item.id === overlay.providerId
        )
        if (!entry || entry.models.length <= 1) {
          const message = "每个 provider 至少保留 1 个模型"
          if (overlay.error === message) return state
          return {
            ...state,
            overlay: { ...overlay, error: message },
          }
        }
        if (
          state.piSettings?.defaultProvider === overlay.providerId &&
          state.piSettings?.defaultModel === overlay.modelId
        ) {
          const message = "新 provider 不包含默认模型，请先更换默认模型"
          if (overlay.error === message) return state
          return {
            ...state,
            overlay: { ...overlay, error: message },
          }
        }
        return {
          ...state,
          overlay: { ...overlay, deleting: true, error: null },
        }
      },
      DELETE_MODEL_OK: (state) => {
        if (state.overlay.kind !== "deleteModel") return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
      DELETE_MODEL_ERR: (state, event) => {
        if (state.overlay.kind !== "deleteModel") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            deleting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (overlayCloseBlocked(state.overlay)) return state
        return { ...state, overlay: { kind: "none" } }
      },
    },
    benchmarkAllConfirm: {
      CONFIRM_BENCHMARK_ALL: (state) => {
        const busy = getBusyBenchmarkKeys(state)
        const targets = getAllBenchmarkTargets(state.providers)
        const keys = targets
          .map((item) => piTargetKey(item.providerId, item.modelId))
          .filter((key) => !busy.has(key))
        return {
          ...state,
          pendingBenchmarkKeys: [
            ...new Set([...state.pendingBenchmarkKeys, ...keys]),
          ],
          overlay: { kind: "none" },
        }
      },
      CLOSE_OVERLAY: (state) => ({
        ...state,
        overlay: { kind: "none" },
      }),
    },
    playgroundDrawer: {
      CLOSE_OVERLAY: (state) => ({
        ...state,
        overlay: { kind: "none" },
      }),
    },
  },
  onAny: {
    TICK_CLOCK: (state, event) => {
      if (state.nowMs === event.nowMs) return state
      return { ...state, nowMs: event.nowMs }
    },
    SELECT_TAB: (state, event) => {
      if (state.activeTab === event.tab) return state
      const nextLabMode =
        event.tab === "probe"
          ? "probe"
          : event.tab === "chat"
            ? "chat"
            : state.labMode
      return {
        ...state,
        activeTab: event.tab,
        labMode: nextLabMode,
      }
    },
    SET_PROVIDER_KEYWORD: (state, event) => {
      if (state.providerKeyword === event.keyword) return state
      return { ...state, providerKeyword: event.keyword }
    },
    TOGGLE_PROVIDER_VIEW: (state, event) => {
      const next =
        event.view ?? (state.providerView === "card" ? "row" : "card")
      if (next === state.providerView) return state
      return { ...state, providerView: next }
    },
    FETCH_MODELS_START: (state) => {
      if (state.modelsStatus === "loading") return state
      return { ...state, modelsStatus: "loading", modelsError: null }
    },
    FETCH_MODELS_OK: (state, event) => ({
      ...state,
      modelsStatus: "ready",
      modelsError: null,
      providers: event.providers,
      modelsSignature: event.signature,
    }),
    FETCH_MODELS_ERR: (state, event) => ({
      ...state,
      modelsStatus: "error",
      modelsError: event.message,
    }),
    FETCH_BENCHMARKS_START: (state) => {
      if (state.benchmarksStatus === "loading") return state
      return { ...state, benchmarksStatus: "loading", benchmarksError: null }
    },
    FETCH_BENCHMARKS_OK: (state, event) => ({
      ...state,
      benchmarksStatus: "ready",
      benchmarksError: null,
      benchmarks: event.benchmarks.slice(0, PI_LIMITS.benchmarkHistoryLimit),
    }),
    FETCH_BENCHMARKS_ERR: (state, event) => ({
      ...state,
      benchmarksStatus: "error",
      benchmarksError: event.message,
    }),
    START_BENCHMARK_TARGETS: (state, event) => {
      if (event.targets.length === 0) return state
      const busy = getBusyBenchmarkKeys(state)
      const validKeys: PiTargetKey[] = []
      for (const target of event.targets) {
        const provider = state.providers.find(
          (item) => item.id === target.providerId
        )
        const exists =
          provider?.models.some((model) => model.id === target.modelId) ?? false
        if (!exists) continue
        const key = piTargetKey(target.providerId, target.modelId)
        if (!busy.has(key)) validKeys.push(key)
      }
      if (validKeys.length === 0) return state
      return {
        ...state,
        pendingBenchmarkKeys: [
          ...new Set([...state.pendingBenchmarkKeys, ...validKeys]),
        ],
      }
    },
    BENCHMARK_SUBMIT_COMPLETED: (state, event) => {
      const key = piTargetKey(event.providerId, event.modelId)
      return {
        ...state,
        pendingBenchmarkKeys: state.pendingBenchmarkKeys.filter(
          (item) => item !== key
        ),
        benchmarks: upsertBenchmarkRecord(state.benchmarks, event.record),
      }
    },
    BENCHMARK_SUBMIT_ACCEPTED: (state, event) => {
      const key = piTargetKey(event.providerId, event.modelId)
      return {
        ...state,
        pendingBenchmarkKeys: state.pendingBenchmarkKeys.filter(
          (item) => item !== key
        ),
        benchmarks: upsertBenchmarkRecord(state.benchmarks, event.record),
      }
    },
    BENCHMARK_SUBMIT_ERR: (state, event) => {
      const key = piTargetKey(event.providerId, event.modelId)
      if (!state.pendingBenchmarkKeys.includes(key)) return state
      return {
        ...state,
        pendingBenchmarkKeys: state.pendingBenchmarkKeys.filter(
          (item) => item !== key
        ),
      }
    },
    DELETE_BENCHMARK_START: (state, event) => {
      if (state.deletingBenchmarkIds.includes(event.id)) return state
      return {
        ...state,
        deletingBenchmarkIds: [...state.deletingBenchmarkIds, event.id],
      }
    },
    DELETE_BENCHMARK_DONE: (state, event) => ({
      ...state,
      deletingBenchmarkIds: state.deletingBenchmarkIds.filter(
        (id) => id !== event.id
      ),
      benchmarks: state.benchmarks.filter((item) => item.id !== event.id),
    }),
    FETCH_PI_SETTINGS_START: (state) => {
      if (state.piSettingsStatus === "loading") return state
      return {
        ...state,
        piSettingsStatus: "loading",
        piSettingsError: null,
      }
    },
    FETCH_PI_SETTINGS_OK: (state, event) => ({
      ...state,
      piSettingsStatus: "ready",
      piSettingsError: null,
      piSettings: event.settings,
      piSettingsSignature: event.signature,
    }),
    FETCH_PI_SETTINGS_ERR: (state, event) => ({
      ...state,
      piSettingsStatus: "error",
      piSettingsError: event.message,
    }),
    UPDATE_PI_SETTINGS_DRAFT: (state, event) => {
      const base = resolveCurrentPiSettingsDraft(state)
      return {
        ...state,
        piSettingsDraft: { ...base, ...event.patch },
        piSettingsSaveError: null,
      }
    },
    RESET_PI_SETTINGS_DRAFT: (state) => {
      if (state.piSettingsStatus !== "ready") return state
      return {
        ...state,
        piSettingsResetAll: true,
        piSettingsSaveError: null,
        piSettingsDraft: {
          defaultProvider: "",
          defaultModel: "",
          defaultThinkingLevel: PI_SETTINGS_DEFAULTS.defaultThinkingLevel,
          theme: PI_SETTINGS_DEFAULTS.theme,
          retryEnabled: PI_SETTINGS_DEFAULTS.retry.enabled,
          maxRetries: PI_SETTINGS_DEFAULTS.retry.maxRetries,
          baseDelayMs: PI_SETTINGS_DEFAULTS.retry.baseDelayMs,
          compactionEnabled: PI_SETTINGS_DEFAULTS.compaction.enabled,
          reserveTokens: PI_SETTINGS_DEFAULTS.compaction.reserveTokens,
          keepRecentTokens: PI_SETTINGS_DEFAULTS.compaction.keepRecentTokens,
        },
      }
    },
    SAVE_PI_SETTINGS_START: (state) => {
      if (state.piSettingsSaving || !isPiSettingsValid(state)) return state
      return {
        ...state,
        piSettingsSaving: true,
        piSettingsSaveError: null,
      }
    },
    SAVE_PI_SETTINGS_OK: (state, event) => ({
      ...state,
      piSettingsSaving: false,
      piSettingsSaveError: null,
      piSettings: event.settings,
      piSettingsSignature: event.signature,
      piSettingsDraft: null,
      piSettingsResetAll: false,
    }),
    SAVE_PI_SETTINGS_ERR: (state, event) => ({
      ...state,
      piSettingsSaving: false,
      piSettingsSaveError: event.message,
    }),
    FETCH_LAB_RUNS_START: (state) => {
      if (state.labRunsStatus === "loading") return state
      return { ...state, labRunsStatus: "loading" }
    },
    FETCH_LAB_RUNS_OK: (state, event) => ({
      ...state,
      labRunsStatus: "ready",
      labRuns: event.runs.slice(0, PI_LIMITS.labHistoryLimit),
    }),
    SELECT_LAB_PROVIDER: (state, event) => {
      if (state.labProviderId === event.providerId) return state
      return {
        ...state,
        labProviderId: event.providerId,
        labModelId: "",
        labSessionId: event.nextSessionId,
      }
    },
    SELECT_LAB_MODEL: (state, event) => {
      if (state.labModelId === event.modelId) return state
      return {
        ...state,
        labModelId: event.modelId,
        labSessionId: event.nextSessionId,
      }
    },
    SET_LAB_PROMPT: (state, event) => {
      if (state.labPrompt === event.prompt) return state
      return { ...state, labPrompt: event.prompt }
    },
    SET_LAB_SYSTEM_PROMPT: (state, event) => {
      if (state.labSystemPrompt === event.systemPrompt) return state
      return { ...state, labSystemPrompt: event.systemPrompt }
    },
    SET_LAB_THINKING: (state, event) => {
      if (state.labThinking === event.thinking) return state
      return { ...state, labThinking: event.thinking }
    },
    SET_LAB_MAX_TOKENS: (state, event) => {
      const clamped = Math.max(
        PI_LIMITS.labMaxTokensMin,
        Math.min(PI_LIMITS.labMaxTokensMax, Math.trunc(event.maxTokens))
      )
      if (state.labMaxTokens === clamped) return state
      return { ...state, labMaxTokens: clamped }
    },
    SET_LAB_TOKEN_CANDIDATES: (state, event) => {
      if (state.labTokenCandidatesText === event.text) return state
      return { ...state, labTokenCandidatesText: event.text }
    },
    SET_LAB_THINKING_CANDIDATES: (state, event) => {
      if (state.labThinkingCandidatesText === event.text) return state
      return { ...state, labThinkingCandidatesText: event.text }
    },
    TOGGLE_LAB_ADVANCED: (state, event) => {
      const next = event.open ?? !state.labAdvancedOpen
      if (next === state.labAdvancedOpen) return state
      return { ...state, labAdvancedOpen: next }
    },
    SET_LAB_MOBILE_VIEW: (state, event) => {
      if (state.labMobileView === event.view) return state
      return { ...state, labMobileView: event.view }
    },
    SELECT_LAB_HISTORY_RUN: (state, event) => {
      const found = state.labRuns.find((item) => item.id === event.runId)
      if (!found) return state
      return {
        ...state,
        labActiveRunId: found.id,
        labActiveRun: found,
        labProviderId: found.providerId,
        labModelId: found.modelId,
        labSessionId: found.sessionId ?? state.labSessionId,
        labError: null,
      }
    },
    LAB_SUBMIT_START: (state, event) => {
      if (isLabBusy(state) || state.labSubmitting) return state
      if (
        state.labProviderId.trim() === "" ||
        state.labModelId.trim() === "" ||
        event.requestId.trim() === ""
      ) {
        return state
      }
      if (state.labMode === "probe") {
        const candidates = state.labThinkingCandidatesText
          .split(",")
          .map((item) => item.trim())
        if (
          candidates.some(
            (item) => !(PI_THINKING_ORDER as readonly string[]).includes(item)
          )
        ) {
          return { ...state, labError: "thinking 档位无效" }
        }
      }
      return {
        ...state,
        labSubmitting: true,
        labActiveRunId: event.requestId,
        labActiveRun: null,
        labError: null,
        labMobileView: "result",
      }
    },
    LAB_SUBMIT_OK: (state, event) => ({
      ...state,
      labSubmitting: false,
      labActiveRun: event.run ?? state.labActiveRun,
      labRuns: event.run
        ? [
            event.run,
            ...state.labRuns.filter((item) => item.id !== event.run?.id),
          ].slice(0, PI_LIMITS.labHistoryLimit)
        : state.labRuns,
    }),
    LAB_SUBMIT_UNKNOWN: (state) => ({
      ...state,
      labSubmitting: false,
      labError: "响应未知；通过已登记请求核实，不重新发送",
    }),
    LAB_SUBMIT_ERR: (state, event) => ({
      ...state,
      labSubmitting: false,
      labActiveRunId: null,
      labError: event.message,
    }),
    LAB_RUN_POLL_OK: (state, event) => {
      if (state.labActiveRunId !== event.run.id) return state
      return {
        ...state,
        labActiveRun: event.run,
        labError: null,
        labRuns: [
          event.run,
          ...state.labRuns.filter((item) => item.id !== event.run.id),
        ].slice(0, PI_LIMITS.labHistoryLimit),
      }
    },
    LAB_RUN_POLL_ERR: (state, event) => ({
      ...state,
      labError: event.message,
    }),
    LAB_CANCEL_START: (state) => {
      if (!isLabBusy(state) || state.labCancelling) return state
      return { ...state, labCancelling: true }
    },
    LAB_CANCEL_OK: (state) => {
      if (!state.labCancelling) return state
      return {
        ...state,
        labCancelling: false,
        labActiveRun: state.labActiveRun
          ? {
              ...state.labActiveRun,
              status: "unknown",
              message: "已请求中止；上游是否计费无法确认",
            }
          : state.labActiveRunId
            ? {
                id: state.labActiveRunId,
                sessionId: state.labMode === "chat" ? state.labSessionId : null,
                providerId: state.labProviderId,
                modelId: state.labModelId,
                mode: state.labMode,
                status: "unknown",
                message: "已请求中止；上游是否计费无法确认",
                samples: [],
                updatedAt: state.nowMs,
              }
            : null,
      }
    },
    LAB_CANCEL_ERR: (state, event) => ({
      ...state,
      labCancelling: false,
      labError: event.message,
    }),
    LAB_CLEAR_SESSION_START: (state) => {
      if (isLabBusy(state) || state.labClearing) return state
      return { ...state, labClearing: true, labError: null }
    },
    LAB_CLEAR_SESSION_OK: (state, event) => ({
      ...state,
      labClearing: false,
      labSessionId: event.nextSessionId,
      labActiveRunId: null,
      labActiveRun: null,
    }),
    LAB_CLEAR_SESSION_ERR: (state, event) => ({
      ...state,
      labClearing: false,
      labError: event.message,
    }),
    FETCH_ASSISTANT_START: (state) => {
      if (state.assistantStatus === "loading") return state
      return { ...state, assistantStatus: "loading", assistantError: null }
    },
    FETCH_ASSISTANT_OK: (state, event) => ({
      ...state,
      assistantStatus: "ready",
      assistantError: null,
      assistantSettings: event.settings,
      assistantSignature: event.signature,
      assistantDefaultSystemPrompt: event.defaultSystemPrompt,
    }),
    FETCH_ASSISTANT_ERR: (state, event) => ({
      ...state,
      assistantStatus: "error",
      assistantError: event.message,
    }),
    UPDATE_ASSISTANT_DRAFT: (state, event) => {
      const base = resolveCurrentAssistantDraft(state)
      return {
        ...state,
        assistantDraft: { ...base, ...event.patch },
        assistantSaveError: null,
      }
    },
    RESTORE_ASSISTANT_DEFAULT_PROMPT: (state) => {
      const base = resolveCurrentAssistantDraft(state)
      return {
        ...state,
        assistantDraft: {
          ...base,
          systemPrompt: state.assistantDefaultSystemPrompt,
        },
        assistantSaveError: null,
      }
    },
    SAVE_ASSISTANT_START: (state) => {
      if (state.assistantSaving || !isAssistantSelectionValid(state)) {
        return state
      }
      if (state.assistantStatus !== "ready") return state
      return {
        ...state,
        assistantSaving: true,
        assistantSaveError: null,
      }
    },
    SAVE_ASSISTANT_OK: (state, event) => ({
      ...state,
      assistantSaving: false,
      assistantSaveError: null,
      assistantSettings: event.settings,
      assistantSignature: event.signature,
      assistantDraft: null,
    }),
    SAVE_ASSISTANT_ERR: (state, event) => ({
      ...state,
      assistantSaving: false,
      assistantSaveError: event.message,
    }),
  },
})

export const createPiStore = (
  initial?: Partial<PiState>
): StateStore<PiState, PiEvent> =>
  createStore(createInitialPiState(initial), transitionPi)

export { resolveEffectiveThinking }
