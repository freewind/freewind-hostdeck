import type { AiPersona } from "@shared/api-contract"

export type BuildPersonaPromptOptions = {
  /** 调用场景说明（如 AI 助手对话、QQ 机器人回复等）。 */
  sceneHeader?: string
  /** 仅作用于当前调用实例的补充提示词。 */
  supplementPrompt?: string
}

/**
 * 将「AI 角色定义」组合为可直接注入单聊/机器人场景的 system prompt。
 * 不混入 AI 群聊专用的 JSON 输出协议与每日上限等群聊运行态规则。
 */
export const buildPersonaSystemPrompt = (
  persona: AiPersona,
  options?: BuildPersonaPromptOptions
): string => {
  const sections: string[] = []

  if (options?.sceneHeader?.trim()) {
    sections.push(options.sceneHeader.trim())
  }

  const profileLines: string[] = [`角色名称：${persona.name}`]
  if (persona.badge) profileLines.push(`标签：${persona.badge}`)
  if (persona.tagline) profileLines.push(`简介：${persona.tagline}`)
  const identityParts = [
    persona.gender,
    `${persona.age} 岁`,
    persona.city,
    persona.occupation,
  ].filter(Boolean)
  if (identityParts.length > 0) {
    profileLines.push(`基础设定：${identityParts.join(" · ")}`)
  }
  if (persona.privacyStyle) {
    profileLines.push(`隐私习惯：${persona.privacyStyle}`)
  }

  sections.push(
    persona.stylePrompt.trim(),
    `## 角色设定\n${profileLines.map((line) => `- ${line}`).join("\n")}`
  )

  const styleLines: string[] = []
  if (persona.strengths.length > 0) {
    styleLines.push(`- 特长：${persona.strengths.join("、")}`)
  }
  if (persona.hobbies.length > 0) {
    styleLines.push(`- 爱好：${persona.hobbies.join("、")}`)
  }
  if (persona.known.length > 0) {
    styleLines.push(`- 擅长领域：${persona.known.join("、")}`)
  }
  if (persona.blindSpots.length > 0) {
    styleLines.push(`- 盲区（不懂别硬装）：${persona.blindSpots.join("、")}`)
  }
  if (persona.catchphrases.length > 0) {
    styleLines.push(`- 常用口头禅：${persona.catchphrases.join("、")}`)
  }
  if (persona.inlineFaceHint) {
    styleLines.push(`- 表情风格：${persona.inlineFaceHint}`)
  }
  if (persona.antiBaitHint) {
    styleLines.push(`- 被试探是不是 AI 时的常见挡法：${persona.antiBaitHint}`)
  }
  if (persona.examples.length > 0) {
    styleLines.push(
      `- 说话样例（仅学语气节奏，勿照抄）：\n${persona.examples
        .map((example) => `  - ${example}`)
        .join("\n")}`
    )
  }
  if (styleLines.length > 0) {
    sections.push(`## 知识边界与表达习惯\n${styleLines.join("\n")}`)
  }

  if (options?.supplementPrompt?.trim()) {
    sections.push(`## 补充提示词\n${options.supplementPrompt.trim()}`)
  }

  return sections.filter(Boolean).join("\n\n")
}
