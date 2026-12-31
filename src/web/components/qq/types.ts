import type { ReactNode } from "react"

export type QqChatKind = "private" | "group" | "unknown"

export type QqBadgeVariant =
  | "default"
  | "secondary"
  | "outline"
  | "destructive"
  | "info"

export type QqIdentity = {
  title: string
  /** 可选账号标识（如 QQ 号），紧跟标题后展示。 */
  idLabel?: string | null
  subtitle?: string | null
  avatarUrl?: string | null
  avatarFallbackIcon?: ReactNode
  statusLabel?: string | null
  statusVariant?: QqBadgeVariant
  hostLabel?: string | null
  /** 自定义主机标识节点（用于复用 HostDisplay 等包含图标/离线态的组件）。 */
  hostNode?: ReactNode
}

export type QqTarget = {
  /** 列表唯一键：有 QQ/群号时用 `kind:id`，无可靠 ID 时用 `kind:name` 或 `name`。 */
  key: string
  kind: QqChatKind
  name: string
  /** 可选账号/群号标识（如 QQ 号、群号），紧跟名称后展示。 */
  idLabel?: string | null
  /** 可选副信息（如 QQ 号、群人数、分组名、在线状态）。 */
  meta?: string | null
  /** 下拉输入框显示与筛选用的完整文案，默认自动拼接。 */
  label?: string
  avatarUrl?: string | null
  preview?: string | null
  lastTime?: string | null
  /** 徽章文案（如「本人」「已归档」「在线」）。 */
  badge?: string | null
  badgeVariant?: QqBadgeVariant
  /** 是否属于当前账号本人（用于额外高亮展示）。 */
  isSelf?: boolean
  /** 最近会话或实时在线来源标记，未设置时视为普通项。 */
  live?: boolean
}

export type QqMessage = {
  id: string
  senderName: string
  senderAvatar?: string | null
  isSelf: boolean
  text: string
  /** 日期分组标签（如 `2026/12/31`），有值且相邻不同时渲染居中日期条。 */
  dateLabel?: string | null
  /** 时间展示文本（如 `12:45` 或 `12/31 12:45:03`）。 */
  timeLabel?: string | null
  /** 刚发出尚未完成后端同步的乐观消息态。 */
  pending?: boolean
}

export type QqEncodedImage = {
  /** 后端约定的图片载荷（`base64://...`、`data:image/...` 或 `http(s)://...`）。 */
  source: string
  /** 供浏览器 `<img>` 预览的地址。 */
  previewUrl: string
  /** 文件名或 URL 摘要。 */
  label: string
}

export type QqComposerReplyQuote = {
  id: string
  senderName: string
  text: string
}

export type QqComposerMentionCandidate = {
  id: string
  name: string
  subtitle?: string
  avatarUrl?: string | null
}

export type QqComposerSendContext = {
  senderName: string
  senderAvatar?: string | null
  senderFallbackText?: string
  senderFallbackIcon?: ReactNode
  targetLabel: string
}

export type QqCapabilities = {
  contacts?: boolean
  remoteSearch?: boolean
  emoji?: boolean
  images?: boolean
  imageUrl?: boolean
  reply?: boolean
  recall?: boolean
  mentions?: boolean
  aiSuggest?: boolean
  historySync?: boolean
  loadOlder?: boolean
}
