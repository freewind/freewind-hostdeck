/**
 * AI 通话页语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 状态机与 deriveAiCallView 只引用 SemanticComponentId，不绑定 React 或 UI 库实现。
 */

import type { ComponentSpec } from "../../_shared/component"

export type SemanticComponentId =
  | "PageHeaderRegion"
  | "PersonaDialogTrigger"
  | "HistorySheetTrigger"
  | "NewCallButton"
  | "PersonaSelectorRow"
  | "SessionsLoadingSkeleton"
  | "EmptyCallState"
  | "CallStatusIndicator"
  | "CallErrorBanner"
  | "TranscriptListRegion"
  | "PushToTalkPad"
  | "HistorySheet"
  | "PersonaManagerDialog"
  | "DeletePersonaConfirmModal"

export const AI_CALL_COMPONENTS: Readonly<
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
      notes: "标题「AI 通话」，右侧放通话角色、历史、新通话三个操作入口",
    },
  },
  PersonaDialogTrigger: {
    id: "PersonaDialogTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "aria-label='通话角色'，打开角色管理弹窗",
    },
  },
  HistorySheetTrigger: {
    id: "HistorySheetTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "打开历史通话抽屉",
    },
  },
  NewCallButton: {
    id: "NewCallButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "有角色时创建新通话；无角色时直接打开角色管理弹窗",
    },
  },
  PersonaSelectorRow: {
    id: "PersonaSelectorRow",
    role: "region",
    slot: "page.subheader",
    implement: {
      library: "native",
      component: "button[]",
      notes: "横向滚动角色胶囊列表，仅 personas.length > 0 时渲染",
    },
  },
  SessionsLoadingSkeleton: {
    id: "SessionsLoadingSkeleton",
    role: "feedback",
    slot: "page.body",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
    },
  },
  EmptyCallState: {
    id: "EmptyCallState",
    role: "feedback",
    slot: "page.body",
    implement: {
      library: "shadcn/ui",
      component: "Empty + Button",
      source: "@web/components/ui/empty",
      notes: "尚无任何通话记录时显示「还没有通话」与「新对话」按钮",
    },
  },
  CallStatusIndicator: {
    id: "CallStatusIndicator",
    role: "feedback",
    slot: "call.stage.top",
    implement: {
      library: "native",
      component: "span[role='status'] + LoaderCircle",
      notes: "展示「正在识别 / 按住说话 / 正在想 / 正在说」",
    },
  },
  CallErrorBanner: {
    id: "CallErrorBanner",
    role: "feedback",
    slot: "call.stage.top",
    implement: {
      library: "native",
      component: "div + TriangleAlert",
      notes:
        "按 talk.error ?? notice ?? call.error 优先级展示麦克风、识别或流失败提示",
    },
  },
  TranscriptListRegion: {
    id: "TranscriptListRegion",
    role: "region",
    slot: "call.stage.body",
    implement: {
      library: "project",
      component: "TranscriptList",
      source: "@web/features/ai-call/TranscriptList",
      notes:
        "线性消息气泡；被打断的回答标注「被打断」；落盘后抑制重复 liveText 气泡",
    },
  },
  PushToTalkPad: {
    id: "PushToTalkPad",
    role: "trigger",
    slot: "call.stage.bottom",
    implement: {
      library: "native",
      component: "button[aria-label='按住说话']",
      source: "@web/features/ai-call/CallStage",
      notes:
        "整条底部按住区域；按下解锁并停声，上滑超 60px 松开取消，含 safe-area-inset-bottom",
    },
  },
  HistorySheet: {
    id: "HistorySheet",
    role: "modal",
    slot: "global.sheet",
    anchorTo: "HistorySheetTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes: "展示历史通话列表与总次数，接入 useHistoryOverlay 返回管理",
    },
  },
  PersonaManagerDialog: {
    id: "PersonaManagerDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "PersonaDialogTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Dialog + Combobox + Input + Textarea",
      source: "@web/features/ai-call/CallPersonaDialog",
      notes: "列出全部通话角色并内联新增/编辑（名称 + 模型 + 提示词）",
    },
  },
  DeletePersonaConfirmModal: {
    id: "DeletePersonaConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "PersonaManagerDialog",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "删除角色二次确认：「用这个角色的历史通话仍能回看，但不能继续」",
    },
  },
}
