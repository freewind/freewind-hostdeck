import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { applyCaddyRules } from "@server/caddy/apply"
import {
  adaptCaddyConfig,
  assertCaddyApplyReady,
  type CaddyProbes,
  type CaddyTargets,
  readCaddyRules,
  validateCaddyDraft,
} from "@server/caddy/service"
import { CaddyStore } from "@server/caddy/store"
import {
  CADDY_MANAGED_END,
  CADDY_MANAGED_START,
  extractRulesFromCaddyConfigJson,
  extractTlsBindingsFromCaddyConfigJson,
  generateManagedRules,
  parseManagedRegionRules,
} from "@shared/caddy-format"
import { afterEach, describe, expect, it } from "vitest"

const tempDirs: string[] = []
const stores: CaddyStore[] = []

const createWorkspace = async (
  caddyfileText: string
): Promise<{
  dir: string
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
    dir,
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
  adaptConfig: NonNullable<CaddyProbes["adaptConfig"]>,
  overrides: Partial<CaddyProbes> = {}
): CaddyProbes => ({
  isProcessRunning: async () => true,
  readVersion: async () => "v2.9.1",
  isAdminReachable: async () => true,
  adaptConfig,
  validateConfig: async () => ({ ok: true, timedOut: false, firstLine: "" }),
  ...overrides,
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

describe("extractRulesFromCaddyConfigJson & TLS bindings", () => {
  it("提取 host 与 path 反代规则并忽略整站兜底代理，同时提取绑定证书", () => {
    const sourceText = [
      ":51511 {",
      "\ttls /ca/server.crt /ca/server.key",
      "\treverse_proxy 127.0.0.1:51510",
      "}",
      ":8443 {",
      "\ttls /ca/server.crt /ca/server.key",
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
              tls_connection_policies: [
                { certificate_selection: { any_tag: ["cert0"] } },
              ],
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
              tls_connection_policies: [
                { certificate_selection: { any_tag: ["cert0"] } },
              ],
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
      tls: {
        certificates: {
          load_files: [
            {
              certificate: "/ca/server.crt",
              key: "/ca/server.key",
              tags: ["cert0"],
            },
          ],
        },
      },
    }

    const rules = extractRulesFromCaddyConfigJson(
      adaptedJson,
      sourceText,
      "external"
    )
    expect(rules).toHaveLength(3)
    expect(rules[0]).toMatchObject({
      matchKind: "path",
      pathPrefix: "/fgd/*",
      stripPrefix: true,
      upstream: "127.0.0.1:52180",
    })
    expect(rules[1]).toMatchObject({
      matchKind: "path",
      pathPrefix: "/api/*",
      stripPrefix: false,
      upstream: "https://127.0.0.1:8444",
    })
    expect(rules[2]).toMatchObject({
      matchKind: "host",
      host: "mac.returncat.com",
      upstream: "127.0.0.1:51510",
    })

    const tlsBindings = extractTlsBindingsFromCaddyConfigJson(adaptedJson)
    expect(tlsBindings).toEqual([
      {
        listen: [":51511", ":8443"],
        certFile: "/ca/server.crt",
        keyFile: "/ca/server.key",
      },
    ])
  })

  it("受管区域支持注释停用规则与元信息注释往返解析", () => {
    const body = generateManagedRules([
      {
        id: "r1",
        name: "前端门户",
        note: "局域网调试用",
        matchKind: "path",
        host: null,
        pathPrefix: "/fgd/*",
        stripPrefix: true,
        upstream: "127.0.0.1:52180",
        enabled: true,
        sortOrder: 0,
      },
      {
        id: "r2",
        name: "停用站点",
        note: "",
        matchKind: "host",
        host: "paused.returncat.com",
        pathPrefix: null,
        stripPrefix: false,
        upstream: "127.0.0.1:4000",
        enabled: false,
        sortOrder: 1,
      },
    ])
    expect(body).toContain("# [disabled] @")
    expect(body).toContain("# hostdeck:meta")

    const parsed = parseManagedRegionRules(body)
    expect(parsed.unsupportedLines).toBe(0)
    expect(parsed.rules).toHaveLength(2)
    expect(parsed.rules[0]).toMatchObject({
      name: "前端门户",
      note: "局域网调试用",
      pathPrefix: "/fgd/*",
      stripPrefix: true,
      upstream: "127.0.0.1:52180",
      enabled: true,
    })
    expect(parsed.rules[1]).toMatchObject({
      name: "停用站点",
      host: "paused.returncat.com",
      upstream: "127.0.0.1:4000",
      enabled: false,
    })
  })
})

describe("Caddy direct Caddyfile editor service", () => {
  it("直接从 Caddyfile 读取规则与绑定证书，支持预检查与直接应用写回", async () => {
    const caddyfile = [
      ":8443 {",
      "\ttls /nonexistent/server.crt /nonexistent/server.key",
      `\t${CADDY_MANAGED_START}`,
      "\thandle_path /fgd/* {",
      "\t\treverse_proxy 127.0.0.1:52180",
      "\t}",
      `\t${CADDY_MANAGED_END}`,
      "}",
      ":51511 {",
      "\ttls /nonexistent/server.crt /nonexistent/server.key",
      "\treverse_proxy 127.0.0.1:51510",
      "}",
    ].join("\n")

    const { dir, targets, store } = await createWorkspace(caddyfile)
    const probes = baseProbes(async () => ({
      ok: true,
      config: {
        apps: {
          http: {
            servers: {
              srv0: {
                listen: [":8443"],
                tls_connection_policies: [
                  { certificate_selection: { any_tag: ["cert0"] } },
                ],
                routes: [],
              },
              srv1: {
                listen: [":51511"],
                tls_connection_policies: [
                  { certificate_selection: { any_tag: ["cert0"] } },
                ],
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
        tls: {
          certificates: {
            load_files: [
              {
                certificate: "/nonexistent/server.crt",
                key: "/nonexistent/server.key",
                tags: ["cert0"],
              },
            ],
          },
        },
      },
    }))

    const initial = await readCaddyRules(targets, probes)
    expect(initial.writable).toBe(true)
    expect(initial.blockedReason).toBeNull()
    expect(initial.rawContent).toBe(caddyfile)
    expect(initial.rules).toHaveLength(1)
    expect(initial.rules[0]).toMatchObject({
      pathPrefix: "/fgd/*",
      upstream: "127.0.0.1:52180",
      enabled: true,
    })
    expect(initial.certificates).toHaveLength(1)
    expect(initial.certificates[0]?.listen).toEqual([":8443", ":51511"])
    expect(initial.certificates[0]?.error).toBeTruthy()

    const validCheck = await validateCaddyDraft(
      {
        mode: "rules",
        rules: [
          {
            name: "停用规则",
            note: "",
            matchKind: "path",
            host: null,
            pathPrefix: "/fgd/*",
            stripPrefix: true,
            upstream: "127.0.0.1:52180",
            enabled: false,
          },
        ],
        expectedFingerprint: initial.fileFingerprint,
      },
      targets,
      probes
    )
    expect(validCheck.valid).toBe(true)
    expect(validCheck.previewText).toContain("# [disabled]")

    const rawCheck = await validateCaddyDraft(
      {
        mode: "raw",
        rawContent: caddyfile,
        expectedFingerprint: initial.fileFingerprint,
      },
      targets,
      probes
    )
    expect(rawCheck.valid).toBe(true)

    const overlapCheck = await validateCaddyDraft(
      {
        mode: "rules",
        rules: [
          {
            name: "A",
            note: "",
            matchKind: "path",
            host: null,
            pathPrefix: "/api/*",
            stripPrefix: true,
            upstream: "127.0.0.1:3000",
            enabled: true,
          },
          {
            name: "B",
            note: "",
            matchKind: "path",
            host: null,
            pathPrefix: "/api/v2/*",
            stripPrefix: true,
            upstream: "127.0.0.1:3001",
            enabled: true,
          },
        ],
      },
      targets,
      probes
    )
    expect(overlapCheck.valid).toBe(false)
    expect(overlapCheck.errors[0]).toContain("重叠")

    // 当 Caddy 未运行时，应用会校验并写入 Caddyfile 但跳过 reload。
    const stoppedProbes = baseProbes(
      probes.adaptConfig ?? (async () => ({ ok: true, config: {} })),
      { isAdminReachable: async () => false }
    )
    const outcome = await applyCaddyRules({
      input: {
        mode: "rules",
        rules: [
          {
            name: "停用规则",
            note: "保持注释",
            matchKind: "path",
            host: null,
            pathPrefix: "/fgd/*",
            stripPrefix: true,
            upstream: "127.0.0.1:52180",
            enabled: false,
          },
        ],
        expectedFingerprint: initial.fileFingerprint,
      },
      targets,
      probes: stoppedProbes,
      commands: {
        validate: async () => ({ ok: true, timedOut: false, firstLine: "" }),
        reload: async () => ({ ok: true, timedOut: false, firstLine: "" }),
      },
      store,
      backupDir: path.join(dir, "backups"),
    })
    expect(outcome.status).toBe("success")
    expect(outcome.result.verified).toBe(false)

    const written = await readFile(targets.configFile, "utf8")
    expect(written).toContain("# [disabled] handle_path /fgd/* {")
    expect(written).toContain(":51511")

    const afterRules = await readCaddyRules(targets, probes)
    const rawContentUpdated = `${written}\n# edited raw\n`
    const rawOutcome = await applyCaddyRules({
      input: {
        mode: "raw",
        rawContent: rawContentUpdated,
        expectedFingerprint: afterRules.fileFingerprint,
      },
      targets,
      probes: stoppedProbes,
      commands: {
        validate: async () => ({ ok: true, timedOut: false, firstLine: "" }),
        reload: async () => ({ ok: true, timedOut: false, firstLine: "" }),
      },
      store,
      backupDir: path.join(dir, "backups"),
    })
    expect(rawOutcome.status).toBe("success")
    expect(await readFile(targets.configFile, "utf8")).toBe(rawContentUpdated)
  })

  it("caddy adapt 解析外部规则失败时记录错误样本并阻止应用", async () => {
    const caddyfile = [
      ":8443 {",
      `\t${CADDY_MANAGED_START}`,
      `\t${CADDY_MANAGED_END}`,
      "\tbad_directive",
      "}",
    ].join("\n")

    const { targets } = await createWorkspace(caddyfile)
    const probes = baseProbes(async () => ({
      ok: false,
      samples: ["第 4 行：unrecognized directive: bad_directive"],
      reason: "配置文件无法通过 caddy adapt 解析，请先修正语法",
    }))

    const res = await readCaddyRules(targets, probes)
    expect(res.unsupportedLines).toBe(1)
    expect(res.unsupportedSamples).toEqual([
      "第 4 行：unrecognized directive: bad_directive",
    ])
    expect(res.writable).toBe(false)

    await expect(
      assertCaddyApplyReady(
        {
          mode: "rules",
          rules: [],
          expectedFingerprint: res.fileFingerprint,
        },
        targets,
        probes
      )
    ).rejects.toMatchObject({ status: 409 })
  })

  it("真实调用本机 caddy adapt 与 X509 证书解析", async () => {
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
