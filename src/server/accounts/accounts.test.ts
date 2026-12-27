import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { createDomainApp } from "@server/common/hono"
import {
  collectGlobalDataSync,
  executeGlobalDataSync,
} from "@server/global/data-sync"
import { HostStore } from "@server/hosts/store"
import { parsePlatformImportLines, parseQqImportLines } from "@shared/accounts"
import { afterEach, describe, expect, it } from "vitest"
import { scanLocalChrome } from "./chrome-scanner"
import { createAccountsApp } from "./handlers"
import { AccountsStore } from "./store"

const startAccountsServer = async (store: AccountsStore) => {
  const app = createDomainApp()
  app.route("/", createAccountsApp(store))

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk))
    }
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v)
    }
    const method = req.method ?? "GET"
    const body =
      method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks)
    const response = await app.request(`http://127.0.0.1${req.url ?? "/"}`, {
      method,
      headers,
      body: body ? new Uint8Array(body) : undefined,
    })
    res.statusCode = response.status
    response.headers.forEach((value, key) => {
      res.setHeader(key, value)
    })
    res.end(Buffer.from(await response.arrayBuffer()))
  })

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === "string") {
    throw new Error("failed to bind temp server")
  }
  return {
    port: address.port,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  }
}

describe("accounts domain store, chrome scanner, and cross-host sync", () => {
  const dirs: string[] = []
  const stores: AccountsStore[] = []
  const closers: Array<() => Promise<void>> = []

  const makeTempDir = (prefix = "hostdeck-accounts-") => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }

  const makeStore = (name = "settings.sqlite3") => {
    const dir = makeTempDir()
    const store = new AccountsStore(path.join(dir, name))
    stores.push(store)
    return { dir, store }
  }

  afterEach(async () => {
    for (const close of closers.splice(0)) {
      await close()
    }
    for (const store of stores.splice(0)) {
      store.close()
    }
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it("scans Chrome Local State/Preferences in read-only mode", () => {
    const chromeDir = makeTempDir("hostdeck-chrome-")
    fs.writeFileSync(
      path.join(chromeDir, "Local State"),
      JSON.stringify({
        profile: {
          info_cache: {
            Default: {
              name: "个人主号",
              user_name: "alice@gmail.com",
              gaia_name: "Alice",
              gaia_id: "10001",
              hosted_domain: "",
              active_time: 1_750_000_000,
            },
          },
        },
      })
    )
    fs.mkdirSync(path.join(chromeDir, "Default"), { recursive: true })
    fs.writeFileSync(
      path.join(chromeDir, "Default", "Preferences"),
      JSON.stringify({
        account_info: [
          {
            email: "alice@gmail.com",
            full_name: "Alice Main",
            gaia: "10001",
            hd: "",
          },
          {
            email: "alice.work@example.com",
            full_name: "Alice Work",
            gaia: "10002",
            hd: "example.com",
          },
        ],
      })
    )

    const result = scanLocalChrome(chromeDir)
    expect(result.exists).toBe(true)
    expect(result.localStateFound).toBe(true)
    expect(result.profiles).toHaveLength(1)
    expect(result.accounts.map((a) => a.email).sort()).toEqual([
      "alice.work@example.com",
      "alice@gmail.com",
    ])
  })

  it("manages Google, QQ, and 6-platform accounts with keepalive logs and import parsers", () => {
    const { store } = makeStore()

    const google = store.createGoogleAccount({
      email: "owner@gmail.com",
      displayName: "Owner",
      hostedDomain: "",
      password: "secret-password-1",
      recoveryEmail: "",
      recoveryPhone: "",
      totpNote: "",
      status: "active",
      services: ["Gmail"],
      tags: ["主号"],
      keepaliveIntervalDays: 30,
      notes: "note",
    })
    store.recordGoogleKeepalive(google.id, {
      action: "checkin",
      detail: "手动核查登录",
    })
    expect(
      store.listGoogleLogs({ accountId: google.id, limit: 10 })
    ).toHaveLength(1)

    const qq = store.createQqAccount({
      qqNumber: "123456789",
      nickname: "主号",
      email: "",
      password: "qq-secret",
      boundPhone: "13800138000",
      securityNote: "设备锁",
      status: "active",
      services: ["QQ 聊天"],
      tags: ["新注册"],
      source: "guided_signup",
      registeredAt: Date.now(),
      initialCheckin: true,
      keepaliveIntervalDays: 7,
      notes: "",
    })
    expect(qq.email).toBe("123456789@qq.com")
    expect(qq.lastKeepaliveAt).not.toBeNull()
    store.recordQqKeepalive(qq.id, {
      action: "checkin",
      detail: "登录后首次核查",
    })
    expect(
      store.listQqLogs({ accountId: qq.id, limit: 10 }).map((l) => l.action)
    ).toEqual(["checkin", "guided_signup"])

    const gh = store.createPlatformAccount("github", {
      handle: "FreewindDev",
      displayName: "Dev",
      boundEmail: "owner@gmail.com",
      boundPhone: "",
      password: "gh-password",
      securityNote: "TOTP",
      status: "active",
      services: ["代码托管"],
      tags: [],
      source: "manual",
      initialCheckin: false,
      keepaliveIntervalDays: 60,
      notes: "",
    })
    expect(gh.platform).toBe("github")
    expect(() =>
      store.createPlatformAccount("github", {
        handle: "freewinddev",
        displayName: "Dup",
        boundEmail: "",
        boundPhone: "",
        password: "",
        securityNote: "",
        status: "active",
        services: [],
        tags: [],
        source: "manual",
        initialCheckin: false,
        keepaliveIntervalDays: 60,
        notes: "",
      })
    ).toThrow(/UNIQUE/)

    const summary = store.getSummary()
    expect(summary.google.total).toBe(1)
    expect(summary.qq.total).toBe(1)
    expect(summary.platforms.find((p) => p.platform === "github")?.total).toBe(
      1
    )

    const qqParsed = parseQqImportLines(
      "123456789----p1\n987654321@qq.com----p2----13900139000----备号\n01234\n123456789"
    )
    expect(qqParsed.parsed).toHaveLength(2)
    expect(qqParsed.duplicateInInput).toBe(1)
    expect(qqParsed.invalid).toHaveLength(1)

    const ghParsed = parsePlatformImportLines(
      "github",
      "@octocat----pw----octo@github.com\n-bad-"
    )
    expect(ghParsed.parsed[0]?.handle).toBe("octocat")
    expect(ghParsed.parsed[0]?.boundEmail).toBe("octo@github.com")
    expect(ghParsed.invalid).toHaveLength(1)
  })

  it("enforces digest lock and preserves target chromeUserDataDir during applySyncSnapshot", () => {
    const { store: source } = makeStore("source.sqlite3")
    const { store: target } = makeStore("target.sqlite3")

    source.updateSettings({
      chromeUserDataDir: "/Users/source/Chrome",
      defaultKeepaliveDays: 14,
      warnBeforeDays: 3,
    })
    target.updateSettings({
      chromeUserDataDir: "/home/linux-target/.config/google-chrome",
      defaultKeepaliveDays: 45,
      warnBeforeDays: 7,
    })

    source.createGoogleAccount({
      email: "sync@gmail.com",
      displayName: "Sync User",
      hostedDomain: "",
      password: "pw",
      recoveryEmail: "",
      recoveryPhone: "",
      totpNote: "",
      status: "active",
      services: ["Gmail"],
      tags: [],
      keepaliveIntervalDays: 14,
      notes: "",
    })
    source.createQqAccount({
      qqNumber: "223344556",
      nickname: "Synced QQ",
      email: "",
      password: "qqpw",
      boundPhone: "",
      securityNote: "",
      status: "active",
      services: ["QQ 聊天"],
      tags: [],
      source: "manual",
      initialCheckin: true,
      keepaliveIntervalDays: 7,
      notes: "",
    })
    source.createPlatformAccount("telegram", {
      handle: "@my_tg_bot",
      displayName: "TG",
      boundEmail: "",
      boundPhone: "+12025550123",
      password: "",
      securityNote: "",
      status: "active",
      services: ["私聊"],
      tags: [],
      source: "manual",
      initialCheckin: true,
      keepaliveIntervalDays: 30,
      notes: "",
    })

    const srcSnap = source.buildSyncSnapshot()
    const targetInitial = target.buildSyncSnapshot()

    // 篡改摘要拒绝写入（400）
    const tampered = target.applySyncSnapshot(
      { ...srcSnap, digest: "tampered-digest" },
      targetInitial.digest
    )
    expect(tampered.ok).toBe(false)
    if (!tampered.ok) expect(tampered.status).toBe(400)

    // 期望摘要不匹配拒绝写入（409）
    const conflict = target.applySyncSnapshot(srcSnap, "stale-digest")
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) expect(conflict.status).toBe(409)

    // 正确基线摘要写入成功，且保留目标主机本地 Chrome 目录
    const applied = target.applySyncSnapshot(srcSnap, targetInitial.digest)
    expect(applied.ok).toBe(true)
    if (applied.ok) {
      expect(applied.applied).toBe(true)
      expect(applied.googleCount).toBe(1)
      expect(applied.qqCount).toBe(1)
      expect(applied.platformCount).toBe(1)
    }
    expect(target.getSettings()).toMatchObject({
      chromeUserDataDir: "/home/linux-target/.config/google-chrome",
      defaultKeepaliveDays: 14,
      warnBeforeDays: 3,
    })
    expect(target.listGoogleAccounts().map((a) => a.email)).toEqual([
      "sync@gmail.com",
    ])
    expect(target.listQqAccounts().map((a) => a.qqNumber)).toEqual([
      "223344556",
    ])
    expect(
      target.listPlatformAccounts("telegram").map((a) => a.handle)
    ).toEqual(["@my_tg_bot"])
  })

  it("integrates accounts into global collectGlobalDataSync and executeGlobalDataSync", async () => {
    const dir = makeTempDir("hostdeck-accounts-gsync-")
    const hostStore = new HostStore(path.join(dir, "hosts.sqlite3"))
    const localAccounts = new AccountsStore(path.join(dir, "local.sqlite3"))
    const remoteAccounts = new AccountsStore(path.join(dir, "remote.sqlite3"))
    stores.push(localAccounts, remoteAccounts)

    remoteAccounts.updateSettings({
      chromeUserDataDir: "/opt/remote-chrome",
    })
    localAccounts.createGoogleAccount({
      email: "global-sync@gmail.com",
      displayName: "Global Sync",
      hostedDomain: "",
      password: "",
      recoveryEmail: "",
      recoveryPhone: "",
      totpNote: "",
      status: "active",
      services: ["Gmail"],
      tags: [],
      keepaliveIntervalDays: 30,
      notes: "",
    })

    const remoteServer = await startAccountsServer(remoteAccounts)
    closers.push(remoteServer.close)

    const remoteHost = hostStore.createRemoteHost({
      name: "Remote Node",
      host: "127.0.0.1",
      port: remoteServer.port,
      source: "manual",
      instanceId: null,
      enabled: true,
    })

    const vaultFile = path.join(dir, "vault.enc")
    const collected = await collectGlobalDataSync(hostStore, {
      accountsStore: localAccounts,
      passwordVaultFileOverride: vaultFile,
    })
    const accountsItem = collected.items.find((item) => item.key === "accounts")
    expect(accountsItem).toBeDefined()
    expect(accountsItem?.status).toBe("partial")
    expect(accountsItem?.recommendedSourceHostId).toBe("local")

    const localNode = accountsItem?.hosts.find((n) => n.id === "local")
    const remoteNode = accountsItem?.hosts.find((n) => n.id === remoteHost.id)
    expect(localNode?.etag).toBeTruthy()
    expect(remoteNode?.exists).toBe(false)

    // 目标 digest 过期返回 conflict
    const conflictRes = await executeGlobalDataSync(
      hostStore,
      {
        itemKey: "accounts",
        sourceHostId: "local",
        targetHostIds: [remoteHost.id],
        expectedSourceEtag: localNode?.etag ?? "",
        targetExpectedEtags: { [remoteHost.id]: "wrong-digest" },
      },
      { accountsStore: localAccounts, passwordVaultFileOverride: vaultFile }
    )
    expect(conflictRes.status).toBe(200)
    if (conflictRes.status === 200) {
      expect(conflictRes.data.targets[0]?.outcome).toBe("conflict")
    }

    // 正确执行同步后远端数据一致且本地 Chrome 目录保留
    const okRes = await executeGlobalDataSync(
      hostStore,
      {
        itemKey: "accounts",
        sourceHostId: "local",
        targetHostIds: [remoteHost.id],
        expectedSourceEtag: localNode?.etag ?? "",
        targetExpectedEtags: { [remoteHost.id]: remoteNode?.etag ?? null },
      },
      { accountsStore: localAccounts, passwordVaultFileOverride: vaultFile }
    )
    expect(okRes.status).toBe(200)
    if (okRes.status === 200) {
      expect(okRes.data.targets[0]?.outcome).toBe("succeeded")
    }
    expect(remoteAccounts.listGoogleAccounts().map((a) => a.email)).toEqual([
      "global-sync@gmail.com",
    ])
    expect(remoteAccounts.getSettings().chromeUserDataDir).toBe(
      "/opt/remote-chrome"
    )
  })
})
