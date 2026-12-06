/**
 * AI 话题页无副作用视图派生（SSOT）。
 *
 * 所有语义组件的显隐、禁用、活动线程回退、轮询状态与互斥弹窗均由 state 派生。
 */

import { isTopicRunning } from "./aiTopicsMachine"
import { resolveActiveThread, type TopicThinkingOption } from "./protocol"
import type { AiTopicsState } from "./types"

export type AiTopicsView = {
  readonly MobileTopicSheetTrigger: {
    readonly visible: boolean
    readonly label: string
  }
  readonly MobileThreadSheetTrigger: {
    readonly visible: boolean
    readonly label: string | null
  }
  readonly TopicsLoadErrorAlert: { readonly visible: boolean }
  readonly SettingsLoadErrorAlert: { readonly visible: boolean }
  readonly ModelUnconfiguredBanner: { readonly visible: boolean }
  readonly SettingsLoadingSkeleton: { readonly visible: boolean }
  readonly TopicListPanel: {
    readonly visibleInline: boolean
    readonly activeTopicId: string | null
  }
  readonly ThreadListPanel: {
    readonly visibleInline: boolean
    readonly activeThreadId: string | null
    readonly activeCount: number
    readonly archivedCount: number
    readonly mutationsDisabled: boolean
  }
  readonly CreateThreadButton: { readonly disabled: boolean }
  readonly ThreadActionMenu: { readonly disabled: boolean }
  readonly ThreadChatRegion: {
    readonly visible: boolean
    readonly effectiveThreadId: string | null
    readonly chatStatus: "ready" | "streaming" | "error"
    readonly archived: boolean
    readonly canSend: boolean
    readonly pollingActive: boolean
  }
  readonly ThreadActivityIndicator: {
    readonly visible: boolean
    readonly label: string | null
  }
  readonly ArchivedThreadBanner: { readonly visible: boolean }
  readonly ArchivedMessageHistory: { readonly visible: boolean }
  readonly ChatErrorAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly TopicSettingsDialog: {
    readonly open: boolean
    readonly canSubmit: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly thinkingLevel: TopicThinkingOption | null
    readonly errorMessage: string | null
  }
  readonly MobileTopicSheet: { readonly open: boolean }
  readonly MobileThreadSheet: { readonly open: boolean }
  readonly CreateTopicDialog: {
    readonly open: boolean
    readonly canSubmit: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
  readonly CreateThreadDialog: {
    readonly open: boolean
    readonly canSubmit: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
  readonly RenameThreadDialog: {
    readonly open: boolean
    readonly threadId: string | null
    readonly canSubmit: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
  readonly DeleteThreadConfirmModal: {
    readonly open: boolean
    readonly threadId: string | null
    readonly threadTitle: string | null
    readonly messageCount: number
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
}

export const deriveAiTopicsView = (state: AiTopicsState): AiTopicsView => {
  const isDesktop = state.viewport === "desktop"
  const running = isTopicRunning(state)
  const activeTopic =
    state.selectedTopicId !== null
      ? (state.topics.find((item) => item.id === state.selectedTopicId) ?? null)
      : null
  const activeThread = resolveActiveThread(
    state.threads,
    state.selectedThreadId
  )
  const archived = activeThread !== null && activeThread.archivedAt !== null
  const workspaceReady = state.settingsStatus === "ready" && state.configured
  const showChat = workspaceReady && state.selectedTopicId !== null
  const overlay = state.overlay

  return {
    MobileTopicSheetTrigger: {
      visible: !isDesktop,
      label: activeTopic?.title ?? "选择话题",
    },
    MobileThreadSheetTrigger: {
      visible: !isDesktop && activeThread !== null,
      label: activeThread?.title ?? null,
    },
    TopicsLoadErrorAlert: { visible: state.topicsStatus === "error" },
    SettingsLoadErrorAlert: { visible: state.settingsStatus === "error" },
    ModelUnconfiguredBanner: {
      visible: state.settingsStatus === "ready" && !state.configured,
    },
    SettingsLoadingSkeleton: { visible: state.settingsStatus === "loading" },
    TopicListPanel: {
      visibleInline:
        workspaceReady && (isDesktop || state.selectedTopicId === null),
      activeTopicId: state.selectedTopicId,
    },
    ThreadListPanel: {
      visibleInline: workspaceReady && isDesktop,
      activeThreadId: activeThread?.id ?? null,
      activeCount: state.threads.filter((thread) => thread.archivedAt === null)
        .length,
      archivedCount: state.threads.filter(
        (thread) => thread.archivedAt !== null
      ).length,
      mutationsDisabled: running,
    },
    CreateThreadButton: {
      disabled: running || state.selectedTopicId === null || !workspaceReady,
    },
    ThreadActionMenu: { disabled: running },
    ThreadChatRegion: {
      visible: showChat,
      effectiveThreadId: activeThread?.id ?? null,
      chatStatus: running
        ? "streaming"
        : state.chatError !== null
          ? "error"
          : "ready",
      archived,
      canSend:
        showChat &&
        activeThread !== null &&
        !archived &&
        !state.messagesLoading &&
        !running,
      pollingActive: showChat && running,
    },
    ThreadActivityIndicator: {
      visible: showChat && activeThread !== null && running,
      label: running ? (state.chatActivity ?? "正在回答") : null,
    },
    ArchivedThreadBanner: {
      visible: showChat && activeThread !== null && archived,
    },
    ArchivedMessageHistory: {
      visible:
        showChat && activeThread !== null && archived && !state.messagesLoading,
    },
    ChatErrorAlert: {
      visible: showChat && activeThread !== null && state.chatError !== null,
      message: state.chatError,
    },
    TopicSettingsDialog: {
      open: overlay.kind === "topicSettings",
      canSubmit:
        overlay.kind === "topicSettings" &&
        overlay.selectionValid &&
        !overlay.submitting,
      submitting: overlay.kind === "topicSettings" && overlay.submitting,
      canDismiss: overlay.kind === "topicSettings" && !overlay.submitting,
      thinkingLevel:
        overlay.kind === "topicSettings" ? overlay.draftThinkingLevel : null,
      errorMessage: overlay.kind === "topicSettings" ? overlay.error : null,
    },
    MobileTopicSheet: { open: overlay.kind === "mobileTopicSheet" },
    MobileThreadSheet: { open: overlay.kind === "mobileThreadSheet" },
    CreateTopicDialog: {
      open: overlay.kind === "createTopic",
      canSubmit:
        overlay.kind === "createTopic" &&
        overlay.title.trim().length > 0 &&
        !overlay.submitting,
      submitting: overlay.kind === "createTopic" && overlay.submitting,
      canDismiss: overlay.kind === "createTopic" && !overlay.submitting,
    },
    CreateThreadDialog: {
      open: overlay.kind === "createThread",
      canSubmit:
        overlay.kind === "createThread" &&
        overlay.title.trim().length > 0 &&
        !overlay.submitting,
      submitting: overlay.kind === "createThread" && overlay.submitting,
      canDismiss: overlay.kind === "createThread" && !overlay.submitting,
    },
    RenameThreadDialog: {
      open: overlay.kind === "renameThread",
      threadId: overlay.kind === "renameThread" ? overlay.threadId : null,
      canSubmit:
        overlay.kind === "renameThread" &&
        overlay.title.trim().length > 0 &&
        !overlay.submitting,
      submitting: overlay.kind === "renameThread" && overlay.submitting,
      canDismiss: overlay.kind === "renameThread" && !overlay.submitting,
    },
    DeleteThreadConfirmModal: {
      open: overlay.kind === "confirmDeleteThread",
      threadId:
        overlay.kind === "confirmDeleteThread" ? overlay.threadId : null,
      threadTitle:
        overlay.kind === "confirmDeleteThread" ? overlay.threadTitle : null,
      messageCount:
        overlay.kind === "confirmDeleteThread" ? overlay.messageCount : 0,
      submitting: overlay.kind === "confirmDeleteThread" && overlay.submitting,
      canDismiss: overlay.kind === "confirmDeleteThread" && !overlay.submitting,
      errorMessage:
        overlay.kind === "confirmDeleteThread" ? overlay.error : null,
    },
  }
}
