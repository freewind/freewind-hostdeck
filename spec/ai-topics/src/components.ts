/**
 * AI 话题页语义组件清单、布局槽位与 shadcn base-mira / Agent Elements 落地映射（SSOT）。
 *
 * 状态机与 deriveAiTopicsView 只引用 SemanticComponentId，不绑定 React 或 UI 库实现。
 */

import type { ComponentSpec } from "../../_shared/component"

export type SemanticComponentId =
  | "PageHeaderRegion"
  | "TopicSettingsTrigger"
  | "MobileTopicSheetTrigger"
  | "MobileThreadSheetTrigger"
  | "TopicsLoadErrorAlert"
  | "SettingsLoadErrorAlert"
  | "ModelUnconfiguredBanner"
  | "SettingsLoadingSkeleton"
  | "TopicListPanel"
  | "CreateTopicButton"
  | "ThreadListPanel"
  | "CreateThreadButton"
  | "ArchivedThreadsCollapsible"
  | "ThreadActionMenu"
  | "ThreadChatRegion"
  | "ThreadActivityIndicator"
  | "ArchivedThreadBanner"
  | "ChatErrorAlert"
  | "ArchivedMessageHistory"
  | "TopicSettingsDialog"
  | "MobileTopicSheet"
  | "MobileThreadSheet"
  | "CreateTopicDialog"
  | "CreateThreadDialog"
  | "RenameThreadDialog"
  | "DeleteThreadConfirmModal"

export const AI_TOPICS_COMPONENTS: Readonly<
  Record<SemanticComponentId, ComponentSpec<SemanticComponentId>>
> = {
  PageHeaderRegion: {
    id: "PageHeaderRegion",
    role: "region",
    slot: "page.header",
    implement: {
      library: "project",
      component: "PageHeader",
      source: "@web/components/PageHeader",
    },
  },
  TopicSettingsTrigger: {
    id: "TopicSettingsTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "打开话题独立设置弹窗（模型、Thinking 档位、系统提示词）",
    },
  },
  MobileTopicSheetTrigger: {
    id: "MobileTopicSheetTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅窄屏显示，展示当前话题标题或「选择话题」，点击弹出左侧抽屉",
    },
  },
  MobileThreadSheetTrigger: {
    id: "MobileThreadSheetTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅窄屏且已解析到活动线程时显示，点击弹出右侧线程抽屉",
    },
  },
  TopicsLoadErrorAlert: {
    id: "TopicsLoadErrorAlert",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "话题列表加载失败时持续展示，不用 toast 替代",
    },
  },
  SettingsLoadErrorAlert: {
    id: "SettingsLoadErrorAlert",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "话题设置加载失败时持续展示",
    },
  },
  ModelUnconfiguredBanner: {
    id: "ModelUnconfiguredBanner",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert + Button",
      source: "@web/components/ui/alert",
      notes: "未同时配置 providerId 与 modelId 时展示，含「去设置模型」按钮",
    },
  },
  SettingsLoadingSkeleton: {
    id: "SettingsLoadingSkeleton",
    role: "feedback",
    slot: "page.body",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
    },
  },
  TopicListPanel: {
    id: "TopicListPanel",
    role: "region",
    slot: "page.workspace.topics",
    implement: {
      library: "project",
      component: "TopicList",
      source: "@web/features/ai-topics/TopicList",
      notes: "桌面固定左栏；手机未选中话题时占主区，选中话题后收进左侧抽屉",
    },
  },
  CreateTopicButton: {
    id: "CreateTopicButton",
    role: "trigger",
    slot: "page.workspace.topics.header",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ThreadListPanel: {
    id: "ThreadListPanel",
    role: "region",
    slot: "page.workspace.threads",
    implement: {
      library: "project",
      component: "ThreadPanel",
      source: "@web/features/ai-topics/ThreadPanel",
      notes: "桌面固定中栏；手机收进右侧抽屉",
    },
  },
  CreateThreadButton: {
    id: "CreateThreadButton",
    role: "trigger",
    slot: "page.workspace.threads.header",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "话题执行中禁用，防止与 Agent 并发改线程结构",
    },
  },
  ArchivedThreadsCollapsible: {
    id: "ArchivedThreadsCollapsible",
    role: "region",
    slot: "page.workspace.threads.archived",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  ThreadActionMenu: {
    id: "ThreadActionMenu",
    role: "popover",
    slot: "page.workspace.threads.row.right",
    implement: {
      library: "shadcn/ui",
      component: "DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes: "含重命名、归档/恢复、删除三项；话题执行中触发按钮禁用",
    },
  },
  ThreadChatRegion: {
    id: "ThreadChatRegion",
    role: "region",
    slot: "page.workspace.chat",
    implement: {
      library: "agent-elements",
      component: "AgentChat + InputBar",
      source: "@web/components/agent-elements/agent-chat",
      notes:
        "通过 slots.InputBar 注入模块级 ThreadInputBar，仅未归档线程可输入",
    },
  },
  ThreadActivityIndicator: {
    id: "ThreadActivityIndicator",
    role: "feedback",
    slot: "page.workspace.chat.header",
    implement: {
      library: "native",
      component: "span + LoaderCircle",
      notes: "展示「正在提交」/ 工具标签 /「正在回答」",
    },
  },
  ArchivedThreadBanner: {
    id: "ArchivedThreadBanner",
    role: "feedback",
    slot: "page.workspace.chat.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "归档线程顶部提示只保留历史、不能提问",
    },
  },
  ChatErrorAlert: {
    id: "ChatErrorAlert",
    role: "feedback",
    slot: "page.workspace.chat.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "执行失败、中止或连接中断时展示「这次执行的结果无法确认」",
    },
  },
  ArchivedMessageHistory: {
    id: "ArchivedMessageHistory",
    role: "region",
    slot: "page.workspace.chat.body",
    implement: {
      library: "project",
      component: "MessageHistory",
      source: "@web/features/ai-topics/ThreadChat",
      notes: "归档线程无输入框，仅以只读列表展示历史消息",
    },
  },
  TopicSettingsDialog: {
    id: "TopicSettingsDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "TopicSettingsTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Dialog + Combobox + Textarea",
      source: "@web/features/ai-topics/TopicSettingsDialog",
      notes: "独立于 AI 助手设置，含乐观锁 409 冲突提示与恢复默认提示词",
    },
  },
  MobileTopicSheet: {
    id: "MobileTopicSheet",
    role: "modal",
    slot: "mobile.sheet.left",
    anchorTo: "MobileTopicSheetTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
    },
  },
  MobileThreadSheet: {
    id: "MobileThreadSheet",
    role: "modal",
    slot: "mobile.sheet.right",
    anchorTo: "MobileThreadSheetTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
    },
  },
  CreateTopicDialog: {
    id: "CreateTopicDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "CreateTopicButton",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
    },
  },
  CreateThreadDialog: {
    id: "CreateThreadDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "CreateThreadButton",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
    },
  },
  RenameThreadDialog: {
    id: "RenameThreadDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "ThreadActionMenu",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
    },
  },
  DeleteThreadConfirmModal: {
    id: "DeleteThreadConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ThreadActionMenu",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "明示线程标题与将同步删除的消息条数；提交中不可关闭",
    },
  },
}
