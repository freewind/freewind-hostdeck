import { readFileSync } from "node:fs"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { PI_AGENT_DIR } from "@server/env"
import type { AiGroupModelOption } from "@shared/api-contract"

type ResolvedEndpoint = {
  providerId: string
  modelId: string
  label: string
  baseUrl: string
  apiKey: string
}

const TIMEOUT_MS = 35_000

const pickString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : ""

/**
 * 读取 Pi 的 models.json 中所有可直接调用的 OpenAI 兼容模型。
 * 不执行配置里的 ! shell 命令，也不把 apiKey 暴露给前端或日志。
 */
const readAllEndpoints = (): ResolvedEndpoint[] => {
  const modelsPath = path.join(PI_AGENT_DIR, "models.json")
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(modelsPath, "utf8"))
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return []
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`读取 Pi 模型配置失败（${modelsPath}）：${detail}`, {
      tag: "ai-group",
    })
    throw new PublicOperationError(500, `解析 Pi 模型配置失败：${detail}`)
  }
  const providers = (raw as { providers?: unknown }).providers
  if (!providers || typeof providers !== "object") return []
  const out: ResolvedEndpoint[] = []
  for (const [providerId, entryRaw] of Object.entries(
    providers as Record<string, unknown>
  )) {
    if (!entryRaw || typeof entryRaw !== "object") continue
    const entry = entryRaw as {
      api?: unknown
      baseUrl?: unknown
      apiKey?: unknown
      models?: unknown
    }
    const baseUrl = pickString(entry.baseUrl).replace(/\/+$/, "")
    const apiKey = pickString(entry.apiKey)
    if (!baseUrl.startsWith("http")) continue
    if (apiKey.startsWith("!")) continue
    const api = pickString(entry.api)
    if (api && api !== "openai-completions") continue
    if (!Array.isArray(entry.models)) continue
    for (const item of entry.models) {
      const modelId =
        typeof item === "string"
          ? item.trim()
          : item && typeof item === "object"
            ? pickString((item as { id?: unknown }).id)
            : ""
      if (!modelId) continue
      out.push({
        providerId,
        modelId,
        label: `${providerId} / ${modelId}`,
        baseUrl,
        apiKey,
      })
    }
  }
  return out
}

const PREFERRED_PAIRS: readonly [string, string][] = [
  ["magpie-router", "workbuddy/deepseek-v4.1-flash"],
  ["magpie-router", "zai/glm-5.3-flash"],
  ["magpie-router", "group/free-dsv4.1f"],
  ["miaoshou", "deepseek-v4.1-flash"],
  ["miaoshou", "glm-5.3-flash"],
  ["ds-freewind", "deepseek-flash"],
]

export const listAvailableModels = (): AiGroupModelOption[] =>
  readAllEndpoints().map(({ providerId, modelId, label }) => ({
    providerId,
    modelId,
    label,
  }))

export const resolveGroupEndpoint = (
  providerId: string | null,
  modelId: string | null
): ResolvedEndpoint | null => {
  const all = readAllEndpoints()
  if (all.length === 0) return null
  if (providerId && modelId) {
    const exact = all.find(
      (item) => item.providerId === providerId && item.modelId === modelId
    )
    if (exact) return exact
  }
  if (modelId) {
    const byModel = all.find((item) => item.modelId === modelId)
    if (byModel) return byModel
  }
  for (const [prefProvider, prefModel] of PREFERRED_PAIRS) {
    const hit = all.find(
      (item) => item.providerId === prefProvider && item.modelId === prefModel
    )
    if (hit) return hit
  }
  return all[0] ?? null
}

const PREFERRED_VISION_PAIRS: readonly [string, string][] = [
  ["magpie-router", "cf-hetune/gpt-6.2-sol"],
  ["magpie-router", "xingchiapi/gpt-6.1-sol"],
  ["magpie-router", "liangrekui/gpt-6.2-sol"],
  ["magpie-router", "zai/glm-5.3-flash"],
  ["miaoshou", "glm-5.3-flash"],
  ["miaoshou", "glm-5.3"],
  ["muse2api", "muse-spark"],
]

