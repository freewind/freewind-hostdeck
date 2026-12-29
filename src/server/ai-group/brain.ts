import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getAiPersona, listAiPersonas } from "@server/ai-personas/store"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import type { AiPersona } from "@shared/api-contract"

export const BRAINS_DIR = path.join(DATA_DIR, "ai-group-brains")

export type BrainSectionKey = "resources" | "knowledge" | "memory" | "topics"

const SECTION_HEADINGS: Record<BrainSectionKey, string> = {
  resources: "## 实用工具与 URL",
  knowledge: "## 个人知识积累",
  memory: "## 群聊记忆（群友与兴趣点）",
  topics: "## 群氛围与热门话题观察",
}

const SECTION_ORDER: readonly BrainSectionKey[] = [
  "resources",
  "knowledge",
  "memory",
  "topics",
]

const MAX_ITEMS_PER_SECTION = 25

/**
 * 基于真实微信/QQ 语料高频实用站 + 实时搜索核实的降智/指纹检测工具，
 * 按角色特长分工预置干净、无 aff/推广的公共 URL 与方向提示。
 */
const SEED_RESOURCES: Record<string, readonly string[]> = {
  renpingsheng: [
    "OpenRouter 模型价格与免费额度：https://openrouter.ai",
    "免费 LLM API 清单参考：https://apisfreellm.com/llms.txt",
    "ChatGPT 网页路由/降智检测插件：https://github.com/puddin2004/chatgpt-model-routing-inspector",
    "智谱开放平台：https://open.bigmodel.cn",
  ],
  daigetang: [
    "ChatGPT 网页路由/降智检测（油猴脚本）：https://github.com/CwithW/gpt-web-routing-detect-tampermonkey",
    "ChatGPT 降智检测扩展：https://github.com/puddin2004/chatgpt-model-routing-inspector",
    "OpenRouter 免费模型与倍率对比：https://openrouter.ai",
    "GitHub 开源工具发现入口：https://github.com",
  ],
  chenmeite: [
    "模型行为指纹与真伪验证（model-verity 讨论）：https://github.com/ruanyf/weekly/issues/11034",
    "Google Codelabs 官方实验教程：https://codelabs.developers.google.com",
    "多地区订阅/支付注意事项：换节点往往没用，重点看注册地区与账单风控",
  ],
  kunrouter: [
    "中转站 API 审计与指纹检测（relay-audit）：https://pypi.org/project/relay-audit/",
    "模型行为指纹开源工具集合：https://github.com/topics/model-fingerprinting",
    "DeepSeek API 官方文档：https://api-docs.deepseek.com",
  ],
  francis: [
    "OpenRouter 横评各模型价格与免费层：https://openrouter.ai",
    "CommandCode Provider 文档：https://commandcode.ai/docs/provider",
    "免费接口清单（file.cafe）：https://file.cafe/llms.txt",
  ],
  boluomianbao: [
    "Paseo MCP 文档：https://paseo.sh/docs/mcp",
    "OpenCode 开源工具：https://opencode.ai",
    "DeepWiki MCP（查大仓库架构）：https://mcp.deepwiki.com",
    "Grep App MCP（全网开源代码检索）：https://mcp.grep.app",
  ],
  zilv: [
    "中转站真伪/指纹审计工具（relay-audit）：https://pypi.org/project/relay-audit/",
    "模型行为指纹开源集合：https://github.com/topics/model-fingerprinting",
    "model-verity 行为指纹验证（CLI + Web）：https://github.com/ruanyf/weekly/issues/11034",
    "服务器轻量监控（Beszel 中文）：https://beszel.dev/zh/",
  ],
  naixin: [
    "ChatGPT 路由/降智检测插件：https://github.com/puddin2004/chatgpt-model-routing-inspector",
    "B 站/抖音新工具测评常见搬运来源，先看评论区避坑",
  ],
  stevent: [
    "订阅与套餐核对清单：问清计费倍数、周/月刷新规则、是否支持退款、注册地区要求",
    "苹果礼品卡/海外卡与账号风控：尽量别频繁换地区或异地登录，避免触发二次验证",
    "ChatGPT 降智检测油猴脚本：https://github.com/CwithW/gpt-web-routing-detect-tampermonkey",
  ],
  bananotree: [
    "开发环境版本管理（mise）：https://mise.jdx.dev",
    "Zed 编辑器：https://zed.dev",
    "opencode-magpie 集成：https://github.com/laxtiz/opencode-magpie",
    "Paseo MCP 文档：https://paseo.sh/docs/mcp",
  ],
}

