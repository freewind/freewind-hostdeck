import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createFlClashStore } from "../src/flclashMachine"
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
import type { FlClashEvent, FlClashState } from "../src/types"
import { deriveFlClashView } from "../src/view"

const specRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
)

const readPath = (root: unknown, dottedPath: string): unknown => {
  let current = root
  for (const segment of dottedPath.split(".")) {
    if (typeof current !== "object" || current === null) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

// 1. 验证全部 JSON Traces
const tracesDir = path.join(specRoot, "traces")
const traceFiles = readdirSync(tracesDir)
  .filter((name) => name.endsWith(".spec.json"))
  .sort()

for (const file of traceFiles) {
  const trace = JSON.parse(
    readFileSync(path.join(tracesDir, file), "utf8")
  ) as {
    name: string
    initial?: Partial<FlClashState>
    steps: {
      desc: string
      events: FlClashEvent[]
      expect: Record<string, unknown>
    }[]
  }
  const store = createFlClashStore(trace.initial)
  for (const step of trace.steps) {
    for (const event of step.events) store.dispatch(event)
    const state = store.getState()
    const view = deriveFlClashView(state)
    const scope = { state, view }
    for (const [key, expected] of Object.entries(step.expect)) {
      assert.deepEqual(
        readPath(scope, key),
        expected,
        `${file} / ${step.desc} -> ${key}`
      )
    }
  }
  console.log(`PASS trace: ${file}`)
}

// 2. 验证 Fixtures 与同构纯规则
const sample = JSON.parse(
  readFileSync(path.join(specRoot, "fixtures/rule-set-sample.json"), "utf8")
) as {
  slugInput: string
  expectedSlug: string
  rawRules: PersistedRuleEntry[]
  expectedYaml: string
}
assert.equal(normalizeRuleSetSlug(sample.slugInput), sample.expectedSlug)
assert.equal(isValidRuleSetSlug(sample.expectedSlug), true)
assert.equal(renderRuleSetYaml(sample.rawRules), sample.expectedYaml)

const metadb = JSON.parse(
  readFileSync(path.join(specRoot, "fixtures/metadb-records.json"), "utf8")
) as {
  cases: {
    name: string
    input: unknown
    expectedKeys: string[]
    expectedFirstLabel?: string
  }[]
}
for (const item of metadb.cases) {
  const labels = extractGeoIpDbLabels(item.input)
  assert.deepEqual(
    labels.map((entry) => entry.key),
    item.expectedKeys,
    item.name
  )
  if (item.expectedFirstLabel !== undefined) {
    assert.equal(labels[0]?.label, item.expectedFirstLabel, item.name)
  }
}

const setsBySlug = new Map([
  [
    "ai-us",
    { slug: "ai-us", localFilePath: "/data/flclash/rule-sets/ai-us.yaml" },
  ],
])
assert.match(
  renderRuleProviderYamlSnippet({
    mounts: [{ slug: "ai-us", target: "AI美国" }],
    setsBySlug,
    source: "file",
  }),
  /RULE-SET,ai-us,AI美国/
)
assert.match(
  renderFlClashOverrideScript({
    mounts: [{ slug: "ai-us", target: "__PRIMARY__" }],
    setsBySlug,
    source: "http",
    httpBaseUrl: "http://192.168.1.10:51510",
  }),
  /function main\(config\)/
)
assert.deepEqual(parseConfigRuleLine("GEOIP,CN,DIRECT,no-resolve"), {
  raw: "GEOIP,CN,DIRECT,no-resolve",
  type: "GEOIP",
  value: "CN",
  target: "DIRECT",
  noResolve: true,
})
assert.deepEqual(
  resolveExitChain(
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
  ).map((hop) => hop.name),
  ["A", "B"]
)
console.log("PASS fixtures & protocol rules")
