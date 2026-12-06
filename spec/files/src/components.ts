/**
 * 文件管理页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 对应源码：`src/web/features/files/FilesPage/*`
 */

import type { ComponentSpec } from "../../_shared/component"

export type FilesComponentId =
  | "PageHeaderRegion"
  | "FilesToolbarRegion"
  | "MobileTreeDrawerTrigger"
  | "NewFolderButton"
  | "NewFileButton"
  | "RowActionsMenu"
  | "RefreshButton"
  | "SearchInputBar"
  | "PathBreadcrumbBar"
  | "DirectoryErrorBanner"
  | "DesktopDirectoryTreePanel"
  | "MobileDirectoryTreeSheet"
  | "FileTableRegion"
  | "SearchResultsPanel"
  | "EntryNameModal"
  | "DeleteEntriesConfirmModal"
  | "TransferEntriesModal"

export const FILES_COMPONENTS: Readonly<
  Record<FilesComponentId, ComponentSpec<FilesComponentId>>
> = {
  PageHeaderRegion: {
    id: "PageHeaderRegion",
    role: "region",
    slot: "page.header.left",
    implement: {
      library: "project",
      component: "PageHeader",
      source: "@web/components/PageHeader",
    },
  },
  FilesToolbarRegion: {
    id: "FilesToolbarRegion",
    role: "region",
    slot: "page.header.right",
    implement: {
      library: "project",
      component: "FilesToolbar",
      source: "@web/features/files/FilesPage/FilesToolbar",
    },
  },
  MobileTreeDrawerTrigger: {
    id: "MobileTreeDrawerTrigger",
    role: "trigger",
    slot: "page.header.toolbar.start",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅窄屏（!isDesktop）可见，打开目录抽屉",
    },
  },
  NewFolderButton: {
    id: "NewFolderButton",
    role: "trigger",
    slot: "page.header.toolbar.primary",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  NewFileButton: {
    id: "NewFileButton",
    role: "trigger",
    slot: "page.header.toolbar.primary",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  RowActionsMenu: {
    id: "RowActionsMenu",
    role: "popover",
    slot: "page.header.toolbar.actions",
    implement: {
      library: "shadcn/ui",
      component: "DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes: "收拢重命名/复制/移动/下载/删除；aria-label 包含当前选中对象信息",
    },
  },
  RefreshButton: {
    id: "RefreshButton",
    role: "trigger",
    slot: "page.header.toolbar.actions",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  SearchInputBar: {
    id: "SearchInputBar",
    role: "region",
    slot: "page.header.toolbar.search",
    implement: {
      library: "shadcn/ui",
      component: "Input + ToggleGroup + Toggle + Button",
      source: "@web/features/files/FilesPage/FilesToolbar",
      notes:
        "范围（仅当前目录/含子目录）、匹配方式（子串/通配/精确）、大小写与搜内容开关",
    },
  },
  PathBreadcrumbBar: {
    id: "PathBreadcrumbBar",
    role: "region",
    slot: "page.header.bottom",
    implement: {
      library: "project",
      component: "PathBreadcrumb",
      source: "@web/features/files/FilesPage/PathBreadcrumb",
      notes: "外层横向滚动，末尾段为当前目录，其余段点击回退",
    },
  },
  DirectoryErrorBanner: {
    id: "DirectoryErrorBanner",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
    },
  },
  DesktopDirectoryTreePanel: {
    id: "DesktopDirectoryTreePanel",
    role: "region",
    slot: "page.body.left",
    implement: {
      library: "shadcn/ui",
      component: "ResizablePanel + DirectoryTree",
      source: "@web/features/files/FilesPage/DirectoryTree",
      notes: "仅桌面端挂载；与手机抽屉互斥，不同时渲染两份目录树",
    },
  },
  MobileDirectoryTreeSheet: {
    id: "MobileDirectoryTreeSheet",
    role: "modal",
    slot: "global.sheet.left",
    anchorTo: "MobileTreeDrawerTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes: "仅移动端挂载；选目录后自动关闭，接入 useHistoryOverlay 返回管理",
    },
  },
  FileTableRegion: {
    id: "FileTableRegion",
    role: "region",
    slot: "page.body.main",
    implement: {
      library: "project",
      component: "FileTable",
      source: "@web/features/files/FilesPage/FileTable",
      notes: "目录恒在前；右键未选中行时自动单选该行",
    },
  },
  SearchResultsPanel: {
    id: "SearchResultsPanel",
    role: "region",
    slot: "page.body.main.top",
    anchorTo: "SearchInputBar",
    implement: {
      library: "project",
      component: "SearchResults",
      source: "@web/features/files/FilesPage/SearchResults",
      notes:
        "仅在 search.active 为真时显示；点击命中项跳转所在目录并选中该项、退出搜索",
    },
  },
  EntryNameModal: {
    id: "EntryNameModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/features/files/FilesPage/EntryNameDialog",
      notes: "新建文件夹/新建文件/重命名共用；空白输入禁用提交",
    },
  },
  DeleteEntriesConfirmModal: {
    id: "DeleteEntriesConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/features/files/FilesPage/DeleteDialog",
      notes: "完整列出所有待删名称，提交中禁止取消或重复触发",
    },
  },
  TransferEntriesModal: {
    id: "TransferEntriesModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/features/files/FilesPage/MoveDialog",
      notes: "目标目录与源目录相同时禁用确认按钮；完整展示待传输清单",
    },
  },
}
