import { existsSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import {
  adaptCaddyConfig,
  assertCaddyApplyReady,
  type CaddyProbes,
  type CaddyTargets,
  importCaddyRulesFromFile,
  readCaddyRules,
} from "@server/caddy/service"
import { CaddyStore } from "@server/caddy/store"
import {
  CADDY_MANAGED_END,
  CADDY_MANAGED_START,
  extractRulesFromCaddyConfigJson,
} from "@shared/caddy-format"
import { afterEach, describe, expect, it } from "vitest"

const tempDirs: string[] = []
const stores: CaddyStore[] = []

const createWorkspace = async (
  caddyfileText: string
): Promise<{
  targets: CaddyTargets
  store: CaddyStore
}> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "hostdeck-caddy-test-"))
  tempDirs.push(dir)
  const configFile = path.join(dir, "Caddyfile")
  await writeFile(configFile, caddyfileText, "utf8")
  const store = new CaddyStore(path.join(dir, "test.db"))
  stores.push(store)
  return {
    targets: {
      configFile,
      binaryPath: "/usr/local/bin/caddy",
      adminUrl: "http://127.0.0.1:2019",
      launchdLabel: "com.test.caddy",
    },
    store,
  }
}

const baseProbes = (
  adaptConfig: NonNullable<CaddyProbes["adaptConfig"]>
): CaddyProbes => ({
  isProcessRunning: async () => true,
  readVersion: async () => "v2.9.1",
  isAdminReachable: async () => true,
  adaptConfig,
})

