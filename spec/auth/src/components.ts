/**
 * Auth 模块语义组件清单、布局槽位与真实 UI 落地映射（SSOT）。
 *
 * 状态机与 deriveAuthView 仅依赖 AuthComponentId，不耦合 React 或具体 UI 库。
 */

import type { ComponentSpec } from "../../_shared/component"

export type AuthComponentId =
  | "AuthCheckingScreen"
  | "AuthCheckErrorBanner"
  | "LoginMainRegion"
  | "PasswordInput"
  | "RememberPasswordCheckbox"
  | "UnconfiguredAlert"
  | "LoginErrorAlert"
  | "LoginSubmitButton"
  | "AuthenticatedAppShell"
  | "SignOutButton"

export const AUTH_COMPONENTS: Readonly<
  Record<AuthComponentId, ComponentSpec<AuthComponentId>>
> = {
  AuthCheckingScreen: {
    id: "AuthCheckingScreen",
    role: "feedback",
    slot: "app.gate",
    implement: {
      library: "project",
      component: "App (checking branch)",
      source: "@web/App",
      notes: "首次 GET /api/auth/status 未返回前居中展示「正在检查登录状态…」",
    },
  },
  AuthCheckErrorBanner: {
    id: "AuthCheckErrorBanner",
    role: "feedback",
    slot: "app.gate",
    implement: {
      library: "project",
      component: "App (authError branch)",
      source: "@web/App",
      notes:
        "仅首次检查失败（showError=true）展示，可见性/联网静默刷新失败不覆盖界面",
    },
  },
  LoginMainRegion: {
    id: "LoginMainRegion",
    role: "region",
    slot: "login.page",
    implement: {
      library: "project",
      component: "LoginPage",
      source: "@web/features/auth/LoginPage",
      notes: "未登录门禁：承载标题、表单、未配置告警与错误提示",
    },
  },
  PasswordInput: {
    id: "PasswordInput",
    role: "trigger",
    slot: "login.form.fields",
    anchorTo: "LoginMainRegion",
    implement: {
      library: "shadcn/ui",
      component: "Input + Label",
      source: "@web/components/ui/input",
      notes: "id=password，required，configured=false 时不挂载，提交中禁用",
    },
  },
  RememberPasswordCheckbox: {
    id: "RememberPasswordCheckbox",
    role: "trigger",
    slot: "login.form.fields",
    anchorTo: "LoginMainRegion",
    implement: {
      library: "shadcn/ui",
      component: "Checkbox + Label",
      source: "@web/components/ui/checkbox",
      notes: "id=remember-password，默认勾选（true），决定是否写入 expires",
    },
  },
  UnconfiguredAlert: {
    id: "UnconfiguredAlert",
    role: "feedback",
    slot: "login.form.alerts",
    anchorTo: "LoginMainRegion",
    implement: {
      library: "shadcn/ui",
      component: "Alert (variant=destructive)",
      source: "@web/components/ui/alert",
      notes:
        "configured=false 时展示，提醒配置 COMPUTER_MANAGER_PASSWORD 并重启",
    },
  },
  LoginErrorAlert: {
    id: "LoginErrorAlert",
    role: "feedback",
    slot: "login.form.alerts",
    anchorTo: "LoginMainRegion",
    implement: {
      library: "shadcn/ui",
      component: "Alert (variant=destructive)",
      source: "@web/components/ui/alert",
      notes: "展示 401/429/网络失败文案，重新提交时清空",
    },
  },
  LoginSubmitButton: {
    id: "LoginSubmitButton",
    role: "trigger",
    slot: "login.form.actions",
    anchorTo: "LoginMainRegion",
    implement: {
      library: "shadcn/ui",
      component: "Button (type=submit)",
      source: "@web/components/ui/button",
      notes: "configured=false 时不渲染；提交中禁用并切换文案为「正在登录…」",
    },
  },
  AuthenticatedAppShell: {
    id: "AuthenticatedAppShell",
    role: "region",
    slot: "app.shell",
    implement: {
      library: "shadcn/ui",
      component: "SidebarProvider + AppSidebar + SidebarInset",
      source: "@web/components/ui/sidebar",
      notes: "仅 authenticated=true 时挂载主控台、TaskCenter 与各功能页",
    },
  },
  SignOutButton: {
    id: "SignOutButton",
    role: "trigger",
    slot: "app.header.right",
    anchorTo: "AuthenticatedAppShell",
    implement: {
      library: "shadcn/ui",
      component: "Button (variant=outline, size=sm)",
      source: "@web/components/ui/button",
      notes: "点击清除访问密码 Cookie 后整页 reload，无服务端 logout 请求",
    },
  },
}
