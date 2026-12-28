export type DefaultMemeSeed = {
  id: string
  label: string
  description: string
  tags: string[]
  bg: string
  fg: string
  accent: string
  big: string
  sub: string
}

/**
 * 预置 18 张清爽 SVG 经典群聊梗图贴纸：
 * 开箱即用；用户随时可以手动上传真实图片并写使用描述，AI 会按描述与标签选用。
 */
export const DEFAULT_MEME_SEEDS: readonly DefaultMemeSeed[] = [
  {
    id: "meme-question",
    label: "满头问号",
    description: "听到离谱发言、看不懂对方在说啥或觉得槽点太大时甩出去",
    tags: ["问号", "离谱", "看不懂", "质疑"],
    bg: "#fef3c7",
    fg: "#92400e",
    accent: "#f59e0b",
    big: "？？？",
    sub: "何意味",
  },
  {
    id: "meme-melon",
    label: "吃瓜围观",
    description: "群里有人拌嘴、出新八卦、看热闹不嫌事大时发",
    tags: ["吃瓜", "围观", "八卦", "看戏"],
    bg: "#dcfce7",
    fg: "#166534",
    accent: "#22c55e",
    big: "🍉",
    sub: "前排吃瓜",
  },
  {
    id: "meme-doge",
    label: "狗头保命",
    description: "开玩笑吐槽、说大实话怕挨打、阴阳怪气一下但不想真吵架时用",
    tags: ["狗头", "旺柴", "玩笑", "反串"],
    bg: "#ffedd5",
    fg: "#9a3412",
    accent: "#f97316",
    big: "🐶",
    sub: "狗头保命",
  },
  {
    id: "meme-lol",
    label: "笑死我了",
    description: "被梗逗乐、看到离谱翻车现场、纯粹捧场大笑时发",
    tags: ["笑死", "乐", "捧场", "好玩"],
    bg: "#fef9c3",
    fg: "#854d0e",
    accent: "#eab308",
    big: "🤣",
    sub: "绷不住了",
  },
  {
    id: "meme-poor",
    label: "穷学生流泪",
    description: "看到别人晒账单/高价订阅/有米生活时自嘲哭穷",
    tags: ["哭穷", "学生", "羡慕", "流泪"],
    bg: "#dbeafe",
    fg: "#1e40af",
    accent: "#3b82f6",
    big: "😭",
    sub: "穷到吃土",
  },
  {
    id: "meme-v50",
    label: "v我50",
    description: "群友晒羊毛、发财、要请客，或者被质疑是 AI 时顺坡自黑要钱",
    tags: ["v我50", "玩梗", "自黑", "请客"],
    bg: "#fee2e2",
    fg: "#991b1b",
    accent: "#ef4444",
    big: "¥50",
    sub: "v我看看实力",
  },
  {
    id: "meme-502",
    label: "502 炸缸",
    description: "中转站挂了、接口报错、服务重置、代码翻车崩溃时发",
    tags: ["502", "报错", "崩了", "运维"],
    bg: "#f3e8ff",
    fg: "#6b21a8",
    accent: "#a855f7",
    big: "502",
    sub: "又炸缸了",
  },
  {
    id: "meme-fish",
    label: "带薪摸鱼",
    description: "上班摸鱼水群、下班不想动、拖延懒得干活时发",
    tags: ["摸鱼", "上班", "打工人", "摆烂"],
    bg: "#cffafe",
    fg: "#155e75",
    accent: "#06b6d4",
    big: "🐟",
    sub: "摸10分钟鱼",
  },
  {
    id: "meme-speechless",
    label: "无语捂脸",
    description: "遇到低级失误、离谱操作、或者自己刚发现踩了蠢坑时发",
    tags: ["无语", "捂脸", "翻车", "尴尬"],
    bg: "#f1f5f9",
    fg: "#334155",
    accent: "#64748b",
    big: "🤦",
    sub: "这也能行",
  },
  {
    id: "meme-frown",
    label: "皱眉瞅瞅",
    description:
      "克制地表示疑惑、准备去看下日志/查下情况、或轻度羡慕有钱人时用",
    tags: ["皱眉", "疑惑", "排查", "克制"],
    bg: "#ccfbf1",
    fg: "#115e59",
    accent: "#14b8a6",
    big: "🤨",
    sub: "我瞅瞅",
  },
  {
    id: "meme-charge",
    label: "冲冲冲",
    description: "遇到好羊毛、免费额度、限时活动、值得尝试的新工具时喊大家上",
    tags: ["冲", "羊毛", "免费", "安利"],
    bg: "#ffe4e6",
    fg: "#9f1239",
    accent: "#f43f5e",
    big: "🚀",
    sub: "速冲别等",
  },
  {
    id: "meme-learned",
    label: "学到了",
    description: "听完群友分享的踩坑经验或新知识点，觉得真有用时回一张",
    tags: ["学到了", "干货", "感谢", "点赞"],
    bg: "#ecfccb",
    fg: "#3f6212",
    accent: "#84cc16",
    big: "🧠",
    sub: "涨知识了",
  },
  {
    id: "meme-sleep",
    label: "困成狗睡了",
    description: "太晚犯困、准备下线睡觉、不想继续接复杂话题时发",
    tags: ["睡觉", "困", "晚安", "下线"],
    bg: "#e0e7ff",
    fg: "#3730a3",
    accent: "#6366f1",
    big: "😴",
    sub: "先睡了勿扰",
  },
  {
    id: "meme-bro",
    label: "真香/666",
    description: "夸群友牛逼、佩服大佬整出好活、或者嘴上嫌弃结果真香时发",
    tags: ["666", "牛逼", "夸赞", "真香"],
    bg: "#fce7f3",
    fg: "#9d174d",
    accent: "#ec4899",
    big: "666",
    sub: "还是你牛",
  },
  {
    id: "meme-plus1",
    label: "我也一样",
    description: "遇到同样报错、同样穷、同样想吐槽但懒得打字时直接跟队形",
    tags: ["+1", "同感", "共鸣", "复读"],
    bg: "#e2e8f0",
    fg: "#1e293b",
    accent: "#475569",
    big: "+1",
    sub: "同求别骂了",
  },
  {
    id: "meme-lazy",
    label: "懒得算了",
    description:
      "被要求算复杂题、背圆周率、写长文、或干普通人懒得干的事时糊弄过去",
    tags: ["懒得", "摆烂", "拒绝", "算了"],
    bg: "#f5f5f4",
    fg: "#44403c",
    accent: "#78716c",
    big: "🫡",
    sub: "懒得动脑",
  },
  {
    id: "meme-envy",
    label: "我恨有钱人",
    description: "看到群友买顶配卡、开最贵订阅、出手阔绰时酸一下捧个场",
    tags: ["羡慕", "有钱人", "酸", "捧场"],
    bg: "#fde68a",
    fg: "#78350f",
    accent: "#d97706",
    big: "😤",
    sub: "我恨有钱人",
  },
  {
    id: "meme-check",
    label: "这就去查",
    description: "遇到自己不确定但觉得有意思的问题，表示马上去搜一下/试试看",
    tags: ["查一下", "搜索", "现学", "试试"],
    bg: "#dbeafe",
    fg: "#1d4ed8",
    accent: "#2563eb",
    big: "🔍",
    sub: "等我搜下",
  },
]

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

/** 生成风格统一、体积极小、手机/暗色模式都清晰可读的梗图 SVG。 */
export const renderMemeSvg = (seed: DefaultMemeSeed): string => {
  const bigFont = seed.big.length >= 4 ? 38 : seed.big.length >= 3 ? 44 : 58
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180">
  <rect x="6" y="6" width="168" height="168" rx="28" fill="${seed.bg}" stroke="${seed.accent}" stroke-width="5"/>
  <text x="90" y="96" text-anchor="middle" dominant-baseline="middle" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Apple Color Emoji', sans-serif" font-size="${bigFont}" font-weight="800" fill="${seed.fg}">${escapeXml(seed.big)}</text>
  <rect x="20" y="128" width="140" height="32" rx="16" fill="${seed.accent}" opacity="0.16"/>
  <text x="90" y="145" text-anchor="middle" dominant-baseline="middle" font-family="-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif" font-size="16" font-weight="700" fill="${seed.fg}">${escapeXml(seed.sub)}</text>
</svg>
`
}
