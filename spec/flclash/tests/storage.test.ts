import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  extractGeoIpDbLabels,
  isValidRuleSetSlug,
  normalizeRuleSetSlug,
  parseConfigRuleLine,
  renderFlClashOverrideScript,
  renderRuleProviderYamlSnippet,
  renderRuleSetYaml,
  resolveExitChain,
} from "../src/protocol"
import type { PersistedRuleEntry } from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)

const readFixture = <T>(name: string): T =>
  JSON.parse(readFileSync(path.join(fixturesDir, name), "utf8")) as T

describe("FlClash storage & protocol fixtures", () => {
  it("规整 slug、规则去重并输出标准 classical YAML", () => {
    const sample = readFixture<{
      slugInput: string
      expectedSlug: string
      rawRules: PersistedRuleEntry[]
      expectedYaml: string
    }>("rule-set-sample.json")

    const slug = normalizeRuleSetSlug(sample.slugInput)
    expect(slug).toBe(sample.expectedSlug)
    expect(isValidRuleSetSlug(slug)).toBe(true)
    expect(renderRuleSetYaml(sample.rawRules)).toBe(sample.expectedYaml)
  })

  it("兼容解析 GEOIP.metadb 多标签与 Country.mmdb 对象记录", () => {
    const fixture = readFixture<{
      cases: {
        name: string
        input: unknown
        expectedKeys: string[]
        expectedFirstLabel?: string
      }[]
    }>("metadb-records.json")

    for (const item of fixture.cases) {
      const labels = extractGeoIpDbLabels(item.input)
      expect(
        labels.map((entry) => entry.key),
        item.name
      ).toEqual(item.expectedKeys)
      if (item.expectedFirstLabel !== undefined) {
        expect(labels[0]?.label, item.name).toBe(item.expectedFirstLabel)
      }
    }
  })

  it("生成可跨订阅复用的 FlClash Script 与 rule-providers YAML 片段", () => {
    const setsBySlug = new Map([
      [
        "ai-us",
        {
          slug: "ai-us",
          localFilePath: "/data/flclash/rule-sets/ai-us.yaml",
        },
      ],
    ])
    const yaml = renderRuleProviderYamlSnippet({
      mounts: [{ slug: "ai-us", target: "AI美国" }],
      setsBySlug,
      source: "file",
    })
    expect(yaml).toContain("rule-providers:")
    expect(yaml).toContain('path: "/data/flclash/rule-sets/ai-us.yaml"')
    expect(yaml).toContain('"RULE-SET,ai-us,AI美国"')

    const script = renderFlClashOverrideScript({
      mounts: [{ slug: "ai-us", target: "__PRIMARY__" }],
      setsBySlug,
      source: "http",
      httpBaseUrl: "http://192.168.1.10:51510",
    })
    expect(script).toContain("function main(config)")
    expect(script).toContain(
      "http://192.168.1.10:51510/api/flclash/rule-sets/ai-us/yaml"
    )
    expect(script).toContain("Authorization")
    expect(script).toContain("primaryGroup")
  })

  it("解析 config.yaml 规则行与防环路出口链", () => {
    expect(parseConfigRuleLine("DOMAIN-SUFFIX,tokenharbor.ai,AI美国")).toEqual({
      raw: "DOMAIN-SUFFIX,tokenharbor.ai,AI美国",
      type: "DOMAIN-SUFFIX",
      value: "tokenharbor.ai",
      target: "AI美国",
      noResolve: false,
    })
    expect(parseConfigRuleLine("GEOIP,CN,DIRECT,no-resolve")).toEqual({
      raw: "GEOIP,CN,DIRECT,no-resolve",
      type: "GEOIP",
      value: "CN",
      target: "DIRECT",
      noResolve: true,
    })
    expect(parseConfigRuleLine("MATCH,自动选择")).toEqual({
      raw: "MATCH,自动选择",
      type: "MATCH",
      value: "",
      target: "自动选择",
      noResolve: false,
    })

    // 环路保护：A -> B -> A 不死循环
    const loopChain = resolveExitChain(
      [
        {
          name: "A",
          type: "Selector",
          alive: true,
          selected: "B",
          members: ["B"],
          delays: [],
        },
        {
          name: "B",
          type: "Selector",
          alive: true,
          selected: "A",
          members: ["A"],
          delays: [],
        },
      ],
      "A"
    )
    expect(loopChain.map((hop) => hop.name)).toEqual(["A", "B"])
  })
})
