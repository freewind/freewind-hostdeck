import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_DECISIONS_ENDPOINT,
  DEFAULT_DECISIONS_MODEL,
  getPiDecisionsConfig,
  readPiDecisionsApiKey,
  savePiDecisionsConfig,
  testPiDecisionsConfig,
} from "./decisions"

const tempDirs: string[] = []

const makeTempAgentDir = async (): Promise<string> => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "hostdeck-decisions-"))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await fs.rm(dir, { recursive: true, force: true })
  }
})

describe("gemini-decisions 扩展配置与判定服务", () => {
  it("未安装与未配置时返回默认地址和空状态", async () => {
    const agentDir = await makeTempAgentDir()
    const config = await getPiDecisionsConfig(agentDir)
    expect(config.installed).toBe(false)
    expect(config.configured).toBe(false)
    expect(config.endpoint).toBe(DEFAULT_DECISIONS_ENDPOINT)
    expect(config.model).toBe(DEFAULT_DECISIONS_MODEL)
    expect(config.hasApiKey).toBe(false)
    expect(config.signature).toBeNull()
  })

  it("保存、保留与清除 API Key，并校验签名冲突", async () => {
    const agentDir = await makeTempAgentDir()
    const extDir = path.join(agentDir, "extensions", "gemini-decisions")
    await fs.mkdir(extDir, { recursive: true })
    await fs.writeFile(path.join(extDir, "index.ts"), "export default () => {}")

    const saved = await savePiDecisionsConfig(
      {
        endpoint: DEFAULT_DECISIONS_ENDPOINT,
        model: DEFAULT_DECISIONS_MODEL,
        apiKey: "AQ.test-key-1234",
      },
      agentDir
    )
    expect(saved.installed).toBe(true)
    expect(saved.configured).toBe(true)
    expect(saved.hasApiKey).toBe(true)
    expect(saved.apiKeyPreview).toBe("••••1234")
    expect(saved.signature).toHaveLength(64)

    expect(await readPiDecisionsApiKey(agentDir)).toEqual({
      apiKey: "AQ.test-key-1234",
    })

    // 留空 apiKey 时保留原密钥
    const updated = await savePiDecisionsConfig(
      {
        endpoint: DEFAULT_DECISIONS_ENDPOINT,
        model: "gemini-decision-1",
        signature: saved.signature,
      },
      agentDir
    )
    expect(updated.model).toBe("gemini-decision-1")
    expect(updated.hasApiKey).toBe(true)
    expect(updated.apiKeyPreview).toBe("••••1234")

    // 使用过期签名必须拒绝覆盖
    await expect(
      savePiDecisionsConfig(
        {
          endpoint: DEFAULT_DECISIONS_ENDPOINT,
          model: DEFAULT_DECISIONS_MODEL,
          signature: saved.signature,
        },
        agentDir
      )
    ).rejects.toThrow("已被其他操作修改")

    // 清除密钥后标记为未配置
    const cleared = await savePiDecisionsConfig(
      {
        endpoint: DEFAULT_DECISIONS_ENDPOINT,
        model: DEFAULT_DECISIONS_MODEL,
        clearApiKey: true,
        signature: updated.signature,
      },
      agentDir
    )
    expect(cleared.hasApiKey).toBe(false)
    expect(cleared.configured).toBe(false)
    expect(await readPiDecisionsApiKey(agentDir)).toEqual({ apiKey: null })
  })

  it("未配置时拒绝判定测试，并校验 choice 选项数量", async () => {
    const agentDir = await makeTempAgentDir()
    await expect(
      testPiDecisionsConfig(
        {
          input: "test",
          questions: { q: { type: "noul", instructions: "ok?" } },
        },
        agentDir
      )
    ).rejects.toThrow("请先保存有效")

    await savePiDecisionsConfig(
      {
        endpoint: DEFAULT_DECISIONS_ENDPOINT,
        model: DEFAULT_DECISIONS_MODEL,
        apiKey: "AQ.test-key-5678",
      },
      agentDir
    )

    await expect(
      testPiDecisionsConfig(
        {
          input: "test",
          questions: {
            next: {
              type: "choice",
              instructions: "pick one",
              criteria: { only_one: "只有一个选项" },
            },
          },
        },
        agentDir
      )
    ).rejects.toThrow("2 到 255")
  })

  it("调用上游 Decisions API 并返回校准答案与用量", async () => {
    const agentDir = await makeTempAgentDir()
    await savePiDecisionsConfig(
      {
        endpoint: DEFAULT_DECISIONS_ENDPOINT,
        model: DEFAULT_DECISIONS_MODEL,
        apiKey: "AQ.test-key-9999",
      },
      agentDir
    )

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          answers: {
            next_action: {
              type: "choice",
              choice: "e2",
              probabilities: { e1: 0.01, e2: 0.99 },
              confidence: 0.99,
            },
          },
          usage: {
            total_tokens: 120,
            total_input_tokens: 120,
            total_output_tokens: 0,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const result = await testPiDecisionsConfig(
      {
        input: "任务：加入购物车",
        questions: {
          next_action: {
            type: "choice",
            instructions: "下一步点哪个？",
            criteria: { e1: "返回", e2: "加入购物车" },
          },
        },
      },
      agentDir,
      mockFetch
    )

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0]?.[0]).toBe(DEFAULT_DECISIONS_ENDPOINT)
    expect(result.model).toBe(DEFAULT_DECISIONS_MODEL)
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
    expect(result.answers).toMatchInlineSnapshot(`
      {
        "next_action": {
          "choice": "e2",
          "confidence": 0.99,
          "probabilities": {
            "e1": 0.01,
            "e2": 0.99,
          },
          "type": "choice",
        },
      }
    `)
    expect(result.usage).toEqual({
      total_tokens: 120,
      total_input_tokens: 120,
      total_output_tokens: 0,
    })
  })
})
