import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import {
  createAiTopicsStore,
  createInitialAiTopicsState,
  isTopicRunning,
  transitionAiTopics,
} from "../src/aiTopicsMachine"
import type { AiTopicsEvent } from "../src/types"
import { deriveAiTopicsView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createAiTopicsStore>) => {
  const state = store.getState()
  const view = deriveAiTopicsView(state)

  // 1. 互斥浮层不变量：同一时刻最多打开一个弹窗或抽屉
  const openOverlayCount = [
    view.TopicSettingsDialog.open,
    view.MobileTopicSheet.open,
    view.MobileThreadSheet.open,
    view.CreateTopicDialog.open,
    view.CreateThreadDialog.open,
    view.RenameThreadDialog.open,
    view.DeleteThreadConfirmModal.open,
  ].filter(Boolean).length
  expect(openOverlayCount).toBeLessThanOrEqual(1)

  // 2. 未配置模型或设置未就绪时，绝不展示对话工作区
  if (state.settingsStatus !== "ready" || !state.configured) {
    expect(view.ThreadChatRegion.visible).toBe(false)
    expect(view.TopicListPanel.visibleInline).toBe(false)
  }

  // 3. 话题执行中时，线程写操作入口必须禁用
  if (isTopicRunning(state)) {
    expect(view.CreateThreadButton.disabled).toBe(true)
    expect(view.ThreadActionMenu.disabled).toBe(true)
  }

  // 4. 归档线程绝不允许发送提问
  if (view.ThreadChatRegion.archived) {
    expect(view.ThreadChatRegion.canSend).toBe(false)
  }

  // 5. 活动线程有效时必须存在于当前线程列表，不悬空
  if (view.ThreadChatRegion.effectiveThreadId !== null) {
    expect(
      state.threads.some(
        (thread) => thread.id === view.ThreadChatRegion.effectiveThreadId
      )
    ).toBe(true)
  }

  // 6. 提交中的弹窗不可直接关闭
  if (view.DeleteThreadConfirmModal.submitting) {
    expect(view.DeleteThreadConfirmModal.canDismiss).toBe(false)
  }
  if (view.TopicSettingsDialog.submitting) {
    expect(view.TopicSettingsDialog.canDismiss).toBe(false)
  }
}

describe("AI Topics state machine invariants", () => {
  it("无意义事件原样返回上一状态引用", () => {
    const base = createInitialAiTopicsState({
      settingsStatus: "ready",
      configured: false,
    })
    expect(
      transitionAiTopics(base, { type: "SEND_PROMPT", prompt: "hi" })
    ).toBe(base)
    expect(transitionAiTopics(base, { type: "STOP_CHAT" })).toBe(base)
    expect(transitionAiTopics(base, { type: "CLOSE_OVERLAY" })).toBe(base)
  })

  it("确定性伪随机事件流每步保持全部不变量且收尾不卡死", () => {
    const store = createAiTopicsStore({
      viewport: "mobile",
      settingsStatus: "ready",
      configured: true,
      topicsStatus: "ready",
      topics: [
        {
          id: "t1",
          title: "话题一",
          status: "idle",
          threadCount: 2,
          unreadCount: 1,
        },
      ],
      selectedTopicId: "t1",
      threads: [
        {
          id: "th1",
          title: "默认线程",
          archivedAt: null,
          messageCount: 1,
          unreadCount: 0,
        },
        {
          id: "th2",
          title: "子问题",
          archivedAt: null,
          messageCount: 2,
          unreadCount: 1,
        },
      ],
    })

    const pool: readonly AiTopicsEvent[] = [
      { type: "SET_VIEWPORT", viewport: "desktop" },
      { type: "SET_VIEWPORT", viewport: "mobile" },
      { type: "APPLY_LOCATION", topic: "", thread: "" },
      { type: "SELECT_TOPIC", topicId: "t1" },
      { type: "SELECT_THREAD", threadId: "th1" },
      { type: "SELECT_THREAD", threadId: "th2" },
      {
        type: "SYNC_TOPIC_DETAIL",
        topicId: "t1",
        status: "idle",
        threads: [
          {
            id: "th1",
            title: "默认线程",
            archivedAt: null,
            messageCount: 1,
            unreadCount: 0,
          },
          {
            id: "th2",
            title: "子问题",
            archivedAt: null,
            messageCount: 2,
            unreadCount: 1,
          },
        ],
      },
      { type: "MARK_THREAD_READ_OK", threadId: "th2" },
      {
        type: "OPEN_SETTINGS",
        providerId: "p1",
        modelId: "m1",
        selectionValid: true,
      },
      { type: "SUBMIT_SETTINGS" },
      { type: "SETTINGS_SAVE_OK", configured: true },
      { type: "SETTINGS_SAVE_ERR", message: "conflict" },
      { type: "OPEN_MOBILE_TOPIC_SHEET" },
      { type: "OPEN_MOBILE_THREAD_SHEET" },
      { type: "OPEN_CREATE_TOPIC" },
      { type: "SET_CREATE_TOPIC_TITLE", title: "新话题" },
      { type: "OPEN_CREATE_THREAD" },
      { type: "SET_CREATE_THREAD_TITLE", title: "新线程" },
      { type: "OPEN_RENAME_THREAD", threadId: "th1" },
      { type: "OPEN_DELETE_THREAD", threadId: "th2" },
      { type: "CONFIRM_DELETE_THREAD" },
      { type: "DELETE_THREAD_ERR", message: "cannot delete" },
      { type: "SEND_PROMPT", prompt: "hello" },
      { type: "STREAM_TOOL", name: "reply_thread", status: "running" },
      { type: "STREAM_TOOL", name: "reply_thread", status: "done" },
      { type: "STREAM_DONE" },
      { type: "STREAM_DISCONNECTED" },
      { type: "STOP_CHAT" },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(42)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 收尾：完成执行、解除提交并关闭浮层后，系统回到干净态
    store.dispatch({ type: "STREAM_DONE" })
    store.dispatch({ type: "SETTINGS_SAVE_ERR", message: "reset" })
    store.dispatch({ type: "DELETE_THREAD_ERR", message: "reset" })
    store.dispatch({ type: "CREATE_TOPIC_ERR" })
    store.dispatch({ type: "CREATE_THREAD_ERR" })
    store.dispatch({ type: "RENAME_THREAD_ERR" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    checkInvariants(store)
  })
})
