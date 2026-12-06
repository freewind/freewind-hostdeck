/**
 * Auth 模块前后端边界协议、错误码、凭据提取、IP 限流与鉴权判别纯函数（SSOT）。
 *
 * 事实依据：
 * - src/shared/api-path/index.ts
 * - src/shared/api-contract/schemas/auth.ts & routes/auth.ts
 * - src/shared/client-api/client.ts & auth.ts
 * - src/server/auth.ts
 */

import {
  AUTH_RATE_LIMIT_POLICY,
  parseAccessPasswordCookie,
  type UnixMillis,
} from "./storage"

export const AUTH_API_BASE = "/api" as const

export const AUTH_API_PATHS = {
  status: "/api/auth/status",
  login: "/api/auth/login",
} as const

/** 免鉴权端点：登录门禁自身需要调用，且 401 响应不会触发全局 unauthorized 踢出事件。 */
export const AUTH_EXEMPT_PATHS: readonly string[] = [
  AUTH_API_PATHS.status,
  AUTH_API_PATHS.login,
] as const

export const AUTH_LIMITS = {
  minPasswordLength: 1,
  maxPasswordLength: 1024,
} as const

export const AUTH_MESSAGES = {
  unconfiguredMiddleware: "服务尚未配置访问密码",
  missingCredential: "需要访问密码",
  wrongPasswordMiddleware: "密码错误",
  /** 登录端点刻意对「密码错误」和「未配置密码」返回统一文案，不对外暴露差异。 */
  loginRejected: "密码错误或服务尚未配置密码",
  statusCheckFailed: "无法检查登录状态",
  loginFallbackError: "登录失败",
  unconfiguredPageNotice:
    "服务尚未配置密码。请设置 COMPUTER_MANAGER_PASSWORD 后重启。",
  checkingLabel: "正在检查登录状态…",
} as const

export const formatTooManyAttemptsMessage = (seconds: number): string =>
  `尝试过于频繁，请 ${seconds} 秒后重试`

/* ---------- DTO 定义（与 Zod Schema 一一对应） ---------- */

export type AuthStatusDto = {
  readonly authenticated: boolean
  readonly configured: boolean
}

export type LoginBodyDto = {
  readonly password: string
}

export type AuthResultDto = {
  readonly authenticated: true
}

export type AuthErrorDto = {
  readonly message: string
}

export type AuthErrorCode =
  | "UNCONFIGURED"
  | "MISSING_CREDENTIAL"
  | "INVALID_PASSWORD"
  | "LOGIN_REJECTED"
  | "RATE_LIMITED"

export type RequestCredentialHeaders = {
  readonly authorization?: string | null
  readonly cookie?: string | null
}

/* ---------- 凭据、路径与 IP 同构纯规则 ---------- */

export const isApiPath = (requestPath: string): boolean =>
  requestPath === AUTH_API_BASE || requestPath.startsWith(`${AUTH_API_BASE}/`)

export const isAuthExemptPath = (requestPath: string): boolean =>
  AUTH_EXEMPT_PATHS.includes(requestPath)

/**
 * 仅当非 /api/auth/* 接口返回 401 时，客户端广播 computer-manager:unauthorized 事件。
 * 登录页自身提交错误密码返回的 401 不应触发全局清缓存踢出。
 */
export const shouldDispatchUnauthorized = (
  status: number,
  requestPath: string
): boolean => status === 401 && !requestPath.startsWith("/api/auth/")

/**
 * 提取请求凭据：Authorization: Bearer 优先，其次回退 Cookie。
 * 刻意不接受 ?token= 查询参数（避免密码进入日志、历史与 Referer）。
 */
export const extractCredential = (
  headers: RequestCredentialHeaders
): string | null => {
  const authorization = headers.authorization
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length)
  }
  return parseAccessPasswordCookie(headers.cookie)
}

export const buildAuthorizationHeaderValue = (
  password: string | null
): string | null => (password === null ? null : `Bearer ${password}`)

/**
 * 客户端 IP 归一化：只取 TCP 对端地址（不信任 X-Forwarded-For），
 * 剥离 IPv4-mapped IPv6 前缀 `::ffff:` 保持与 IPv4 一致。
 */
export const normalizeClientIp = (
  remoteAddress: string | null | undefined
): string => {
  const raw = remoteAddress ?? ""
  return raw.startsWith("::ffff:") ? raw.slice("::ffff:".length) : raw
}

export type PasswordValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "empty" | "too_long" }

