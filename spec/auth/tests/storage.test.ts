import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildAuthorizationHeaderValue,
  evaluateAuthMiddleware,
  evaluateGetAuthStatus,
  evaluateLoginRequest,
  extractCredential,
  normalizeClientIp,
  type RateLimitTable,
  shouldDispatchUnauthorized,
} from "../src/protocol"
import {
  AUTH_COOKIE_NAME,
  formatAccessPasswordCookie,
  formatClearAccessPasswordCookie,
  isPasswordConfigured,
  parseAccessPasswordCookie,
  resolveConfiguredPassword,
} from "../src/storage"

type AuthFixture = {
  readonly cookieSamples: readonly {
    readonly label: string
    readonly password: string
    readonly remember: boolean
    readonly nowMs: number
  }[]
  readonly credentialPrecedence: readonly {
    readonly label: string
    readonly authorization: string | null
    readonly cookie: string | null
    readonly expected: string | null
  }[]
  readonly ipNormalization: readonly {
    readonly raw: string
    readonly expected: string
  }[]
}

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/auth-requests.json"
)
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as AuthFixture

describe("Auth cookie, env config & protocol rules", () => {
  it("Cookie 读写往返支持特殊字符，并正确区分记住密码与会话 Cookie", () => {
    for (const sample of fixture.cookieSamples) {
      const serialized = formatAccessPasswordCookie(
        sample.password,
        sample.remember,
        sample.nowMs
      )
      expect(serialized, sample.label).toContain(`${AUTH_COOKIE_NAME}=`)
      expect(serialized, sample.label).toContain("path=/")
      expect(serialized, sample.label).toContain("SameSite=Strict")
      if (sample.remember) {
        expect(serialized, sample.label).toContain("expires=")
      } else {
        expect(serialized, sample.label).not.toContain("expires=")
      }
      expect(parseAccessPasswordCookie(serialized), sample.label).toBe(
        sample.password
      )
    }

    const cleared = formatClearAccessPasswordCookie()
    expect(cleared).toBe(
      `${AUTH_COOKIE_NAME}=; path=/; SameSite=Strict; Max-Age=0`
    )
    expect(parseAccessPasswordCookie(cleared)).toBe("")
  })

  it("环境变量按 COMPUTER_MANAGER_PASSWORD 优先、MAC_MANAGER_PASSWORD 回退解析", () => {
    expect(
      resolveConfiguredPassword({
        COMPUTER_MANAGER_PASSWORD: "new-pass",
        MAC_MANAGER_PASSWORD: "old-pass",
      })
    ).toBe("new-pass")
    expect(
      resolveConfiguredPassword({ MAC_MANAGER_PASSWORD: "old-pass" })
    ).toBe("old-pass")
    expect(isPasswordConfigured({})).toBe(false)
    expect(isPasswordConfigured({ COMPUTER_MANAGER_PASSWORD: "" })).toBe(false)
  })

  it("凭据提取按 Bearer 优先、Cookie 回退，忽略旧 Cookie，IP 剥离 ::ffff:", () => {
    for (const item of fixture.credentialPrecedence) {
      expect(
        extractCredential({
          authorization: item.authorization,
          cookie: item.cookie,
        }),
        item.label
      ).toBe(item.expected)
    }
    for (const ipCase of fixture.ipNormalization) {
      expect(normalizeClientIp(ipCase.raw)).toBe(ipCase.expected)
    }
    expect(buildAuthorizationHeaderValue("abc")).toBe("Bearer abc")
    expect(buildAuthorizationHeaderValue(null)).toBeNull()
    expect(shouldDispatchUnauthorized(401, "/api/tasks")).toBe(true)
    expect(shouldDispatchUnauthorized(401, "/api/auth/login")).toBe(false)
    expect(shouldDispatchUnauthorized(401, "/api/auth/status")).toBe(false)
  })

  it("中间件未配置 fail-closed、非 API 放行、共享限流 5 次锁 60 秒且锁定期间不续期", () => {
    const t0 = 1_000_000
    // 非 API 与免鉴权放行
    expect(
      evaluateAuthMiddleware({
        path: "/index.html",
        configuredPassword: "",
        headers: {},
        rateLimits: {},
        nowMs: t0,
      }).decision
    ).toBe("allow")
    expect(
      evaluateAuthMiddleware({
        path: "/api/auth/status",
        configuredPassword: "",
        headers: {},
        rateLimits: {},
        nowMs: t0,
      }).decision
    ).toBe("allow")

    // 未配置密码 fail-closed
    const unconfigured = evaluateAuthMiddleware({
      path: "/api/tasks",
      configuredPassword: "",
      headers: { authorization: "Bearer anything" },
      rateLimits: {},
      nowMs: t0,
    })
    expect(unconfigured).toMatchObject({
      decision: "reject",
      status: 401,
      code: "UNCONFIGURED",
    })
    expect(
      evaluateGetAuthStatus({ configuredPassword: "", headers: {} }).body
    ).toEqual({ authenticated: false, configured: false })

    // 混合中间件与登录接口连续失败 5 次触发 60 秒锁定
    let table: RateLimitTable = {}
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      if (attempt % 2 === 1) {
        const res = evaluateAuthMiddleware({
          path: "/api/tasks",
          configuredPassword: "secret",
          headers: { authorization: "Bearer wrong" },
          remoteAddress: "::ffff:192.168.1.10",
          rateLimits: table,
          nowMs: t0,
        })
        expect(res.decision).toBe("reject")
        if (res.decision === "reject") {
          expect(res.status).toBe(401)
        }
        table = res.rateLimits
      } else {
        const res = evaluateLoginRequest({
          bodyPassword: "wrong",
          configuredPassword: "secret",
          remoteAddress: "192.168.1.10",
          rateLimits: table,
          nowMs: t0,
        })
        expect(res.status).toBe(401)
        table = res.rateLimits
      }
    }

    // 第 5 次触发 429 并附带 Retry-After=60
    const fifth = evaluateLoginRequest({
      bodyPassword: "wrong",
      configuredPassword: "secret",
      remoteAddress: "192.168.1.10",
      rateLimits: table,
      nowMs: t0,
    })
    expect(fifth.status).toBe(429)
    if (fifth.status === 429) {
      expect(fifth.retryAfterSecs).toBe(60)
    }
    expect(fifth.setsCookieOnServer).toBe(false)
    table = fifth.rateLimits

    // 20 秒后仍处于锁定，继续尝试不延长锁（剩余 40 秒）
    const duringLock = evaluateAuthMiddleware({
      path: "/api/tasks",
      configuredPassword: "secret",
      headers: { authorization: "Bearer secret" },
      remoteAddress: "192.168.1.10",
      rateLimits: table,
      nowMs: t0 + 20_000,
    })
    expect(duringLock.decision).toBe("reject")
    if (duringLock.decision === "reject" && duringLock.status === 429) {
      expect(duringLock.retryAfterSecs).toBe(40)
    }
    table = duringLock.rateLimits

    // 60 秒过期后自动恢复，正确凭据放行并清零计数
    const afterExpiry = evaluateAuthMiddleware({
      path: "/api/tasks",
      configuredPassword: "secret",
      headers: { cookie: `${AUTH_COOKIE_NAME}=secret` },
      remoteAddress: "192.168.1.10",
      rateLimits: table,
      nowMs: t0 + 60_000,
    })
    expect(afterExpiry.decision).toBe("allow")
    expect(afterExpiry.rateLimits["192.168.1.10"]).toBeUndefined()
  })
})