afterEach(async () => {
  while (stores.length > 0) {
    stores.pop()?.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

describe("extractRulesFromCaddyConfigJson", () => {
  it("提取 host 与 path 反代规则并忽略整站兜底代理与非反代指令", () => {
    const sourceText = [
      ":51511 {",
      "\treverse_proxy 127.0.0.1:51510",
      "}",
      ":8443 {",
      "\tencode gzip",
      '\trespond /health "ok"',
      "\thandle_path /fgd/* {",
      "\t\treverse_proxy 127.0.0.1:52180",
      "\t}",
      "\thandle /api/* {",
      "\t\treverse_proxy https://127.0.0.1:8444",
      "\t}",
      "\t@m host mac.returncat.com",
      "\thandle @m {",
      "\t\treverse_proxy 127.0.0.1:51510",
      "\t}",
      "}",
    ].join("\n")

    const adaptedJson = {
      apps: {
        http: {
          servers: {
            srv0: {
              listen: [":51511"],
              routes: [
                {
                  handle: [
                    {
                      handler: "reverse_proxy",
                      upstreams: [{ dial: "127.0.0.1:51510" }],
                    },
                  ],
                },
              ],
            },
            srv1: {
              listen: [":8443"],
              routes: [
                {
                  handle: [
                    {
                      handler: "subroute",
                      routes: [
                        { handle: [{ handler: "encode" }] },
                        {
                          match: [{ path: ["/health"] }],
                          handle: [{ handler: "static_response", body: "ok" }],
                        },
                        {
                          match: [{ path: ["/fgd/*"] }],
                          handle: [
                            {
                              handler: "subroute",
                              routes: [
                                {
                                  handle: [
                                    {
                                      handler: "rewrite",
                                      strip_path_prefix: "/fgd",
                                    },
                                  ],
                                },
                                {
                                  handle: [
                                    {
                                      handler: "reverse_proxy",
                                      upstreams: [{ dial: "127.0.0.1:52180" }],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                        {
                          match: [{ path: ["/api/*"] }],
                          handle: [
                            {
                              handler: "subroute",
                              routes: [
                                {
                                  handle: [
                                    {
                                      handler: "reverse_proxy",
                                      transport: { protocol: "http", tls: {} },
                                      upstreams: [{ dial: "127.0.0.1:8444" }],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                        {
                          match: [{ host: ["mac.returncat.com"] }],
                          handle: [
                            {
                              handler: "subroute",
                              routes: [
                                {
                                  handle: [
                                    {
                                      handler: "reverse_proxy",
                                      upstreams: [{ dial: "127.0.0.1:51510" }],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    }

    const rules = extractRulesFromCaddyConfigJson(
      adaptedJson,
      sourceText,
      "external"
    )
    expect(rules).toEqual([
      {
        id: "external:path:/fgd/*#1",
        matchKind: "path",
        host: null,
        pathPrefix: "/fgd/*",
        stripPrefix: true,
        upstream: "127.0.0.1:52180",
        origin: "external",
        line: 7,
      },
      {
        id: "external:path:/api/*#1",
        matchKind: "path",
        host: null,
        pathPrefix: "/api/*",
        stripPrefix: false,
        upstream: "https://127.0.0.1:8444",
        origin: "external",
        line: 10,
      },
      {
        id: "external:host:mac.returncat.com#1",
        matchKind: "host",
        host: "mac.returncat.com",
        pathPrefix: null,
        stripPrefix: false,
        upstream: "127.0.0.1:51510",
        origin: "external",
        line: 13,
      },
    ])
  })
})

describe("Caddy service with caddy adapt", () => {
  it("外部包含独立端口反代与 encode 指令时不阻塞应用，导入受管规则后即可应用", async () => {
    const caddyfile = [
      ":8443 {",
      "\ttls /a.crt /a.key",
      `\t${CADDY_MANAGED_START}`,
      "\thandle_path /fgd/* {",
      "\t\treverse_proxy 127.0.0.1:52180",
      "\t}",
      `\t${CADDY_MANAGED_END}`,
      "}",
      ":51511 {",
      "\ttls /a.crt /a.key",
      "\treverse_proxy 127.0.0.1:51510",
      "}",
    ].join("\n")

    const { targets, store } = await createWorkspace(caddyfile)
    const probes = baseProbes(async () => ({
      ok: true,
      config: {
        apps: {
          http: {
            servers: {
              srv0: { listen: [":8443"], routes: [] },
              srv1: {
                listen: [":51511"],
                routes: [
                  {
                    handle: [
                      {
                        handler: "reverse_proxy",
                        upstreams: [{ dial: "127.0.0.1:51510" }],
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    }))

    const beforeImport = await readCaddyRules(targets, probes, store)
    expect(beforeImport.unsupportedLines).toBe(0)
    expect(beforeImport.externalRules).toEqual([])
    expect(beforeImport.writable).toBe(false)
    expect(beforeImport.blockedReason).toContain("先导入现有规则")

    const imported = await importCaddyRulesFromFile(targets, store, probes)
    expect(imported).toEqual({ imported: 1, skipped: 0 })

    const afterImport = await readCaddyRules(targets, probes, store)
    expect(afterImport.writable).toBe(true)
    expect(afterImport.blockedReason).toBeNull()

    const ready = await assertCaddyApplyReady(targets, probes, store)
    expect(ready.candidate).toContain(":51511")
    expect(ready.candidate).toContain("reverse_proxy 127.0.0.1:51510")
  })

  it("caddy adapt 解析外部规则失败时记录错误样本并阻止应用", async () => {
    const caddyfile = [
      ":8443 {",
      `\t${CADDY_MANAGED_START}`,
      `\t${CADDY_MANAGED_END}`,
      "\tbad_directive",
      "}",
    ].join("\n")

    const { targets, store } = await createWorkspace(caddyfile)
    const probes = baseProbes(async () => ({
      ok: false,
      samples: ["第 4 行：unrecognized directive: bad_directive"],
      reason: "配置文件无法通过 caddy adapt 解析，请先修正语法",
    }))

    const res = await readCaddyRules(targets, probes, store)
    expect(res.unsupportedLines).toBe(1)
    expect(res.unsupportedSamples).toEqual([
      "第 4 行：unrecognized directive: bad_directive",
    ])
    expect(res.writable).toBe(false)
    expect(res.blockedReason).toContain("caddy adapt")

    await expect(
      assertCaddyApplyReady(targets, probes, store)
    ).rejects.toMatchObject({ status: 409 })
  })

  it("真实调用本机 caddy adapt（含未格式化警告与错误语法）", async () => {
    const localCaddy = path.join(os.homedir(), "bin", "caddy")
    if (!existsSync(localCaddy)) return

    const unformattedValid = await adaptCaddyConfig(
      localCaddy,
      ":51511 {\n  tls /nonexistent/a.crt /nonexistent/a.key\n  reverse_proxy 127.0.0.1:51510\n}\n"
    )
    expect(unformattedValid.ok).toBe(true)

    const invalid = await adaptCaddyConfig(
      localCaddy,
      ":80 {\n\tunknown_directive_xyz\n}\n"
    )
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.samples[0]).toContain("第 2 行")
    }
  })
})