export const validateLoginPassword = (
  password: string
): PasswordValidationResult => {
  if (password.length < AUTH_LIMITS.minPasswordLength) {
    return { ok: false, reason: "empty" }
  }
  if (password.length > AUTH_LIMITS.maxPasswordLength) {
    return { ok: false, reason: "too_long" }
  }
  return { ok: true }
}

/* ---------- 纯函数限流器（与 src/server/auth.ts 语义完全一致） ---------- */

export type RateLimitEntry = {
  readonly failures: number
  readonly lockUntil: UnixMillis
}

export type RateLimitTable = Readonly<Record<string, RateLimitEntry>>

export type LockCheckResult = {
  readonly remainingSecs: number
  readonly table: RateLimitTable
}

/**
 * 查询剩余锁定秒数；仅在「曾锁定且已过期」时移除条目，未锁定条目保留失败计数。
 */
export const checkRateLimitLock = (
  table: RateLimitTable,
  ip: string,
  nowMs: UnixMillis
): LockCheckResult => {
  const entry = table[ip]
  if (!entry) return { remainingSecs: 0, table }
  const remaining = entry.lockUntil - nowMs
  if (entry.lockUntil > 0 && remaining <= 0) {
    const next = { ...table }
    delete next[ip]
    return { remainingSecs: 0, table: next }
  }
  return {
    remainingSecs: entry.lockUntil > 0 ? Math.ceil(remaining / 1000) : 0,
    table,
  }
}

/**
 * 记录一次失败：
 * - 锁定期间继续失败：不重置计数、不延长锁；
 * - 上一轮锁已过期：作为新一轮的第 1 次失败；
 * - 累计达到 5 次：锁定 60 秒。
 */
export const recordAuthFailure = (
  table: RateLimitTable,
  ip: string,
  nowMs: UnixMillis
): { readonly table: RateLimitTable; readonly lockedSecs: number } => {
  let entry = table[ip]
  if (entry && entry.lockUntil > nowMs) {
    return {
      table,
      lockedSecs: Math.ceil((entry.lockUntil - nowMs) / 1000),
    }
  }
  if (entry && entry.lockUntil > 0 && entry.lockUntil <= nowMs) {
    entry = { failures: 0, lockUntil: 0 }
  }
  const failures = (entry?.failures ?? 0) + 1
  const locked = failures >= AUTH_RATE_LIMIT_POLICY.maxFailures
  const lockUntil = locked ? nowMs + AUTH_RATE_LIMIT_POLICY.lockMs : 0
  const next: RateLimitTable = {
    ...table,
    [ip]: { failures, lockUntil },
  }
  return {
    table: next,
    lockedSecs: locked ? Math.ceil(AUTH_RATE_LIMIT_POLICY.lockMs / 1000) : 0,
  }
}

export const recordAuthSuccess = (
  table: RateLimitTable,
  ip: string
): RateLimitTable => {
  if (!(ip in table)) return table
  const next = { ...table }
  delete next[ip]
  return next
}

/* ---------- 服务端鉴权判别纯函数（中间件 + /status + /login） ---------- */

export type MiddlewareDecision =
  | {
      readonly decision: "allow"
      readonly reason: "non_api" | "exempt" | "authenticated"
      readonly rateLimits: RateLimitTable
    }
  | {
      readonly decision: "reject"
      readonly status: 401
      readonly code: "UNCONFIGURED" | "MISSING_CREDENTIAL" | "INVALID_PASSWORD"
      readonly body: AuthErrorDto
      readonly rateLimits: RateLimitTable
    }
  | {
      readonly decision: "reject"
      readonly status: 429
      readonly code: "RATE_LIMITED"
      readonly retryAfterSecs: number
      readonly body: AuthErrorDto
      readonly rateLimits: RateLimitTable
    }

