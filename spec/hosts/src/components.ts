/**
 * Hosts 模块语义组件清单、布局槽位与真实 UI 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type HostsComponentId =
  | "HostTabsBar"
  | "HostTabItem"
  | "HostSettingsTrigger"
  | "HostFeatureOutlet"
  | "HostFeatureErrorFallback"
  | "HostSettingsPage"
  | "LocalMdnsCard"
  | "LocalMdnsIpSelect"
  | "DiscoveredHostsCard"
  | "DiscoveredHostRow"
  | "RemoteHostsCard"
  | "AddOrEditHostDialog"
  | "TestHostConnectionButton"
  | "DeleteHostConfirmDialog"

export const HOSTS_COMPONENTS: Readonly<
  Record<HostsComponentId, ComponentSpec<HostsComponentId>>
> = {
  HostTabsBar: {
    id: "HostTabsBar",
    role: "region",
    slot: "app.header.hosts",
    implement: {
      library: "shadcn/ui",
      component: "Tabs + TabsList (horizontal scroll)",
      source: "@web/features/hosts/HostTabsBar",
      notes: "位于顶栏下方，320px 窄屏局部横向滚动，不发生页面级溢出",
    },
  },
  HostTabItem: {
    id: "HostTabItem",
    role: "trigger",
    slot: "app.header.hosts.list",
    anchorTo: "HostTabsBar",
    implement: {
      library: "shadcn/ui",
      component: "TabsTrigger",
      source: "@web/features/hosts/HostTabsBar",
      notes:
        "每台已启用电脑一个标签（本机固定首位），点击切换 activeHostId 并同步 ?host=",
    },
  },
  HostSettingsTrigger: {
    id: "HostSettingsTrigger",
    role: "trigger",
    slot: "app.header.hosts.actions",
    anchorTo: "HostTabsBar",
    implement: {
      library: "shadcn/ui",
      component: "Button (variant=outline, size=sm)",
      source: "@web/features/hosts/HostTabsBar",
      notes: "打开主机设置页（?feature=hosts），与侧边栏主机设置入口同源",
    },
  },
  HostFeatureOutlet: {
    id: "HostFeatureOutlet",
    role: "region",
    slot: "app.main.content",
    implement: {
      library: "project",
      component: "QueryClientProvider (per host) + FeatureErrorBoundary",
      source: "@web/App",
      notes: "按 activeHostId 隔离 QueryClient 与组件挂载，切换主机不串缓存",
    },
  },
  HostFeatureErrorFallback: {
    id: "HostFeatureErrorFallback",
    role: "feedback",
    slot: "app.main.content.error",
    anchorTo: "HostFeatureOutlet",
    implement: {
      library: "shadcn/ui",
      component: "Alert (variant=destructive) + Button",
      source: "@web/features/hosts/HostFeatureErrorBoundary",
      notes:
        "远程主机缺失某功能或报错时仅在当前页显示错误，保持顶栏与标签切换可用",
    },
  },
  HostSettingsPage: {
    id: "HostSettingsPage",
    role: "region",
    slot: "app.main.hosts",
    implement: {
      library: "project",
      component: "HostSettingsPage",
      source: "@web/features/hosts/HostSettingsPage",
      notes:
        "主控端主机设置工作台：本机 mDNS 广播配置、局域网发现、手动添加与主机列表",
    },
  },
  LocalMdnsCard: {
    id: "LocalMdnsCard",
    role: "region",
    slot: "hosts.settings.local",
    anchorTo: "HostSettingsPage",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/features/hosts/HostSettingsPage",
      notes: "展示 0.0.0.0 监听端口、当前注册的 mDNS IP、本机名称与开关",
    },
  },
  LocalMdnsIpSelect: {
    id: "LocalMdnsIpSelect",
    role: "trigger",
    slot: "hosts.settings.local.form",
    anchorTo: "LocalMdnsCard",
    implement: {
      library: "shadcn/ui",
      component: "Select",
      source: "@web/features/hosts/HostSettingsPage",
      notes: "多网卡电脑可选择自动优选或固定某一网卡 IPv4 进行 mDNS 广播",
    },
  },
  DiscoveredHostsCard: {
    id: "DiscoveredHostsCard",
    role: "region",
    slot: "hosts.settings.discovered",
    anchorTo: "HostSettingsPage",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/features/hosts/HostSettingsPage",
      notes: "列出局域网 mDNS 发现的主机与刷新按钮",
    },
  },
  DiscoveredHostRow: {
    id: "DiscoveredHostRow",
    role: "trigger",
    slot: "hosts.settings.discovered.list",
    anchorTo: "DiscoveredHostsCard",
    implement: {
      library: "shadcn/ui",
      component: "Item / Button",
      source: "@web/features/hosts/HostSettingsPage",
      notes: "显示 mDNS 注册 IP 与端口，点击带入添加弹窗或直接连接",
    },
  },
  RemoteHostsCard: {
    id: "RemoteHostsCard",
    role: "region",
    slot: "hosts.settings.remotes",
    anchorTo: "HostSettingsPage",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/features/hosts/HostSettingsPage",
      notes:
        "管理已配置的远程主机（测试、切换查看、启用/隐藏标签、编辑、删除）",
    },
  },
  AddOrEditHostDialog: {
    id: "AddOrEditHostDialog",
    role: "modal",
    slot: "global.dialog",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/features/hosts/HostFormDialog",
      notes: "手动输入 IP/主机名、端口、名称与密码，或接收 mDNS 发现条目预填",
    },
  },
  TestHostConnectionButton: {
    id: "TestHostConnectionButton",
    role: "trigger",
    slot: "hosts.dialog.actions",
    anchorTo: "AddOrEditHostDialog",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/features/hosts/HostFormDialog",
      notes: "调用 POST /api/hosts/test 校验目标连通性与访问密码",
    },
  },
  DeleteHostConfirmDialog: {
    id: "DeleteHostConfirmDialog",
    role: "modal",
    slot: "global.alert-dialog",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/features/hosts/HostSettingsPage",
      notes: "删除远程主机二次确认弹窗，明确展示主机名与地址",
    },
  },
}
