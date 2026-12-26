import { createCipheriv, createHash } from "node:crypto"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  deriveChromeAesKey,
  getChromeOverview,
  inspectChromeProfile,
  parseGmailAtomFeed,
  parseListAccountsPayload,
  readChromeSecret,
} from "./chrome"
import { fetchGoogleLiveItem } from "./service"

const tempDirs: string[] = []

const createTempHome = async (): Promise<string> => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "hostdeck-chrome-test-"))
  tempDirs.push(dir)
  return dir
}

const encryptV10 = (
  plaintext: string,
  aesKey: Buffer,
  hostKey?: string
): Buffer => {
  const iv = Buffer.alloc(16, " ")
  const payload = hostKey
    ? Buffer.concat([
        createHash("sha256").update(hostKey).digest(),
        Buffer.from(plaintext, "utf8"),
      ])
    : Buffer.from(plaintext, "utf8")
  const cipher = createCipheriv("aes-128-cbc", aesKey, iv)
  return Buffer.concat([
    Buffer.from("v10", "ascii"),
    cipher.update(payload),
    cipher.final(),
  ])
}

const resolveTestChromeDir = (homeDir: string): string =>
  process.platform === "darwin"
    ? path.join(homeDir, "Library", "Application Support", "Google", "Chrome")
    : path.join(homeDir, ".config", "google-chrome")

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

