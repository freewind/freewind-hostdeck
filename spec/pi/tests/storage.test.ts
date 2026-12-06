import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  apiKeyPreviewOf,
  buildProbeRequestMatrix,
  containsCredentialCommand,
  filterProvidersByKeyword,
  isBenchmarkRunningExpired,
  isLabRunStale,
  isValidPiProviderId,
  parseModelJsonDraft,
  resolveEffectiveThinking,
  resolvePiTabFromSearch,
} from "../src/protocol"
import {
  AI_ASSISTANT_SETTINGS_TABLE_DDL,
  PI_BENCHMARK_TABLE_DDL,
  PI_EXTERNAL_FILES,
  PI_LAB_RUN_TABLE_DDL,
  PI_LIMITS,
} from "../src/storage"

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures"
)

type PiFixture = {
  modelsDocument: {
    providers: Record<
      string,
      {
        name?: string
        baseUrl: string
        api: string
        apiKey?: string
        models: {
          id: string
          name?: string
          maxTokens?: number
          thinkingLevelMap?: Record<string, string | null>
        }[]
      }
    >
  }
  credentialCommandDocument: unknown
  settingsDocument: Record<string, unknown>
}

const sample = JSON.parse(
  readFileSync(path.join(fixturesDir, "pi-config-sample.json"), "utf8")
) as PiFixture

describe("Pi storage & protocol contracts", () => {
  it("持久化边界、表 DDL 与原子写配置符合真实约定", () => {
    expect(PI_EXTERNAL_FILES.agentDirEnv).toBe("PI_CODING_AGENT_DIR")
    expect(PI_EXTERNAL_FILES.atomicTempPrefix).toBe(".models-")
    expect(PI_LIMITS.benchmarkRunningLimitMs).toBe(65_000)
    expect(PI_LIMITS.labStaleLimitMs).toBe(70_000)
    expect(PI_BENCHMARK_TABLE_DDL).toContain("pi_benchmark_record")
    expect(PI_BENCHMARK_TABLE_DDL).toContain("error_message TEXT")
    expect(PI_LAB_RUN_TABLE_DDL).toContain("pi_lab_run")
    expect(AI_ASSISTANT_SETTINGS_TABLE_DDL).toContain("CHECK(id=1)")
  })

  it("API Key 掩码与 ! 凭据命令检测正确处理夹具数据", () => {
    const openaiKey = sample.modelsDocument.providers.openai?.apiKey
    const shortKey =
      sample.modelsDocument.providers["deepseek-reasoner"]?.apiKey
    expect(apiKeyPreviewOf(openaiKey)).toBe("••••cdef")
    expect(apiKeyPreviewOf(shortKey)).toBe("••••")
    expect(apiKeyPreviewOf("")).toBeUndefined()

    expect(containsCredentialCommand(sample.modelsDocument)).toBe(false)
    expect(containsCredentialCommand(sample.credentialCommandDocument)).toBe(
      true
    )
    expect(containsCredentialCommand("  !echo secret")).toBe(true)
  })

  it("URL 深链解析、Provider ID 校验与模型 JSON 草稿校验", () => {
    expect(resolvePiTabFromSearch({})).toBe("models")
    expect(resolvePiTabFromSearch({ piRun: "req_123" })).toBe("chat")
    expect(resolvePiTabFromSearch({ piTab: "models", piRun: "req_123" })).toBe(
      "models"
    )
    expect(resolvePiTabFromSearch({ piTab: "unknown-tab" })).toBe("models")

    expect(isValidPiProviderId("openai")).toBe(true)
    expect(isValidPiProviderId("my.provider:v1/test")).toBe(true)
    expect(isValidPiProviderId("__proto__")).toBe(false)
    expect(isValidPiProviderId(" bad")).toBe(false)

    expect(parseModelJsonDraft('{"id":"gpt-4o"}')).toEqual({
      ok: true,
      id: "gpt-4o",
    })
    expect(parseModelJsonDraft("[]")).toEqual({
      ok: false,
      error: "模型 JSON 必须是对象",
    })
    expect(parseModelJsonDraft('{"id":""}')).toEqual({
      ok: false,
      error: "模型 JSON 需要非空的 id",
    })
  })

  it("Thinking 降级、探测矩阵上限、65s/70s 陈旧判据与搜索过滤", () => {
    const r1Map =
      sample.modelsDocument.providers["deepseek-reasoner"]?.models[0]
        ?.thinkingLevelMap
    expect(resolveEffectiveThinking("off", r1Map)).toBe("low")
    expect(resolveEffectiveThinking("high", r1Map)).toBe("high")

    const matrix = buildProbeRequestMatrix(
      [128, 128, 512, 1024],
      ["off", "high", "max"]
    )
    expect(matrix).toEqual([
      { maxTokens: 128, thinking: "off" },
      { maxTokens: 128, thinking: "high" },
      { maxTokens: 512, thinking: "off" },
      { maxTokens: 512, thinking: "high" },
    ])

    expect(
      isBenchmarkRunningExpired(
        { status: "running", startedAt: 1000 },
        1000 + 65_000
      )
    ).toBe(false)
    expect(
      isBenchmarkRunningExpired(
        { status: "running", startedAt: 1000 },
        1000 + 65_001
      )
    ).toBe(true)
    expect(
      isLabRunStale({ status: "running", updatedAt: 1000 }, 1000 + 70_001)
    ).toBe(true)

    const entries = Object.entries(sample.modelsDocument.providers).map(
      ([id, value]) => ({
        id,
        name: value.name,
        baseUrl: value.baseUrl,
        api: value.api,
        hasApiKey: Boolean(value.apiKey),
        apiKeyPreview: apiKeyPreviewOf(value.apiKey),
        models: value.models,
      })
    )
    expect(filterProvidersByKeyword(entries, "r1").map((p) => p.id)).toEqual([
      "deepseek-reasoner",
    ])
    expect(filterProvidersByKeyword(entries, "sk-test")).toEqual([])
  })
})