export const resolveVisionEndpoint = (
  preferredProviderId: string | null,
  preferredModelId: string | null
): ResolvedEndpoint | null => {
  const all = readAllEndpoints()
  if (all.length === 0) return null
  if (preferredProviderId && preferredModelId) {
    const exact = all.find(
      (item) =>
        item.providerId === preferredProviderId &&
        item.modelId === preferredModelId
    )
    if (exact && !exact.modelId.includes("deepseek")) return exact
  }
  for (const [prefProvider, prefModel] of PREFERRED_VISION_PAIRS) {
    const hit = all.find(
      (item) => item.providerId === prefProvider && item.modelId === prefModel
    )
    if (hit) return hit
  }
  return (
    all.find((item) => item.providerId === "gemini-desktop") ?? all[0] ?? null
  )
}

/** 调用支持视觉的模型识别梗图画面、文字与情绪，给出适合群聊选用的标题、描述与标签。 */
export const analyzeMemeWithVision = async (params: {
  endpoint: ResolvedEndpoint
  dataUrl: string
}): Promise<{ label: string; description: string; tags: string[] }> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }
    if (params.endpoint.apiKey) {
      headers.Authorization = `Bearer ${params.endpoint.apiKey}`
    }
    const response = await fetch(
      `${params.endpoint.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: params.endpoint.modelId,
          temperature: 0.3,
          max_tokens: 300,
          messages: [
            {
              role: "system",
              content:
                '你负责给微信/QQ群聊表情包和梗图写简短、接地气的索引信息，方便群聊 AI 决定什么时候甩这张图。严格只返回一个 JSON 对象：{"label":"2到6字短名","description":"一句话说明图里画面/文字以及群聊里什么场景适合发它（20到60字）","tags":["标签1","标签2","标签3"]}。',
            },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "分析这张梗图/表情包，按要求只返回 JSON。",
                },
                {
                  type: "image_url",
                  image_url: { url: params.dataUrl },
                },
              ],
            },
          ],
        }),
      }
    )
    if (!response.ok) {
      const errText = await response.text().catch(() => "")
      throw new PublicOperationError(
        500,
        `识图模型调用失败（${params.endpoint.label}，HTTP ${response.status}）：${errText.slice(0, 140)}`
      )
    }
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
    }
    const raw = json.choices?.[0]?.message?.content
    if (typeof raw !== "string" || !raw.trim()) {
      throw new PublicOperationError(500, "识图模型返回为空")
    }
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? raw
    const start = fenced.indexOf("{")
    const end = fenced.lastIndexOf("}")
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(fenced.slice(start, end + 1)) as {
        label?: unknown
        description?: unknown
        tags?: unknown
      }
      const label =
        typeof parsed.label === "string" && parsed.label.trim()
          ? parsed.label.trim().slice(0, 32)
          : "新梗图"
      const description =
        typeof parsed.description === "string"
          ? parsed.description.trim().slice(0, 240)
          : ""
      const tags = Array.isArray(parsed.tags)
        ? parsed.tags
            .filter(
              (t): t is string => typeof t === "string" && t.trim() !== ""
            )
            .map((t) => t.trim().slice(0, 16))
            .slice(0, 6)
        : []
      return { label, description, tags }
    }
    return {
      label: "新梗图",
      description: raw.trim().slice(0, 120),
      tags: [],
    }
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
    if ((error as Error)?.name === "AbortError") {
      throw new PublicOperationError(
        500,
        `识图超时（${params.endpoint.label}）`
      )
    }
    throw new PublicOperationError(
      500,
      `识图失败（${params.endpoint.label}）：${
        error instanceof Error ? error.message : String(error)
      }`
    )
  } finally {
    clearTimeout(timer)
  }
}

export type WebSearchHit = {
  title: string
  url: string
  snippet: string
  publishedAt?: string
}

const DEEPSEEK_SEARCH_URL = "https://api.deepseek.com/v1/tools/search"

const resolveDeepSeekSearchKey = (): string | null => {
  const modelsPath = path.join(PI_AGENT_DIR, "models.json")
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(modelsPath, "utf8"))
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`读取 Pi 模型配置失败（${modelsPath}）：${detail}`, {
      tag: "ai-group",
    })
    throw new PublicOperationError(500, `解析 Pi 模型配置失败：${detail}`)
  }
  const providers = (raw as { providers?: unknown }).providers
  if (!providers || typeof providers !== "object") return null
  for (const entryRaw of Object.values(providers as Record<string, unknown>)) {
    if (!entryRaw || typeof entryRaw !== "object") continue
    const entry = entryRaw as { baseUrl?: unknown; apiKey?: unknown }
    const baseUrl = pickString(entry.baseUrl)
    const apiKey = pickString(entry.apiKey)
    if (
      baseUrl.includes("api.deepseek.com") &&
      apiKey.length > 0 &&
      !apiKey.startsWith("!")
    ) {
      return apiKey
    }
  }
  return null
}

/** 轻量调用 DeepSeek 网页搜索（不打印 key，失败返回空数组并附上说明）。 */
export const searchWebForGroup = async (params: {
  query: string
  count?: number
}): Promise<{ hits: WebSearchHit[]; error: string | null }> => {
  const apiKey = resolveDeepSeekSearchKey()
  if (!apiKey) {
    return {
      hits: [],
      error: "Pi models.json 未配置可用的 api.deepseek.com 搜索密钥",
    }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 18_000)
  try {
    const response = await fetch(DEEPSEEK_SEARCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        query: params.query.trim().slice(0, 120),
        count: params.count ?? 5,
      }),
    })
    if (!response.ok) {
      return { hits: [], error: `搜索接口 HTTP ${response.status}` }
    }
    const data = (await response.json()) as { results?: unknown }
    const results = Array.isArray(data.results) ? data.results : []
    const hits: WebSearchHit[] = results
      .map((item) => {
        if (!item || typeof item !== "object") return null
        const obj = item as Record<string, unknown>
        const title = pickString(obj.title)
        const url = pickString(obj.url)
        const snippet = pickString(
          obj.snippet ?? obj.summary ?? obj.content ?? obj.description
        ).slice(0, 220)
        const publishedAt = pickString(
          obj.date ?? obj.published_at ?? obj.publish_time
        )
        if (!title && !snippet) return null
        return {
          title: title || url || "无标题",
          url,
          snippet,
          ...(publishedAt ? { publishedAt } : {}),
        }
      })
      .filter((x): x is WebSearchHit => x !== null)
      .slice(0, 5)
    return { hits, error: null }
  } catch (error) {
    return {
      hits: [],
      error:
        (error as Error)?.name === "AbortError"
          ? "搜索超时"
          : error instanceof Error
            ? error.message
            : String(error),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** 轻量级单轮对话调用（无工具、非 coding agent），专为高并发低延迟群聊设计。 */
export const completeGroupChat = async (params: {
  endpoint: ResolvedEndpoint
  systemPrompt: string
  userPrompt: string
  signal?: AbortSignal
}): Promise<string> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  const onAbort = () => controller.abort()
  params.signal?.addEventListener("abort", onAbort, { once: true })
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }
    if (params.endpoint.apiKey) {
      headers.Authorization = `Bearer ${params.endpoint.apiKey}`
    }
    const response = await fetch(
      `${params.endpoint.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: params.endpoint.modelId,
          temperature: 0.9,
          max_tokens: 450,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
      }
    )
    if (!response.ok) {
      const errText = await response.text().catch(() => "")
      throw new PublicOperationError(
        500,
        `模型调用失败（${params.endpoint.label}，HTTP ${response.status}）：${errText.slice(0, 140)}`
      )
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
    }
    const content = data.choices?.[0]?.message?.content
    if (typeof content !== "string" || !content.trim()) {
      throw new PublicOperationError(
        500,
        `模型返回为空（${params.endpoint.label}）`
      )
    }
    return content.trim()
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
    if ((error as Error)?.name === "AbortError") {
      throw new PublicOperationError(
        500,
        `模型响应超时（${params.endpoint.label}）`
      )
    }
    throw new PublicOperationError(
      500,
      `连接模型失败（${params.endpoint.label}）：${
        error instanceof Error ? error.message : String(error)
      }`
    )
  } finally {
    clearTimeout(timer)
    params.signal?.removeEventListener("abort", onAbort)
  }
}
