/**
 * Database 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 事实依据：
 * - `src/web/features/database/DatabasePage.tsx`
 * - `src/web/features/database/backups/BackupsPanel.tsx`
 */

import type { ComponentSpec } from "../../_shared/component"

export type DatabaseComponentId =
  | "PageHeaderRegion"
  | "DatabaseTabNav"
  | "RawDataWarningBanner"
  | "PageNoticeBanner"
  | "ActionFailureBanner"
  | "DataUnknownResultBanner"
  | "ScopeSelectorControl"
  | "TableComboboxControl"
  | "RefreshTablesButton"
  | "InsertRecordButton"
  | "TableStructureCollapsible"
  | "RecordListCard"
  | "RecordDetailsPanel"
  | "RecordDetailsSheet"
  | "RecordFormDialog"
  | "DeleteRecordsDialog"
  | "BackupsPanelRegion"
  | "RestoreStatusCard"
  | "CancelRestoreButton"
  | "BackupCancelUnknownBanner"
  | "BackupDeleteResultAlert"
  | "CreateBackupButton"
  | "ImportBackupButton"
  | "BackupSourceFilterControl"
  | "BackupsTable"
  | "DeleteSelectedBackupsButton"
  | "BackupImportDialog"
  | "DeleteBackupsDialog"
  | "RestorePlanDialog"

