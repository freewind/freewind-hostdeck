/**
 * AI 助手纯函数状态机（SSOT）。
 *
 * 按对话运行态（idle / running）分表管理事件转移，同时保证：
 * 1. 关闭浮层保留 sessionId 与消息历史，仅隐藏 Sheet；
 * 2. 未配置模型时禁止发送对话，点击「去设置模型」关闭浮层并记录跳 Pi 设置意图；
 * 3. 流式执行中（submitted / streaming）严禁重置新建对话或重复发送；
 * 4. 合并工具卡片事件时，结束帧缺省 input 不得覆盖开始帧写入的 input；
 * 5. 无意义或非法条件下的事件原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import { ASSISTANT_THINKING_DEFAULT } from "./protocol"
import type {
  AiAssistantEvent,
  AiAssistantState,
  AssistantChatMessage,
  ChatPart,
} from "./types"

export const createInitialAiAssistantState = (
  patch?: Partial<AiAssistantState>
): AiAssistantState => ({
  open: false,
  initialContext: null,
  sessionId: null,
  executionId: null,
  settingsStatus: "loading",
  configured: false,
  chatStatus: "ready",
  messages: [],
  chatError: null,
  errorStatus: null,
  pendingNavigation: "none",
  settingsCard: {
    dirty: false,
    draft: {
      providerId: "",
      modelId: "",
      thinkingLevel: ASSISTANT_THINKING_DEFAULT,
      systemPrompt: "",
    },
    defaultSystemPrompt: "",
    directoryStatus: "loading",
    providersCount: 0,
    providerKnown: false,
    modelKnown: false,
    submitting: false,
    saveError: null,
    conflict: false,
  },
  ...patch,
})

export const isChatRunning = (state: AiAssistantState): boolean =>
  state.chatStatus === "submitted" || state.chatStatus === "streaming"

const updateAssistantParts = (
  messages: readonly AssistantChatMessage[],
  updater: (parts: readonly ChatPart[]) => readonly ChatPart[]
): readonly AssistantChatMessage[] => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const target = messages[index]
    if (target?.role !== "assistant") continue
    const next = [...messages]
    next[index] = { ...target, parts: updater(target.parts) }
    return next
  }
  return messages
}

const appendDeltaPart = (
  messages: readonly AssistantChatMessage[],
  kind: "text" | "thinking",
  delta: string
): readonly AssistantChatMessage[] =>
  updateAssistantParts(messages, (parts) => {
    const last = parts[parts.length - 1]
    if (last && last.type === kind) {
      if (kind === "thinking" && last.type === "thinking") {
        return [
          ...parts.slice(0, -1),
          { ...last, text: last.text + delta, done: false },
        ]
      }
      if (kind === "text" && last.type === "text") {
        return [...parts.slice(0, -1), { ...last, text: last.text + delta }]
      }
    }
    return [
      ...parts,
      kind === "thinking"
        ? { type: "thinking", text: delta, done: false }
        : { type: "text", text: delta },
    ]
  })

const upsertToolPart = (
  messages: readonly AssistantChatMessage[],
  tool: {
    readonly toolCallId: string
    readonly name: string
    readonly status: "running" | "done" | "error"
    readonly input?: unknown
    readonly output?: unknown
  }
): readonly AssistantChatMessage[] =>
  updateAssistantParts(messages, (parts) => {
    const index = parts.findIndex(
      (part) => part.type === "tool" && part.toolCallId === tool.toolCallId
    )
    const previous = index === -1 ? null : parts[index]
    const prevTool = previous?.type === "tool" ? previous : null
    const merged: ChatPart = {
      type: "tool",
      toolCallId: tool.toolCallId,
      name: tool.name || prevTool?.name || "",
      status: tool.status,
      input: tool.input !== undefined ? tool.input : prevTool?.input,
      output: tool.output !== undefined ? tool.output : prevTool?.output,
    }
    if (index === -1) return [...parts, merged]
    const next = [...parts]
    next[index] = merged
    return next
  })

const settleThinkingParts = (
  messages: readonly AssistantChatMessage[]
): readonly AssistantChatMessage[] =>
  updateAssistantParts(messages, (parts) =>
    parts.map((part) =>
      part.type === "thinking" && !part.done ? { ...part, done: true } : part
    )
  )

const commonHandlers = {
  OPEN_DIALOG: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "OPEN_DIALOG" }>
  ): AiAssistantState => {
    const nextContext = event.context ?? null
    if (
      state.open &&
      state.initialContext === nextContext &&
      state.pendingNavigation === "none"
    ) {
      return state
    }
    return {
      ...state,
      open: true,
      initialContext: nextContext,
      pendingNavigation: "none",
    }
  },
  CLOSE_DIALOG: (state: AiAssistantState): AiAssistantState =>
    state.open ? { ...state, open: false } : state,
  CONSUME_INITIAL_CONTEXT: (state: AiAssistantState): AiAssistantState =>
    state.initialContext === null ? state : { ...state, initialContext: null },
  OPEN_MODEL_SETTINGS: (state: AiAssistantState): AiAssistantState => {
    if (!state.open || state.settingsStatus !== "ready" || state.configured) {
      return state
    }
    return {
      ...state,
      open: false,
      pendingNavigation: "piModelSettings",
    }
  },
  ACK_NAVIGATION: (state: AiAssistantState): AiAssistantState =>
    state.pendingNavigation === "none"
      ? state
      : { ...state, pendingNavigation: "none" },
  SYNC_SETTINGS: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SYNC_SETTINGS" }>
  ): AiAssistantState => {
    if (
      state.settingsStatus === event.status &&
      state.configured === event.configured
    ) {
      return state
    }
    return {
      ...state,
      settingsStatus: event.status,
      configured: event.configured,
    }
  },
  SET_SESSION_ID: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SET_SESSION_ID" }>
  ): AiAssistantState =>
    state.sessionId === event.sessionId
      ? state
      : { ...state, sessionId: event.sessionId },
  SET_EXECUTION_ID: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SET_EXECUTION_ID" }>
  ): AiAssistantState =>
    state.executionId === event.executionId
      ? state
      : { ...state, executionId: event.executionId },
  SYNC_SETTINGS_CARD: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SYNC_SETTINGS_CARD" }>
  ): AiAssistantState => {
    const configured = Boolean(event.providerId && event.modelId)
    const nextDraft = state.settingsCard.dirty
      ? state.settingsCard.draft
      : {
          providerId: event.providerId,
          modelId: event.modelId,
          thinkingLevel: event.thinkingLevel,
          systemPrompt: event.systemPrompt || event.defaultSystemPrompt,
        }
    return {
      ...state,
      settingsStatus: event.status,
      configured,
      settingsCard: {
        ...state.settingsCard,
        draft: nextDraft,
        defaultSystemPrompt: event.defaultSystemPrompt,
      },
    }
  },
  SYNC_MODEL_DIRECTORY: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SYNC_MODEL_DIRECTORY" }>
  ): AiAssistantState => ({
    ...state,
    settingsCard: {
      ...state.settingsCard,
      directoryStatus: event.status,
      providersCount: event.providersCount,
      providerKnown: event.providerKnown,
      modelKnown: event.modelKnown,
    },
  }),
  UPDATE_SETTINGS_DRAFT: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "UPDATE_SETTINGS_DRAFT" }>
  ): AiAssistantState => {
    if (state.settingsCard.submitting) return state
    return {
      ...state,
      settingsCard: {
        ...state.settingsCard,
        dirty: true,
        draft: {
          providerId: event.providerId ?? state.settingsCard.draft.providerId,
          modelId: event.modelId ?? state.settingsCard.draft.modelId,
          thinkingLevel:
            event.thinkingLevel ?? state.settingsCard.draft.thinkingLevel,
          systemPrompt:
            event.systemPrompt ?? state.settingsCard.draft.systemPrompt,
        },
        providerKnown: event.providerKnown ?? state.settingsCard.providerKnown,
        modelKnown: event.modelKnown ?? state.settingsCard.modelKnown,
        saveError: null,
      },
    }
  },
  RESTORE_DEFAULT_PROMPT: (state: AiAssistantState): AiAssistantState => {
    if (state.settingsCard.submitting) return state
    return {
      ...state,
      settingsCard: {
        ...state.settingsCard,
        dirty: true,
        draft: {
          ...state.settingsCard.draft,
          systemPrompt: state.settingsCard.defaultSystemPrompt,
        },
      },
    }
  },
  SUBMIT_SETTINGS_CARD: (state: AiAssistantState): AiAssistantState => {
    const card = state.settingsCard
    const selectionValid =
      card.directoryStatus === "ready" && card.providerKnown && card.modelKnown
    if (
      state.settingsStatus !== "ready" ||
      !selectionValid ||
      card.submitting
    ) {
      return state
    }
    return {
      ...state,
      settingsCard: { ...card, submitting: true, saveError: null },
    }
  },
  SAVE_SETTINGS_OK: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SAVE_SETTINGS_OK" }>
  ): AiAssistantState => ({
    ...state,
    settingsStatus: "ready",
    configured: event.configured,
    settingsCard: {
      ...state.settingsCard,
      dirty: false,
      submitting: false,
      saveError: null,
      conflict: false,
    },
  }),
  SAVE_SETTINGS_ERR: (
    state: AiAssistantState,
    event: Extract<AiAssistantEvent, { readonly type: "SAVE_SETTINGS_ERR" }>
  ): AiAssistantState => ({
    ...state,
    settingsCard: {
      ...state.settingsCard,
      submitting: false,
      conflict: event.status === 409,
      saveError:
        event.status === 409
          ? "配置已被其他程序修改（冲突）。请刷新设置核实后再保存。"
          : event.message || "保存未完成，请刷新后核实",
    },
  }),
  REREAD_SETTINGS_OK: (state: AiAssistantState): AiAssistantState => ({
    ...state,
    settingsCard: {
      ...state.settingsCard,
      dirty: false,
      saveError: null,
      conflict: false,
    },
  }),
}

export const transitionAiAssistant = createStateTable<
  AiAssistantState,
  AiAssistantEvent,
  "idle" | "running"
>({
  getMode: (state) => (isChatRunning(state) ? "running" : "idle"),
  onAny: commonHandlers,
  states: {
    idle: {
      SEND_PROMPT: (state, event) => {
        const text = event.prompt.trim()
        if (
          !text ||
          !state.open ||
          state.settingsStatus !== "ready" ||
          !state.configured
        ) {
          return state
        }
        const seq = state.messages.length + 1
        return {
          ...state,
          messages: [
            ...state.messages,
            {
              id: `msg-${seq}-u`,
              role: "user",
              parts: [{ type: "text", text }],
            },
            {
              id: `msg-${seq + 1}-a`,
              role: "assistant",
              parts: [],
            },
          ],
          chatStatus: "submitted",
          chatError: null,
          errorStatus: null,
          executionId: null,
        }
      },
      RESET_CONVERSATION: (state) => {
        if (
          state.sessionId === null &&
          state.executionId === null &&
          state.messages.length === 0 &&
          state.chatStatus === "ready" &&
          state.chatError === null &&
          state.errorStatus === null
        ) {
          return state
        }
        return {
          ...state,
          sessionId: null,
          executionId: null,
          messages: [],
          chatStatus: "ready",
          chatError: null,
          errorStatus: null,
        }
      },
    },
    running: {
      STREAM_DELTA: (state, event) => {
        if (!event.delta) return state
        return {
          ...state,
          chatStatus: "streaming",
          messages: appendDeltaPart(state.messages, event.kind, event.delta),
        }
      },
      STREAM_TOOL: (state, event) => ({
        ...state,
        messages: upsertToolPart(state.messages, event),
      }),
      STREAM_ERROR: (state, event) => ({
        ...state,
        chatError: event.message,
      }),
      STREAM_DONE: (state, event) => {
        const settled = settleThinkingParts(state.messages)
        const nextSessionId = event.sessionId ?? state.sessionId
        if (event.status === "unknown") {
          return {
            ...state,
            sessionId: nextSessionId,
            executionId: null,
            messages: settled,
            chatStatus: "error",
            chatError: event.message ?? "结果未知，请重新读取核实",
          }
        }
        const note = event.message
        return {
          ...state,
          sessionId: nextSessionId,
          executionId: null,
          messages: note
            ? appendDeltaPart(settled, "text", `\n\n（${note}）`)
            : settled,
          chatStatus: "ready",
        }
      },
      STREAM_DISCONNECTED: (state) => ({
        ...state,
        messages: settleThinkingParts(state.messages),
        chatStatus: "error",
        chatError: "连接中断，结果未知，请重新读取核实",
      }),
      STREAM_FAILED: (state, event) => ({
        ...state,
        executionId: null,
        messages: settleThinkingParts(state.messages),
        chatStatus: "error",
        chatError: event.aborted
          ? "已中止，结果未知，请重新读取核实"
          : event.message || "网络请求失败，结果未知，请重新读取核实",
        errorStatus: event.status ?? state.errorStatus,
      }),
      STOP_CHAT: (state) => ({
        ...state,
        executionId: null,
        messages: settleThinkingParts(state.messages),
        chatStatus: "error",
        chatError: "已中止，结果未知，请重新读取核实",
      }),
    },
  },
})

export const createAiAssistantStore = (patch?: Partial<AiAssistantState>) =>
  createStore(createInitialAiAssistantState(patch), transitionAiAssistant)
