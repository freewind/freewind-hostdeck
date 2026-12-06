/**
 * Docker 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type DockerComponentId =
  | "PageHeaderRegion"
  | "AvailabilitySummaryText"
  | "RefreshOverviewButton"
  | "DockerTabNav"
  | "OverviewErrorAlert"
  | "DockerUnavailableAlert"
  | "ColimaCard"
  | "ColimaActionConfirmDialog"
  | "OverviewStatCards"
  | "ContainersSection"
  | "OpenCreateContainerButton"
  | "CreateContainerModal"
  | "ContainerLogsDrawer"
  | "LogsRefreshButton"
  | "ContainerDangerConfirmDialog"
  | "ImagesSection"
  | "OpenPullImageButton"
  | "PullImageModal"
  | "ImageRemoveConfirmDialog"
  | "VolumesSection"
  | "VolumeRemoveConfirmDialog"
  | "NetworksSection"
  | "NetworkRemoveConfirmDialog"

export const DOCKER_COMPONENTS: Readonly<
  Record<DockerComponentId, ComponentSpec<DockerComponentId>>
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
  AvailabilitySummaryText: {
    id: "AvailabilitySummaryText",
    role: "feedback",
    slot: "page.header.subtitle",
    anchorTo: "PageHeaderRegion",
    implement: {
      library: "native",
      component: "p",
      notes: "展示 Docker 可用态、Colima 运行态与数据采样时间",
    },
  },
  RefreshOverviewButton: {
    id: "RefreshOverviewButton",
    role: "trigger",
    slot: "page.header.actions",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "概览后台刷新中禁用",
    },
  },
  DockerTabNav: {
    id: "DockerTabNav",
    role: "trigger",
    slot: "page.header.tabs",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes:
        "overview / containers / images / volumes / networks，状态同步到 URL ?tab=",
    },
  },
  OverviewErrorAlert: {
    id: "OverviewErrorAlert",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "读取概览失败时持续展示，同时保留上一次快照数据",
    },
  },
  DockerUnavailableAlert: {
    id: "DockerUnavailableAlert",
    role: "feedback",
    slot: "overview.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "overview.available === false 时提示 Docker 当前不可用",
    },
  },
  ColimaCard: {
    id: "ColimaCard",
    role: "region",
    slot: "overview.grid.colima",
    implement: {
      library: "project",
      component: "ColimaCard",
      source: "@web/features/docker/ColimaCard.tsx",
      notes:
        "区分 running / stopped / missing（未安装禁用所有启停按钮）；409/失败持久留卡片内",
    },
  },
  ColimaActionConfirmDialog: {
    id: "ColimaActionConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ColimaCard",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "停止/重启 Colima 二次确认，写明受影响的运行中容器数量",
    },
  },
  OverviewStatCards: {
    id: "OverviewStatCards",
    role: "region",
    slot: "overview.grid.stats",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
      notes: "容器 / 镜像 / 卷 / 网络 4 张资源统计卡片",
    },
  },
  ContainersSection: {
    id: "ContainersSection",
    role: "region",
    slot: "tab.containers",
    implement: {
      library: "project",
      component: "ContainerList",
      source: "@web/features/docker/ContainerList.tsx",
      notes: "桌面端表格、手机端卡片；行内提供启停重启、终止、日志与删除入口",
    },
  },
  OpenCreateContainerButton: {
    id: "OpenCreateContainerButton",
    role: "trigger",
    slot: "tab.containers.actions",
    anchorTo: "ContainersSection",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  CreateContainerModal: {
    id: "CreateContainerModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "OpenCreateContainerButton",
    implement: {
      library: "project",
      component: "CreateContainerDialog",
      source: "@web/features/docker/CreateContainerDialog.tsx",
      notes: "201 或 202 受理关闭；409（无本地镜像/重名）保留表单与持续 Alert",
    },
  },
  ContainerLogsDrawer: {
    id: "ContainerLogsDrawer",
    role: "modal",
    slot: "global.drawer",
    anchorTo: "ContainersSection",
    implement: {
      library: "project",
      component: "ContainerLogsSheet",
      source: "@web/features/docker/ContainerLogsSheet.tsx",
      notes: "按需读取末尾 200 行，不做轮询，展示数据时间与截断提示",
    },
  },
  LogsRefreshButton: {
    id: "LogsRefreshButton",
    role: "trigger",
    slot: "drawer.logs.header",
    anchorTo: "ContainerLogsDrawer",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ContainerDangerConfirmDialog: {
    id: "ContainerDangerConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ContainersSection",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "终止（SIGKILL）与删除确认；运行中容器显式走「强制删除容器 X」",
    },
  },
  ImagesSection: {
    id: "ImagesSection",
    role: "region",
    slot: "tab.images",
    implement: {
      library: "project",
      component: "ImageList",
      source: "@web/features/docker/ImageList.tsx",
    },
  },
  OpenPullImageButton: {
    id: "OpenPullImageButton",
    role: "trigger",
    slot: "tab.images.actions",
    anchorTo: "ImagesSection",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  PullImageModal: {
    id: "PullImageModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "OpenPullImageButton",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
    },
  },
  ImageRemoveConfirmDialog: {
    id: "ImageRemoveConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ImagesSection",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "被容器引用（containers > 0）时额外提供「强制删除镜像 X」按钮",
    },
  },
  VolumesSection: {
    id: "VolumesSection",
    role: "region",
    slot: "tab.volumes",
    implement: {
      library: "project",
      component: "VolumeList",
      source: "@web/features/docker/VolumeList.tsx",
      notes: "inUse === true 的卷禁用删除按钮（后端仍 409 兜底）",
    },
  },
  VolumeRemoveConfirmDialog: {
    id: "VolumeRemoveConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "VolumesSection",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
    },
  },
  NetworksSection: {
    id: "NetworksSection",
    role: "region",
    slot: "tab.networks",
    implement: {
      library: "project",
      component: "NetworkList",
      source: "@web/features/docker/NetworkList.tsx",
      notes: "builtin === true 的内置网络禁用删除按钮（后端仍 409 兜底）",
    },
  },
  NetworkRemoveConfirmDialog: {
    id: "NetworkRemoveConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "NetworksSection",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
    },
  },
}
