/**
 * AI 话题页纯函数状态机（SSOT）。
 *
 * 按 overlay.kind 分表管理互斥浮层与弹窗，同时保证：
 * 1. 同一时刻最多打开一个弹窗/抽屉；
 * 2. 话题运行期间禁止新建/重命名/归档/删除线程，避免与 Agent 并发改线程结构；
 * 3. 删除线程前必须二次确认，提交中不可被 Esc/遮罩关闭，删除后活动线程不悬空；
 * 4. 未配置模型、归档线程、空白提问或已在运行中的发送事件一律原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  normalizeTopicLocation,
  resolveActiveThread,
  TOPIC_THINKING_DEFAULT,
  toolActivityLabel,
} from "./protocol"
import type {
  AiTopicsEvent,
  AiTopicsOverlay,
  AiTopicsState,
  ThreadSummary,
  TopicSummary,
} from "./types"

export const createInitialAiTopicsState = (
  patch?: Partial<AiTopicsState>
): AiTopicsState => ({
  viewport: "mobile",
  settingsStatus: "loading",
  configured: false,
  topicsStatus: "loading",
  topics: [],
  selectedTopicId: null,
  selectedThreadId: null,
  threads: [],
  messagesLoading: false,
  chatRunning: false,
  chatActivity: null,
  chatError: null,
  chatErrorStatus: null,
  overlay: { kind: "none" },
  ...patch,
})

const isOverlaySubmitting = (overlay: AiTopicsOverlay): boolean =>
  (overlay.kind === "topicSettings" ||
    overlay.kind === "createTopic" ||
    overlay.kind === "createThread" ||
    overlay.kind === "renameThread" ||
    overlay.kind === "confirmDeleteThread") &&
  overlay.submitting

export const isTopicRunning = (state: AiTopicsState): boolean => {
  if (state.chatRunning) return true
  if (state.selectedTopicId === null) return false
  const topic = state.topics.find((item) => item.id === state.selectedTopicId)
  return topic?.status === "running"
}

const syncTopicInList = (
  topics: readonly TopicSummary[],
  topicId: string,
  updater: (topic: TopicSummary) => TopicSummary
): readonly TopicSummary[] =>
  topics.map((topic) => (topic.id === topicId ? updater(topic) : topic))

const activeThreadOf = (state: AiTopicsState): ThreadSummary | null =>
  resolveActiveThread(state.threads, state.selectedThreadId)

const commonHandlers = {
  SET_VIEWPORT: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "SET_VIEWPORT" }>
  ): AiTopicsState => {
    if (state.viewport === event.viewport) return state
    const closingMobileSheet =
      event.viewport === "desktop" &&
      (state.overlay.kind === "mobileTopicSheet" ||
        state.overlay.kind === "mobileThreadSheet")
    return {
      ...state,
      viewport: event.viewport,
      overlay: closingMobileSheet ? { kind: "none" } : state.overlay,
    }
  },
  SYNC_SETTINGS: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "SYNC_SETTINGS" }>
  ): AiTopicsState => {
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
  SYNC_TOPICS: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "SYNC_TOPICS" }>
  ): AiTopicsState => ({
    ...state,
    topicsStatus: event.status,
    topics: event.topics,
  }),
  SYNC_TOPIC_DETAIL: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "SYNC_TOPIC_DETAIL" }>
  ): AiTopicsState => {
    if (state.selectedTopicId !== event.topicId) return state
    const nextSelectedThread =
      state.selectedThreadId !== null &&
      event.threads.some((thread) => thread.id === state.selectedThreadId)
        ? state.selectedThreadId
        : null
    const nextUnread = event.threads.reduce(
      (sum, thread) => sum + thread.unreadCount,
      0
    )
    const nextThreadCount = event.threads.filter(
      (thread) => thread.archivedAt === null
    ).length
    return {
      ...state,
      threads: event.threads,
      selectedThreadId: nextSelectedThread,
      topics: syncTopicInList(state.topics, event.topicId, (topic) => ({
        ...topic,
        status: event.status,
        threadCount: nextThreadCount,
        unreadCount: nextUnread,
      })),
    }
  },
  SET_MESSAGES_LOADING: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "SET_MESSAGES_LOADING" }>
  ): AiTopicsState =>
    state.messagesLoading === event.loading
      ? state
      : { ...state, messagesLoading: event.loading },
  APPLY_LOCATION: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "APPLY_LOCATION" }>
  ): AiTopicsState => {
    const normalized = normalizeTopicLocation({
      topic: event.topic,
      thread: event.thread,
    })
    if (
      state.selectedTopicId === normalized.topicId &&
      state.selectedThreadId === normalized.threadId
    ) {
      return state
    }
    const topicChanged = state.selectedTopicId !== normalized.topicId
    return {
      ...state,
      selectedTopicId: normalized.topicId,
      selectedThreadId: normalized.threadId,
      threads: topicChanged ? [] : state.threads,
      chatError: topicChanged ? null : state.chatError,
      chatErrorStatus: topicChanged ? null : state.chatErrorStatus,
    }
  },
  MARK_THREAD_READ_OK: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "MARK_THREAD_READ_OK" }>
  ): AiTopicsState => {
    const target = state.threads.find((thread) => thread.id === event.threadId)
    if (!target || target.unreadCount === 0) return state
    const nextThreads = state.threads.map((thread) =>
      thread.id === event.threadId ? { ...thread, unreadCount: 0 } : thread
    )
    const nextUnread = nextThreads.reduce(
      (sum, thread) => sum + thread.unreadCount,
      0
    )
    return {
      ...state,
      threads: nextThreads,
      topics:
        state.selectedTopicId !== null
          ? syncTopicInList(state.topics, state.selectedTopicId, (topic) => ({
              ...topic,
              unreadCount: nextUnread,
            }))
          : state.topics,
    }
  },
  STREAM_TOOL: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "STREAM_TOOL" }>
  ): AiTopicsState => {
    if (!state.chatRunning) return state
    const nextActivity =
      event.status === "running" ? toolActivityLabel(event.name) : "正在回答"
    if (state.chatActivity === nextActivity) return state
    return { ...state, chatActivity: nextActivity }
  },
  STREAM_DELTA: (state: AiTopicsState): AiTopicsState => {
    if (!state.chatRunning || state.chatActivity !== null) return state
    return { ...state, chatActivity: "正在回答" }
  },
  STREAM_ERROR: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "STREAM_ERROR" }>
  ): AiTopicsState => {
    if (!state.chatRunning) return state
    return { ...state, chatError: event.message }
  },
  STREAM_DONE: (state: AiTopicsState): AiTopicsState => {
    if (!state.chatRunning) return state
    return {
      ...state,
      chatRunning: false,
      chatActivity: null,
    }
  },
  STREAM_DISCONNECTED: (state: AiTopicsState): AiTopicsState => {
    if (!state.chatRunning) return state
    return {
      ...state,
      chatRunning: false,
      chatActivity: null,
      chatError: "连接中断，结果未知，请重新读取核实",
    }
  },
  STREAM_FAILED: (
    state: AiTopicsState,
    event: Extract<AiTopicsEvent, { readonly type: "STREAM_FAILED" }>
  ): AiTopicsState => {
    if (!state.chatRunning) return state
    return {
      ...state,
      chatRunning: false,
      chatActivity: null,
      chatError: event.aborted
        ? "已中止，结果未知，请重新读取核实"
        : event.message || "网络请求失败，结果未知，请重新读取核实",
      chatErrorStatus: event.status ?? state.chatErrorStatus,
    }
  },
  STOP_CHAT: (state: AiTopicsState): AiTopicsState => {
    if (!state.chatRunning || state.selectedTopicId === null) return state
    return {
      ...state,
      chatRunning: false,
      chatActivity: null,
      chatError: "已中止，结果未知，请重新读取核实",
    }
  },
}

const selectTopicHandler = (
  state: AiTopicsState,
  event: Extract<AiTopicsEvent, { readonly type: "SELECT_TOPIC" }>
): AiTopicsState => {
  const topicId = event.topicId.trim()
  if (!topicId) return state
  const closingSheet = state.overlay.kind === "mobileTopicSheet"
  if (state.selectedTopicId === topicId && state.selectedThreadId === null) {
    return closingSheet ? { ...state, overlay: { kind: "none" } } : state
  }
  return {
    ...state,
    selectedTopicId: topicId,
    selectedThreadId: null,
    threads: state.selectedTopicId === topicId ? state.threads : [],
    chatError: null,
    chatErrorStatus: null,
    overlay: closingSheet ? { kind: "none" } : state.overlay,
  }
}

const selectThreadHandler = (
  state: AiTopicsState,
  event: Extract<AiTopicsEvent, { readonly type: "SELECT_THREAD" }>
): AiTopicsState => {
  if (!state.threads.some((thread) => thread.id === event.threadId)) {
    return state
  }
  const closingSheet = state.overlay.kind === "mobileThreadSheet"
  if (state.selectedThreadId === event.threadId) {
    return closingSheet ? { ...state, overlay: { kind: "none" } } : state
  }
  return {
    ...state,
    selectedThreadId: event.threadId,
    overlay: closingSheet ? { kind: "none" } : state.overlay,
  }
}

export const transitionAiTopics = createStateTable<
  AiTopicsState,
  AiTopicsEvent,
  AiTopicsOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  onAny: commonHandlers,
  states: {
    none: {
      SELECT_TOPIC: selectTopicHandler,
      SELECT_THREAD: selectThreadHandler,
      OPEN_SETTINGS: (state, event) => ({
        ...state,
        overlay: {
          kind: "topicSettings",
          draftProviderId: event.providerId ?? "",
          draftModelId: event.modelId ?? "",
          draftThinkingLevel: event.thinkingLevel ?? TOPIC_THINKING_DEFAULT,
          draftSystemPrompt: event.systemPrompt ?? null,
          selectionValid: event.selectionValid ?? false,
          submitting: false,
          error: null,
        },
      }),
      OPEN_MOBILE_TOPIC_SHEET: (state) => {
        if (state.viewport !== "mobile") return state
        return { ...state, overlay: { kind: "mobileTopicSheet" } }
      },
      OPEN_MOBILE_THREAD_SHEET: (state) => {
        if (state.viewport !== "mobile" || activeThreadOf(state) === null) {
          return state
        }
        return { ...state, overlay: { kind: "mobileThreadSheet" } }
      },
      OPEN_CREATE_TOPIC: (state) => {
        if (!state.configured) return state
        return {
          ...state,
          overlay: { kind: "createTopic", title: "", submitting: false },
        }
      },
      OPEN_CREATE_THREAD: (state) => {
        if (
          !state.configured ||
          state.selectedTopicId === null ||
          isTopicRunning(state)
        ) {
          return state
        }
        return {
          ...state,
          overlay: { kind: "createThread", title: "", submitting: false },
        }
      },
      OPEN_RENAME_THREAD: (state, event) => {
        if (isTopicRunning(state)) return state
        const target = state.threads.find(
          (thread) => thread.id === event.threadId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "renameThread",
            threadId: target.id,
            title: target.title,
            submitting: false,
          },
        }
      },
      TOGGLE_ARCHIVE_THREAD_OK: (state, event) => {
        if (isTopicRunning(state)) return state
        const target = state.threads.find(
          (thread) => thread.id === event.threadId
        )
        if (!target) return state
        const nextThreads = state.threads.map((thread) =>
          thread.id === event.threadId
            ? {
                ...thread,
                archivedAt: event.archivedAt,
                unreadCount: event.archivedAt !== null ? 0 : thread.unreadCount,
              }
            : thread
        )
        return {
          ...state,
          threads: nextThreads,
          topics:
            state.selectedTopicId !== null
              ? syncTopicInList(state.topics, state.selectedTopicId, (t) => ({
                  ...t,
                  threadCount: nextThreads.filter(
                    (item) => item.archivedAt === null
                  ).length,
                  unreadCount: nextThreads.reduce(
                    (sum, item) => sum + item.unreadCount,
                    0
                  ),
                }))
              : state.topics,
        }
      },
      OPEN_DELETE_THREAD: (state, event) => {
        if (isTopicRunning(state)) return state
        const target = state.threads.find(
          (thread) => thread.id === event.threadId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "confirmDeleteThread",
            threadId: target.id,
            threadTitle: target.title,
            messageCount: target.messageCount,
            submitting: false,
            error: null,
          },
        }
      },
      SEND_PROMPT: (state, event) => {
        const prompt = event.prompt.trim()
        const thread = activeThreadOf(state)
        if (
          !prompt ||
          !state.configured ||
          state.selectedTopicId === null ||
          thread === null ||
          thread.archivedAt !== null ||
          state.chatRunning
        ) {
          return state
        }
        return {
          ...state,
          chatRunning: true,
          chatActivity: "正在提交",
          chatError: null,
          chatErrorStatus: null,
        }
      },
    },
    topicSettings: {
      UPDATE_SETTINGS_DRAFT: (state, event) => {
        if (
          state.overlay.kind !== "topicSettings" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draftProviderId: event.providerId ?? state.overlay.draftProviderId,
            draftModelId: event.modelId ?? state.overlay.draftModelId,
            draftThinkingLevel:
              event.thinkingLevel ?? state.overlay.draftThinkingLevel,
            draftSystemPrompt:
              event.systemPrompt !== undefined
                ? event.systemPrompt
                : state.overlay.draftSystemPrompt,
            selectionValid:
              event.selectionValid ?? state.overlay.selectionValid,
            error: null,
          },
        }
      },
      SUBMIT_SETTINGS: (state) => {
        if (
          state.overlay.kind !== "topicSettings" ||
          state.overlay.submitting ||
          !state.overlay.selectionValid
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      SETTINGS_SAVE_OK: (state, event) => ({
        ...state,
        settingsStatus: "ready",
        configured: event.configured,
        overlay: { kind: "none" },
      }),
      SETTINGS_SAVE_ERR: (state, event) =>
        state.overlay.kind === "topicSettings"
          ? {
              ...state,
              overlay: {
                ...state.overlay,
                submitting: false,
                error: event.message,
              },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    mobileTopicSheet: {
      SELECT_TOPIC: selectTopicHandler,
      OPEN_CREATE_TOPIC: (state) =>
        state.configured
          ? {
              ...state,
              overlay: { kind: "createTopic", title: "", submitting: false },
            }
          : state,
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    mobileThreadSheet: {
      SELECT_THREAD: selectThreadHandler,
      OPEN_CREATE_THREAD: (state) =>
        state.configured &&
        state.selectedTopicId !== null &&
        !isTopicRunning(state)
          ? {
              ...state,
              overlay: { kind: "createThread", title: "", submitting: false },
            }
          : state,
      OPEN_RENAME_THREAD: (state, event) => {
        if (isTopicRunning(state)) return state
        const target = state.threads.find(
          (thread) => thread.id === event.threadId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "renameThread",
            threadId: target.id,
            title: target.title,
            submitting: false,
          },
        }
      },
      OPEN_DELETE_THREAD: (state, event) => {
        if (isTopicRunning(state)) return state
        const target = state.threads.find(
          (thread) => thread.id === event.threadId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "confirmDeleteThread",
            threadId: target.id,
            threadTitle: target.title,
            messageCount: target.messageCount,
            submitting: false,
            error: null,
          },
        }
      },
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    createTopic: {
      SET_CREATE_TOPIC_TITLE: (state, event) =>
        state.overlay.kind === "createTopic" &&
        !state.overlay.submitting &&
        state.overlay.title !== event.title
          ? { ...state, overlay: { ...state.overlay, title: event.title } }
          : state,
      SUBMIT_CREATE_TOPIC: (state) => {
        if (
          state.overlay.kind !== "createTopic" ||
          state.overlay.submitting ||
          !state.overlay.title.trim()
        ) {
          return state
        }
        return { ...state, overlay: { ...state.overlay, submitting: true } }
      },
      CREATE_TOPIC_OK: (state, event) => ({
        ...state,
        topics: [
          event.topic,
          ...state.topics.filter((item) => item.id !== event.topic.id),
        ],
        selectedTopicId: event.topic.id,
        selectedThreadId: null,
        threads: event.threads,
        chatError: null,
        chatErrorStatus: null,
        overlay: { kind: "none" },
      }),
      CREATE_TOPIC_ERR: (state) =>
        state.overlay.kind === "createTopic"
          ? { ...state, overlay: { ...state.overlay, submitting: false } }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    createThread: {
      SET_CREATE_THREAD_TITLE: (state, event) =>
        state.overlay.kind === "createThread" &&
        !state.overlay.submitting &&
        state.overlay.title !== event.title
          ? { ...state, overlay: { ...state.overlay, title: event.title } }
          : state,
      SUBMIT_CREATE_THREAD: (state) => {
        if (
          state.overlay.kind !== "createThread" ||
          state.overlay.submitting ||
          !state.overlay.title.trim()
        ) {
          return state
        }
        return { ...state, overlay: { ...state.overlay, submitting: true } }
      },
      CREATE_THREAD_OK: (state, event) => {
        const nextThreads = [...state.threads, event.thread]
        return {
          ...state,
          threads: nextThreads,
          selectedThreadId: event.thread.id,
          topics:
            state.selectedTopicId !== null
              ? syncTopicInList(state.topics, state.selectedTopicId, (t) => ({
                  ...t,
                  threadCount: nextThreads.filter(
                    (item) => item.archivedAt === null
                  ).length,
                }))
              : state.topics,
          overlay: { kind: "none" },
        }
      },
      CREATE_THREAD_ERR: (state) =>
        state.overlay.kind === "createThread"
          ? { ...state, overlay: { ...state.overlay, submitting: false } }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    renameThread: {
      SET_RENAME_THREAD_TITLE: (state, event) =>
        state.overlay.kind === "renameThread" &&
        !state.overlay.submitting &&
        state.overlay.title !== event.title
          ? { ...state, overlay: { ...state.overlay, title: event.title } }
          : state,
      SUBMIT_RENAME_THREAD: (state) => {
        if (
          state.overlay.kind !== "renameThread" ||
          state.overlay.submitting ||
          !state.overlay.title.trim()
        ) {
          return state
        }
        return { ...state, overlay: { ...state.overlay, submitting: true } }
      },
      RENAME_THREAD_OK: (state, event) => ({
        ...state,
        threads: state.threads.map((thread) =>
          thread.id === event.threadId
            ? { ...thread, title: event.title }
            : thread
        ),
        overlay: { kind: "none" },
      }),
      RENAME_THREAD_ERR: (state) =>
        state.overlay.kind === "renameThread"
          ? { ...state, overlay: { ...state.overlay, submitting: false } }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    confirmDeleteThread: {
      CONFIRM_DELETE_THREAD: (state) => {
        if (
          state.overlay.kind !== "confirmDeleteThread" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      DELETE_THREAD_OK: (state, event) => {
        const nextThreads = state.threads.filter(
          (thread) => thread.id !== event.threadId
        )
        const nextSelectedThread =
          state.selectedThreadId === event.threadId
            ? null
            : state.selectedThreadId
        return {
          ...state,
          threads: nextThreads,
          selectedThreadId: nextSelectedThread,
          topics:
            state.selectedTopicId !== null
              ? syncTopicInList(state.topics, state.selectedTopicId, (t) => ({
                  ...t,
                  threadCount: nextThreads.filter(
                    (item) => item.archivedAt === null
                  ).length,
                  unreadCount: nextThreads.reduce(
                    (sum, item) => sum + item.unreadCount,
                    0
                  ),
                }))
              : state.topics,
          overlay: { kind: "none" },
        }
      },
      DELETE_THREAD_ERR: (state, event) =>
        state.overlay.kind === "confirmDeleteThread"
          ? {
              ...state,
              overlay: {
                ...state.overlay,
                submitting: false,
                error: event.message,
              },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
  },
})

export const createAiTopicsStore = (patch?: Partial<AiTopicsState>) =>
  createStore(createInitialAiTopicsState(patch), transitionAiTopics)
