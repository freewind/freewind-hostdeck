import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { mkdir, readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, describe, expect, it } from "vitest"
import { FlClashBuilderStore } from "./builder-store"
import { testControllerDelay } from "./controller"
import {
  extractRuntimeConfigController,
  parseLoopbackTcp,
  resetControllerTarget,
} from "./discovery"
import {
  compileMihomoFilter,
  detectProxyClientKind,
  extractControllerSubscriptionInfo,
  normalizeSubscriptionInfo,
  readFlClashProviderFile,
  readFlClashProviders,
  readFlClashRouting,
  readFlClashRuntimeConfig,
  sanitizeRuntimeConfigYaml,
} from "./host"
import {
  FlClashLanSubscriptionStore,
  renderLanSubscriptionYaml,
  serveFlClashLanSubscriptionYaml,
  updateFlClashLanSubscription,
} from "./lan-subscription"
import { FlClashRuleSetStore } from "./rule-sets-store"
import { restartFlClashService } from "./service"

const tempDirs: string[] = []

const createTempDir = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "flclash-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  resetControllerTarget()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("FlClash discovery & loopback boundary", () => {
  it("拒绝非回环地址与带凭据的 URL，只接受本机回环地址", () => {
    expect(parseLoopbackTcp("127.0.0.1:9090", "s", "env")?.baseUrl.href).toBe(
      "http://127.0.0.1:9090/"
    )
    expect(parseLoopbackTcp("[::1]:9090", null, "env")?.baseUrl.href).toBe(
      "http://[::1]:9090/"
    )
    expect(parseLoopbackTcp("192.168.1.2:9090", "s", "env")).toBeNull()
    expect(parseLoopbackTcp("https://127.0.0.1:9090", "s", "env")).toBeNull()
    expect(
      parseLoopbackTcp("http://user:pass@127.0.0.1:9090", "s", "env")
    ).toBeNull()
  })

  it("从 config.yaml 提取控制接口与 secret，关闭时返回 disabled", () => {
    const ok = extractRuntimeConfigController(
      'external-controller: "127.0.0.1:9090"\nsecret: "top-secret"\n'
    )
    expect(ok.kind).toBe("target")
    if (ok.kind === "target") {
      expect(ok.target.baseUrl.origin).toBe("http://127.0.0.1:9090")
      expect(ok.target.secret).toBe("top-secret")
    }

    expect(
      extractRuntimeConfigController('external-controller: ""\nsecret: ""\n')
    ).toEqual({ kind: "disabled" })

    const wildcard = extractRuntimeConfigController(
      'external-controller: "0.0.0.0:9090"\nsecret: "router-secret"\n'
    )
    expect(wildcard.kind).toBe("target")
    if (wildcard.kind === "target") {
      expect(wildcard.target.baseUrl.origin).toBe("http://127.0.0.1:9090")
      expect(wildcard.target.secret).toBe("router-secret")
    }
  })
})