describe("chrome google accounts reader", () => {
  it("读取多 Profile、多账号、解密 token_service 与 Cookies v24 并脱敏返回", async () => {
    const homeDir = await createTempHome()
    const chromeDir = resolveTestChromeDir(homeDir)
    const defaultDir = path.join(chromeDir, "Default")
    const profile1Dir = path.join(chromeDir, "Profile 1")
    await fsp.mkdir(defaultDir, { recursive: true })
    await fsp.mkdir(profile1Dir, { recursive: true })

    const fakePassword = "fake-chrome-safe-storage-pw"
    const aesKey = deriveChromeAesKey(fakePassword)
    const rt1 = "1//0fake-refresh-token-account-1"
    const rt2 = "1//0fake-refresh-token-account-2"
    const sidVal = "fake-sid-cookie-value-123456"

    await fsp.writeFile(
      path.join(chromeDir, "Local State"),
      JSON.stringify({
        profile: {
          last_used: "Default",
          last_active_profiles: ["Default", "Profile 1"],
          info_cache: {
            Default: {
              name: "Your Chrome",
              user_name: "a@example.com",
              gaia_name: "User A",
              gaia_id: "1001",
              hosted_domain: "NO_HOSTED_DOMAIN",
              active_time: 1798287332.5,
            },
            "Profile 1": {
              name: "Work",
              user_name: "c@example.com",
              gaia_name: "User C",
              gaia_id: "1003",
              hosted_domain: "example.org",
              active_time: 1798283777.0,
            },
          },
        },
      })
    )

    await fsp.writeFile(
      path.join(defaultDir, "Preferences"),
      JSON.stringify({
        account_info: [
          {
            gaia: "1001",
            email: "a@example.com",
            full_name: "User A",
            given_name: "A",
            hd: "NO_HOSTED_DOMAIN",
          },
          {
            gaia: "1002",
            email: "b@example.com",
            full_name: "User B",
            given_name: "B",
            hd: "NO_HOSTED_DOMAIN",
          },
        ],
      })
    )

    const wd = new DatabaseSync(path.join(defaultDir, "Web Data"))
    wd.exec(
      "CREATE TABLE token_service (service TEXT PRIMARY KEY, encrypted_token BLOB)"
    )
    wd.prepare(
      "INSERT INTO token_service (service, encrypted_token) VALUES (?, ?)"
    ).run("AccountId-1001", encryptV10(rt1, aesKey))
    wd.prepare(
      "INSERT INTO token_service (service, encrypted_token) VALUES (?, ?)"
    ).run("AccountId-1002", encryptV10(rt2, aesKey))
    wd.close()

    const ck = new DatabaseSync(path.join(defaultDir, "Cookies"))
    ck.exec(
      "CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, expires_utc INTEGER, last_access_utc INTEGER)"
    )
    // 2026-12-28T15:18:45.943Z 对应的 WebKit 微秒时间戳（超出 JS 安全整数）
    const futureWebkit = 13442944725943657n
    ck.prepare(
      "INSERT INTO cookies (host_key, name, value, encrypted_value, expires_utc, last_access_utc) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      ".google.com",
      "SID",
      "",
      encryptV10(sidVal, aesKey, ".google.com"),
      futureWebkit,
      futureWebkit
    )
    ck.close()

    const overview = await getChromeOverview({
      homeDir,
      readChromeSafeStorage: async () => ({ ok: true, password: fakePassword }),
    })

    // 概览中绝不包含任何 token 或 cookie 明文
    const serialized = JSON.stringify(overview)
    expect(serialized).not.toContain(rt1)
    expect(serialized).not.toContain(rt2)
    expect(serialized).not.toContain(sidVal)

    expect(overview.status).toBe("ok")
    expect(overview.uniqueAccountCount).toBe(3)
    expect(overview.profiles).toHaveLength(2)
    expect(overview.profiles[0]?.dirName).toBe("Default")
    expect(overview.profiles[0]?.accounts).toHaveLength(2)
    expect(overview.profiles[0]?.accounts[0]?.refreshToken.sha256Prefix).toBe(
      sha16(rt1)
    )
    expect(overview.profiles[0]?.cookieSummary.hasSession).toBe(true)
    expect(overview.profiles[0]?.cookieSummary.authCookieNames).toEqual(["SID"])
    expect(overview.profiles[0]?.cookieSummary.latestExpiryMs).toBe(
      1798471125943
    )
    expect(overview.profiles[1]?.hostedDomain).toBe("example.org")

    // 按需读取 refresh_token 与 cookie_header
    const secretRt = await readChromeSecret(
      { profileDir: "Default", kind: "refresh_token", accountId: "1002" },
      {
        homeDir,
        readChromeSafeStorage: async () => ({
          ok: true,
          password: fakePassword,
        }),
      }
    )
    expect(secretRt.value).toBe(rt2)

    const secretCookie = await readChromeSecret(
      { profileDir: "Default", kind: "cookie_header" },
      {
        homeDir,
        readChromeSafeStorage: async () => ({
          ok: true,
          password: fakePassword,
        }),
      }
    )
    expect(secretCookie.value).toBe(`SID=${sidVal}`)
    expect(secretCookie.cookieCount).toBe(1)

    // 拦截路径穿越
    await expect(
      readChromeSecret(
        { profileDir: "../escape", kind: "cookie_header" },
        {
          homeDir,
          readChromeSafeStorage: async () => ({
            ok: true,
            password: fakePassword,
          }),
        }
      )
    ).rejects.toMatchObject({ status: 400 })

    // 在线查询 ListAccounts
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify([
            "gaia.l.a.r",
            [
              [
                "gaia.l.a",
                1,
                "User A",
                "a@example.com",
                "https://example.com/a.png",
                1,
                1,
                0,
                null,
                1,
                "1001",
                null,
                null,
                null,
                null,
                1,
                "A",
              ],
            ],
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    )
    const live = await inspectChromeProfile("Default", {
      homeDir,
      readChromeSafeStorage: async () => ({ ok: true, password: fakePassword }),
      fetchFn: fetchMock as unknown as typeof fetch,
    })
    expect(live.ok).toBe(true)
    expect(live.accounts).toHaveLength(1)
    expect(live.accounts[0]?.email).toBe("a@example.com")
    expect(live.accounts[0]?.isDefault).toBe(true)
    expect(live.accounts[0]?.sessionIndex).toBe(0)
  })

  it("parseListAccountsPayload 安全处理异常结构", () => {
    expect(parseListAccountsPayload(null)).toEqual([])
    expect(parseListAccountsPayload(["x", "not-array"])).toEqual([])
  })

  it("parseGmailAtomFeed 解析未读数、标题、更新时间与最新邮件摘要", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed version="0.3" xmlns="http://purl.org/atom/ns#">
  <title>Gmail - Inbox for a@example.com</title>
  <fullcount>42</fullcount>
  <modified>2026-12-26T12:00:00Z</modified>
  <entry>
    <title>Test Subject &amp; Note</title>
    <summary>Hello world</summary>
    <issued>2026-12-26T11:55:00Z</issued>
    <id>tag:gmail.google.com,2004:123</id>
    <author><name>Alice</name><email>alice@example.com</email></author>
  </entry>
</feed>`
    expect(parseGmailAtomFeed(xml)).toEqual({
      unreadCount: 42,
      feedTitle: "Gmail - Inbox for a@example.com",
      modified: "2026-12-26T12:00:00Z",
      recentMessages: [
        {
          id: "tag:gmail.google.com,2004:123",
          title: "Test Subject & Note",
          summary: "Hello world",
          authorName: "Alice",
          authorEmail: "alice@example.com",
          issued: "2026-12-26T11:55:00Z",
        },
      ],
    })
  })

  it("fetchGoogleLiveItem 支持按单项独立拉取 Gmail 与 OAuth 且不泄露凭据", async () => {
    const homeDir = await createTempHome()
    const chromeDir = resolveTestChromeDir(homeDir)
    const defaultDir = path.join(chromeDir, "Default")
    const geminiDir = path.join(homeDir, ".gemini")
    await fsp.mkdir(defaultDir, { recursive: true })
    await fsp.mkdir(geminiDir, { recursive: true })

    const fakePassword = "fake-chrome-live-pw"
    const aesKey = deriveChromeAesKey(fakePassword)
    await fsp.writeFile(
      path.join(chromeDir, "Local State"),
      JSON.stringify({
        profile: {
          last_used: "Default",
          last_active_profiles: ["Default"],
          info_cache: {
            Default: {
              name: "Main",
              user_name: "a@example.com",
              gaia_id: "1001",
            },
          },
        },
      })
    )
    const ck = new DatabaseSync(path.join(defaultDir, "Cookies"))
    ck.exec(
      "CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, expires_utc INTEGER, last_access_utc INTEGER)"
    )
    ck.prepare(
      "INSERT INTO cookies (host_key, name, value, encrypted_value, expires_utc, last_access_utc) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      ".google.com",
      "SID",
      "",
      encryptV10("fake-sid", aesKey, ".google.com"),
      13442944725943657n,
      13442944725943657n
    )
    ck.close()

    await fsp.writeFile(
      path.join(geminiDir, "google_accounts.json"),
      JSON.stringify({ active: "a@example.com", old: [] })
    )
    await fsp.writeFile(
      path.join(geminiDir, "oauth_creds.json"),
      JSON.stringify({ access_token: "fake-cli-at" })
    )

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("ListAccounts")) {
        return new Response(
          JSON.stringify([
            "gaia.l.a.r",
            [
              [
                "gaia.l.a",
                1,
                "User A",
                "a@example.com",
                "https://example.com/a.png",
                1,
                1,
                0,
                null,
                1,
                "1001",
                null,
                null,
                null,
                null,
                1,
                "A",
              ],
            ],
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      if (url.includes("/feed/atom")) {
        return new Response(
          "<feed><title>Inbox</title><fullcount>17</fullcount><modified>2026-12-26T12:00:00Z</modified></feed>",
          { status: 200, headers: { "content-type": "application/xml" } }
        )
      }
      if (url.includes("userinfo")) {
        return new Response(
          JSON.stringify({
            sub: "1001",
            email: "a@example.com",
            email_verified: true,
            name: "User A",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      return new Response(
        JSON.stringify({
          expires_in: "1800",
          scope: "openid email",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })

    const deps = {
      homeDir,
      readKeychain: async () => ({
        ok: false as const,
        status: "missing" as const,
        error: "none",
      }),
      readChromeSafeStorage: async () => ({
        ok: true as const,
        password: fakePassword,
      }),
      fetchFn: fetchMock as unknown as typeof fetch,
      nowMs: () => 1798290000000,
    }

    const gmailRes = await fetchGoogleLiveItem(
      { email: "a@example.com", item: "gmail" },
      deps
    )
    expect(gmailRes.ok).toBe(true)
    expect(gmailRes.gmail?.unreadCount).toBe(17)
    expect(gmailRes.sourceUrl).toBe(
      "https://mail.google.com/mail/u/0/feed/atom"
    )
    expect(JSON.stringify(gmailRes)).not.toContain("fake-sid")

    const oauthRes = await fetchGoogleLiveItem(
      { email: "a@example.com", item: "oauth" },
      deps
    )
    expect(oauthRes.ok).toBe(true)
    expect(oauthRes.oauthResults?.[0]?.tokenInfo.expiresIn).toBe(1800)
    expect(JSON.stringify(oauthRes)).not.toContain("fake-cli-at")
  })
})