export const evaluateAuthMiddleware = (input: {
  readonly path: string
  readonly configuredPassword: string
  readonly headers: RequestCredentialHeaders
  readonly remoteAddress?: string | null
  readonly rateLimits: RateLimitTable
  readonly nowMs: UnixMillis
}): MiddlewareDecision => {
  if (!isApiPath(input.path)) {
    return {
      decision: "allow",
      reason: "non_api",
      rateLimits: input.rateLimits,
    }
  }
  if (isAuthExemptPath(input.path)) {
    return {
      decision: "allow",
      reason: "exempt",
      rateLimits: input.rateLimits,
    }
  }
  if (input.configuredPassword === "") {
    return {
      decision: "reject",
      status: 401,
      code: "UNCONFIGURED",
      body: { message: AUTH_MESSAGES.unconfiguredMiddleware },
      rateLimits: input.rateLimits,
    }
  }
  const ip = normalizeClientIp(input.remoteAddress)
  const lockCheck = checkRateLimitLock(input.rateLimits, ip, input.nowMs)
  if (lockCheck.remainingSecs > 0) {
    return {
      decision: "reject",
      status: 429,
      code: "RATE_LIMITED",
      retryAfterSecs: lockCheck.remainingSecs,
      body: { message: formatTooManyAttemptsMessage(lockCheck.remainingSecs) },
      rateLimits: lockCheck.table,
    }
  }
  const credential = extractCredential(input.headers)
  if (!credential) {
    return {
      decision: "reject",
      status: 401,
      code: "MISSING_CREDENTIAL",
      body: { message: AUTH_MESSAGES.missingCredential },
      rateLimits: lockCheck.table,
    }
  }
  if (credential !== input.configuredPassword) {
    const failed = recordAuthFailure(lockCheck.table, ip, input.nowMs)
    if (failed.lockedSecs > 0) {
      return {
        decision: "reject",
        status: 429,
        code: "RATE_LIMITED",
        retryAfterSecs: failed.lockedSecs,
        body: { message: formatTooManyAttemptsMessage(failed.lockedSecs) },
        rateLimits: failed.table,
      }
    }
    return {
      decision: "reject",
      status: 401,
      code: "INVALID_PASSWORD",
      body: { message: AUTH_MESSAGES.wrongPasswordMiddleware },
      rateLimits: failed.table,
    }
  }
  return {
    decision: "allow",
    reason: "authenticated",
    rateLimits: recordAuthSuccess(lockCheck.table, ip),
  }
}

export const evaluateGetAuthStatus = (input: {
  readonly configuredPassword: string
  readonly headers: RequestCredentialHeaders
}): { readonly status: 200; readonly body: AuthStatusDto } => {
  if (input.configuredPassword === "") {
    return { status: 200, body: { authenticated: false, configured: false } }
  }
  const credential = extractCredential(input.headers)
  return {
    status: 200,
    body: {
      authenticated:
        credential !== null && credential === input.configuredPassword,
      configured: true,
    },
  }
}

export type LoginEvaluation =
  | {
      readonly status: 200
      readonly body: AuthResultDto
      readonly rateLimits: RateLimitTable
      readonly setsCookieOnServer: false
    }
  | {
      readonly status: 401
      readonly code: "LOGIN_REJECTED"
      readonly body: AuthErrorDto
      readonly rateLimits: RateLimitTable
      readonly setsCookieOnServer: false
    }
  | {
      readonly status: 429
      readonly code: "RATE_LIMITED"
      readonly retryAfterSecs: number
      readonly body: AuthErrorDto
      readonly rateLimits: RateLimitTable
      readonly setsCookieOnServer: false
    }

export const evaluateLoginRequest = (input: {
  readonly bodyPassword: string
  readonly configuredPassword: string
  readonly remoteAddress?: string | null
  readonly rateLimits: RateLimitTable
  readonly nowMs: UnixMillis
}): LoginEvaluation => {
  const ip = normalizeClientIp(input.remoteAddress)
  const lockCheck = checkRateLimitLock(input.rateLimits, ip, input.nowMs)
  if (lockCheck.remainingSecs > 0) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      retryAfterSecs: lockCheck.remainingSecs,
      body: { message: formatTooManyAttemptsMessage(lockCheck.remainingSecs) },
      rateLimits: lockCheck.table,
      setsCookieOnServer: false,
    }
  }
  if (
    input.configuredPassword === "" ||
    input.bodyPassword !== input.configuredPassword
  ) {
    const failed = recordAuthFailure(lockCheck.table, ip, input.nowMs)
    if (failed.lockedSecs > 0) {
      return {
        status: 429,
        code: "RATE_LIMITED",
        retryAfterSecs: failed.lockedSecs,
        body: { message: formatTooManyAttemptsMessage(failed.lockedSecs) },
        rateLimits: failed.table,
        setsCookieOnServer: false,
      }
    }
    return {
      status: 401,
      code: "LOGIN_REJECTED",
      body: { message: AUTH_MESSAGES.loginRejected },
      rateLimits: failed.table,
      setsCookieOnServer: false,
    }
  }
  return {
    status: 200,
    body: { authenticated: true },
    rateLimits: recordAuthSuccess(lockCheck.table, ip),
    setsCookieOnServer: false,
  }
}
