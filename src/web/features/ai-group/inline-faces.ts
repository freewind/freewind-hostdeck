/**
 * 微信与 QQ 群聊实测高频内嵌表情映射（源自 messages.db / qq-messages.db 统计 Top 45）。
 * 渲染时把 `[旺柴]` 等文本转成直观图标并保留原名 title；发送时仍传原始 token，
 * 与 AI 模型输出及真实聊天记录保持一致。
 */
export const INLINE_FACE_MAP: Record<string, string> = {
  "[旺柴]": "🐕",
  "[捂脸]": "🤦",
  "[皱眉]": "🤨",
  "[破涕为笑]": "😂",
  "[流泪]": "😭",
  "[吃瓜]": "🍉",
  "[强]": "👍",
  "[憨笑]": "😄",
  "[奸笑]": "😏",
  "[呲牙]": "😁",
  "[可怜]": "🥺",
  "[发呆]": "😳",
  "[坏笑]": "😈",
  "[色]": "😍",
  "[抠鼻]": "🤷",
  "[合十]": "🙏",
  "[抱拳]": "🙏",
  "[嘿哈]": "😎",
  "[机智]": "🤓",
  "[撇嘴]": "😒",
  "[恐惧]": "😱",
  "[哇]": "🤩",
  "[愉快]": "🙂",
  "[尴尬]": "😅",
  "[发怒]": "😡",
  "[偷笑]": "🤭",
  "[微笑]": "🙂",
  "[擦汗]": "😓",
  "[裂开]": "🫠",
  "[666]": "🤙",
  "[让我看看]": "👀",
  "[苦涩]": "😖",
  "[笑脸]": "😊",
  "[发抖]": "🥶",
  "[社会社会]": "🫡",
  "[OK]": "👌",
  "[叹气]": "😮‍💨",
  "[害羞]": "😳",
  "[睡]": "😴",
  "[心碎]": "💔",
  "[阴险]": "😏",
  "[疑问]": "❓",
  "[玫瑰]": "🌹",
  "[爱心]": "❤️",
  "[囧]": "😕",
  "[骷髅]": "💀",
  "[刀]": "🔪",
  "[好的]": "👌",
}

const FACE_TOKEN_RE = /(\[[^\]]{1,5}\])/g

export type TextSegment =
  | { type: "text"; value: string; offset: number }
  | { type: "face"; value: string; raw: string; offset: number }

/** 将文本中的 `[旺柴]` 等微信内嵌表情拆出来，供消息气泡渲染成干净图标。 */
export const splitInlineFaces = (input: string): TextSegment[] => {
  if (!input) return []
  const parts = input.split(FACE_TOKEN_RE)
  const out: TextSegment[] = []
  let offset = 0
  for (const part of parts) {
    if (!part) continue
    const mapped = INLINE_FACE_MAP[part]
    if (mapped) {
      out.push({ type: "face", value: mapped, raw: part, offset })
    } else {
      out.push({ type: "text", value: part, offset })
    }
    offset += part.length
  }
  return out
}

/** 输入栏快捷表情：按真实两群使用频次排序（微信内嵌 + QQ 高频 emoji）。 */
export const QUICK_INLINE_FACES: readonly {
  token: string
  icon: string
  label: string
}[] = [
  { token: "[旺柴]", icon: "🐕", label: "旺柴（柴犬狗头）" },
  { token: "[捂脸]", icon: "🤦", label: "捂脸" },
  { token: "[皱眉]", icon: "🤨", label: "皱眉" },
  { token: "[破涕为笑]", icon: "😂", label: "破涕为笑" },
  { token: "[流泪]", icon: "😭", label: "流泪" },
  { token: "[吃瓜]", icon: "🍉", label: "吃瓜" },
  { token: "[强]", icon: "👍", label: "强" },
  { token: "[憨笑]", icon: "😄", label: "憨笑" },
  { token: "[奸笑]", icon: "😏", label: "奸笑" },
  { token: "[呲牙]", icon: "😁", label: "呲牙" },
  { token: "[可怜]", icon: "🥺", label: "可怜" },
  { token: "[发呆]", icon: "😳", label: "发呆" },
  { token: "[抠鼻]", icon: "🤷", label: "抠鼻" },
  { token: "[裂开]", icon: "🫠", label: "裂开" },
  { token: "[让我看看]", icon: "👀", label: "让我看看" },
  { token: "[苦涩]", icon: "😖", label: "苦涩" },
  { token: "[社会社会]", icon: "🫡", label: "社会社会" },
  { token: "[疑问]", icon: "❓", label: "疑问" },
  { token: "😌", icon: "😌", label: "QQ高频" },
  { token: "😡", icon: "😡", label: "QQ高频" },
  { token: "🥵", icon: "🥵", label: "QQ高频" },
  { token: "🤔", icon: "🤔", label: "思考" },
  { token: "😋", icon: "😋", label: "美味" },
]
