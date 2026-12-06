/**
 * 概览页（Dashboard）语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type DashboardComponentId =
  | "PageHeaderRegion"
  | "RefreshStatusText"
  | "AiAssistantTrigger"
  | "PauseRefreshButton"
  | "ManualRefreshButton"
  | "ErrorAlertBanner"
  | "HostInfoBar"
  | "MetricsSkeletonGrid"
  | "CpuMetricCard"
  | "MemoryMetricCard"
  | "DiskMetricCard"
  | "NetworkMetricCard"
  | "TopProcessesCard"
  | "TopProcessesTable"
  | "ViewAllProcessesButton"
  | "ListeningPortsCard"
  | "ListeningPortsTable"
  | "ViewAllPortsButton"

export const DASHBOARD_COMPONENTS: Readonly<
  Record<DashboardComponentId, ComponentSpec<DashboardComponentId>>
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
  RefreshStatusText: {
    id: "RefreshStatusText",
    role: "feedback",
    slot: "page.header.right",
    implement: {
      library: "native",
      component: "span",
      notes:
        "展示已暂停文案、上次采样时钟与后端 refreshIntervalSeconds 或读取中文案",
    },
  },
  AiAssistantTrigger: {
    id: "AiAssistantTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "project",
      component: "AiAssistantButton",
      source: "@web/features/ai-assistant/AiAssistantButton",
      notes: "只传递页面已渲染的只读摘要，不触发额外采集",
    },
  },
  PauseRefreshButton: {
    id: "PauseRefreshButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "切换暂停/继续全部三路查询轮询",
    },
  },
  ManualRefreshButton: {
    id: "ManualRefreshButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "失效 dashboardKeys.all 立即重新拉取三路数据",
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
      notes: "任一查询失败时持续展示，优先级 overview > processes > ports",
    },
  },
  HostInfoBar: {
    id: "HostInfoBar",
    role: "region",
    slot: "page.body.host",
    implement: {
      library: "native",
      component: "div + Skeleton",
      source: "@web/components/ui/skeleton",
      notes: "展示主机名、机型、芯片、系统版本、开机时长与登录人数",
    },
  },
  MetricsSkeletonGrid: {
    id: "MetricsSkeletonGrid",
    role: "feedback",
    slot: "page.body.metrics",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
      notes: "首屏尚未拿到 overview 时展示 4 张骨架卡",
    },
  },
  CpuMetricCard: {
    id: "CpuMetricCard",
    role: "region",
    slot: "page.body.metrics.cpu",
    implement: {
      library: "shadcn/ui",
      component: "Card + Progress",
      source: "@web/components/ui/card",
    },
  },
  MemoryMetricCard: {
    id: "MemoryMetricCard",
    role: "region",
    slot: "page.body.metrics.memory",
    implement: {
      library: "shadcn/ui",
      component: "Card + Badge + Progress",
      source: "@web/components/ui/card",
      notes: "展示内存压力徽章、应用/联动/压缩/可用分布及 Swap 进度条",
    },
  },
  DiskMetricCard: {
    id: "DiskMetricCard",
    role: "region",
    slot: "page.body.metrics.disk",
    implement: {
      library: "shadcn/ui",
      component: "Card + Progress + Tooltip",
      source: "@web/components/ui/card",
    },
  },
  NetworkMetricCard: {
    id: "NetworkMetricCard",
    role: "region",
    slot: "page.body.metrics.network",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
    },
  },
  TopProcessesCard: {
    id: "TopProcessesCard",
    role: "region",
    slot: "page.body.bottom.left",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
    },
  },
  TopProcessesTable: {
    id: "TopProcessesTable",
    role: "region",
    slot: "page.body.bottom.left.table",
    implement: {
      library: "shadcn/ui",
      component: "Table + Tooltip + Empty",
      source: "@web/components/ui/table",
      notes: "支持按进程名/CPU/内存三列切换排序，空数据时展示 Empty",
    },
  },
  ViewAllProcessesButton: {
    id: "ViewAllProcessesButton",
    role: "trigger",
    slot: "page.body.bottom.left.header",
    anchorTo: "TopProcessesCard",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "切换 URL feature=processes",
    },
  },
  ListeningPortsCard: {
    id: "ListeningPortsCard",
    role: "region",
    slot: "page.body.bottom.right",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
    },
  },
  ListeningPortsTable: {
    id: "ListeningPortsTable",
    role: "region",
    slot: "page.body.bottom.right.table",
    implement: {
      library: "shadcn/ui",
      component: "Table + Empty",
      source: "@web/components/ui/table",
      notes: "只渲染前 6 条端口摘要，地址 `*` 展示为「所有网卡」",
    },
  },
  ViewAllPortsButton: {
    id: "ViewAllPortsButton",
    role: "trigger",
    slot: "page.body.bottom.right.header",
    anchorTo: "ListeningPortsCard",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "切换 URL feature=ports",
    },
  },
}
