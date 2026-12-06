/**
 * FRP 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 状态机与 deriveFrpView 仅引用 SemanticComponentId，不耦合 React 或具体 UI 库。
 */

import type { ComponentSpec } from "../../_shared/component"

export type FrpComponentId =
  | "PageHeaderRegion"
  | "ServerStatusSummaryBadge"
  | "AddProxyButton"
  | "ProbeAllButton"
  | "RefreshConfigButton"
  | "ProxySearchInput"
  | "ProxyTypeFilterControl"
  | "DirtyStatusBadge"
  | "ConfigErrorAlert"
  | "ServerDetailsCard"
  | "CopyLaunchCommandButton"
  | "ProxyListCard"
  | "TomlPreviewCard"
  | "CopyTomlButton"
  | "SaveFooterBar"
  | "DiscardDraftButton"
  | "SaveConfigButton"
  | "ProxyFormModal"
  | "DiscardDraftConfirmModal"
  | "DeleteProxyConfirmModal"

export const FRP_COMPONENTS: Readonly<
  Record<FrpComponentId, ComponentSpec<FrpComponentId>>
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
  ServerStatusSummaryBadge: {
    id: "ServerStatusSummaryBadge",
    role: "feedback",
    slot: "page.header.status",
    implement: {
      library: "shadcn/ui",
      component: "Badge",
      source: "@web/components/ui/badge",
      notes: "展示 serverAddr:serverPort 与 launchd 运行中/已停止状态",
    },
  },
  AddProxyButton: {
    id: "AddProxyButton",
    role: "trigger",
    slot: "page.header.actions",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "保存进行中禁用",
    },
  },
  ProbeAllButton: {
    id: "ProbeAllButton",
    role: "trigger",
    slot: "page.header.actions",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "任一探测进行中显示 busy=探测中…，避免并发重入",
    },
  },
  RefreshConfigButton: {
    id: "RefreshConfigButton",
    role: "trigger",
    slot: "page.header.actions",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "保存进行中禁用，读取中显示 busy=读取中…",
    },
  },
  ProxySearchInput: {
    id: "ProxySearchInput",
    role: "trigger",
    slot: "page.toolbar.left",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "匹配隧道名、本地 IP:端口、本地端口、远程端口",
    },
  },
  ProxyTypeFilterControl: {
    id: "ProxyTypeFilterControl",
    role: "trigger",
    slot: "page.toolbar.filter",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup | DropdownMenu",
      source: "@web/components/ui/toggle-group",
      notes:
        "桌面端用 ToggleGroup，窄屏用 DropdownMenu，选项为 all/tcp/udp/http/https",
    },
  },
  DirtyStatusBadge: {
    id: "DirtyStatusBadge",
    role: "feedback",
    slot: "page.toolbar.right",
    implement: {
      library: "shadcn/ui",
      component: "Badge",
      source: "@web/components/ui/badge",
      notes: "三态派生：有未保存的改动 / 已保存 / 配置未读到",
    },
  },
  ConfigErrorAlert: {
    id: "ConfigErrorAlert",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "配置读取失败时持久展示，不以 toast 替代",
    },
  },
  ServerDetailsCard: {
    id: "ServerDetailsCard",
    role: "region",
    slot: "page.body.server",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible + Card",
      source: "@web/components/ui/collapsible",
      notes:
        "默认收起，首行常驻 serverAddr:serverPort、运行态与启动命令复制按钮",
    },
  },
  CopyLaunchCommandButton: {
    id: "CopyLaunchCommandButton",
    role: "trigger",
    slot: "serverCard.header",
    anchorTo: "ServerDetailsCard",
    implement: {
      library: "shadcn/ui",
      component: "Button + Tooltip",
      source: "@web/components/ui/button",
      notes: "复制 binaryPath -c configPath",
    },
  },
  ProxyListCard: {
    id: "ProxyListCard",
    role: "region",
    slot: "page.body.list",
    implement: {
      library: "project",
      component: "ProxyTable",
      source: "@web/features/frp/FrpPage/ProxyTable.tsx",
      notes: "含空态 Empty 与每行 DropdownMenu（编辑/探测连通/删除）",
    },
  },
  TomlPreviewCard: {
    id: "TomlPreviewCard",
    role: "region",
    slot: "page.body.preview",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible + Card",
      source: "@web/components/ui/collapsible",
      notes: "默认收起，展开后展示当前生效配置序列化后的 TOML 文本",
    },
  },
  CopyTomlButton: {
    id: "CopyTomlButton",
    role: "trigger",
    slot: "previewCard.header",
    anchorTo: "TomlPreviewCard",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  SaveFooterBar: {
    id: "SaveFooterBar",
    role: "region",
    slot: "page.footer",
    implement: {
      library: "native",
      component: "div.border-t",
      notes: "常驻底部栏，长列表滚动时仍可见脏状态、放弃草稿与保存入口",
    },
  },
  DiscardDraftButton: {
    id: "DiscardDraftButton",
    role: "trigger",
    slot: "page.footer.left",
    anchorTo: "SaveFooterBar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅存在未保存改动时可见，保存进行中禁用",
    },
  },
  SaveConfigButton: {
    id: "SaveConfigButton",
    role: "trigger",
    slot: "page.footer.right",
    anchorTo: "SaveFooterBar",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "仅 dirty 且无弹窗打开且未保存中时可点击",
    },
  },
  ProxyFormModal: {
    id: "ProxyFormModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "AddProxyButton",
    implement: {
      library: "project",
      component: "ProxyFormDialog",
      source: "@web/features/frp/FrpPage/ProxyFormDialog.tsx",
      notes: "新增/编辑单条隧道；提交时只改本地草稿，不直接写盘",
    },
  },
  DiscardDraftConfirmModal: {
    id: "DiscardDraftConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "DiscardDraftButton",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "重新读取磁盘配置并丢弃草稿；读取失败必须保留草稿",
    },
  },
  DeleteProxyConfirmModal: {
    id: "DeleteProxyConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ProxyListCard",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "确认删除指定隧道名，同步清理其探测结果与选中态",
    },
  },
}
