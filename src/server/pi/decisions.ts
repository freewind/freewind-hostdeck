import { createHash, randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import {
  type PublicErrorStatus,
  PublicOperationError,
} from "@server/common/public-error"
import { resolveEffectivePiAgentDir } from "@server/server-config/service"
import type {
  PiDecisionsConfigMutation,
  PiDecisionsConfigResponse,
  PiDecisionsTestRequest,
  PiDecisionsTestResponse,
} from "@shared/api-contract"
import {
  PiDecisionsConfigResponseSchema,
  PiDecisionsTestResponseSchema,
} from "@shared/api-contract/schemas/pi"

export const DEFAULT_DECISIONS_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/decisions"
export const DEFAULT_DECISIONS_MODEL = "gemini-decision-2"
const MAX_CONFIG_BYTES = 256 * 1024
const REQUEST_TIMEOUT_MS = 15_000
const MAX_QUESTIONS = 1000

type RawDecisionsConfig = {
  endpoint?: unknown
  model?: unknown
  apiKey?: unknown
}

const isNodeError = (error: unknown): error is NodeJS.ErrnoException =>
  error instanceof Error && "code" in error

const sha256 = (raw: string): string =>
  createHash("sha256").update(raw).digest("hex")

const maskApiKey = (apiKey: string): string | undefined => {
  if (!apiKey) return undefined
  return apiKey.length > 8 ? `••••${apiKey.slice(-4)}` : "••••"
}

const extensionPaths = (agentDir = resolveEffectivePiAgentDir()) => {
  const extensionDir = path.resolve(agentDir, "extensions", "gemini-decisions")
  return {
    extensionDir,
    entryPath: path.join(extensionDir, "index.ts"),
    configPath: path.join(extensionDir, "config.json"),
  }
}

const fileExists = async (target: string): Promise<boolean> => {
  try {
    const stat = await fs.lstat(target)
    return stat.isFile() || stat.isSymbolicLink()
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return false
    throw error
  }
}

const readRawConfig = async (
  configPath: string
): Promise<{
  raw: string
  signature: string
  parsed: RawDecisionsConfig
} | null> => {
  let stat: Awaited<ReturnType<typeof fs.lstat>>
  try {
    stat = await fs.lstat(configPath)
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return null
    throw error
  }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_CONFIG_BYTES) {
    throw new PublicOperationError(
      403,
      `拒绝读取非普通或过大的 config.json：${configPath}`
    )
  }
  const raw = await fs.readFile(configPath, "utf8")
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new PublicOperationError(
      409,
      `gemini-decisions 的 config.json 不是合法 JSON：${configPath}`
    )
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PublicOperationError(
      409,
      `gemini-decisions 的 config.json 顶层必须是对象：${configPath}`
    )
  }
  return {
    raw,
    signature: sha256(raw),
    parsed: parsed as RawDecisionsConfig,
  }
}

const toConfigResponse = async (
  agentDir?: string
): Promise<PiDecisionsConfigResponse> => {
  const { extensionDir, entryPath, configPath } = extensionPaths(agentDir)
  const installed = await fileExists(entryPath)
  const loaded = await readRawConfig(configPath)

  const endpoint =
    typeof loaded?.parsed.endpoint === "string" && loaded.parsed.endpoint.trim()
      ? loaded.parsed.endpoint.trim()
      : DEFAULT_DECISIONS_ENDPOINT
  const model =
    typeof loaded?.parsed.model === "string" && loaded.parsed.model.trim()
      ? loaded.parsed.model.trim()
      : DEFAULT_DECISIONS_MODEL
  const apiKey =
    typeof loaded?.parsed.apiKey === "string" ? loaded.parsed.apiKey.trim() : ""

  return PiDecisionsConfigResponseSchema.parse({
    installed,
    configured: Boolean(loaded && endpoint && model && apiKey),
    extensionDir,
    configPath,
    endpoint,
    model,
    hasApiKey: Boolean(apiKey),
    apiKeyPreview: maskApiKey(apiKey),
    signature: loaded?.signature ?? null,
    updatedAt: Date.now(),
  })
}

export const getPiDecisionsConfig = (
  agentDir?: string
): Promise<PiDecisionsConfigResponse> => toConfigResponse(agentDir)

export const readPiDecisionsApiKey = async (
  agentDir?: string
): Promise<{ apiKey: string | null }> => {
  const { configPath } = extensionPaths(agentDir)
  const loaded = await readRawConfig(configPath)
  const apiKey =
    typeof loaded?.parsed.apiKey === "string" && loaded.parsed.apiKey.trim()
      ? loaded.parsed.apiKey.trim()
      : null
  return { apiKey }
}

