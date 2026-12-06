/**
 * Caddy 网关页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 事实依据：
 * - `src/web/features/caddy/CaddyPage/CaddyPage.tsx`
 * - `src/web/features/caddy/CaddyPage/RuleList.tsx`
 * - `src/web/features/caddy/CaddyPage/RuleFormDialog.tsx`
 * - `src/web/features/caddy/CaddyPage/StatusPanel.tsx`
 * - `src/web/features/caddy/CaddyPage/ApplyPanel.tsx`
 * - `src/web/features/caddy/CaddyPage/VersionPanel.tsx`
 */

import type { ComponentSpec } from "../../_shared/component"

export type CaddyComponentId =
  | "PageHeaderRegion"
  | "StatusSummaryText"
  | "RefreshButton"
  | "CaddyTabNav"
  | "OfflineAlert"
  | "BlockedReasonAlert"
  | "ActionFailureAlert"
  | "DriftedNoticeText"
  | "AddRuleButton"
  | "ExternalRulesCollapsible"
  | "ImportExternalRulesButton"
  | "RuleSearchInput"
  | "RuleListRegion"
  | "StatusPanelCard"
  | "ApplyPanelCard"
  | "ApplyConfigButton"
  | "VersionPanelCard"
  | "RuleFormModal"
  | "DisableRuleConfirmModal"
  | "DeleteRuleConfirmModal"
  | "ApplyConfigConfirmModal"
  | "RestoreVersionConfirmModal"

export const CADDY_COMPONENTS: Readonly<
  Record<CaddyComponentId, ComponentSpec<CaddyComponentId>>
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
  StatusSummaryText: {
    id: "StatusSummaryText",
    role: "feedback",
    slot: "page.header.summary",
    anchorTo: "PageHeaderRegion",
    implement: {
      library: "native",
      component: "p",
      notes: "展示进程、管理接口、受管区域与未应用变更条数的一句话摘要",
    },
  },
  RefreshButton: {
    id: "RefreshButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "拉取规则或历史版本进行中时禁用",
    },
  },
  CaddyTabNav: {
    id: "CaddyTabNav",
    role: "trigger",
    slot: "page.header.nav",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "规则 / 变更预览 / 版本历史三分区，与 URL 参数 caddyTab 同步",
    },
  },
  OfflineAlert: {
    id: "OfflineAlert",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "离线时持续可见，禁止用 toast 替代，同时全局禁用所有写入口",
    },
  },
  BlockedReasonAlert: {
    id: "BlockedReasonAlert",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "四道安全闸门任一未通过时持续展示阻塞原因",
    },
  },
  ActionFailureAlert: {
    id: "ActionFailureAlert",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "规则启停/删除/导入或应用/恢复失败与结果未知时持续展示",
    },
  },
  DriftedNoticeText: {
    id: "DriftedNoticeText",
    role: "feedback",
    slot: "page.alerts",
    implement: {
      library: "native",
      component: "p",
      notes: "受管区域被手工改动时在页头下方持续提示",
    },
  },
  AddRuleButton: {
    id: "AddRuleButton",
    role: "trigger",
    slot: "tab.rules.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "离线或规则写入进行中时禁用",
    },
  },
  ExternalRulesCollapsible: {
    id: "ExternalRulesCollapsible",
    role: "region",
    slot: "tab.rules.external",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible",
      source: "@web/components/ui/collapsible",
      notes: "存在未接管外部规则或无法识别行时显示，默认收起",
    },
  },
  ImportExternalRulesButton: {
    id: "ImportExternalRulesButton",
    role: "trigger",
    slot: "tab.rules.external.actions",
    anchorTo: "ExternalRulesCollapsible",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "导入只写数据库不动文件；离线或写入忙时禁用",
    },
  },
  RuleSearchInput: {
    id: "RuleSearchInput",
    role: "trigger",
    slot: "tab.rules.search",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "搜索词由页面持有，切换分区不清空；有规则时显示",
    },
  },
  RuleListRegion: {
    id: "RuleListRegion",
    role: "region",
    slot: "tab.rules.body",
    implement: {
      library: "project",
      component: "RuleList",
      source: "@web/features/caddy/CaddyPage/RuleList",
      notes: "手机卡片、桌面表格，共享数据搜索与动作",
    },
  },
  StatusPanelCard: {
    id: "StatusPanelCard",
    role: "region",
    slot: "tab.preview.status",
    implement: {
      library: "project",
      component: "StatusPanel",
      source: "@web/features/caddy/CaddyPage/StatusPanel",
      notes: "并列展示进程、版本、管理接口、受管区域、未应用变更与读取时间",
    },
  },
  ApplyPanelCard: {
    id: "ApplyPanelCard",
    role: "region",
    slot: "tab.preview.apply",
    implement: {
      library: "project",
      component: "ApplyPanel",
      source: "@web/features/caddy/CaddyPage/ApplyPanel",
      notes: "展示五类变更明细与受管区域待写入正文预览",
    },
  },
  ApplyConfigButton: {
    id: "ApplyConfigButton",
    role: "trigger",
    slot: "tab.preview.apply.actions",
    anchorTo: "ApplyPanelCard",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "离线、被闸门阻塞、无未应用变更或应用/恢复任务进行中时禁用",
    },
  },
  VersionPanelCard: {
    id: "VersionPanelCard",
    role: "region",
    slot: "tab.versions.body",
    implement: {
      library: "project",
      component: "VersionPanel",
      source: "@web/features/caddy/CaddyPage/VersionPanel",
      notes: "展示历史应用版本及状态标签（已生效/失败/结果未知）与恢复入口",
    },
  },
  RuleFormModal: {
    id: "RuleFormModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "AddRuleButton",
    implement: {
      library: "project",
      component: "RuleFormDialog",
      source: "@web/features/caddy/CaddyPage/RuleFormDialog",
      notes: "新增或编辑规则；400/409 原因持续展示在表单内",
    },
  },
  DisableRuleConfirmModal: {
    id: "DisableRuleConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "RuleListRegion",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "仅停用已启用规则时弹出二次确认；重新启用不弹确认",
    },
  },
  DeleteRuleConfirmModal: {
    id: "DeleteRuleConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "RuleListRegion",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "删除规则前显示规则名、匹配条件与上游并要求动作化确认",
    },
  },
  ApplyConfigConfirmModal: {
    id: "ApplyConfigConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ApplyConfigButton",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "应用前说明变更条数、备份、reload 失败回滚与核实失败语义",
    },
  },
  RestoreVersionConfirmModal: {
    id: "RestoreVersionConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "VersionPanelCard",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes:
        "恢复前说明规则条数与未应用改动丢失，对非 success 版本追加核实提醒",
    },
  },
}
