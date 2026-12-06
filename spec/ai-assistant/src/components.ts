/**
 * AI 助手语义组件清单、布局槽位与 shadcn base-mira / Agent Elements 落地映射（SSOT）。
 *
 * 状态机与 deriveAiAssistantView 只引用 SemanticComponentId，不绑定 React 或 UI 库实现。
 */

import type { ComponentSpec } from "../../_shared/component"

export type SemanticComponentId =
  | "AiAssistantTriggerButton"
  | "AiAssistantSheet"
  | "NewConversationButton"
  | "RunningHintText"
  | "SettingsErrorAlert"
  | "SettingsLoadingSkeleton"
  | "ModelUnconfiguredAlert"
  | "SessionExpiredAlert"
  | "AssistantAgentChat"
  | "AssistantToolCard"
  | "PiAssistantSettingsCard"

export const AI_ASSISTANT_COMPONENTS: Readonly<
  Record<SemanticComponentId, ComponentSpec<SemanticComponentId>>
> = {
  AiAssistantTriggerButton: {
    id: "AiAssistantTriggerButton",
    role: "trigger",
    slot: "global.topbar.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/features/ai-assistant/AiAssistantButton",
      notes:
        "顶栏与各功能页共用的 AI 助手入口；可传入页面快照 context 预填输入框",
    },
  },
  AiAssistantSheet: {
    id: "AiAssistantSheet",
    role: "modal",
    slot: "global.sheet.right",
    anchorTo: "AiAssistantTriggerButton",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes:
        "全局单例右侧抽屉，接入 useHistoryOverlay，关闭保留 sessionId 与消息",
    },
  },
  NewConversationButton: {
    id: "NewConversationButton",
    role: "trigger",
    slot: "sheet.header.actions",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes:
        "流式生成中（submitted/streaming）禁用，避免正在运行的答复失去归宿",
    },
  },
  RunningHintText: {
    id: "RunningHintText",
    role: "feedback",
    slot: "sheet.header.actions",
    implement: {
      library: "native",
      component: "span",
      notes: "仅 chatRunning 时显示「正在回答，可先中止再新建」",
    },
  },
  SettingsErrorAlert: {
    id: "SettingsErrorAlert",
    role: "feedback",
    slot: "sheet.body",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "读取助手设置失败时持续展示「读取助手设置失败」",
    },
  },
  SettingsLoadingSkeleton: {
    id: "SettingsLoadingSkeleton",
    role: "feedback",
    slot: "sheet.body",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
    },
  },
  ModelUnconfiguredAlert: {
    id: "ModelUnconfiguredAlert",
    role: "feedback",
    slot: "sheet.body",
    implement: {
      library: "shadcn/ui",
      component: "Alert + Button",
      source: "@web/components/ui/alert",
      notes:
        "未配置 providerId/modelId 时引导「去设置模型」，关闭浮层并跳到 Pi 页 assistant 标签",
    },
  },
  SessionExpiredAlert: {
    id: "SessionExpiredAlert",
    role: "feedback",
    slot: "sheet.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes:
        "chat.errorStatus === 404 时展示「会话已过期」，引导点击新建对话，绝不自动重发",
    },
  },
  AssistantAgentChat: {
    id: "AssistantAgentChat",
    role: "region",
    slot: "sheet.body",
    implement: {
      library: "agent-elements",
      component: "AgentChat + PrefilledInputBar",
      source: "@web/components/agent-elements/agent-chat",
      notes:
        "模块级 PrefilledInputBar 消费 initialContext；注册 call_computer_manager_api 渲染器",
    },
  },
  AssistantToolCard: {
    id: "AssistantToolCard",
    role: "region",
    slot: "chat.message.part",
    implement: {
      library: "project",
      component: "AiAssistantToolCard",
      source: "@web/features/ai-assistant/AiAssistantToolCard",
      notes:
        "只读展示 method/path、状态徽标（执行中/HTTP xxx/完成/失败）及 600 字符截断结果",
    },
  },
  PiAssistantSettingsCard: {
    id: "PiAssistantSettingsCard",
    role: "region",
    slot: "pi.tab.assistant",
    implement: {
      library: "project",
      component: "SettingsCard",
      source: "@web/features/ai-assistant/SettingsCard",
      notes:
        "挂载于 Pi 页「AI 助手」子标签：目录强校验、恢复默认提示词与 SHA-256 乐观锁保存",
    },
  },
}
