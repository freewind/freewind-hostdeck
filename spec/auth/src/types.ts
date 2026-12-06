/**
 * Auth 模块纯函数状态机类型定义（SSOT）。
 * 严禁使用 interface / enum / any。
 */

import type { AuthStatusDto } from "./protocol"

/**
 * 鉴权门禁互斥阶段：同一时刻只能处于其中一个阶段。
 * - checking: 首次 GET /api/auth/status 进行中
 * - check_error: 首次检查失败（showError=true），阻断进入主控台
 * - unauthenticated: 已拿到状态但未登录，展示 LoginPage
 * - submitting_login: 正在提交 POST /api/auth/login，表单锁定防重入
 * - authenticated: 已认证，挂载主控台与 TaskCenter
 * - signing_out: 已清 Cookie 等待整页刷新回到门禁
 */
export type AuthPhase =
  | "checking"
  | "check_error"
  | "unauthenticated"
  | "submitting_login"
  | "authenticated"
  | "signing_out"

/** Auth 模块无浮层/弹窗，显式声明以对齐跨模块 Overlay 约定。 */
export type AuthOverlay = { readonly kind: "none" }

export type AuthState = {
  readonly phase: AuthPhase
  readonly overlay: AuthOverlay
  /** 服务端是否已配置访问密码；首次检查返回前为 null。 */
  readonly configured: boolean | null
  /** 首次检查失败文案；仅 check_error 阶段非空。 */
  readonly checkError: string | null
  /** 登录表单密码输入值；登录成功后必须清空。 */
  readonly passwordDraft: string
  /** 是否勾选「记住密码」；默认 true。 */
  readonly remember: boolean
  /** 登录失败文案（401 / 429 / 网络错误）。 */
  readonly loginError: string | null
  /** 客户端 Cookie 当前是否持有访问密码。 */
  readonly cookiePresent: boolean
  /** 当前 Cookie 是否写入了持久 expires（remember=true）。 */
  readonly cookiePersistent: boolean
  /** 浏览器在线状态。 */
  readonly online: boolean
  /** 页面可见性状态。 */
  readonly visible: boolean
  /** 可见性/联网触发的静默复核是否进行中（对应 refreshAuthStatus(false)）。 */
  readonly backgroundRefreshInFlight: boolean
  /** QueryClient 缓存清空代数；收到业务接口 401 时递增。 */
  readonly queryCacheGeneration: number
}

export type AuthEvent =
  | { readonly type: "INITIAL_CHECK_OK"; readonly status: AuthStatusDto }
  | { readonly type: "INITIAL_CHECK_ERR"; readonly message: string }
  | { readonly type: "RETRY_INITIAL_CHECK" }
  | { readonly type: "INPUT_PASSWORD"; readonly value: string }
  | { readonly type: "TOGGLE_REMEMBER"; readonly remember: boolean }
  | { readonly type: "SUBMIT_LOGIN" }
  | { readonly type: "LOGIN_OK" }
  | { readonly type: "LOGIN_ERR"; readonly message: string }
  | { readonly type: "UNAUTHORIZED_401"; readonly path: string }
  | { readonly type: "SET_ONLINE"; readonly online: boolean }
  | { readonly type: "SET_VISIBILITY"; readonly visible: boolean }
  | { readonly type: "BACKGROUND_REFRESH_START" }
  | { readonly type: "BACKGROUND_REFRESH_OK"; readonly status: AuthStatusDto }
  | { readonly type: "BACKGROUND_REFRESH_ERR" }
  | { readonly type: "SIGN_OUT" }
