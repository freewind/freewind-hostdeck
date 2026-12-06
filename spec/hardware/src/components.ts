/**
 * 硬件页（Hardware）语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type HardwareComponentId =
  | "PageHeaderRegion"
  | "SensitiveNoticeBadge"
  | "CopyTextButton"
  | "ExportTextButton"
  | "RefreshButton"
  | "ErrorAlertBanner"
  | "LoadingSkeletonGrid"
  | "EmptyHardwareState"
  | "UpdatedTimestampText"
  | "HardwareGroupsGrid"
  | "MachineGroupCard"
  | "CpuGroupCard"
  | "MemoryGroupCard"
  | "StorageGroupCard"
  | "GraphicsGroupCard"
  | "NetworkGroupCard"
  | "PowerGroupCard"
  | "PeripheralsGroupCard"
  | "IdentityGroupCard"
  | "SensitiveFieldToggle"

export const HARDWARE_COMPONENTS: Readonly<
  Record<HardwareComponentId, ComponentSpec<HardwareComponentId>>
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
  SensitiveNoticeBadge: {
    id: "SensitiveNoticeBadge",
    role: "feedback",
    slot: "page.header.left",
    implement: {
      library: "shadcn/ui",
      component: "Badge",
      source: "@web/components/ui/badge",
      notes: "固定提示「含敏感信息」",
    },
  },
  CopyTextButton: {
    id: "CopyTextButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "无数据时禁用；复制文本始终脱敏",
    },
  },
  ExportTextButton: {
    id: "ExportTextButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "无数据时禁用；导出 hardware-overview.txt 且始终脱敏",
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
      notes: "采样进行中禁用防重复触发",
    },
  },
  ErrorAlertBanner: {
    id: "ErrorAlertBanner",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
    },
  },
  LoadingSkeletonGrid: {
    id: "LoadingSkeletonGrid",
    role: "feedback",
    slot: "page.body.main",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
      notes: "首屏加载时展示 4 张骨架卡",
    },
  },
  EmptyHardwareState: {
    id: "EmptyHardwareState",
    role: "feedback",
    slot: "page.body.main",
    implement: {
      library: "shadcn/ui",
      component: "Empty",
      source: "@web/components/ui/empty",
    },
  },
  UpdatedTimestampText: {
    id: "UpdatedTimestampText",
    role: "feedback",
    slot: "page.body.meta",
    implement: {
      library: "native",
      component: "p",
      notes: "展示低频硬件配置 sampledAt 时间戳",
    },
  },
  HardwareGroupsGrid: {
    id: "HardwareGroupsGrid",
    role: "region",
    slot: "page.body.main",
    implement: {
      library: "native",
      component: "div[grid]",
      notes: "容纳 9 个可折叠 HardwareGroup 卡片",
    },
  },
  MachineGroupCard: {
    id: "MachineGroupCard",
    role: "region",
    slot: "page.body.groups.machine",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  CpuGroupCard: {
    id: "CpuGroupCard",
    role: "region",
    slot: "page.body.groups.cpu",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  MemoryGroupCard: {
    id: "MemoryGroupCard",
    role: "region",
    slot: "page.body.groups.memory",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  StorageGroupCard: {
    id: "StorageGroupCard",
    role: "region",
    slot: "page.body.groups.storage",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  GraphicsGroupCard: {
    id: "GraphicsGroupCard",
    role: "region",
    slot: "page.body.groups.graphics",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  NetworkGroupCard: {
    id: "NetworkGroupCard",
    role: "region",
    slot: "page.body.groups.network",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  PowerGroupCard: {
    id: "PowerGroupCard",
    role: "region",
    slot: "page.body.groups.power",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  PeripheralsGroupCard: {
    id: "PeripheralsGroupCard",
    role: "region",
    slot: "page.body.groups.peripherals",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  IdentityGroupCard: {
    id: "IdentityGroupCard",
    role: "region",
    slot: "page.body.groups.identity",
    implement: {
      library: "shadcn/ui",
      component: "Card + Collapsible",
      source: "@web/components/ui/collapsible",
    },
  },
  SensitiveFieldToggle: {
    id: "SensitiveFieldToggle",
    role: "trigger",
    slot: "group.field.sensitive",
    implement: {
      library: "native",
      component: "button[type=button]",
      notes: "默认遮蔽；按 key 切换单字段显示或遮蔽，不影响导出脱敏",
    },
  },
}