export const DATABASE_COMPONENTS: Readonly<
  Record<DatabaseComponentId, ComponentSpec<DatabaseComponentId>>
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
  DatabaseTabNav: {
    id: "DatabaseTabNav",
    role: "trigger",
    slot: "page.header.bottom",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "2 个顶级视图：数据 (data) / 备份 (backups)，与 URL ?tab= 同步",
    },
  },
  RawDataWarningBanner: {
    id: "RawDataWarningBanner",
    role: "feedback",
    slot: "tab.data.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "常驻风险提示：直接操作底层 SQLite，不执行业务校验",
    },
  },
  PageNoticeBanner: {
    id: "PageNoticeBanner",
    role: "feedback",
    slot: "tab.data.notices",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "未保存草稿切表/换库、结构过期或能力禁用时的页内阻断提示",
    },
  },
  ActionFailureBanner: {
    id: "ActionFailureBanner",
    role: "feedback",
    slot: "tab.data.notices",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "弹窗关闭时展示离线提示或上一次写入失败原因",
    },
  },
  DataUnknownResultBanner: {
    id: "DataUnknownResultBanner",
    role: "feedback",
    slot: "tab.data.notices",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "结果未知页内常驻条：提供只读「重新读取核实」与「已核对，继续」",
    },
  },
  ScopeSelectorControl: {
    id: "ScopeSelectorControl",
    role: "trigger",
    slot: "tab.data.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "切换设置库 (settings) 与缓存库 (cache)；存在未保存草稿时禁用",
    },
  },
  TableComboboxControl: {
    id: "TableComboboxControl",
    role: "trigger",
    slot: "tab.data.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Combobox",
      source: "@web/components/ui/combobox",
      notes: "按表/视图名搜索选择；无表或存在未保存草稿时禁用",
    },
  },
  RefreshTablesButton: {
    id: "RefreshTablesButton",
    role: "trigger",
    slot: "tab.data.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  InsertRecordButton: {
    id: "InsertRecordButton",
    role: "trigger",
    slot: "tab.data.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "未选表、离线或表无 insert 能力时禁用",
    },
  },
  TableStructureCollapsible: {
    id: "TableStructureCollapsible",
    role: "region",
    slot: "tab.data.main.top",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible",
      source: "@web/components/ui/collapsible",
      notes: "默认收起，展开后内部独立滚动",
    },
  },
  RecordListCard: {
    id: "RecordListCard",
    role: "region",
    slot: "tab.data.main.list",
    implement: {
      library: "project",
      component: "RecordList",
      source: "@web/features/database/RecordList",
    },
  },
  RecordDetailsPanel: {
    id: "RecordDetailsPanel",
    role: "region",
    slot: "tab.data.desktop.right",
    implement: {
      library: "project",
      component: "RecordDetails",
      source: "@web/features/database/RecordDetails",
      notes: "桌面端右列常驻详情区",
    },
  },
  RecordDetailsSheet: {
    id: "RecordDetailsSheet",
    role: "modal",
    slot: "tab.data.mobile.overlay",
    anchorTo: "RecordListCard",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes: "窄屏右抽屉，接入 useHistoryOverlay 支持返回键先关浮层",
    },
  },
  RecordFormDialog: {
    id: "RecordFormDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "InsertRecordButton",
    implement: {
      library: "project",
      component: "RecordFormDialog",
      source: "@web/features/database/RecordFormDialog",
      notes: "新增与编辑共用互斥弹窗，dirty 时 preventOutsideDismiss",
    },
  },
  DeleteRecordsDialog: {
    id: "DeleteRecordsDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "RecordListCard",
    implement: {
      library: "project",
      component: "DeleteRecordsDialog",
      source: "@web/features/database/DeleteRecordsDialog",
      notes: "展示表名、条数、外键反向引用与触发器风险，全成功或全回滚",
    },
  },
  BackupsPanelRegion: {
    id: "BackupsPanelRegion",
    role: "region",
    slot: "tab.backups.body",
    implement: {
      library: "project",
      component: "BackupsPanel",
      source: "@web/features/database/backups/BackupsPanel",
    },
  },
  RestoreStatusCard: {
    id: "RestoreStatusCard",
    role: "region",
    slot: "tab.backups.top",
    implement: {
      library: "project",
      component: "RestoreStatusCard",
      source: "@web/features/database/backups/RestoreStatusCard",
      notes: "区分计划状态与 verified，不凭计划存在宣称已恢复",
    },
  },
  CancelRestoreButton: {
    id: "CancelRestoreButton",
    role: "trigger",
    slot: "tab.backups.restoreCard.action",
    anchorTo: "RestoreStatusCard",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅 plan.status === 'planned' 且未进入不可取消态时可见",
    },
  },
  BackupCancelUnknownBanner: {
    id: "BackupCancelUnknownBanner",
    role: "feedback",
    slot: "tab.backups.notices",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
    },
  },
  BackupDeleteResultAlert: {
    id: "BackupDeleteResultAlert",
    role: "feedback",
    slot: "tab.backups.notices",
    implement: {
      library: "project",
      component: "DeleteResultAlert",
      source: "@web/features/database/backups/DeleteResultAlert",
      notes: "逐条展示已删除与失败备份，不做假删",
    },
  },
  CreateBackupButton: {
    id: "CreateBackupButton",
    role: "trigger",
    slot: "tab.backups.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ImportBackupButton: {
    id: "ImportBackupButton",
    role: "trigger",
    slot: "tab.backups.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  BackupSourceFilterControl: {
    id: "BackupSourceFilterControl",
    role: "trigger",
    slot: "tab.backups.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "按 all / manual / import / pre_restore 过滤并重置到第 1 页",
    },
  },
  BackupsTable: {
    id: "BackupsTable",
    role: "region",
    slot: "tab.backups.list",
    implement: {
      library: "shadcn/ui",
      component: "Table",
      source: "@web/components/ui/table",
    },
  },
  DeleteSelectedBackupsButton: {
    id: "DeleteSelectedBackupsButton",
    role: "trigger",
    slot: "tab.backups.selectionBar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  BackupImportDialog: {
    id: "BackupImportDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ImportBackupButton",
    implement: {
      library: "project",
      component: "BackupImportDialog",
      source: "@web/features/database/backups/BackupImportDialog",
    },
  },
  DeleteBackupsDialog: {
    id: "DeleteBackupsDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "DeleteSelectedBackupsButton",
    implement: {
      library: "project",
      component: "DeleteBackupsDialog",
      source: "@web/features/database/backups/DeleteBackupsDialog",
    },
  },
  RestorePlanDialog: {
    id: "RestorePlanDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "BackupsTable",
    implement: {
      library: "project",
      component: "RestorePlanDialog",
      source: "@web/features/database/backups/RestorePlanDialog",
      notes:
        "显式说明「201 仅代表创建计划，重启后生效」，默认勾选 backupCurrent",
    },
  },
}
