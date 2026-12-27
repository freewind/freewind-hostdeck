export const ACCOUNTS_PLATFORM_IDS = [
  "wechat",
  "douyin",
  "xiaohongshu",
  "github",
  "telegram",
  "whatsapp",
] as const

export type AccountPlatformId = (typeof ACCOUNTS_PLATFORM_IDS)[number]

export const ACCOUNT_PLATFORM_STATUSES = [
  "active",
  "attention",
  "restricted",
  "banned",
  "disabled",
] as const

export type AccountPlatformStatus = (typeof ACCOUNT_PLATFORM_STATUSES)[number]

export type AccountPlatformDefinition = {
  id: AccountPlatformId
  name: string
  shortName: string
  description: string
  handleLabel: string
  handlePlaceholder: string
  handleHint: string
  caseInsensitiveHandle: boolean
  normalizeHandle: (raw: string) => string
  validateHandle: (normalized: string) => string | null
  displayNameLabel: string
  displayNamePlaceholder: string
  boundEmailLabel: string
  boundEmailPlaceholder: string
  boundPhoneLabel: string
  boundPhonePlaceholder: string
  securityNoteLabel: string
  securityNotePlaceholder: string
  passwordLabel: string
  passwordHint: string
  officialSignupUrl: string
  officialSignupLabel: string
  signupTips: string[]
  defaultKeepaliveDays: number
  keepalivePresetDays: Array<{ days: number; label: string }>
  services: string[]
  importPlaceholder: string
  importHint: string
}

const isNonEmptyShort = (val: string, label: string): string | null => {
  if (!val) return `请输入${label}`
  if (val.length < 2) return `${label}至少需要 2 个字符`
  if (val.length > 120) return `${label}过长（最多 120 个字符）`
  return null
}

export const ACCOUNT_PLATFORM_CONFIGS: Record<
  AccountPlatformId,
  AccountPlatformDefinition
