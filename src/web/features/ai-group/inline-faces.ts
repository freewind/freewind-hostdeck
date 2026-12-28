/** 微信常见内嵌文字表情映射到可视化 Emoji，避免在网页上显示干巴巴的方括号。 */
const INLINE_FACE_MAP: Record<string, string> = {
  "[旺柴]": "🐶",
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
  "[疑问]": "❓",
  "[擦汗]": "😓",
  "[骷髅]": "💀",
  "[刀]": "🔪",
  "[心碎]": "💔",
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

export const QUICK_INLINE_FACES = [
  "[旺柴]",
  "[捂脸]",
  "[皱眉]",
  "[破涕为笑]",
  "[流泪]",
  "[吃瓜]",
  "[发呆]",
  "[奸笑]",
] as const