describe("FlClash host readonly reader", () => {
  it("脱敏 runtime config 中的 secret 并解析 providers、use/filter 与 rules", async () => {
    const dir = createTempDir()
    const profilesDir = path.join(dir, "profiles")
    await mkdir(profilesDir, { recursive: true })

    writeFileSync(
      path.join(profilesDir, "1001.yaml"),
      [
        "proxies:",
        "  - { name: '🇺🇸 US 01', type: vless, server: us1.example.com, port: 443 }",
        "  - { name: '🇭🇰 HK 01', type: ss, server: hk1.example.com, port: 443 }",
        "  - { name: '🇭🇰 HK 01 副本', type: ss, server: hk1.example.com, port: 443 }",
      ].join("\n")
    )

    // 模拟 FlClash Drift database.sqlite
    const db = new DatabaseSync(path.join(dir, "database.sqlite"))
    db.exec(`
      CREATE TABLE profiles (
        id TEXT PRIMARY KEY,
        label TEXT,
        url TEXT,
        last_update_date INTEGER
      );
    `)
    db.prepare(
      "INSERT INTO profiles (id, label, url, last_update_date) VALUES (?, ?, ?, ?)"
    ).run("1001", "Capybara", "https://sub.example.com/a", 1700000000)
    db.close()

    writeFileSync(
      path.join(dir, "config.yaml"),
      [
        'external-controller: "127.0.0.1:9090"',
        'secret: "super-secret-value"',
        "proxy-providers:",
        "  Capybara:",
        '    type: "file"',
        `    path: "${path.join(profilesDir, "1001.yaml")}"`,
        "proxy-groups:",
        '  - name: "AI美国"',
        '    type: "url-test"',
        "    use:",
        '      - "Capybara"',
        '    filter: "(?i)us|美国"',
        "rules:",
        '  - "DOMAIN-SUFFIX,tokenharbor.ai,AI美国"',
        '  - "GEOIP,CN,DIRECT,no-resolve"',
        '  - "MATCH,AI美国"',
      ].join("\n")
    )

    const runtime = await readFlClashRuntimeConfig(dir)
    expect(runtime.content).not.toContain("super-secret-value")
    expect(sanitizeRuntimeConfigYaml('secret: "abc"')).toContain("已脱敏")

    const providers = await readFlClashProviders(dir)
    expect(providers.clientKind).toBe("flclash")
    expect(providers.providers).toHaveLength(1)
    expect(providers.providers[0]?.name).toBe("Capybara")
    expect(providers.providers[0]?.url).toBe("https://sub.example.com/a")
    expect(providers.providers[0]?.usedByGroups).toEqual(["AI美国"])
    expect(providers.providers[0]?.nodes[2]?.duplicateOf).toBe(2)

    const routing = await readFlClashRouting(dir)
    expect(routing.matchTarget).toBe("AI美国")
    expect(routing.groups[0]?.matchedCount).toBe(1)
    expect(routing.groups[0]?.matchedPreview).toEqual(["🇺🇸 US 01"])
    expect(routing.rules).toHaveLength(3)

    const file = await readFlClashProviderFile("1001", dir)
    expect(file.content).toContain("us1.example.com")
    await expect(readFlClashProviderFile("../config", dir)).rejects.toThrow()
    expect(compileMihomoFilter("(?i)us")?.test("US 01")).toBe(true)
  })

  it("支持无 database.sqlite 的纯 Mihomo：提取 proxy-providers.url、默认缓存路径与内联 proxies", async () => {
    const dir = createTempDir()
    const cacheDir = path.join(dir, "proxy_providers")
    await mkdir(cacheDir, { recursive: true })

    writeFileSync(
      path.join(cacheDir, "Capybara.yaml"),
      [
        "proxies:",
        "  - { name: '🇺🇸 US 02', type: vless, server: us2.example.com, port: 443 }",
      ].join("\n")
    )
    writeFileSync(
      path.join(cacheDir, "Backup.yaml"),
      [
        "proxies:",
        "  - { name: '🇭🇰 HK 02', type: ss, server: hk2.example.com, port: 8443 }",
      ].join("\n")
    )

    writeFileSync(
      path.join(dir, "config.yaml"),
      [
        'external-controller: "0.0.0.0:9090"',
        'secret: "mihomo-secret-value"',
        "proxies:",
        "  - { name: '🇯🇵 JP Inline', type: trojan, server: jp.example.com, port: 443 }",
        "proxy-providers:",
        "  Capybara:",
        '    type: "http"',
        '    url: "https://sub.example.com/capybara"',
        '    path: "./proxy_providers/Capybara.yaml"',
        "  Backup:",
        '    type: "http"',
        '    url: "https://sub.example.com/backup"',
        "  ImplicitOnly:",
        '    type: "http"',
        '    url: "https://sub.example.com/missing"',
        "proxy-groups:",
        '  - name: "自动选择"',
        '    type: "url-test"',
        "    use:",
        '      - "Capybara"',
        "    proxies:",
        '      - "🇯🇵 JP Inline"',
        "rules:",
        '  - "MATCH,自动选择"',
      ].join("\n")
    )

    const result = await readFlClashProviders(dir)
    expect(detectProxyClientKind(dir)).toBe("mihomo")
    expect(result.clientKind).toBe("mihomo")
    const capybara = result.providers.find((item) => item.name === "Capybara")
    expect(capybara?.url).toBe("https://sub.example.com/capybara")
    expect(capybara?.nodeCount).toBe(1)
    expect(capybara?.usedByGroups).toEqual(["自动选择"])

    const backup = result.providers.find((item) => item.name === "Backup")
    expect(backup?.url).toBe("https://sub.example.com/backup")
    expect(backup?.nodeCount).toBe(1)

    const implicit = result.providers.find(
      (item) => item.name === "ImplicitOnly"
    )
    expect(implicit?.url).toBe("https://sub.example.com/missing")
    expect(implicit?.nodeCount).toBe(0)
    await expect(
      readFlClashProviderFile(implicit?.id ?? "", dir)
    ).rejects.toThrow("尚未下载到本地")

    const inline = result.providers.find((item) => item.id === "__inline__")
    expect(inline?.nodeCount).toBe(1)
    expect(inline?.usedByGroups).toEqual(["自动选择"])
    const inlineFile = await readFlClashProviderFile("__inline__", dir)
    expect(inlineFile.content).toContain("JP Inline")
    expect(inlineFile.content).not.toContain("mihomo-secret-value")
  })
})

