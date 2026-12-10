import { timingSafeEqual } from "node:crypto"
import { authRoutes } from "@shared/api-contract/routes/auth"
import { API_BASE, ApiPath } from "@shared/api-path"
import { AUTH_COOKIE_NAME } from "@shared/auth"
import type { Context, MiddlewareHandler } from "hono"
import { getCookie } from "hono/cookie"
import { type AppEnv, createDomainApp } from "./common/hono"
import { getAuthPassword, isAuthConfigured } from "./env"

/**
 * 访问密码认证：无状态，不保存会话。
 *
 * - 密码的唯一来源仍是 .env 的 HOSTDECK_PASSWORD（见 env.ts）；每次请求直接核对。
 * - 凭据双来源：Authorization: Bearer（普通请求）+ cookie（浏览器原生请求如
 *   下载、<img> 无法自设 header，只能靠它自动携带）；禁用 query 参数取 token，
 *   因为 URL 会进访问日志、浏览器历史与 Referer。
 * - 认证只拦 /api；页面与静态资源全部交给 SPA —— 登录界面是前端组件。
 * - 认证中间件只做核对，不再维护进程内 session，所以 dev 热重载不会让用户被动登出。
 */

/** 免鉴权端点：登录页、局域网扫描轻探测，以及带独立随机路径令牌的 Clash 订阅拉取。 */
const AUTH_EXEMPT_PATHS: ReadonlySet<string> = new Set([
  ApiPath.authStatus,
  ApiPath.authLogin,
  ApiPath.hostsBeacon,
])

const LAN_SUB_PATH_PATTERN = /^\/api\/flclash\/sub\/[A-Za-z0-9_-]{16,64}\.yaml$/

const isAuthExemptPath = (path: string): boolean =>
  AUTH_EXEMPT_PATHS.has(path) || LAN_SUB_PATH_PATTERN.test(path)

/* ---------- 限流：按 IP 的内存计数，中间件与登录端点共用同一份状态 ---------- */

const MAX_FAILURES = 5
const LOCK_MS = 60_000
type RateLimitEntry = { failures: number; lockUntil: number }
const rateLimits = new Map<string, RateLimitEntry>()

/** 剩余锁定秒数；0 表示未锁定（此时条目仍保留失败计数）。 */
const lockRemainingSecs = (ip: string): number => {
  const entry = rateLimits.get(ip)
  if (!entry) return 0
  const remaining = entry.lockUntil - Date.now()
  // 只在「曾锁定且已过期」时删条目；未锁定条目要保留失败计数。
  if (entry.lockUntil > 0 && remaining <= 0) {
    rateLimits.delete(ip)
    return 0
  }
  return entry.lockUntil > 0 ? Math.ceil(remaining / 1000) : 0
}

const recordFailure = (ip: string): void => {
  const now = Date.now()
  let entry = rateLimits.get(ip)
  // 锁定期间再失败：不重置计数、不延长锁。
  if (entry && entry.lockUntil > now) return
  // 上一轮锁已过期：这算新一轮的第一次失败。
  if (entry && entry.lockUntil > 0 && entry.lockUntil <= now) {
    entry = { failures: 0, lockUntil: 0 }
  }
  const failures = (entry?.failures ?? 0) + 1
  rateLimits.set(ip, {
    failures,
    lockUntil: failures >= MAX_FAILURES ? now + LOCK_MS : 0,
  })
}

const recordSuccess = (ip: string): void => {
  rateLimits.delete(ip)
}

/* ---------- 凭据与地址 ---------- */

/** Authorization: Bearer 优先，其次 cookie。 */
const extractPassword = (c: Context<AppEnv>): string | null => {
  const authorization = c.req.header("authorization")
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length)
  }
  const cookieVal = getCookie(c, AUTH_COOKIE_NAME)
  if (cookieVal !== undefined) return cookieVal
  return null
}

/**
 * 本机直连部署取 TCP 对端地址，不信任可伪造的 X-Forwarded-For；
 * IPv6 映射地址要剥掉 ::ffff: 前缀才能与 IPv4 归一。
 */
const getClientIp = (c: Context<AppEnv>): string => {
  const raw = c.env?.incoming?.socket?.remoteAddress ?? ""
  return raw.startsWith("::ffff:") ? raw.slice("::ffff:".length) : raw
}

/** 先比长度再用 timingSafeEqual：长度不同时直接返回，避免比较抛错。 */
const safeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

const tooManyAttempts = (seconds: number) => ({
  message: `尝试过于频繁，请 ${seconds} 秒后重试`,
})

export const createAuthManager = (): {
  middleware: MiddlewareHandler<AppEnv>
} => {
  const middleware: MiddlewareHandler<AppEnv> = async (c, next) => {
    const path = c.req.path
    const isApi = path === API_BASE || path.startsWith(`${API_BASE}/`)
    // 非 API（页面、静态资源）交给 SPA；登录端点与独立订阅令牌端点自身免鉴权。
    if (!isApi || isAuthExemptPath(path)) {
      await next()
      return
    }

    const password = getAuthPassword()
    // 未配置密码时 fail-closed：接口一律拒绝，不因为“本机”而放行。
    if (!password) {
      return c.json({ message: "服务尚未配置访问密码" }, 401)
    }

    const ip = getClientIp(c)
    const lockedSecs = lockRemainingSecs(ip)
    if (lockedSecs > 0) {
      c.header("Retry-After", String(lockedSecs))
      return c.json(tooManyAttempts(lockedSecs), 429)
    }

    const credential = extractPassword(c)
    if (!credential) {
      return c.json({ message: "需要访问密码" }, 401)
    }

    if (!safeEqual(credential, password)) {
      recordFailure(ip)
      const afterFailureSecs = lockRemainingSecs(ip)
      if (afterFailureSecs > 0) {
        c.header("Retry-After", String(afterFailureSecs))
        return c.json(tooManyAttempts(afterFailureSecs), 429)
      }
      return c.json({ message: "密码错误" }, 401)
    }

    recordSuccess(ip)
    await next()
  }

  return { middleware }
}

export const createAuthApp = () =>
  createDomainApp()
    .openapi(authRoutes.getAuthStatus, (c) => {
      const configured = isAuthConfigured()
      if (!configured) {
        return c.json({ authenticated: false, configured: false }, 200)
      }
      const credential = extractPassword(c)
      return c.json(
        {
          authenticated:
            credential !== null && safeEqual(credential, getAuthPassword()),
          configured: true,
        },
        200
      )
    })
    .openapi(authRoutes.login, (c) => {
      const body = c.req.valid("json")
      const password = getAuthPassword()
      const ip = getClientIp(c)
      const lockedSecs = lockRemainingSecs(ip)
      if (lockedSecs > 0) {
        c.header("Retry-After", String(lockedSecs))
        return c.json(tooManyAttempts(lockedSecs), 429)
      }
      // 密码错误与未配置密码返回同一文案，不对外区分原因。
      if (!password || !safeEqual(body.password, password)) {
        recordFailure(ip)
        const afterFailureSecs = lockRemainingSecs(ip)
        if (afterFailureSecs > 0) {
          c.header("Retry-After", String(afterFailureSecs))
          return c.json(tooManyAttempts(afterFailureSecs), 429)
        }
        return c.json({ message: "密码错误或服务尚未配置密码" }, 401)
      }
      recordSuccess(ip)
      return c.json({ authenticated: true as const }, 200)
    })
