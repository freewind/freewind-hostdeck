/**
 * Auth 模块外部能力抽象 Ports（SSOT）。
 *
 * 将浏览器 Cookie 存储、服务端环境密码读取、HTTP 认证请求、
 * 401 事件总线 / 可见性与联网监听、整页刷新与诊断埋点收口为纯类型契约。
 */

import type { AuthStatusDto } from "./protocol"
import type { UnixMillis } from "./storage"

/**
 * 浏览器 Cookie 读写 Port（对应 src/shared/client-api/access-password.ts）：
 * - 写入必须使用 encodeURIComponent、path=/、SameSite=Strict；
 * - 清除必须带相同 path/SameSite 与 Max-Age=0；
 * - 服务端严禁通过 Set-Cookie 写入或清除。
 */
export type AuthCookiePort = {
  readonly read: () => string | null
  readonly write: (password: string, remember: boolean) => void
  readonly clear: () => void
}

/** 服务端密码配置 Port（对应 src/server/env.ts）。 */
export type AuthEnvConfigPort = {
  readonly getPassword: () => string
  readonly isConfigured: () => boolean
  /** 恒定时间比对（生产必须基于 crypto.timingSafeEqual，先比长度再比字节）。 */
  readonly constantTimeEqual: (left: string, right: string) => boolean
}

/** 客户端认证 API Port（对应 src/shared/client-api/auth.ts）。 */
export type AuthApiPort = {
  readonly fetchStatus: () => Promise<AuthStatusDto>
  readonly login: (password: string) => Promise<void>
}

/**
 * 浏览器运行时与全局生命周期 Port（对应 src/web/App.tsx + client.ts）：
 * - 非 /api/auth/* 接口收到 401 时触发 unauthorized 事件；
 * - 收到 unauthorized 时必须清空 TanStack Query 缓存并切回登录门禁；
 * - 页面恢复 visible 且 online 时静默刷新认证状态（失败不展示错误页）；
 * - 退出登录清 Cookie 后整页 reload。
 */
export type AuthLifecyclePort = {
  readonly subscribeUnauthorized: (listener: () => void) => () => void
  readonly dispatchUnauthorized: () => void
  readonly subscribeVisibilityAndOnline: (
    listener: (snapshot: {
      readonly visible: boolean
      readonly online: boolean
    }) => void
  ) => () => void
  readonly clearQueryCache: () => void
  readonly reloadPage: () => void
}

export type AuthClockPort = {
  readonly nowMs: () => UnixMillis
}

export type AuthTelemetryEvent =
  | {
      readonly kind: "auth_status_checked"
      readonly authenticated: boolean
      readonly configured: boolean
      readonly silent: boolean
    }
  | { readonly kind: "login_succeeded"; readonly remember: boolean }
  | { readonly kind: "login_failed"; readonly status: 401 | 429 | null }
  | {
      readonly kind: "rate_limited"
      readonly source: "middleware" | "login"
      readonly retryAfterSecs: number
    }
  | { readonly kind: "unauthorized_intercepted"; readonly path: string }
  | { readonly kind: "signed_out" }

export type AuthTelemetryPort = {
  readonly emit: (event: AuthTelemetryEvent) => void
}
