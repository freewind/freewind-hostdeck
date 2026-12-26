import { createHash } from "node:crypto"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  getGoogleCredentialsOverview,
  inspectGoogleCredential,
  readGoogleCredentialSecret,
} from "./service"

const tempDirs: string[] = []

const createTempHome = async (): Promise<string> => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "hostdeck-google-test-"))
  tempDirs.push(dir)
  return dir
}

const makeFakeJwt = (payload: Record<string, unknown>): string => {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  ).toString("base64url")
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${header}.${body}.fake-signature`
}

const sha16 = (value: string): string =>
  createHash("sha256").update(value).digest("hex").slice(0, 16)

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      await fsp.rm(dir, { recursive: true, force: true })
    }
  }
})

describe("google credentials service", () => {
  it("读取并脱敏钥匙串、Gemini CLI 与 Antigravity Tools 账号池", async () => {
    const homeDir = await createTempHome()
    const nowMs = Date.parse("2026-12-26T12:00:00.000Z")

    const fakeRefresh = "fake-refresh-token-value-1234567890"
    const fakeAccess = "fake-access-token-value-abcdefghij"
    const fakeIdToken = makeFakeJwt({
      email: "user@example.com",
      email_verified: true,
      name: "Test User",
      iss: "https://accounts.google.com",
      aud: "client-id.apps.googleusercontent.com",
      sub: "sub-123",
      iat: 1798200000,
      exp: 1798203600,
    })

    const keychainPayload = Buffer.from(
      JSON.stringify({
        auth_method: "consumer",
        id_token_email: "user@example.com",
        writer_id: "writer-abc",
        token: {
          access_token: fakeAccess,
          refresh_token: fakeRefresh,
          token_type: "Bearer",
          expiry: "2026-12-26T13:00:00.000Z",
        },
      })
    ).toString("base64")

    const geminiDir = path.join(homeDir, ".gemini")
    await fsp.mkdir(geminiDir, { recursive: true })
    await fsp.writeFile(
      path.join(geminiDir, "google_accounts.json"),
      JSON.stringify({ active: "user@example.com", old: ["old@example.com"] })
    )
    await fsp.writeFile(
      path.join(geminiDir, "oauth_creds.json"),
      JSON.stringify({
        access_token: "fake-cli-access-token-1234",
        refresh_token: fakeRefresh,
        id_token: fakeIdToken,
        token_type: "Bearer",
        scope: "openid email profile",
        expiry_date: nowMs - 60_000,
      })
    )

    const toolsAccountsDir = path.join(
      homeDir,
      ".antigravity_tools",
      "accounts"
    )
    await fsp.mkdir(toolsAccountsDir, { recursive: true })
    await fsp.writeFile(
      path.join(homeDir, ".antigravity_tools", "accounts.json"),
      JSON.stringify({
        current_account_id: "acct-1",
        current_classic_account_id: "acct-2",
        current_target_ide: "antigravity",
        accounts: [{ id: "acct-2" }, { id: "acct-1" }],
      })
    )
    await fsp.writeFile(
      path.join(toolsAccountsDir, "acct-1.json"),
      JSON.stringify({
        id: "acct-1",
        email: "user@example.com",
        name: "Test User",
        priority: 50,
        disabled: false,
        proxy_disabled: false,
        manual_proxy_disabled: false,
        validation_blocked: false,
        banned: false,
        created_at: 1796626250,
        last_used: 1798285793,
        token: {
          access_token: fakeAccess,
          refresh_token: fakeRefresh,
          id_token: fakeIdToken,
          token_type: "Bearer",
          project_id: "aicode-consumers",
          oauth_client_key: "antigravity_enterprise",
          is_gcp_tos: true,
          expiry_timestamp: Math.floor((nowMs + 3600_000) / 1000),
        },
        quota: {
          subscription_tier: "PRO",
          raw_tier: "g1-pro-tier",
          is_forbidden: false,
          forbidden_reason: null,
          last_updated: 1798287625,
          quota_groups: [
            {
              display_name: "Gemini Models",
              description: "Gemini group",
              buckets: [
                {
                  bucket_id: "gemini-weekly",
                  window: "weekly",
                  remaining_fraction: 0.64,
                  reset_time: "2026-12-28T15:45:23Z",
                  observed_at: 1798287626772,
                  display_name: "Weekly Limit Remaining",
                  description: "desc",
                },
              ],
            },
          ],
          models: [
            {
              name: "gemini-4-hydrogen-medium",
              display_name: "Gemini Hydrogen (Medium)",
              percentage: 64,
              reset_time: "2026-12-28T15:45:23Z",
              max_tokens: 1048576,
              max_output_tokens: 262144,
              supports_thinking: true,
              supports_images: true,
              recommended: true,
            },
          ],
          model_forwarding_rules: { old: "new" },
        },
        device_profile: { machine_id: "m-1" },
      })
    )

    const overview = await getGoogleCredentialsOverview({
      homeDir,
      nowMs: () => nowMs,
      readKeychain: async () => ({
        ok: true,
        raw: `go-keyring-base64:${keychainPayload}`,
      }),
    })

    // 不包含任何 token 明文
    const serialized = JSON.stringify(overview)
    expect(serialized).not.toContain(fakeAccess)
    expect(serialized).not.toContain(fakeRefresh)
    expect(serialized).not.toContain(fakeIdToken)

    expect(overview.keychain.status).toBe("ok")
    expect(overview.keychain.expired).toBe(false)
    expect(overview.keychain.refreshToken.sha256Prefix).toBe(sha16(fakeRefresh))

    expect(overview.geminiCli.status).toBe("ok")
    expect(overview.geminiCli.expired).toBe(true)
    expect(overview.geminiCli.idTokenClaims?.email).toBe("user@example.com")
    expect(overview.geminiCli.scopes).toEqual(["openid", "email", "profile"])

    expect(overview.antigravityTools.status).toBe("ok")
    expect(overview.antigravityTools.accounts).toHaveLength(1)
    const acct = overview.antigravityTools.accounts[0]
    expect(acct.isCurrent).toBe(true)
    expect(acct.matchesKeychain).toBe(true)
    expect(acct.subscriptionTier).toBe("PRO")
    expect(acct.quotaGroups[0]?.buckets[0]?.remainingFraction).toBe(0.64)
    expect(acct.models).toHaveLength(1)
    expect(acct.deviceProfile).toEqual({ machine_id: "m-1" })
  })

  it("按需读取指定来源明文并校验账号路径安全", async () => {
    const homeDir = await createTempHome()
    const toolsAccountsDir = path.join(
      homeDir,
      ".antigravity_tools",
      "accounts"
    )
    await fsp.mkdir(toolsAccountsDir, { recursive: true })
    await fsp.writeFile(
      path.join(toolsAccountsDir, "acct-1.json"),
      JSON.stringify({
        id: "acct-1",
        email: "user@example.com",
        token: { refresh_token: "fake-rt-secret-9999" },
      })
    )

    const secret = await readGoogleCredentialSecret(
      {
        source: "antigravity-tools",
        accountId: "acct-1",
        field: "refresh_token",
      },
      { homeDir }
    )
    expect(secret.value).toBe("fake-rt-secret-9999")
    expect(secret.sha256Prefix).toBe(sha16("fake-rt-secret-9999"))

    await expect(
      readGoogleCredentialSecret(
        {
          source: "antigravity-tools",
          accountId: "../escape",
          field: "refresh_token",
        },
        { homeDir }
      )
    ).rejects.toMatchObject({ status: 400 })
  })

  it("在线查询并发调用 userinfo 与 tokeninfo，且失败不泄露 token", async () => {
    const homeDir = await createTempHome()
    const geminiDir = path.join(homeDir, ".gemini")
    await fsp.mkdir(geminiDir, { recursive: true })
    const fakeAccess = "secret-access-token-should-not-leak"
    await fsp.writeFile(
      path.join(geminiDir, "oauth_creds.json"),
      JSON.stringify({ access_token: fakeAccess })
    )

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("userinfo")) {
        return new Response(
          JSON.stringify({
            sub: "12345",
            email: "user@example.com",
            email_verified: true,
            name: "Demo",
            picture: "https://example.com/p.png",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      throw new Error(`network fail for ${url}`)
    })

    const result = await inspectGoogleCredential(
      { source: "gemini-cli" },
      { homeDir, fetchFn: fetchMock as unknown as typeof fetch }
    )

    expect(result.userInfo.ok).toBe(true)
    expect(result.userInfo.email).toBe("user@example.com")
    expect(result.tokenInfo.ok).toBe(false)
    expect(result.tokenInfo.error).toBe("请求 Google tokeninfo 失败")
    expect(JSON.stringify(result)).not.toContain(fakeAccess)
  })

  it("钥匙串被锁定时如实报告 locked 状态", async () => {
    const homeDir = await createTempHome()
    const overview = await getGoogleCredentialsOverview({
      homeDir,
      readKeychain: async () => ({
        ok: false,
        status: "locked",
        error: "errSecInteractionNotAllowed",
      }),
    })
    expect(overview.keychain.available).toBe(false)
    expect(overview.keychain.status).toBe("locked")
    expect(overview.geminiCli.status).toBe("missing")
    expect(overview.antigravityTools.status).toBe("missing")
  })
})