> = {
  wechat: {
    id: "wechat",
    name: "微信",
    shortName: "微信",
    description:
      "管理自有微信号、绑定手机号、实名/安全设备说明与防风控保活周期。",
    handleLabel: "微信号 / 手机号",
    handlePlaceholder: "如 wxid_xxx / my_wechat / 13800138000",
    handleHint: "建议填自定义微信号，尚未设置时可暂填手机号或 wxid。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim(),
    validateHandle: (val) => isNonEmptyShort(val, "微信号或手机号"),
    displayNameLabel: "微信昵称 / 备注归属",
    displayNamePlaceholder: "如：个人主号 / 工作号 / 家庭小号",
    boundEmailLabel: "绑定邮箱 / QQ 邮箱",
    boundEmailPlaceholder: "可选，如 123456@qq.com",
    boundPhoneLabel: "绑定手机号",
    boundPhonePlaceholder: "如 13800138000",
    securityNoteLabel: "实名 / 安全设备说明",
    securityNotePlaceholder: "如：已实名本人、常驻 iPhone、好友辅助联系人",
    passwordLabel: "登录密码（可选）",
    passwordHint: "微信通常使用手机验证码/扫码登录，密码可留空。",
    officialSignupUrl: "https://weixin.qq.com/",
    officialSignupLabel: "前往微信官网",
    signupTips: [
      "微信新号需在官方手机 App 内使用真实手机号人工完成注册与辅助验证。",
      "建议记录实名主体与常用设备，避免异常切换设备触发安全冻结。",
      "新号前 7–14 天保持正常客户端在线，可降低限制与回收风险。",
    ],
    defaultKeepaliveDays: 14,
    keepalivePresetDays: [
      { days: 7, label: "7 天（新号养号）" },
      { days: 14, label: "14 天" },
      { days: 30, label: "30 天" },
      { days: 60, label: "60 天" },
    ],
    services: [
      "聊天",
      "公众号",
      "视频号",
      "小程序",
      "微信支付",
      "企业微信",
      "开放平台",
      "微信读书",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\nmy_wechat_01----Pass123----13800138000----主号\n13900001111--------工作备用号",
    importHint: "仅粘贴微信号或手机号一列也允许导入（密码留空）。",
  },
  douyin: {
    id: "douyin",
    name: "抖音",
    shortName: "抖音",
    description:
      "统一管理自有抖音号、绑定手机号、实名/主体信息、创作与商业用途及保活提醒。",
    handleLabel: "抖音号",
    handlePlaceholder: "如 douyin_id 或手机号",
    handleHint: "建议填写主页可见的抖音号，暂未修改可填绑定手机号。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim(),
    validateHandle: (val) => isNonEmptyShort(val, "抖音号"),
    displayNameLabel: "昵称 / 账号定位",
    displayNamePlaceholder: "如：技术号 / 日常号 / 店铺主号",
    boundEmailLabel: "关联邮箱",
    boundEmailPlaceholder: "可选，企业号或投放平台常用邮箱",
    boundPhoneLabel: "绑定手机号",
    boundPhonePlaceholder: "如 13800138000",
    securityNoteLabel: "实名 / 主体与设备说明",
    securityNotePlaceholder: "如：个人实名 / 企业营业执照 / 主用手机",
    passwordLabel: "登录密码（可选）",
    passwordHint: "多数账号以手机号验证码登录，若已设置密码可在此记录。",
    officialSignupUrl: "https://www.douyin.com/",
    officialSignupLabel: "打开抖音官网",
    signupTips: [
      "请通过抖音官网或手机 App 人工完成手机号短信与安全验证。",
      "建议提前记录手机号对应 SIM 卡归属与实名主体，避免多号混淆。",
      "若用于内容创作或橱窗，建议定期登录核对站内信与合规通知。",
    ],
    defaultKeepaliveDays: 30,
    keepalivePresetDays: [
      { days: 7, label: "7 天（新号活跃）" },
      { days: 15, label: "15 天" },
      { days: 30, label: "30 天" },
      { days: 60, label: "60 天" },
    ],
    services: [
      "主号浏览",
      "内容创作",
      "直播",
      "橱窗/电商",
      "企业号",
      "巨量/投放",
      "开放平台",
      "剪映互联",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\nmy_dy_01----Pass123----13800138000----创作主号\n13900001111----备号",
    importHint: "按抖音号自动去重，已存在的记录会自动跳过。",
  },
  xiaohongshu: {
    id: "xiaohongshu",
    name: "小红书",
    shortName: "小红书",
    description:
      "管理自有小红书账号资产、绑定手机号、专业号/店铺归属、设备备注与保活跟踪。",
    handleLabel: "小红书号",
    handlePlaceholder: "如 1234567890 或自定义 ID",
    handleHint: "位于 App「我」页昵称下方，也可用绑定手机号占位。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim(),
    validateHandle: (val) => isNonEmptyShort(val, "小红书号"),
    displayNameLabel: "昵称 / 领域定位",
    displayNamePlaceholder: "如：数码笔记 / 生活记录 / 买手号",
    boundEmailLabel: "关联邮箱",
    boundEmailPlaceholder: "可选，商务合作或后台通知邮箱",
    boundPhoneLabel: "绑定手机号",
    boundPhonePlaceholder: "如 13800138000",
    securityNoteLabel: "实名 / 认证说明",
    securityNotePlaceholder: "如：个人实名 / 专业号认证主体 / 主用设备",
    passwordLabel: "登录密码（可选）",
    passwordHint: "如已设置密码可登记于此，仅在本地存储并默认脱敏展示。",
    officialSignupUrl: "https://www.xiaohongshu.com/",
    officialSignupLabel: "打开小红书官网",
    signupTips: [
      "请通过小红书官方 App 或网页版人工完成手机号与安全验证。",
      "专业号、店铺或买手号建议在备注中登记认证到期时间与合作联系人。",
      "尽量保持一机一号或固定常用设备登录，减少风控二次验证。",
    ],
    defaultKeepaliveDays: 30,
    keepalivePresetDays: [
      { days: 7, label: "7 天（新号活跃）" },
      { days: 15, label: "15 天" },
      { days: 30, label: "30 天" },
      { days: 60, label: "60 天" },
    ],
    services: [
      "个人浏览",
      "图文/笔记",
      "种草/收藏",
      "专业号",
      "店铺/买手",
      "聚光/投放",
      "创作者中心",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\n9876543210----Pass123----13800138000----数码笔记号\nmy_xhs_02",
    importHint: "按小红书号自动去重，已存在的记录不会覆盖。",
  },
  github: {
    id: "github",
    name: "GitHub",
    shortName: "GitHub",
    description:
      "管理自有 GitHub 账号、主备邮箱、2FA/Recovery Codes 存放说明、PAT/SSH 备注与巡检周期。",
    handleLabel: "用户名",
    handlePlaceholder: "如 octocat 或 freewind",
    handleHint:
      "GitHub 用户名仅支持字母、数字与连字符（不能以连字符开头或结尾）。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim().replace(/^@/, ""),
    validateHandle: (val) => {
      if (!val) return "请输入 GitHub 用户名"
      if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(val)) {
        return "GitHub 用户名需为 1–39 位字母、数字或内部连字符"
      }
      return null
    },
    displayNameLabel: "显示名称 / 组织归属",
    displayNamePlaceholder: "如：个人主号 / CI 机器人 / 备用归档",
    boundEmailLabel: "主绑定邮箱",
    boundEmailPlaceholder: "如 you@gmail.com",
    boundPhoneLabel: "关联手机号（可选）",
    boundPhonePlaceholder: "可选，用于记录 SMS 2FA 号码",
    securityNoteLabel: "2FA / Recovery Codes / SSH 说明",
    securityNotePlaceholder:
      "如：TOTP 存 1Password、Passkey 绑定 Mac、Recovery Codes 已离线备份",
    passwordLabel: "登录密码",
    passwordHint: "建议配合强密码管理器与 2FA 使用，本列表默认脱敏。",
    officialSignupUrl: "https://github.com/signup",
    officialSignupLabel: "打开 GitHub 注册页",
    signupTips: [
      "请在 GitHub 官方注册页人工完成邮箱验证与人机验证。",
      "注册后第一时间开启 2FA，并将 Recovery Codes 妥善离线备份。",
      "如有 Personal Access Token 或 Deploy Key，建议在备注里写清到期时间。",
    ],
    defaultKeepaliveDays: 60,
    keepalivePresetDays: [
      { days: 14, label: "14 天" },
      { days: 30, label: "30 天" },
      { days: 60, label: "60 天（推荐）" },
      { days: 90, label: "90 天" },
    ],
    services: [
      "代码仓库",
      "GitHub Actions",
      "Packages",
      "Copilot",
      "Organizations",
      "Pages",
      "OAuth 应用",
      "SSH/PAT",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\noctocat----Pass123----you@gmail.com----开发主号\n@backup-dev----Pass456----backup@outlook.com",
    importHint: "自动去除开头的 @，按用户名（不区分大小写）去重。",
  },
  telegram: {
    id: "telegram",
    name: "Telegram",
    shortName: "Telegram",
    description:
      "管理自有 Telegram 账号、手机号/用户名、两步验证密码说明及防自动销号保活跟踪。",
    handleLabel: "手机号 / @username",
    handlePlaceholder: "如 +8613800138000 或 @freewind",
    handleHint: "建议填含国际区号的手机号（唯一且稳定），或填公开 @username。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim(),
    validateHandle: (val) => isNonEmptyShort(val, "Telegram 手机号或用户名"),
    displayNameLabel: "昵称 / 备注归属",
    displayNamePlaceholder: "如：主号 / 频道管理 / Bot 专用",
    boundEmailLabel: "恢复邮箱（可选）",
    boundEmailPlaceholder: "两步验证绑定的恢复邮箱",
    boundPhoneLabel: "注册手机号（含区号）",
    boundPhonePlaceholder: "如 +1 / +44 / +86 ...",
    securityNoteLabel: "两步验证（Cloud Password）与 SIM 说明",
    securityNotePlaceholder:
      "如：已开两步验证、实体卡保号到期 2027-06、Mac Desktop 已登录",
    passwordLabel: "两步验证密码（可选）",
    passwordHint:
      "Telegram 默认无传统密码，此处可记录 Cloud Password（默认脱敏）。",
    officialSignupUrl: "https://web.telegram.org/",
    officialSignupLabel: "打开 Telegram Web",
    signupTips: [
      "新账号需使用本人实体卡或合规号码在官方 App 内人工接收验证码注册。",
      "Telegram 有「长期不活跃自动销号」机制（默认 6 个月，可调至 12–18 个月），务必按周期保活。",
      "强烈建议立即开启 Two-Step Verification（两步验证密码）并登记恢复邮箱。",
    ],
    defaultKeepaliveDays: 30,
    keepalivePresetDays: [
      { days: 14, label: "14 天" },
      { days: 30, label: "30 天（推荐）" },
      { days: 60, label: "60 天" },
      { days: 90, label: "90 天" },
    ],
    services: [
      "私聊",
      "频道",
      "群组",
      "Bot / BotFather",
      "API App",
      "Premium",
      "Fragment",
      "TON 钱包",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\n+12025550123----CloudPwd----rec@gmail.com----美区主号\n@my_tg_bot_owner",
    importHint: "建议带上国际区号（如 +86 / +1），按标识去重。",
  },
  whatsapp: {
    id: "whatsapp",
    name: "WhatsApp",
    shortName: "WhatsApp",
    description:
      "管理自有 WhatsApp 手机号、Business 用途、两步验证 PIN 说明与防会话回收保活跟踪。",
    handleLabel: "手机号（含国际区号）",
    handlePlaceholder: "如 +8613800138000 / +12025550123",
    handleHint: "请包含国际区号（例如 +86、+1、+44），方便跨区号辨识。",
    caseInsensitiveHandle: true,
    normalizeHandle: (raw) => raw.trim().replace(/\s+/g, ""),
    validateHandle: (val) => {
      if (!val) return "请输入 WhatsApp 手机号"
      if (!/^\+?\d{7,16}$/.test(val)) {
        return "手机号需为 7–16 位数字（可带前导 + 区号）"
      }
      return null
    },
    displayNameLabel: "显示名称 / 归属",
    displayNamePlaceholder: "如：个人海外联络 / Business 客服号",
    boundEmailLabel: "恢复 / 备份邮箱",
    boundEmailPlaceholder: "如 iCloud / Google Drive 备份邮箱",
    boundPhoneLabel: "SIM / eSIM 备注",
    boundPhonePlaceholder: "如：实体卡 / eSIM 运营商或卡号后四位",
    securityNoteLabel: "两步验证 PIN / 保号到期说明",
    securityNotePlaceholder: "如：已设 6 位 PIN、运营商需每 90 天发短信保号",
    passwordLabel: "两步验证 PIN（可选）",
    passwordHint: "可记录 WhatsApp 6 位两步验证 PIN（列表默认脱敏）。",
    officialSignupUrl: "https://www.whatsapp.com/",
    officialSignupLabel: "打开 WhatsApp 官网",
    signupTips: [
      "请通过官方 WhatsApp / WhatsApp Business App 人工完成短信或语音验证码验证。",
      "WhatsApp 若约 120 天未联网使用，账号与关联设备会话可能被系统注销清理。",
      "建议同步在备注中登记对应 SIM/eSIM 套餐有效期及聊天记录备份邮箱。",
    ],
    defaultKeepaliveDays: 30,
    keepalivePresetDays: [
      { days: 14, label: "14 天" },
      { days: 30, label: "30 天（推荐）" },
      { days: 60, label: "60 天" },
      { days: 90, label: "90 天" },
    ],
    services: [
      "个人聊天",
      "WhatsApp Business",
      "群组/社区",
      "广播列表",
      "Cloud API",
      "关联设备",
    ],
    importPlaceholder:
      "每行一条，支持 ---- / 逗号 / Tab / 竖线 / 空格分隔：\n+12025550123----123456----backup@gmail.com----Business 号\n+8613800138000",
    importHint: "自动去除手机号中间空格，按手机号去重。",
  },
}

export const isAccountPlatformId = (
  value: string
): value is AccountPlatformId =>
  (ACCOUNTS_PLATFORM_IDS as readonly string[]).includes(value)

export const getAccountPlatformConfig = (
  id: AccountPlatformId
): AccountPlatformDefinition => ACCOUNT_PLATFORM_CONFIGS[id]

const MS_PER_DAY = 24 * 60 * 60 * 1000
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_LIKE_PATTERN = /^\+?\d[\d\s-]{6,18}$/
export const QQ_NUMBER_PATTERN = /^[1-9]\d{4,11}$/
export const QQ_OFFICIAL_SIGNUP_URL = "https://ssl.zc.qq.com/v3/index-chs.html"

export const GOOGLE_SERVICE_PRESETS = [
  "Gmail",
  "Google One",
  "Gemini",
  "Google Cloud",
  "YouTube",
  "Google Play",
  "Drive",
  "Workspace",
] as const

export const QQ_SERVICE_PRESETS = [
  "QQ 聊天",
  "QQ 邮箱",
  "TIM",
  "QQ 群",
  "游戏",
  "微信互联",
  "开放平台",
  "云服务",
] as const

export const CHROME_OPEN_TARGETS = {
  myaccount: {
    label: "Google 账号主页",
    url: "https://myaccount.google.com/",
  },
  gmail: {
    label: "Gmail 收件箱",
    url: "https://mail.google.com/",
  },
  googleOne: {
    label: "Google One 订阅",
    url: "https://one.google.com/",
  },
} as const

export type ChromeOpenTargetKey = keyof typeof CHROME_OPEN_TARGETS

export type KeepaliveHealthLevel =
  | "healthy"
  | "due_soon"
  | "overdue"
  | "unknown"

export type ComputedKeepaliveState = {
  health: KeepaliveHealthLevel
  lastTouchAt: number | null
  daysSinceLastTouch: number | null
  daysRemaining: number | null
  nextDueAt: number | null
}

/** 计算账号当前保活健康度：取 lastActiveAt 与 lastKeepaliveAt 中更新者作为最近触达时间。 */
export const computeAccountKeepaliveState = (
  lastActiveAt: number | null,
  lastKeepaliveAt: number | null,
  intervalDays: number,
  warnBeforeDays: number,
  nowMs = Date.now()
): ComputedKeepaliveState => {
  const candidates = [lastActiveAt, lastKeepaliveAt].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0
  )
  if (candidates.length === 0) {
    return {
      health: "unknown",
      lastTouchAt: null,
      daysSinceLastTouch: null,
      daysRemaining: null,
      nextDueAt: null,
    }
  }

  const lastTouchAt = Math.max(...candidates)
  const elapsedDays = Math.max(
    0,
    Math.floor((nowMs - lastTouchAt) / MS_PER_DAY)
  )
  const nextDueAt = lastTouchAt + intervalDays * MS_PER_DAY
  const daysRemaining = Math.ceil((nextDueAt - nowMs) / MS_PER_DAY)

  let health: KeepaliveHealthLevel = "healthy"
  if (daysRemaining <= 0) {
    health = "overdue"
  } else if (daysRemaining <= warnBeforeDays) {
    health = "due_soon"
  }

  return {
    health,
    lastTouchAt,
    daysSinceLastTouch: elapsedDays,
    daysRemaining,
    nextDueAt,
  }
}

export const parseGoogleImportLines = (rawText: string) => {
  const lines = rawText
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split("\n")
  const seen = new Set<string>()
  const parsed: Array<{
    email: string
    password: string
    recoveryEmail: string
    notes: string
  }> = []
  const invalid: string[] = []
  let duplicateInInput = 0

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const normalized = trimmed
      .replace(/-{2,}/g, "\u0000")
      .replace(/[\t,|]+/g, "\u0000")
    let parts = normalized
      .split("\u0000")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)

    if (parts.length < 2 && trimmed.includes(" ")) {
      parts = trimmed
        .split(/\s+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    const email = parts[0] ?? ""
    if (!EMAIL_PATTERN.test(email)) {
      invalid.push(trimmed.slice(0, 80))
      continue
    }

    const key = email.toLowerCase()
    if (seen.has(key)) {
      duplicateInInput += 1
      continue
    }
    seen.add(key)

    const password = parts[1] ?? ""
    const third = parts[2] ?? ""
    const fourth = parts.slice(3).join(" ")
    const isThirdEmail = EMAIL_PATTERN.test(third)

    parsed.push({
      email,
      password,
      recoveryEmail: isThirdEmail ? third : "",
      notes: isThirdEmail ? fourth : [third, fourth].filter(Boolean).join(" "),
    })
  }

  return { parsed, duplicateInInput, invalid }
}

export const parseQqImportLines = (rawText: string) => {
  const lines = rawText
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split("\n")
  const seen = new Set<string>()
  const parsed: Array<{
    qqNumber: string
    password: string
    boundPhone: string
    notes: string
  }> = []
  const invalid: string[] = []
  let duplicateInInput = 0

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const normalized = trimmed
      .replace(/-{2,}/g, "\u0000")
      .replace(/[\t,|]+/g, "\u0000")
    let parts = normalized
      .split("\u0000")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)

    if (parts.length < 2 && trimmed.includes(" ")) {
      parts = trimmed
        .split(/\s+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    const qqNumber = (parts[0] ?? "").trim().replace(/@qq\.com$/i, "")
    if (!QQ_NUMBER_PATTERN.test(qqNumber)) {
      invalid.push(trimmed.slice(0, 80))
      continue
    }

    if (seen.has(qqNumber)) {
      duplicateInInput += 1
      continue
    }
    seen.add(qqNumber)

    const password = parts[1] ?? ""
    const third = parts[2] ?? ""
    const fourth = parts.slice(3).join(" ")
    const isThirdPhone = PHONE_LIKE_PATTERN.test(third)

    parsed.push({
      qqNumber,
      password,
      boundPhone: isThirdPhone ? third : "",
      notes: isThirdPhone ? fourth : [third, fourth].filter(Boolean).join(" "),
    })
  }

  return { parsed, duplicateInInput, invalid }
}

export const parsePlatformImportLines = (
  platformId: AccountPlatformId,
  rawText: string
) => {
  const config = getAccountPlatformConfig(platformId)
  const lines = rawText
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split("\n")
  const seen = new Set<string>()
  const parsed: Array<{
    handle: string
    password: string
    boundEmail: string
    boundPhone: string
    notes: string
  }> = []
  const invalid: string[] = []
  let duplicateInInput = 0

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const normalized = trimmed
      .replace(/-{2,}/g, "\u0000")
      .replace(/[\t,|]+/g, "\u0000")
    let parts = normalized.split("\u0000").map((item) => item.trim())

    if (parts.length < 2 && /\s+/.test(trimmed)) {
      parts = trimmed
        .split(/\s+/)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    const handle = config.normalizeHandle(parts[0] ?? "")
    if (config.validateHandle(handle)) {
      invalid.push(trimmed.slice(0, 80))
      continue
    }

    const key = config.caseInsensitiveHandle ? handle.toLowerCase() : handle
    if (seen.has(key)) {
      duplicateInInput += 1
      continue
    }
    seen.add(key)

    const password = parts[1] ?? ""
    const third = parts[2] ?? ""
    const fourth = parts.slice(3).filter(Boolean).join(" ")

    const isThirdEmail = EMAIL_PATTERN.test(third)
    const isThirdPhone = !isThirdEmail && PHONE_LIKE_PATTERN.test(third)

    parsed.push({
      handle,
      password,
      boundEmail: isThirdEmail ? third : "",
      boundPhone: isThirdPhone ? third : "",
      notes:
        isThirdEmail || isThirdPhone
          ? fourth
          : [third, fourth].filter(Boolean).join(" "),
    })
  }

  return { parsed, duplicateInInput, invalid }
}

export const maskAccountSecret = (value: string): string => {
  if (!value) return "未填写"
  if (value.length <= 4) return "••••"
  return `${value.slice(0, 2)}${"•".repeat(Math.min(8, value.length - 4))}${value.slice(-2)}`
}

export const formatAccountDateTime = (ms: number | null): string => {
  if (!ms || !Number.isFinite(ms)) return "无记录"
  const date = new Date(ms)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  return `${y}-${m}-${d} ${hh}:${mm}`
}

export const formatAccountRelativeTime = (
  ms: number | null,
  nowMs = Date.now()
): string => {
  if (!ms || !Number.isFinite(ms)) return "从未记录"
  const diffSec = Math.floor((nowMs - ms) / 1000)
  if (diffSec < 60) return "刚刚"
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  const days = Math.floor(diffSec / 86400)
  if (days < 365) return `${days} 天前`
  return `${Math.floor(days / 365)} 年前`
}

export const generateAccountPassword = (length = 16): string => {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
  const lower = "abcdefghijkmnopqrstuvwxyz"
  const digits = "23456789"
  const symbols = "!@#$%^&*_-"
  const all = upper + lower + digits + symbols

  const pick = (pool: string): string => {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return pool[(buf[0] ?? 0) % pool.length] ?? pool[0] ?? "A"
  }

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)]
  while (chars.length < length) {
    chars.push(pick(all))
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    const j = (buf[0] ?? 0) % (i + 1)
    const tmp = chars[i] ?? ""
    chars[i] = chars[j] ?? ""
    chars[j] = tmp
  }
  return chars.join("")
}
