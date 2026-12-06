/**
 * Permissions 模块语义组件清单与布局映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type PermissionsComponentId =
  | "PermissionsToolbar"
  | "TccDeniedAlert"
  | "PermissionsLegendBar"
  | "PermissionsMatrixTable"
  | "AppDetailDialog"
  | "ResetSingleConfirmDialog"
  | "ResetAllConfirmDialog"
  | "BatchClearOutdatedConfirmDialog"
  | "PermissionsStatusBar"

export const PERMISSIONS_COMPONENTS: Readonly<
  Record<PermissionsComponentId, ComponentSpec<PermissionsComponentId>>
> = {
  PermissionsToolbar: {
    id: "PermissionsToolbar",
    role: "region",
    slot: "permissions.header",
    implement: {
      library: "project",
      component: "PageHeader + Search Input + Action Buttons",
      source: "@web/features/permissions/PermissionsPage",
      notes: "过滤输入框、显示路径开关、重新扫描按钮与应用/权限计数",
    },
  },
  TccDeniedAlert: {
    id: "TccDeniedAlert",
    role: "feedback",
    slot: "permissions.alerts",
    implement: {
      library: "shadcn/ui",
      component: "Alert + Button",
      source: "@web/features/permissions/PermissionsPage",
      notes: "tccAccess=denied 时展示未获得完全磁盘访问提示与「去授权」按钮",
    },
  },
  PermissionsLegendBar: {
    id: "PermissionsLegendBar",
    role: "region",
    slot: "permissions.legend",
    implement: {
      library: "project",
      component: "Legend Strip",
      source: "@web/features/permissions/PermissionsPage",
      notes: "展示已授权/已拒绝/部分授权/已声明/已失效/待刷新确认图例",
    },
  },
  PermissionsMatrixTable: {
    id: "PermissionsMatrixTable",
    role: "region",
    slot: "permissions.main",
    implement: {
      library: "project",
      component: "Horizontal Scroll Matrix Table (sticky first column)",
      source: "@web/features/permissions/PermissionsMatrixTable",
      notes: "320px 下局部横向滚动不破版；点击格子打开系统面板与悬浮拖拽助手",
    },
  },
  AppDetailDialog: {
    id: "AppDetailDialog",
    role: "modal",
    slot: "global.dialog",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/features/permissions/AppDetailDialog",
      notes:
        "点击应用名打开：完整路径、命令行、复制/Finder 显示、22 项权限操作入口",
    },
  },
  ResetSingleConfirmDialog: {
    id: "ResetSingleConfirmDialog",
    role: "modal",
    slot: "global.alert-dialog",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/features/permissions/PermissionsPage",
      notes: "清除单个应用单个权限记录确认弹窗",
    },
  },
  ResetAllConfirmDialog: {
    id: "ResetAllConfirmDialog",
    role: "modal",
    slot: "global.alert-dialog",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/features/permissions/PermissionsPage",
      notes: "重置应用全部权限确认弹窗，列出受影响项及需手动加回项",
    },
  },
  BatchClearOutdatedConfirmDialog: {
    id: "BatchClearOutdatedConfirmDialog",
    role: "modal",
    slot: "global.alert-dialog",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/features/permissions/PermissionsPage",
      notes: "批量清除签名已变的失效记录确认弹窗",
    },
  },
  PermissionsStatusBar: {
    id: "PermissionsStatusBar",
    role: "feedback",
    slot: "permissions.footer",
    implement: {
      library: "project",
      component: "Status Bar",
      source: "@web/features/permissions/PermissionsPage",
      notes: "展示 TCC 记录总数、失效条目批量清除入口与操作提示",
    },
  },
}