export const savePiDecisionsConfig = async (
  input: PiDecisionsConfigMutation,
  agentDir?: string
): Promise<PiDecisionsConfigResponse> => {
  const { extensionDir, configPath } = extensionPaths(agentDir)
  const existing = await readRawConfig(configPath)

  if (existing && input.signature !== undefined) {
    if (input.signature !== existing.signature) {
      throw new PublicOperationError(
        409,
        "config.json 已被其他操作修改，请刷新后重试"
      )
    }
  }

  const endpoint = input.endpoint.trim()
  const model = input.model.trim()
  if (!endpoint || !model) {
    throw new PublicOperationError(400, "endpoint 与 model 不能为空")
  }

  const existingKey =
    typeof existing?.parsed.apiKey === "string"
      ? existing.parsed.apiKey.trim()
      : ""
  const incomingKey =
    typeof input.apiKey === "string" ? input.apiKey.trim() : ""
  const nextApiKey = input.clearApiKey ? "" : incomingKey || existingKey

  const serialized = `${JSON.stringify(
    { endpoint, model, apiKey: nextApiKey },
    null,
    "\t"
  )}\n`

  await fs.mkdir(extensionDir, { recursive: true })
  const tempPath = path.join(
    extensionDir,
    `.config.json.${randomBytes(6).toString("hex")}.tmp`
  )
  await fs.writeFile(tempPath, serialized, { encoding: "utf8", mode: 0o600 })
  await fs.rename(tempPath, configPath)

  return toConfigResponse(agentDir)
}

export const testPiDecisionsConfig = async (
  input: PiDecisionsTestRequest,
  agentDir?: string,
  fetchImpl: typeof fetch = fetch
): Promise<PiDecisionsTestResponse> => {
  const { configPath } = extensionPaths(agentDir)
  const loaded = await readRawConfig(configPath)
  const endpoint =
    typeof loaded?.parsed.endpoint === "string"
      ? loaded.parsed.endpoint.trim()
      : ""
  const model =
    typeof loaded?.parsed.model === "string" ? loaded.parsed.model.trim() : ""
  const apiKey =
    typeof loaded?.parsed.apiKey === "string" ? loaded.parsed.apiKey.trim() : ""

  if (!endpoint || !model || !apiKey) {
    throw new PublicOperationError(
      400,
      "请先保存有效的 endpoint、model 和 API Key 再发起判定测试"
    )
  }

  const questionEntries = Object.entries(input.questions)
  if (questionEntries.length < 1 || questionEntries.length > MAX_QUESTIONS) {
    throw new PublicOperationError(
      400,
      `questions 数量必须在 1 到 ${MAX_QUESTIONS} 之间`
    )
  }
  for (const [key, q] of questionEntries) {
    if (q.type === "choice") {
      const optionCount = Object.keys(q.criteria).length
      if (optionCount < 2 || optionCount > 255) {
        throw new PublicOperationError(
          400,
          `choice 问题「${key}」的选项数量必须在 2 到 255 之间`
        )
      }
    }
  }

  const startedAt = Date.now()
  let response: Response
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: input.input,
        questions: input.questions,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    throw new PublicOperationError(
      500,
      `请求 Gemini Decisions API 失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
  const elapsedMs = Date.now() - startedAt
  const bodyText = await response.text()
  if (!response.ok) {
    const status: PublicErrorStatus =
      response.status === 400 ||
      response.status === 403 ||
      response.status === 404 ||
      response.status === 409
        ? response.status
        : 500
    throw new PublicOperationError(
      status,
      `Gemini Decisions API 返回 ${response.status}：${bodyText.slice(0, 1000)}`
    )
  }

  let parsed: { answers?: unknown; usage?: unknown }
  try {
    parsed = JSON.parse(bodyText) as { answers?: unknown; usage?: unknown }
  } catch {
    throw new PublicOperationError(
      500,
      `Gemini Decisions API 返回非 JSON 响应：${bodyText.slice(0, 400)}`
    )
  }

  return PiDecisionsTestResponseSchema.parse({
    model,
    elapsedMs,
    answers:
      parsed.answers &&
      typeof parsed.answers === "object" &&
      !Array.isArray(parsed.answers)
        ? parsed.answers
        : {},
    usage:
      parsed.usage &&
      typeof parsed.usage === "object" &&
      !Array.isArray(parsed.usage)
        ? parsed.usage
        : undefined,
  })
}