describe("FlClash 订阅流量与到期信息", () => {
  it("归一化 Mihomo 大写与宿主小写字段，0 或缺失的到期时间归一为 null", () => {
    expect(
      normalizeSubscriptionInfo({
        Upload: 1024,
        Download: 2048,
        Total: 8192,
        Expire: 1795348800,
      })
    ).toEqual({ upload: 1024, download: 2048, total: 8192, expire: 1795348800 })
    expect(
      normalizeSubscriptionInfo({
        upload: 1,
        download: 2,
        total: 3,
        expire: 0,
      })
    ).toEqual({ upload: 1, download: 2, total: 3, expire: null })
    expect(
      normalizeSubscriptionInfo({ total: 100, upload: 10, download: 20 })
    ).toEqual({ upload: 10, download: 20, total: 100, expire: null })
    // 全 0 且无到期时间视为没有订阅信息
    expect(
      normalizeSubscriptionInfo({ upload: 0, download: 0, total: 0, expire: 0 })
    ).toBeNull()
    expect(normalizeSubscriptionInfo(null)).toBeNull()
  })

  it("从控制接口响应按 provider 名称提取 subscriptionInfo", () => {
    const extracted = extractControllerSubscriptionInfo({
      providers: {
        Capybara: {
          name: "Capybara",
          type: "Proxy",
          subscriptionInfo: {
            Upload: 10,
            Download: 20,
            Total: 100,
            Expire: 0,
          },
        },
        NoInfo: { name: "NoInfo", type: "Proxy" },
      },
    })
    expect([...extracted.entries()]).toEqual([
      ["Capybara", { upload: 10, download: 20, total: 100, expire: null }],
    ])
    expect(extractControllerSubscriptionInfo("not-an-object").size).toBe(0)
  })

  it("读取订阅源时优先用控制接口用量，控制接口不可达时回退到宿主数据库", async () => {
    const dir = createTempDir()
    const profilesDir = path.join(dir, "profiles")
    await mkdir(profilesDir, { recursive: true })
    for (const [id, server] of [
      ["1001", "a.example.com"],
      ["1002", "b.example.com"],
      ["1003", "c.example.com"],
    ]) {
      writeFileSync(
        path.join(profilesDir, `${id}.yaml`),
        `proxies:\n  - { name: '${id}', type: ss, server: ${server}, port: 443 }\n`
      )
    }

    const db = new DatabaseSync(path.join(dir, "database.sqlite"))
    db.exec(`
      CREATE TABLE profiles (
        id TEXT PRIMARY KEY,
        label TEXT,
        url TEXT,
        last_update_date INTEGER,
        subscription_info TEXT
      );
    `)
    const insert = db.prepare(
      "INSERT INTO profiles (id, label, url, last_update_date, subscription_info) VALUES (?, ?, ?, ?, ?)"
    )
    insert.run(
      "1001",
      "Capybara",
      "https://sub.example.com/a",
      1700000000,
      JSON.stringify({
        upload: 100,
        download: 200,
        total: 1000,
        expire: 1795348800,
      })
    )
    insert.run(
      "1002",
      "DbOnly",
      "https://sub.example.com/b",
      1700000000,
      JSON.stringify({ upload: 111, download: 222, total: 1000, expire: 0 })
    )
    insert.run("1003", "NoInfo", "https://sub.example.com/c", 1700000000, null)
    db.close()

    writeFileSync(
      path.join(dir, "config.yaml"),
      [
        'external-controller: "127.0.0.1:9090"',
        'secret: "provider-secret"',
        "proxy-providers:",
        "  Capybara:",
        '    type: "file"',
        `    path: "${path.join(profilesDir, "1001.yaml")}"`,
        "  DbOnly:",
        '    type: "file"',
        `    path: "${path.join(profilesDir, "1002.yaml")}"`,
        "  NoInfo:",
        '    type: "file"',
        `    path: "${path.join(profilesDir, "1003.yaml")}"`,
      ].join("\n")
    )

    const prevHost = process.env.FLCLASH_CONTROLLER_URL
    const prevSecret = process.env.FLCLASH_SECRET
    const originalFetch = globalThis.fetch
    process.env.FLCLASH_CONTROLLER_URL = "http://127.0.0.1:19090"
    process.env.FLCLASH_SECRET = "unit-test-secret"

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString()
        if (url.endsWith("/providers/proxies")) {
          return new Response(
            JSON.stringify({
              providers: {
                Capybara: {
                  name: "Capybara",
                  subscriptionInfo: {
                    Upload: 1000,
                    Download: 2000,
                    Total: 10000,
                    Expire: 1795348800,
                  },
                },
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        }
        return new Response("unexpected", { status: 500 })
      }) as typeof fetch
      resetControllerTarget()

      const withController = await readFlClashProviders(dir)
      const byName = (name: string) =>
        withController.providers.find((item) => item.name === name)
      expect(byName("Capybara")?.subscriptionInfo).toEqual({
        upload: 1000,
        download: 2000,
        total: 10000,
        expire: 1795348800,
      })
      expect(byName("DbOnly")?.subscriptionInfo).toEqual({
        upload: 111,
        download: 222,
        total: 1000,
        expire: null,
      })
      expect(byName("NoInfo")?.subscriptionInfo).toBeNull()

      // 控制接口不可达：不阻断主列表，改用宿主数据库补充
      globalThis.fetch = (async () => {
        throw new TypeError("fetch failed")
      }) as typeof fetch
      resetControllerTarget()

      const fallback = await readFlClashProviders(dir)
      const capybara = fallback.providers.find(
        (item) => item.name === "Capybara"
      )
      expect(capybara?.nodeCount).toBe(1)
      expect(capybara?.subscriptionInfo).toEqual({
        upload: 100,
        download: 200,
        total: 1000,
        expire: 1795348800,
      })
      expect(
        fallback.providers.find((item) => item.name === "NoInfo")
          ?.subscriptionInfo
      ).toBeNull()
    } finally {
      globalThis.fetch = originalFetch
      resetControllerTarget()
      if (prevHost === undefined) delete process.env.FLCLASH_CONTROLLER_URL
      else process.env.FLCLASH_CONTROLLER_URL = prevHost
      if (prevSecret === undefined) delete process.env.FLCLASH_SECRET
      else process.env.FLCLASH_SECRET = prevSecret
    }
  })
})

describe("FlClashRuleSetStore", () => {
  it("持久化规则集、原子导出 YAML、支持删除与历史规则只读迁移", async () => {
    const dir = createTempDir()
    const dbFile = path.join(dir, "settings.sqlite3")
    const outDir = path.join(dir, "rule-sets")

    // 预置旧版 clash_merge_config 历史表
    const legacyDb = new DatabaseSync(dbFile)
    legacyDb.exec(`
      CREATE TABLE clash_merge_config (
        id INTEGER PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    legacyDb
      .prepare(
        "INSERT INTO clash_merge_config (id, payload, updated_at) VALUES (1, ?, 1700000000)"
      )
      .run(
        JSON.stringify({
          customRules: [
            { type: "DOMAIN-SUFFIX", value: "example.com", target: "direct" },
          ],
        })
      )
    legacyDb.close()

    const store = new FlClashRuleSetStore(dbFile, outDir)
    expect(store.readLegacyCustomRules()).toEqual([
      { type: "DOMAIN-SUFFIX", value: "example.com", target: "direct" },
    ])

    const saved = await store.upsert("ai-us", {
      name: "AI 美国",
      description: "常用 AI 域名",
      defaultTarget: "AI美国",
      rules: [
        { type: "DOMAIN-SUFFIX", value: "TokenHarbor.AI" },
        { type: "DOMAIN-SUFFIX", value: "tokenharbor.ai" },
      ],
    })
    expect(saved.rules).toHaveLength(1)
    const yamlContent = await readFile(saved.localFilePath, "utf8")
    expect(yamlContent).toBe('payload:\n  - "DOMAIN-SUFFIX,tokenharbor.ai"\n')

    expect(store.list().map((item) => item.slug)).toEqual(["ai-us"])
    expect(await store.remove("ai-us")).toBe(true)
    expect(store.list()).toHaveLength(0)
    store.close()
  })
})

describe("FlClashLanSubscriptionStore & YAML", () => {
  it("管理随机路径令牌、校验 allow-lan 并生成局域网统一出口 YAML", async () => {
    const dir = createTempDir()
    const dbFile = path.join(dir, "settings.sqlite3")
    const configDir = path.join(dir, "mihomo")
    await mkdir(configDir, { recursive: true })
    writeFileSync(
      path.join(configDir, "config.yaml"),
      "mixed-port: 7897\nallow-lan: false\n"
    )

    const store = new FlClashLanSubscriptionStore(dbFile)
    expect(store.getState().enabled).toBe(false)

    // allow-lan 为 false 时拒绝开启
    await expect(
      updateFlClashLanSubscription("enable", { store, dataDir: configDir })
    ).rejects.toThrow("allow-lan")

    // 开启 allow-lan 后允许生成并下发 YAML
    writeFileSync(
      path.join(configDir, "config.yaml"),
      "mixed-port: 7897\nallow-lan: true\n"
    )
    const enabled = await updateFlClashLanSubscription("enable", {
      hostHeader: "192.168.1.2:51510",
      store,
      dataDir: configDir,
    })
    expect(enabled.enabled).toBe(true)
    expect(enabled.allowLan).toBe(true)
    expect(enabled.proxyPort).toBe(7897)
    expect(enabled.subscriptionPath).toMatch(
      /^\/api\/flclash\/sub\/[A-Za-z0-9_-]+\.yaml$/
    )

    const fileParam = enabled.subscriptionPath?.split("/").pop() ?? ""
    expect(fileParam).not.toBe("")
    const served = await serveFlClashLanSubscriptionYaml(fileParam, {
      hostHeader: "192.168.1.2:51510",
      store,
      dataDir: configDir,
    })
    expect(served.yaml).toContain('server: "192.168.1.2"')
    expect(served.yaml).toContain("port: 7897")
    expect(served.yaml).toContain("enhanced-mode: fake-ip")
    expect(served.yaml).toContain('"MATCH,统一出口"')

    // 重置链接后旧令牌立即失效
    const rotated = await updateFlClashLanSubscription("rotate", {
      hostHeader: "192.168.1.2:51510",
      store,
      dataDir: configDir,
    })
    expect(rotated.subscriptionPath).not.toBe(enabled.subscriptionPath)
    await expect(
      serveFlClashLanSubscriptionYaml(fileParam, { store, dataDir: configDir })
    ).rejects.toThrow("不存在")

    const rendered = renderLanSubscriptionYaml({
      serverHost: "192.168.1.2",
      port: 7897,
      proxyType: "socks5",
      nodeName: "🏠 Router 统一出口",
    })
    expect(rendered).toContain('name: "🏠 Router 统一出口"')

    await updateFlClashLanSubscription("disable", { store, dataDir: configDir })
    expect(store.getState().enabled).toBe(false)
    store.close()
  })
})

describe("FlClashBuilderStore", () => {
  it("重命名订阅与代理组时级联更新引用，删除时清理悬空成员", () => {
    const dir = createTempDir()
    const store = new FlClashBuilderStore(path.join(dir, "settings.sqlite3"))

    store.upsertSubscription({
      id: "sub-a",
      url: "https://sub.example.com/a",
      interval: 3600,
      filter: "",
      excludeFilter: "",
      healthCheckEnabled: true,
      healthCheckUrl: "https://www.gstatic.com/generate_204",
      healthCheckInterval: 600,
      filePath: "",
    })
    store.upsertProxyGroup({
      name: "自动选择",
      type: "url-test",
      use: ["sub-a"],
      proxies: [],
      filter: "",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
      lazy: false,
    })
    store.upsertProxyGroup({
      name: "手动选择",
      type: "select",
      use: [],
      proxies: ["自动选择", "DIRECT"],
      filter: "",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: null,
      lazy: false,
    })
    store.upsertProfile("default", {
      name: "默认方案",
      description: "",
      subscriptionIds: ["sub-a"],
      proxyGroupNames: ["自动选择", "手动选择"],
      ruleSetBindings: [{ slug: "rules-a", target: "自动选择" }],
      matchTarget: "自动选择",
    })

    // 订阅改名：代理组 use 与方案订阅列表同步替换
    store.upsertSubscription(
      {
        id: "sub-b",
        url: "https://sub.example.com/a",
        interval: 3600,
        filter: "",
        excludeFilter: "",
        healthCheckEnabled: true,
        healthCheckUrl: "https://www.gstatic.com/generate_204",
        healthCheckInterval: 600,
        filePath: "",
      },
      "sub-a"
    )
    expect(store.listProxyGroups()[0]?.use).toEqual(["sub-b"])
    expect(store.getProfile("default")?.subscriptionIds).toEqual(["sub-b"])

    // 代理组改名：其它组成员、方案目标与绑定目标同步替换
    store.upsertProxyGroup(
      {
        name: "自动选择 2",
        type: "url-test",
        use: ["sub-b"],
        proxies: [],
        filter: "",
        excludeFilter: "",
        url: "https://www.gstatic.com/generate_204",
        interval: 300,
        tolerance: 50,
        lazy: false,
      },
      "自动选择"
    )
    const manual = store.listProxyGroups().find((g) => g.name === "手动选择")
    expect(manual?.proxies).toEqual(["自动选择 2", "DIRECT"])
    expect(store.getProfile("default")?.matchTarget).toBe("自动选择 2")
    expect(store.getProfile("default")?.ruleSetBindings[0]?.target).toBe(
      "自动选择 2"
    )

    // 删除代理组：手动选择成员与其绑定目标被清理
    store.removeProxyGroup("自动选择 2")
    const afterRemove = store
      .listProxyGroups()
      .find((g) => g.name === "手动选择")
    expect(afterRemove?.proxies).toEqual(["DIRECT"])
    expect(store.getProfile("default")?.ruleSetBindings[0]?.target).toBeNull()

    // 规则集删除后的绑定清理
    store.upsertProfile("default", {
      name: "默认方案",
      description: "",
      subscriptionIds: ["sub-b"],
      proxyGroupNames: ["手动选择"],
      ruleSetBindings: [
        { slug: "rules-a", target: null },
        { slug: "rules-b", target: "DIRECT" },
      ],
      matchTarget: "DIRECT",
    })
    store.removeRuleSetFromProfiles("rules-a")
    expect(
      store.getProfile("default")?.ruleSetBindings.map((b) => b.slug)
    ).toEqual(["rules-b"])

    store.close()
  })
})

describe("FlClash proxy delay routing", () => {
  it("按节点归属选择唯一测速路径：provider 节点直连 healthcheck，顶层节点直连 /proxies/:name/delay", async () => {
    const prevHost = process.env.FLCLASH_CONTROLLER_URL
    const prevSecret = process.env.FLCLASH_SECRET
    const originalFetch = globalThis.fetch
    const requestedUrls: string[] = []

    process.env.FLCLASH_CONTROLLER_URL = "http://127.0.0.1:19090"
    process.env.FLCLASH_SECRET = "unit-test-secret"

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString()
      requestedUrls.push(url)
      if (
        url.startsWith(
          "http://127.0.0.1:19090/providers/proxies/Capybara/%E7%BE%8E%E5%9B%BD%E9%AB%98%E9%80%9F04%7CCTCU%7C0.1x/healthcheck"
        )
      ) {
        return new Response(JSON.stringify({ delay: 138 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      if (url.startsWith("http://127.0.0.1:19090/proxies/InlineNode/delay")) {
        return new Response(JSON.stringify({ delay: 45 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      return new Response("unexpected", { status: 500 })
    }) as typeof fetch

    try {
      const providerNodeResult = await testControllerDelay({
        name: "美国高速04|CTCU|0.1x",
        isGroup: false,
        providerName: "Capybara",
      })
      expect(providerNodeResult).toEqual({ delay: 138 })

      const inlineNodeResult = await testControllerDelay({
        name: "InlineNode",
        isGroup: false,
      })
      expect(inlineNodeResult).toEqual({ delay: 45 })

      expect(requestedUrls).toEqual([
        "http://127.0.0.1:19090/providers/proxies/Capybara/%E7%BE%8E%E5%9B%BD%E9%AB%98%E9%80%9F04%7CCTCU%7C0.1x/healthcheck?url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204&timeout=5000",
        "http://127.0.0.1:19090/proxies/InlineNode/delay?url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204&timeout=5000",
      ])
    } finally {
      globalThis.fetch = originalFetch
      if (prevHost === undefined) delete process.env.FLCLASH_CONTROLLER_URL
      else process.env.FLCLASH_CONTROLLER_URL = prevHost
      if (prevSecret === undefined) delete process.env.FLCLASH_SECRET
      else process.env.FLCLASH_SECRET = prevSecret
    }
  })
})

describe("restartFlClashService", () => {
  it("拒绝非 Linux 或 FlClash 托管宿主", async () => {
    await expect(
      restartFlClashService({ platform: "darwin", clientKind: "mihomo" })
    ).rejects.toMatchObject({ status: 409 })

    await expect(
      restartFlClashService({ platform: "linux", clientKind: "flclash" })
    ).rejects.toMatchObject({ status: 409 })
  })

  it("在 Linux 独立 Mihomo 宿主调用免密 sudo systemctl restart", async () => {
    const calls: Array<{ file: string; args: string[] }> = []
    const message = await restartFlClashService({
      platform: "linux",
      clientKind: "mihomo",
      sudoBin: "/usr/bin/sudo",
      systemctlBin: "/usr/bin/systemctl",
      run: async (file, args) => {
        calls.push({ file, args })
      },
    })

    expect(calls).toEqual([
      {
        file: "/usr/bin/sudo",
        args: ["-n", "/usr/bin/systemctl", "restart", "mihomo.service"],
      },
    ])
    expect(message).toBe("已重启 Mihomo 服务（mihomo.service）")
  })

  it("将 sudo 无权限、服务缺失与超时分别映射为 403 / 404 / 未知结果 500", async () => {
    await expect(
      restartFlClashService({
        platform: "linux",
        clientKind: "mihomo",
        run: async () => {
          throw Object.assign(new Error("sudo failed"), {
            stderr: "sudo: a password is required",
          })
        },
      })
    ).rejects.toMatchObject({ status: 403 })

    await expect(
      restartFlClashService({
        platform: "linux",
        clientKind: "mihomo",
        run: async () => {
          throw Object.assign(new Error("systemctl failed"), {
            stderr: "Unit mihomo.service could not be found.",
          })
        },
      })
    ).rejects.toMatchObject({ status: 404 })

    await expect(
      restartFlClashService({
        platform: "linux",
        clientKind: "mihomo",
        run: async () => {
          throw Object.assign(new Error("timeout"), {
            killed: true,
            code: "ETIMEDOUT",
          })
        },
      })
    ).rejects.toMatchObject({
      status: 500,
      message: "重启 Mihomo 超时，结果未知，请重新读取状态核实",
    })
  })
})