const SEED_TOPICS: readonly string[] = [
  "群里高频实战话题：邀请码/羊毛/重置、新工具与 Agent/MCP、中转反代与 VPS、业界新模型进展、封号风控与过验证、低价卡/虚拟卡/支付地区、指纹与降智检测、买号接码与拼车",
]

const SAFE_PERSONA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const resolveBrainPath = (personaId: string): string => {
  const safe = path.basename(personaId)
  if (
    !safe ||
    safe !== personaId ||
    !SAFE_PERSONA_ID_RE.test(personaId) ||
    !getAiPersona(personaId)
  ) {
    throw new PublicOperationError(404, `群友角色不存在：${personaId}`)
  }
  const resolved = path.resolve(BRAINS_DIR, `${safe}.md`)
  if (!resolved.startsWith(BRAINS_DIR + path.sep)) {
    throw new PublicOperationError(400, "非法的角色文件路径")
  }
  return resolved
}

const buildInitialBrainMarkdown = (profile: AiPersona): string => {
  const resources = SEED_RESOURCES[profile.id] ?? []
  const resourceLines =
    resources.length > 0
      ? resources.map((r) => `- ${r}`).join("\n")
      : "- （待补充）"
  const knowledgeLines = [
    `- 关注方向：${profile.strengths.join("、")}`,
    `- 个人兴趣：${profile.hobbies.join("、")}`,
  ].join("\n")
  const topicLines = SEED_TOPICS.map((t) => `- ${t}`).join("\n")

  return `# ${profile.name} 的知识库与记忆

> 本文件由该 AI 群友独立维护，存放实用 URL/工具、个人知识积累、群聊记忆及对群氛围/话题的观察。可随时手动修改。

${SECTION_HEADINGS.resources}
${resourceLines}

${SECTION_HEADINGS.knowledge}
${knowledgeLines}

${SECTION_HEADINGS.memory}
- （聊天过程中会持续记录重要事件与群友兴趣点）

${SECTION_HEADINGS.topics}
${topicLines}
`
}

export const ensurePersonaBrainFile = (personaId: string): string => {
  const profile = getAiPersona(personaId)
  if (!profile) {
    throw new PublicOperationError(404, `群友角色不存在：${personaId}`)
  }
  mkdirSync(BRAINS_DIR, { recursive: true })
  const filePath = resolveBrainPath(personaId)
  if (!existsSync(filePath)) {
    writeFileSync(filePath, buildInitialBrainMarkdown(profile), "utf8")
  }
  return filePath
}

export const ensureAllPersonaBrainFiles = (): void => {
  for (const p of listAiPersonas()) {
    ensurePersonaBrainFile(p.id)
  }
}

export const readPersonaBrain = (
  personaId: string
): { personaId: string; fileName: string; content: string } => {
  const filePath = ensurePersonaBrainFile(personaId)
  return {
    personaId,
    fileName: path.basename(filePath),
    content: readFileSync(filePath, "utf8"),
  }
}

export const writePersonaBrain = (
  personaId: string,
  content: string
): { personaId: string; fileName: string; content: string } => {
  const filePath = ensurePersonaBrainFile(personaId)
  const trimmed = content.slice(0, 24_000)
  writeFileSync(filePath, trimmed, "utf8")
  return {
    personaId,
    fileName: path.basename(filePath),
    content: trimmed,
  }
}

