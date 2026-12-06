/**
 * Pi 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 事实依据：
 * - `src/web/features/pi/PiPage.tsx`
 * - `src/web/features/pi/SettingsTab.tsx`
 * - `src/web/features/pi/LabTab.tsx`
 * - `src/web/features/pi/PlaygroundTab.tsx`
 * - `src/web/features/pi/BenchmarkHistoryTab.tsx`
 * - `src/web/features/ai-assistant/SettingsCard.tsx`
 */

import type { ComponentSpec } from "../../_shared/component"

export type PiComponentId =
  | "PageHeaderRegion"
  | "PiTabNav"
  | "ModelsToolbar"
  | "ProviderSearchInput"
  | "ProviderViewToggleButton"
  | "BenchmarkAllButton"
  | "AddProviderButton"
  | "ProviderListRegion"
  | "BenchmarkHistoryPanel"
  | "PiSettingsPanel"
  | "SavePiSettingsButton"
  | "ProbeLabPanel"
  | "PlaygroundHistoryPanel"
  | "AiAssistantSettingsPanel"
  | "SaveAiAssistantSettingsButton"
  | "LabSubmitButton"
  | "LabCancelButton"
  | "LabClearSessionButton"
  | "LabProgressBanner"
  | "ProviderDraftDialog"
  | "ModelDraftDialog"
  | "DeleteProviderConfirmDialog"
  | "DeleteModelConfirmDialog"
  | "PlaygroundDrawerSheet"

export const PI_COMPONENTS: Readonly<
  Record<PiComponentId, ComponentSpec<PiComponentId>>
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
  PiTabNav: {
    id: "PiTabNav",
    role: "trigger",
    slot: "page.header.nav",
    implement: {
      library: "shadcn/ui",
      component: "Button / DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes:
        "桌面横向 6 个分区按钮，窄屏收拢进 DropdownMenu，与 URL piTab 同步",
    },
  },
  ModelsToolbar: {
    id: "ModelsToolbar",
    role: "region",
    slot: "tab.models.toolbar",
    implement: {
      library: "native",
      component: "div",
    },
  },
  ProviderSearchInput: {
    id: "ProviderSearchInput",
    role: "trigger",
    slot: "tab.models.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "只过滤列表展示，不缩减全部测速目标集合",
    },
  },
  ProviderViewToggleButton: {
    id: "ProviderViewToggleButton",
    role: "trigger",
    slot: "tab.models.toolbar.right",
    implement: {
      library: "project",
      component: "ViewToggleButton",
      source: "@web/features/pi/provider-views",
      notes: "在 card（卡片瀑布流）与 row（紧凑表格）之间切换",
    },
  },
  BenchmarkAllButton: {
    id: "BenchmarkAllButton",
    role: "trigger",
    slot: "tab.models.toolbar.right",
    implement: {
      library: "project",
      component: "BenchmarkAllButton",
      source: "@web/features/pi/provider-views",
      notes: "无目标或已有任意测速在途时禁用",
    },
  },
  AddProviderButton: {
    id: "AddProviderButton",
    role: "trigger",
    slot: "tab.models.toolbar.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ProviderListRegion: {
    id: "ProviderListRegion",
    role: "region",
    slot: "tab.models.body",
    implement: {
      library: "project",
      component: "ProviderCardView / ProviderTableView",
      source: "@web/features/pi/provider-views",
    },
  },
  BenchmarkHistoryPanel: {
    id: "BenchmarkHistoryPanel",
    role: "region",
    slot: "tab.history.body",
    implement: {
      library: "project",
      component: "BenchmarkHistoryTab",
      source: "@web/features/pi/BenchmarkHistoryTab",
      notes: "最多展示 100 条测速历史，可逐条删除",
    },
  },
  PiSettingsPanel: {
    id: "PiSettingsPanel",
    role: "region",
    slot: "tab.settings.body",
    implement: {
      library: "project",
      component: "SettingsTab",
      source: "@web/features/pi/SettingsTab",
      notes: "写入全局 settings.json，运行中会话不自动切换",
    },
  },
  SavePiSettingsButton: {
    id: "SavePiSettingsButton",
    role: "trigger",
    slot: "tab.settings.footer",
    anchorTo: "PiSettingsPanel",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ProbeLabPanel: {
    id: "ProbeLabPanel",
    role: "region",
    slot: "tab.probe.body",
    implement: {
      library: "project",
      component: "LabTab[mode=probe]",
      source: "@web/features/pi/LabTab",
      notes: "最多 4 次请求、总输出预算 4096 tokens、总时限 60 秒",
    },
  },
  PlaygroundHistoryPanel: {
    id: "PlaygroundHistoryPanel",
    role: "region",
    slot: "tab.chat.body",
    implement: {
      library: "project",
      component: "PlaygroundTab",
      source: "@web/features/pi/PlaygroundTab",
      notes: "展示近 24 小时对话记录，打开后进入右侧抽屉",
    },
  },
  AiAssistantSettingsPanel: {
    id: "AiAssistantSettingsPanel",
    role: "region",
    slot: "tab.assistant.body",
    implement: {
      library: "project",
      component: "SettingsCard",
      source: "@web/features/ai-assistant/SettingsCard",
      notes: "只写应用 settings.sqlite3 的 ai_assistant_settings 表",
    },
  },
  SaveAiAssistantSettingsButton: {
    id: "SaveAiAssistantSettingsButton",
    role: "trigger",
    slot: "tab.assistant.footer",
    anchorTo: "AiAssistantSettingsPanel",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  LabSubmitButton: {
    id: "LabSubmitButton",
    role: "trigger",
    slot: "lab.footer",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "运行中或提交中禁用防重复触发费用",
    },
  },
  LabCancelButton: {
    id: "LabCancelButton",
    role: "trigger",
    slot: "lab.footer",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅活动运行中启用；中止后状态记为 unknown",
    },
  },
  LabClearSessionButton: {
    id: "LabClearSessionButton",
    role: "trigger",
    slot: "lab.footer",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "运行中禁用；后端同样对活动运行/任务返回 409",
    },
  },
  LabProgressBanner: {
    id: "LabProgressBanner",
    role: "feedback",
    slot: "lab.result.top",
    implement: {
      library: "native",
      component: "div[role=status]",
      notes: "超过 70s 无进展时提示按结果未知处理并停止轮询",
    },
  },
  ProviderDraftDialog: {
    id: "ProviderDraftDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "AddProviderButton",
    implement: {
      library: "project",
      component: "ProviderDraftDialog",
      source: "@web/features/pi/ProviderDraftDialog",
    },
  },
  ModelDraftDialog: {
    id: "ModelDraftDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ProviderListRegion",
    implement: {
      library: "project",
      component: "ModelDraftDialog",
      source: "@web/features/pi/ModelDraftDialog",
    },
  },
  DeleteProviderConfirmDialog: {
    id: "DeleteProviderConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ProviderListRegion",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
      notes: "提示默认 Provider 不能删除，须先更换默认设置",
    },
  },
  DeleteModelConfirmDialog: {
    id: "DeleteModelConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ProviderListRegion",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
      notes: "提示至少保留 1 个模型且默认模型不能直接删",
    },
  },
  PlaygroundDrawerSheet: {
    id: "PlaygroundDrawerSheet",
    role: "modal",
    slot: "global.sheet",
    anchorTo: "PlaygroundHistoryPanel",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes: "复用 LabTab[mode=chat, layout=stack, showHistory=false]",
    },
  },
}
