/**
 * Auth 模块无状态凭据 Cookie、环境密码配置与内存限流边界契约（SSOT）。
 *
 * 事实依据：
 * - src/shared/auth.ts（AUTH_COOKIE_NAME）
 * - src/shared/client-api/access-password.ts（读写/编码/remember/清除）
 * - src/server/env.ts（.env 密码变量与回退顺序）
 * - src/server/auth.ts（无数据库会话、按 IP 内存限流参数）
 */

export type UnixMillis = number

/**
 * 访问密码 Cookie 唯一名称，前后端共用。
 * 带项目前缀避免本机 localhost 多端口并行项目互相覆盖。
 */
export const AUTH_COOKIE_NAME = "computer_manager_access_token" as const

/** 已废弃的旧版会话与 CSRF Cookie，当前实现不再识别，也不再写入。 */
export const OBSOLETE_AUTH_COOKIES = [
  "mac_manager_session",
  "mac_manager_csrf",
] as const

export const AUTH_ENV_CONFIG = {
  /** 唯一配置文件（相对于项目根目录）；已存在的进程环境变量优先于 .env 文件。 */
  envFileName: ".env",
  /** 主密码环境变量名。 */
  primaryPasswordEnv: "COMPUTER_MANAGER_PASSWORD",
  /** 过渡期兼容环境变量名（仅主变量未定义时回退）。 */
  legacyPasswordEnv: "MAC_MANAGER_PASSWORD",
  /** 服务端完全无状态：不创建任何 SQLite 会话表，也不下发 Set-Cookie。 */
  serverSessionStorage: "none",
} as const

export const AUTH_COOKIE_POLICY = {
  name: AUTH_COOKIE_NAME,
  path: "/",
  sameSite: "Strict",
  /**
   * 刻意非 HttpOnly：前端 JS 需读取它构造 Authorization: Bearer 请求头。
   * 浏览器原生请求（下载、<img>）则依赖浏览器自动携带该 Cookie。
   */
  httpOnly: false,
  /** 勾选「记住密码」时写入的年数；Chrome 104+ 会按浏览器策略截断至约 400 天。 */
  rememberYears: 10,
  /** 登录页默认勾选「记住密码」。 */
  defaultRemember: true,
  /** 退出登录时服务端无 logout 端点，前端以匹配 path/SameSite 写 Max-Age=0 删除。 */
  clearMaxAge: 0,
} as const

export const AUTH_RATE_LIMIT_POLICY = {
  /** 连续认证失败达到 5 次触发 IP 锁定。 */
  maxFailures: 5,
  /** 锁定时长（毫秒）：60 秒。 */
  lockMs: 60_000,
  /** 仅内存中按归一化 TCP 对端 IP 维护，中间件与 /api/auth/login 共用同一份计数。 */
  scope: "in_memory_per_ip",
} as const

export type AuthEnvSnapshot = {
  readonly COMPUTER_MANAGER_PASSWORD?: string
  readonly MAC_MANAGER_PASSWORD?: string
}

/**
 * 密码解析纯规则（对齐 src/server/env.ts）：
 * 优先读取 COMPUTER_MANAGER_PASSWORD，未定义时回退 MAC_MANAGER_PASSWORD，否则返回空串。
 * 注意：空串视为「未配置」，由上游按 fail-closed 拒绝所有受保护 API。
 */
export const resolveConfiguredPassword = (env: AuthEnvSnapshot): string =>
  env.COMPUTER_MANAGER_PASSWORD ?? env.MAC_MANAGER_PASSWORD ?? ""

export const isPasswordConfigured = (env: AuthEnvSnapshot): boolean =>
  resolveConfiguredPassword(env) !== ""

/**
 * 按 src/shared/client-api/access-password.ts 规则序列化写入 Cookie 字符串。
 * remember=false 时不写 expires（落成会话 Cookie，关闭浏览器即失效）。
 */
export const formatAccessPasswordCookie = (
  password: string,
  remember: boolean,
  nowMs: UnixMillis
): string => {
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(password)}`,
    `path=${AUTH_COOKIE_POLICY.path}`,
    `SameSite=${AUTH_COOKIE_POLICY.sameSite}`,
  ]
  if (remember) {
    const expires = new Date(nowMs)
    expires.setFullYear(
      expires.getFullYear() + AUTH_COOKIE_POLICY.rememberYears
    )
    parts.push(`expires=${expires.toUTCString()}`)
  }
  return parts.join(";")
}

/** 按匹配属性序列化清除 Cookie 字符串（退出登录）。 */
export const formatClearAccessPasswordCookie = (): string =>
  `${AUTH_COOKIE_NAME}=; path=${AUTH_COOKIE_POLICY.path}; SameSite=${AUTH_COOKIE_POLICY.sameSite}; Max-Age=${AUTH_COOKIE_POLICY.clearMaxAge}`

/**
 * 从 document.cookie 或 HTTP Cookie 请求头中解析访问密码。
 * 写入使用 encodeURIComponent，读取配对 decodeURIComponent；遇到非法转义回退原值。
 */
export const parseAccessPasswordCookie = (
  cookieHeader: string | null | undefined
): string | null => {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=")
    if (index > 0 && part.slice(0, index).trim() === AUTH_COOKIE_NAME) {
      const raw = part.slice(index + 1).trim()
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return null
}