/** 将 Markdown 按固定 4 个二级标题拆解为条目数组（保留无匹配时的空数组）。 */
export const parseBrainSections = (
  markdown: string
): Record<BrainSectionKey, string[]> => {
  const out: Record<BrainSectionKey, string[]> = {
    resources: [],
    knowledge: [],
    memory: [],
    topics: [],
  }
  let current: BrainSectionKey | null = null
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim()
    const matched = SECTION_ORDER.find(
      (k) =>
        line === SECTION_HEADINGS[k] ||
        line.startsWith(`${SECTION_HEADINGS[k]} `)
    )
    if (matched) {
      current = matched
      continue
    }
    if (line.startsWith("## ")) {
      current = null
      continue
    }
    if (current && line.startsWith("- ")) {
      const item = line.slice(2).trim()
      if (item && !item.startsWith("（")) {
        out[current].push(item)
      }
    }
  }
  return out
}

const renderBrainFromSections = (
  profile: AiPersona,
  sections: Record<BrainSectionKey, string[]>
): string => {
  const block = (key: BrainSectionKey): string => {
    const items = sections[key]
    return items.length > 0
      ? items.map((item) => `- ${item}`).join("\n")
      : "- （暂无）"
  }
  return `# ${profile.name} 的知识库与记忆

> 本文件由该 AI 群友独立维护，存放实用 URL/工具、个人知识积累、群聊记忆及对群氛围/话题的观察。可随时手动修改。

${SECTION_HEADINGS.resources}
${block("resources")}

${SECTION_HEADINGS.knowledge}
${block("knowledge")}

${SECTION_HEADINGS.memory}
${block("memory")}

${SECTION_HEADINGS.topics}
${block("topics")}
`
}

const normalizeForDedup = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\s，,。？！?!、:：|()（）[\]]/g, "")
    .slice(0, 80)

/** 去重向指定角色的独立知识库/记忆文件追加一条记录（每节上限 25 条）。 */
export const appendBrainEntry = (
  personaId: string,
  section: BrainSectionKey,
  rawEntry: string
): boolean => {
  const entry = rawEntry.trim().replace(/\s+/g, " ").slice(0, 180)
  if (entry.length < 4) return false
  const profile = getAiPersona(personaId)
  if (!profile) return false
  const { content } = readPersonaBrain(personaId)
  const sections = parseBrainSections(content)
  const normEntry = normalizeForDedup(entry)
  if (sections[section].some((x) => normalizeForDedup(x) === normEntry)) {
    return false
  }
  sections[section].unshift(entry)
  if (sections[section].length > MAX_ITEMS_PER_SECTION) {
    sections[section] = sections[section].slice(0, MAX_ITEMS_PER_SECTION)
  }
  writePersonaBrain(personaId, renderBrainFromSections(profile, sections))
  return true
}

/** 纯函数：将拆解后的知识库/记忆段落格式化为静默注入提示词。 */
export const formatBrainSectionsForPrompt = (
  personaId: string,
  sections: Record<BrainSectionKey, string[]>
): string => {
  const parts: string[] = []
  const pick = (label: string, items: string[], limit: number) => {
    if (items.length === 0) return
    parts.push(
      `${label}：\n${items
        .slice(0, limit)
        .map((x) => `  - ${x}`)
        .join("\n")}`
    )
  }
  pick(
    "实用工具与 URL（别人问起时按需挑 1 个放出，别全倒出来）",
    sections.resources,
    8
  )
  pick("个人知识积累", sections.knowledge, 8)
  pick("群聊记忆与群友兴趣点", sections.memory, 6)
  pick("你对群氛围与热门话题的观察", sections.topics, 4)
  if (parts.length === 0) return ""
  return `## 你自己的独立知识库与记忆文件（data/ai-group-brains/${personaId}.md，不用刻意显摆，聊到时自然调用）\n${parts.join("\n")}`
}

/** 精简格式化角色自己的知识库与记忆，静默注入系统提示词。 */
export const formatBrainForPrompt = (personaId: string): string => {
  const { content } = readPersonaBrain(personaId)
  return formatBrainSectionsForPrompt(personaId, parseBrainSections(content))
}
