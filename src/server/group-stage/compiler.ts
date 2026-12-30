import { createAssistantModelRuntime } from "@server/ai-assistant/model-runtime"
import { getAiPersona } from "@server/ai-personas/store"
import { PublicOperationError } from "@server/common/public-error"
import { fetchHostWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import { getLinuxQqStore } from "@server/linux-qq/store"
import { getNapcatStore } from "@server/napcat/store"
import type {
  AiPersona,
  AiPersonaList,
  GroupStageLine,
  GroupStageLineTrigger,
  GroupStagePacing,
  GroupStageScene,
  GroupStageSlot,
  LinuxQqInstancesResponse,
  NapcatSettings,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"
import { getSlotSpeakerLabel } from "./store"

const AI_TIMEOUT_MS = 90_000

const PACING_RANGE: Record<GroupStagePacing, { min: number; max: number }> = {
  slow: { min: 15, max: 45 },
  normal: { min: 6, max: 20 },
  fast: { min: 3, max: 10 },
}

export type CompiledScriptDraft = {
  slotId: string
  speakerLabel: string
  text: string
  delaySec: number
  trigger: GroupStageLineTrigger
  note: string
}

const fetchRemoteJson = async <T>(
  hostStore: HostStore,
  hostId: string,
  hostLabel: string,
  path: string
): Promise<T> => {
  const host = hostStore.getRemoteHostById(hostId)
  if (!host) {
    throw new PublicOperationError(
      404,
      `目标主机不存在：${hostLabel} (${hostId})`
    )
  }
  const targetUrl = buildProxyTargetUrl(host.host, host.port, path)
  const { response } = await fetchHostWithRelay(hostStore, targetUrl, {
    method: "GET",
    timeoutMs: 10_000,
  })
  if (!response.ok) {
    throw new PublicOperationError(
      500,
      `读取 ${hostLabel} 角色配置失败（HTTP ${response.status}）`
    )
  }
  return (await response.json()) as T
}

export const resolveSlotPersonas = async (
  slots: GroupStageSlot[],
  hostStore: HostStore
): Promise<Map<string, AiPersona | null>> => {
  const result = new Map<string, AiPersona | null>()
  const remotePersonasCache = new Map<string, Map<string, AiPersona>>()
  const remoteLinuxQqCache = new Map<string, Map<string, string>>()

  const getRemotePersonaMap = async (
    hostId: string,
    hostLabel: string
  ): Promise<Map<string, AiPersona>> => {
    const cached = remotePersonasCache.get(hostId)
    if (cached) return cached
    const data = await fetchRemoteJson<AiPersonaList>(
      hostStore,
      hostId,
      hostLabel,
      ApiPath.aiPersonas
    )
    const map = new Map(data.personas.map((persona) => [persona.id, persona]))
    remotePersonasCache.set(hostId, map)
    return map
  }

  const getRemoteLinuxQqPersonaMap = async (
    hostId: string,
    hostLabel: string
  ): Promise<Map<string, string>> => {
    const cached = remoteLinuxQqCache.get(hostId)
    if (cached) return cached
    const data = await fetchRemoteJson<LinuxQqInstancesResponse>(
      hostStore,
      hostId,
      hostLabel,
      ApiPath.linuxQqInstances
    )
    const map = new Map(
      data.instances.map((inst) => [inst.name, inst.aiPersonaId.trim()])
    )
    remoteLinuxQqCache.set(hostId, map)
    return map
  }

  for (const slot of slots) {
    if (slot.kind === "android") {
      result.set(slot.id, null)
      continue
    }

    if (slot.hostId === LOCAL_HOST_ID) {
      const personaId =
        slot.kind === "linux-qq"
          ? getLinuxQqStore().getMeta(slot.instanceName).aiPersonaId.trim()
          : getNapcatStore().getSettings(slot.instanceName).aiPersonaId.trim()
      result.set(slot.id, personaId ? getAiPersona(personaId) : null)
      continue
    }

    let personaId = ""
    if (slot.kind === "linux-qq") {
      const map = await getRemoteLinuxQqPersonaMap(slot.hostId, slot.hostLabel)
      personaId = map.get(slot.instanceName) ?? ""
    } else {
      const settings = await fetchRemoteJson<NapcatSettings>(
        hostStore,
        slot.hostId,
        slot.hostLabel,
        `${ApiPath.napcatSettings}?instance=${encodeURIComponent(slot.instanceName)}`
      )
      personaId = settings.aiPersonaId.trim()
    }

    if (!personaId) {
      result.set(slot.id, null)
      continue
    }
    const personaMap = await getRemotePersonaMap(slot.hostId, slot.hostLabel)
    result.set(slot.id, personaMap.get(personaId) ?? null)
  }

  return result
}

export const buildCompilerPrompts = ({
  scene,
  existingLines,
  mode,
  personaBySlotId,
}: {
  scene: GroupStageScene
  existingLines: GroupStageLine[]
  mode: "replace" | "append"
  personaBySlotId?: ReadonlyMap<
    string,
    Pick<
      AiPersona,
      "name" | "badge" | "tagline" | "catchphrases" | "stylePrompt"
    > | null
  >
}): { systemPrompt: string; userPrompt: string } => {
  const range = PACING_RANGE[scene.pacing]
  const castDescriptions = scene.slots.map((slot, index) => {
    const label = getSlotSpeakerLabel(slot)
    const persona = personaBySlotId?.get(slot.id) ?? null
    const kindLabel =
      slot.kind === "napcat"
        ? "QQ机器人"
        : slot.kind === "linux-qq"
          ? "Linux QQ"
          : "真机QQ"
    const bits: string[] = [
      `${index + 1}. slotId="${slot.id}" | 显示名="${label}" | 类型=${kindLabel}`,
    ]
    if (slot.roleHint.trim()) bits.push(`角色定位=${slot.roleHint.trim()}`)
    if (persona) {
      bits.push(
        `人设=${persona.name}${persona.badge ? `（${persona.badge}）` : ""}`
      )
      if (persona.tagline) bits.push(`简介=${persona.tagline}`)
      if (persona.catchphrases.length > 0) {
        bits.push(`口头禅=${persona.catchphrases.slice(0, 4).join("、")}`)
      }
      bits.push(`说话风格=${persona.stylePrompt.trim().slice(0, 300)}`)
    }
    return bits.join(" | ")
  })

  const systemPrompt = [
    "你是资深 QQ 群聊冷启动与多角色互动编剧。你的任务是把用户提供的杂乱素材（可能来自其他群聊天记录、碎片想法或多个话题），编排成自然、像真人聊天、节奏有呼吸感的多人对话剧本。",
    "写作要求：",
    "- 每句都要短、口语化、像真实 QQ 群消息，避免长篇大论和明显的营销/AI 味。",
    "- 不同角色要有鲜明语气差异，严格按给出的 slotId 分配发言人，让所有参演账号尽量轮流互动、接话、吐槽或补充细节。",
    "- 第一句 delaySec 通常为 0；其余句的 delaySec 根据节奏控制在合理范围，停顿自然。",
    '- 仅在特别适合人工观察群友反应再继续的节点把 trigger 设为 "manual"，其余设为 "after_prev"。',
    "- 严格只输出 JSON 对象，不要 Markdown 代码块，不要任何多余解释。格式如下：",
    '{"lines":[{"slotId":"...","text":"...","delaySec":8,"trigger":"after_prev","note":"可选简短说明"}]}',
  ].join("\n")

  const parts: string[] = [
    `参演账号列表（slotId 必须严格从此列表选择）：\n${castDescriptions.join("\n")}`,
    `目标句数：约 ${scene.targetTurns} 句`,
    `节奏偏好：${scene.pacing}（后续句 delaySec 建议 ${range.min}~${range.max} 秒）`,
  ]
  if (scene.targetGroupName.trim()) {
    parts.push(`目标群聊：${scene.targetGroupName.trim()}`)
  }
  if (scene.styleNotes.trim()) {
    parts.push(`氛围与要求：\n${scene.styleNotes.trim()}`)
  }
  if (scene.rawMaterial.trim()) {
    parts.push(
      `参考素材（可能较杂乱，请提炼并自然展开）：\n${scene.rawMaterial.trim()}`
    )
  }
  if (mode === "append" && existingLines.length > 0) {
    const tail = existingLines
      .slice(-12)
      .map((line) => `${line.speakerLabel} (${line.slotId}): ${line.text}`)
      .join("\n")
    parts.push(`已有剧本末尾（请自然续写下一段互动）：\n${tail}`)
  }
  parts.push(
    `请直接输出包含 ${scene.targetTurns} 条左右台词的 JSON 对象 {"lines":[...]}`
  )

  return { systemPrompt, userPrompt: parts.join("\n\n") }
}

const cleanLineText = (raw: string): string =>
  raw
    .trim()
    .replace(/^["“]|["”]$/g, "")
    .trim()

export const parseCompiledScript = (
  raw: string,
  slots: GroupStageSlot[],
  pacing: GroupStagePacing
): CompiledScriptDraft[] => {
  const trimmed = raw.trim()
  if (!trimmed) return []

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim()

  const candidates = [withoutFence]
  const objStart = withoutFence.indexOf("{")
  const objEnd = withoutFence.lastIndexOf("}")
  if (objStart !== -1 && objEnd > objStart) {
    candidates.push(withoutFence.slice(objStart, objEnd + 1))
  }

  let parsedLines: unknown[] | null = null
  for (const snippet of candidates) {
    try {
      const parsed = JSON.parse(snippet) as unknown
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Array.isArray((parsed as { lines?: unknown }).lines)
      ) {
        parsedLines = (parsed as { lines: unknown[] }).lines
        break
      }
    } catch {
      // 继续尝试截取对象片段
    }
  }

  if (!parsedLines || slots.length === 0) return []

  const slotMap = new Map(slots.map((slot) => [slot.id, slot]))
  const range = PACING_RANGE[pacing]
  const drafts: CompiledScriptDraft[] = []

  parsedLines.forEach((item, idx) => {
    if (!item || typeof item !== "object") return
    const record = item as {
      slotId?: unknown
      text?: unknown
      delaySec?: unknown
      trigger?: unknown
      note?: unknown
    }
    const text =
      typeof record.text === "string" ? cleanLineText(record.text) : ""
    if (!text) return
    const requestedSlotId =
      typeof record.slotId === "string" ? record.slotId.trim() : ""
    const slot = slotMap.get(requestedSlotId) ?? slots[idx % slots.length]
    const rawDelay = Number(record.delaySec)
    const fallbackDelay =
      drafts.length === 0 ? 0 : Math.round((range.min + range.max) / 2)
    const delaySec = Number.isFinite(rawDelay)
      ? Math.max(0, Math.min(600, Math.round(rawDelay)))
      : fallbackDelay
    const trigger: GroupStageLineTrigger =
      record.trigger === "manual" ? "manual" : "after_prev"
    const note =
      typeof record.note === "string" ? record.note.trim().slice(0, 200) : ""

    drafts.push({
      slotId: slot.id,
      speakerLabel: getSlotSpeakerLabel(slot),
      text,
      delaySec,
      trigger,
      note,
    })
  })

  return drafts.slice(0, 40)
}

const extractStreamText = (event: unknown): string => {
  if (!event || typeof event !== "object") return ""
  const item = event as { type?: string; delta?: string }
  return item.type === "text_delta" && typeof item.delta === "string"
    ? item.delta
    : ""
}

const extractFinalError = (event: unknown): string | null => {
  if (!event || typeof event !== "object") return null
  const item = event as { type?: string; error?: { errorMessage?: string } }
  if (item.type === "error") {
    return item.error?.errorMessage || "模型调用失败"
  }
  return null
}

export const compileGroupStageLines = async ({
  scene,
  existingLines,
  mode,
  hostStore,
}: {
  scene: GroupStageScene
  existingLines: GroupStageLine[]
  mode: "replace" | "append"
  hostStore: HostStore
}): Promise<CompiledScriptDraft[]> => {
  if (scene.slots.length === 0) {
    throw new PublicOperationError(
      409,
      "请先添加至少一个参演账号（机器人或真机）"
    )
  }
  if (!scene.providerId.trim() || !scene.modelId.trim()) {
    throw new PublicOperationError(
      409,
      "请先在「素材与演员」中选择一个 Pi 模型"
    )
  }
  if (!scene.rawMaterial.trim() && !scene.styleNotes.trim()) {
    throw new PublicOperationError(409, "请先填写参考素材或氛围要求")
  }

  const personaBySlotId = await resolveSlotPersonas(scene.slots, hostStore)
  const { systemPrompt, userPrompt } = buildCompilerPrompts({
    scene,
    existingLines,
    mode,
    personaBySlotId,
  })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let output = ""
  try {
    const runtime = await createAssistantModelRuntime(controller.signal)
    const model = runtime.getModel(scene.providerId, scene.modelId)
    if (!model) {
      throw new PublicOperationError(
        404,
        `Pi 模型配置中未找到 ${scene.providerId} / ${scene.modelId}`
      )
    }
    const rawThinking = scene.thinkingLevel.trim()
    const selected =
      rawThinking === "off" ? { ...model, reasoning: false } : model
    const reasoningLevel =
      rawThinking &&
      rawThinking !== "off" &&
      rawThinking !== "__default__" &&
      ["minimal", "low", "medium", "high", "xhigh"].includes(rawThinking)
        ? (rawThinking as "minimal" | "low" | "medium" | "high" | "xhigh")
        : undefined
    const maxTokens = Math.min(4096, model.maxTokens || 4096)
    const stream = runtime.streamSimple(
      selected,
      {
        systemPrompt,
        messages: [
          { role: "user", content: userPrompt, timestamp: Date.now() },
        ],
      },
      {
        maxTokens,
        ...(reasoningLevel ? { reasoning: reasoningLevel } : {}),
        signal: controller.signal,
      }
    )
    for await (const event of stream) {
      const err = extractFinalError(event)
      if (err) {
        throw new PublicOperationError(500, `AI 编剧失败：${err}`)
      }
      output += extractStreamText(event)
    }
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `AI 编剧失败：${detail}`)
  } finally {
    clearTimeout(timer)
  }

  const drafts = parseCompiledScript(output, scene.slots, scene.pacing)
  if (drafts.length === 0) {
    throw new PublicOperationError(500, "AI 未生成有效的剧本 JSON，请重试")
  }
  return drafts
}
