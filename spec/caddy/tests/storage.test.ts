import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  type CaddyRule,
  caddyMatcherName,
  caddyRulesSignature,
  changeSummaryOf,
  computeCaddyBlockedReason,
  filterCaddyRules,
  generateManagedRules,
  normalizeCaddyPathPrefix,
  parseCaddyfile,
  prefixesOverlap,
  replaceManagedRegion,
  validateCaddyHost,
  validateCaddyPathPrefix,
  validateCaddyRuleInput,
  validateCaddyUpstream,
} from "../src/protocol"
import {
  CADDY_APPLY_PIPELINE_POLICY,
  CADDY_DB_DDL,
  CADDY_HOST_LAYOUT,
  CADDY_LIMITS,
  CADDY_MANAGED_MARKERS,
  CADDY_STORAGE_TABLES,
} from "../src/storage"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/caddyfile-sample.json"
)

type CaddySampleFixture = {
  readonly managedCaddyfile: string
  readonly externalAndUnsupportedCaddyfile: string
  readonly crlfTemplate: string
  readonly sampleRules: readonly CaddyRule[]
}

const readSample = (): CaddySampleFixture =>
  JSON.parse(readFileSync(fixturePath, "utf8")) as CaddySampleFixture

describe("Caddy storage & protocol contracts", () => {
  it("校验数据库表、宿主默认路径与六阶段流水线策略常量", () => {
    expect(CADDY_STORAGE_TABLES.ruleTable).toBe("caddy_rule")
    expect(CADDY_STORAGE_TABLES.applyTable).toBe("caddy_apply")
    expect(CADDY_STORAGE_TABLES.applyTaskKind).toBe("caddy_config_apply")
    expect(CADDY_STORAGE_TABLES.applyTaskTarget).toBe("caddy:config")
    expect(
      CADDY_DB_DDL.some((sql) =>
        sql.includes("CREATE TABLE IF NOT EXISTS caddy_rule")
      )
    ).toBe(true)
    expect(
      CADDY_DB_DDL.some((sql) =>
        sql.includes("CREATE TABLE IF NOT EXISTS caddy_apply")
      )
    ).toBe(true)
    expect(CADDY_HOST_LAYOUT.backupKeepCount).toBe(20)
    expect(CADDY_LIMITS.maxUnsupportedSamples).toBe(20)
    expect(CADDY_APPLY_PIPELINE_POLICY.autoRestoreOnReloadExitNonZero).toBe(
      true
    )
    expect(CADDY_APPLY_PIPELINE_POLICY.autoRestoreOnReloadTimeout).toBe(false)
    expect(CADDY_APPLY_PIPELINE_POLICY.recordApplyOnPrecheckFailure).toBe(false)
  })

  it("解析受管与外部 Caddyfile 并正确识别 unsupported 行", () => {
    const sample = readSample()
    const managedParsed = parseCaddyfile(sample.managedCaddyfile)
    expect(managedParsed.hasGlobalOptionsBlock).toBe(true)
    expect(managedParsed.siteAddresses).toEqual([":80"])
    expect(managedParsed.managedRegion).not.toBeNull()
    expect(managedParsed.unsupported).toEqual([])
    expect(managedParsed.rules).toHaveLength(3)
    expect(managedParsed.rules.every((r) => r.origin === "managed")).toBe(true)
    expect(managedParsed.rules[1]?.stripPrefix).toBe(true)
    expect(managedParsed.rules[2]?.stripPrefix).toBe(false)

    const mixedParsed = parseCaddyfile(sample.externalAndUnsupportedCaddyfile)
    expect(mixedParsed.siteAddresses).toEqual([":80", "example.com"])
    expect(mixedParsed.rules.map((r) => r.origin)).toEqual([
      "external",
      "managed",
    ])
    expect(mixedParsed.unsupported.map((item) => item.text)).toEqual([
      "encode gzip {",
      'respond /health "ok"',
    ])
  })

  it("生成受管正文并按原换行风格（LF / CRLF）无损替换受管区域", () => {
    const sample = readSample()
    const body = generateManagedRules(sample.sampleRules)
    expect(body).toContain(CADDY_MANAGED_MARKERS.notice)
    expect(body).toContain(
      `@${caddyMatcherName("rule-host-1")} host api.example.com`
    )
    expect(body).toContain("handle_path /llm/* {")
    expect(body).not.toContain("/paused/*")

    const replacedCrlf = replaceManagedRegion(sample.crlfTemplate, body)
    expect(replacedCrlf.replaced).toBe(true)
    expect(replacedCrlf.text).toContain("\r\n")
    expect(replacedCrlf.text).toContain(CADDY_MANAGED_MARKERS.start)
    expect(replacedCrlf.text).toContain(CADDY_MANAGED_MARKERS.end)

    const parsedBack = parseCaddyfile(replacedCrlf.text)
    expect(parsedBack.rules).toHaveLength(2)
    expect(parsedBack.rules.every((r) => r.origin === "managed")).toBe(true)

    const missingMarkers = replaceManagedRegion(":80 {\n}\n", body)
    expect(missingMarkers.replaced).toBe(false)
    expect(missingMarkers.text).toBe(":80 {\n}\n")
  })

  it("校验主机名、路径前缀、上游地址、跨字段一致性与路径重叠", () => {
    expect(validateCaddyHost("*.example.com")).toBeNull()
    expect(validateCaddyHost("bad:80")).not.toBeNull()
    expect(validateCaddyHost("-bad.com")).not.toBeNull()

    expect(validateCaddyPathPrefix("/api/*")).toBeNull()
    expect(validateCaddyPathPrefix("api")).not.toBeNull()

    expect(validateCaddyUpstream("127.0.0.1:8080")).toBeNull()
    expect(validateCaddyUpstream("http://[::1]:8080")).toBeNull()
    expect(validateCaddyUpstream("https://svc.local:443")).toBeNull()
    expect(validateCaddyUpstream("127.0.0.1:70000")).not.toBeNull()

    expect(normalizeCaddyPathPrefix("/api/*")).toBe("/api")
    expect(prefixesOverlap("/api", "/api/v1")).toBe(true)
    expect(prefixesOverlap("/", "/other")).toBe(true)
    expect(prefixesOverlap("/api", "/apiv2")).toBe(false)

    const sample = readSample()
    expect(
      validateCaddyRuleInput(
        {
          name: "冲突路径",
          note: "",
          matchKind: "path",
          host: null,
          pathPrefix: "/llm/chat/*",
          stripPrefix: true,
          upstream: "127.0.0.1:9000",
          enabled: true,
        },
        sample.sampleRules,
        null
      )
    ).toMatchObject({ ok: false, status: 409 })

    expect(
      validateCaddyRuleInput(
        {
          name: "自身编辑",
          note: "",
          matchKind: "path",
          host: null,
          pathPrefix: "/llm/*",
          stripPrefix: false,
          upstream: "127.0.0.1:52391",
          enabled: true,
        },
        sample.sampleRules,
        "rule-path-1"
      )
    ).toMatchObject({ ok: true })
  })

  it("校验四道安全闸门、稳定指纹、筛选与变更汇总", () => {
    const sample = readSample()
    expect(
      computeCaddyBlockedReason({
        managedRegionPresent: false,
        unsupportedLines: 0,
        externalRuleCount: 0,
        hasApplied: false,
        ruleCount: 0,
        managedRuleCount: 0,
      })
    ).toContain("尚未接管")

    expect(
      computeCaddyBlockedReason({
        managedRegionPresent: true,
        unsupportedLines: 2,
        externalRuleCount: 0,
        hasApplied: true,
        ruleCount: 1,
        managedRuleCount: 1,
      })
    ).toContain("无法识别")

    expect(
      computeCaddyBlockedReason({
        managedRegionPresent: true,
        unsupportedLines: 0,
        externalRuleCount: 1,
        hasApplied: true,
        ruleCount: 1,
        managedRuleCount: 1,
      })
    ).toContain("尚未接管的规则")

    expect(
      computeCaddyBlockedReason({
        managedRegionPresent: true,
        unsupportedLines: 0,
        externalRuleCount: 0,
        hasApplied: false,
        ruleCount: 0,
        managedRuleCount: 2,
      })
    ).toContain("先导入现有规则")

    expect(
      computeCaddyBlockedReason({
        managedRegionPresent: true,
        unsupportedLines: 0,
        externalRuleCount: 0,
        hasApplied: true,
        ruleCount: 0,
        managedRuleCount: 2,
      })
    ).toBeNull()

    const sig1 = caddyRulesSignature(sample.sampleRules)
    const renamed = sample.sampleRules.map((r) => ({
      ...r,
      name: `${r.name}-2`,
    }))
    expect(caddyRulesSignature(renamed)).toBe(sig1)

    expect(filterCaddyRules(sample.sampleRules, "52390")).toHaveLength(1)
    expect(
      changeSummaryOf({
        added: [sample.sampleRules[0] as CaddyRule],
        updated: [],
        removed: [],
        enabled: [],
        disabled: [sample.sampleRules[2] as CaddyRule],
      })
    ).toEqual({ total: 2, text: "新增 1 条、停用 1 条" })
  })
})
