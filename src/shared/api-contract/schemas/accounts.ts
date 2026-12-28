import {
  ACCOUNT_PLATFORM_STATUSES,
  ACCOUNTS_PLATFORM_IDS,
  QQ_NUMBER_PATTERN,
} from "@shared/accounts"
import { z } from "zod"

export const GOOGLE_ASSET_STATUSES = [
  "active",
  "attention",
  "suspended",
  "disabled",
] as const
export type GoogleAssetStatus = (typeof GOOGLE_ASSET_STATUSES)[number]

export const GOOGLE_ASSET_SOURCES = ["chrome", "manual", "import"] as const
export type GoogleAssetSource = (typeof GOOGLE_ASSET_SOURCES)[number]

export const KEEPALIVE_HEALTH_LEVELS = [
  "healthy",
  "due_soon",
  "overdue",
  "unknown",
] as const
export type KeepaliveHealth = (typeof KEEPALIVE_HEALTH_LEVELS)[number]

export const GOOGLE_KEEPALIVE_ACTIONS = [
  "checkin",
  "chrome_sync",
  "chrome_open",
  "status_change",
  "import",
] as const
export type GoogleKeepaliveAction = (typeof GOOGLE_KEEPALIVE_ACTIONS)[number]

export const ChromeProfileLinkSchema = z.object({
  profileDir: z.string().min(1),
  profileName: z.string(),
  isPrimary: z.boolean(),
  activeTimeMs: z.number().nullable(),
})
export type ChromeProfileLink = z.infer<typeof ChromeProfileLinkSchema>

export const AccountKeepaliveStateSchema = z.object({
  health: z.enum(KEEPALIVE_HEALTH_LEVELS),
  lastTouchAt: z.number().nullable(),
  daysSinceLastTouch: z.number().nullable(),
  daysRemaining: z.number().nullable(),
  nextDueAt: z.number().nullable(),
})
export type AccountKeepaliveState = z.infer<typeof AccountKeepaliveStateSchema>

export const GoogleAssetAccountSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  gaiaId: z.string(),
  avatarUrl: z.string(),
  hostedDomain: z.string(),
  password: z.string(),
  recoveryEmail: z.string(),
  recoveryPhone: z.string(),
  totpNote: z.string(),
  status: z.enum(GOOGLE_ASSET_STATUSES),
  services: z.array(z.string()),
  tags: z.array(z.string()),
  source: z.enum(GOOGLE_ASSET_SOURCES),
  chromeProfiles: z.array(ChromeProfileLinkSchema),
  keepaliveIntervalDays: z.number().int().min(1).max(730),
  lastActiveAt: z.number().nullable(),
  lastKeepaliveAt: z.number().nullable(),
  lineId: z.string(),
  browserProfile: z.string(),
  registeredIp: z.string(),
  notes: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  keepalive: AccountKeepaliveStateSchema,
})
export type GoogleAssetAccount = z.infer<typeof GoogleAssetAccountSchema>

export const GoogleAssetStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  attention: z.number().int().nonnegative(),
  suspended: z.number().int().nonnegative(),
  disabled: z.number().int().nonnegative(),
  healthy: z.number().int().nonnegative(),
  dueSoon: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
  chromeLinked: z.number().int().nonnegative(),
})
export type GoogleAssetStats = z.infer<typeof GoogleAssetStatsSchema>

export const AccountsSettingsSchema = z.object({
  chromeUserDataDir: z.string(),
  defaultKeepaliveDays: z.number().int().min(1).max(730),
  warnBeforeDays: z.number().int().min(1).max(180),
  databaseFile: z.string(),
})
export type AccountsSettings = z.infer<typeof AccountsSettingsSchema>

export const GoogleAssetListResponseSchema = z.object({
  accounts: z.array(GoogleAssetAccountSchema),
  stats: GoogleAssetStatsSchema,
  settings: AccountsSettingsSchema,
})
export type GoogleAssetListResponse = z.infer<
  typeof GoogleAssetListResponseSchema
>

export const CreateGoogleAssetBodySchema = z.object({
  email: z.string().trim().email("请输入有效的邮箱地址"),
  displayName: z.string().trim().default(""),
  hostedDomain: z.string().trim().default(""),
  password: z.string().default(""),
  recoveryEmail: z.string().trim().default(""),
  recoveryPhone: z.string().trim().default(""),
  totpNote: z.string().trim().default(""),
  status: z.enum(GOOGLE_ASSET_STATUSES).default("active"),
  services: z.array(z.string().trim().min(1)).default(["Gmail"]),
  tags: z.array(z.string().trim().min(1)).default([]),
  keepaliveIntervalDays: z.number().int().min(1).max(730).default(30),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().default(""),
})
export type CreateGoogleAssetBody = z.infer<typeof CreateGoogleAssetBodySchema>

export const UpdateGoogleAssetBodySchema = z.object({
  email: z.string().trim().email("请输入有效的邮箱地址").optional(),
  displayName: z.string().trim().optional(),
  hostedDomain: z.string().trim().optional(),
  password: z.string().optional(),
  recoveryEmail: z.string().trim().optional(),
  recoveryPhone: z.string().trim().optional(),
  totpNote: z.string().trim().optional(),
  status: z.enum(GOOGLE_ASSET_STATUSES).optional(),
  services: z.array(z.string().trim().min(1)).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  keepaliveIntervalDays: z.number().int().min(1).max(730).optional(),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().optional(),
})
export type UpdateGoogleAssetBody = z.infer<typeof UpdateGoogleAssetBodySchema>

export const AccountBatchImportBodySchema = z.object({
  text: z.string().min(1, "请输入需要导入的账号文本"),
  defaultServices: z.array(z.string().trim().min(1)).default([]),
  defaultTags: z.array(z.string().trim().min(1)).default([]),
  keepaliveIntervalDays: z.number().int().min(1).max(730).default(30),
})
export type AccountBatchImportBody = z.infer<
  typeof AccountBatchImportBodySchema
>

export const AccountBatchImportResponseSchema = z.object({
  added: z.number().int().nonnegative(),
  skippedExisting: z.number().int().nonnegative(),
  duplicateInInput: z.number().int().nonnegative(),
  invalidCount: z.number().int().nonnegative(),
  invalidSamples: z.array(z.string()),
  total: z.number().int().nonnegative(),
})
export type AccountBatchImportResponse = z.infer<
  typeof AccountBatchImportResponseSchema
>

export const GoogleAssetCheckinBodySchema = z.object({
  note: z.string().trim().max(500).default(""),
  status: z.enum(GOOGLE_ASSET_STATUSES).optional(),
})

export const AccountBatchCheckinBodySchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
  note: z.string().trim().max(500).default(""),
})

export const AccountBatchCheckinResponseSchema = z.object({
  message: z.string(),
  updatedCount: z.number().int().nonnegative(),
})
export type AccountBatchCheckinResponse = z.infer<
  typeof AccountBatchCheckinResponseSchema
>

export const GoogleAssetOpenChromeBodySchema = z.object({
  profileDir: z.string().trim().optional(),
  target: z.enum(["myaccount", "gmail", "googleOne"]).default("myaccount"),
})

export const GoogleAssetOpenChromeResponseSchema = z.object({
  message: z.string(),
  url: z.string(),
  account: GoogleAssetAccountSchema.nullable(),
})
export type GoogleAssetOpenChromeResponse = z.infer<
  typeof GoogleAssetOpenChromeResponseSchema
>

export const GoogleAssetLogSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  accountEmail: z.string(),
  action: z.enum(GOOGLE_KEEPALIVE_ACTIONS),
  result: z.enum(["ok", "warn", "fail"]),
  detail: z.string(),
  createdAt: z.number(),
})
export type GoogleAssetLog = z.infer<typeof GoogleAssetLogSchema>

export const ChromeAssetScanProfileSchema = z.object({
  profileDir: z.string(),
  profileName: z.string(),
  primaryEmail: z.string(),
  gaiaName: z.string(),
  hostedDomain: z.string(),
  activeTimeMs: z.number().nullable(),
  accountCount: z.number().int(),
  emails: z.array(z.string()),
})

export const ChromeAssetScanAccountSchema = z.object({
  email: z.string(),
  displayName: z.string(),
  gaiaId: z.string(),
  avatarUrl: z.string(),
  hostedDomain: z.string(),
  activeTimeMs: z.number().nullable(),
  chromeProfiles: z.array(ChromeProfileLinkSchema),
  syncStatus: z.enum(["new", "updatable", "synced"]),
  existingAccountId: z.string().nullable(),
})

export const ChromeAssetScanResultSchema = z.object({
  chromeUserDataDir: z.string(),
  exists: z.boolean(),
  localStateFound: z.boolean(),
  scannedAt: z.number(),
  error: z.string().nullable(),
  profiles: z.array(ChromeAssetScanProfileSchema),
  accounts: z.array(ChromeAssetScanAccountSchema),
})
export type ChromeAssetScanResult = z.infer<typeof ChromeAssetScanResultSchema>

export const ChromeAssetSyncBodySchema = z.object({
  emails: z.array(z.string().email()).optional(),
})

export const ChromeAssetSyncResponseSchema = z.object({
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  totalScanned: z.number().int().nonnegative(),
  syncedAt: z.number(),
})
export type ChromeAssetSyncResponse = z.infer<
  typeof ChromeAssetSyncResponseSchema
>

export const ChromeProbeSummarySchema = z.object({
  exists: z.boolean(),
  localStateFound: z.boolean(),
  profileCount: z.number().int().nonnegative(),
  accountCount: z.number().int().nonnegative(),
  error: z.string().nullable(),
})
export type ChromeProbeSummary = z.infer<typeof ChromeProbeSummarySchema>

export const AccountsSettingsResponseSchema = z.object({
  settings: AccountsSettingsSchema,
  chromeProbe: ChromeProbeSummarySchema,
})
export type AccountsSettingsResponse = z.infer<
  typeof AccountsSettingsResponseSchema
>

export const UpdateAccountsSettingsBodySchema = z.object({
  chromeUserDataDir: z.string().trim().min(1).optional(),
  defaultKeepaliveDays: z.number().int().min(1).max(730).optional(),
  warnBeforeDays: z.number().int().min(1).max(180).optional(),
})

export const TestChromeDirBodySchema = z.object({
  chromeUserDataDir: z.string().trim().min(1),
})

export const TestChromeDirResponseSchema = z.object({
  ok: z.boolean(),
  chromeUserDataDir: z.string(),
  profileCount: z.number().int().nonnegative(),
  accountCount: z.number().int().nonnegative(),
  message: z.string(),
})
export type TestChromeDirResponse = z.infer<typeof TestChromeDirResponseSchema>

// ---------------- QQ ----------------

export const QQ_ACCOUNT_STATUSES = [
  "active",
  "attention",
  "frozen",
  "reclaimed",
  "disabled",
] as const
export type QqAccountStatus = (typeof QQ_ACCOUNT_STATUSES)[number]

export const ACCOUNT_RECORD_SOURCES = [
  "manual",
  "guided_signup",
  "import",
] as const
export type AccountRecordSource = (typeof ACCOUNT_RECORD_SOURCES)[number]

export const ACCOUNT_RECORD_LOG_ACTIONS = [
  "checkin",
  "guided_signup",
  "status_change",
  "import",
] as const
export type AccountRecordLogAction = (typeof ACCOUNT_RECORD_LOG_ACTIONS)[number]

export const QqAssetAccountSchema = z.object({
  id: z.string(),
  qqNumber: z.string().regex(QQ_NUMBER_PATTERN),
  nickname: z.string(),
  email: z.string(),
  password: z.string(),
  boundPhone: z.string(),
  securityNote: z.string(),
  status: z.enum(QQ_ACCOUNT_STATUSES),
  services: z.array(z.string()),
  tags: z.array(z.string()),
  source: z.enum(ACCOUNT_RECORD_SOURCES),
  registeredAt: z.number().nullable(),
  keepaliveIntervalDays: z.number().int().min(1).max(730),
  lastActiveAt: z.number().nullable(),
  lastKeepaliveAt: z.number().nullable(),
  lineId: z.string(),
  browserProfile: z.string(),
  registeredIp: z.string(),
  notes: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  keepalive: AccountKeepaliveStateSchema,
})
export type QqAssetAccount = z.infer<typeof QqAssetAccountSchema>

export const QqAssetStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  attention: z.number().int().nonnegative(),
  frozen: z.number().int().nonnegative(),
  reclaimed: z.number().int().nonnegative(),
  disabled: z.number().int().nonnegative(),
  healthy: z.number().int().nonnegative(),
  dueSoon: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
})
export type QqAssetStats = z.infer<typeof QqAssetStatsSchema>

export const QqAssetListResponseSchema = z.object({
  accounts: z.array(QqAssetAccountSchema),
  stats: QqAssetStatsSchema,
  settings: AccountsSettingsSchema,
})
export type QqAssetListResponse = z.infer<typeof QqAssetListResponseSchema>

export const CreateQqAssetBodySchema = z.object({
  qqNumber: z
    .string()
    .trim()
    .regex(QQ_NUMBER_PATTERN, "QQ 号需为 5–12 位数字且不能以 0 开头"),
  nickname: z.string().trim().default(""),
  email: z.string().trim().default(""),
  password: z.string().default(""),
  boundPhone: z.string().trim().default(""),
  securityNote: z.string().trim().default(""),
  status: z.enum(QQ_ACCOUNT_STATUSES).default("active"),
  services: z.array(z.string().trim().min(1)).default(["QQ 聊天", "QQ 邮箱"]),
  tags: z.array(z.string().trim().min(1)).default([]),
  source: z.enum(ACCOUNT_RECORD_SOURCES).default("manual"),
  registeredAt: z.number().int().positive().nullable().optional(),
  initialCheckin: z.boolean().default(false),
  keepaliveIntervalDays: z.number().int().min(1).max(730).default(30),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().default(""),
})
export type CreateQqAssetBody = z.infer<typeof CreateQqAssetBodySchema>

export const UpdateQqAssetBodySchema = z.object({
  qqNumber: z
    .string()
    .trim()
    .regex(QQ_NUMBER_PATTERN, "QQ 号需为 5–12 位数字且不能以 0 开头")
    .optional(),
  nickname: z.string().trim().optional(),
  email: z.string().trim().optional(),
  password: z.string().optional(),
  boundPhone: z.string().trim().optional(),
  securityNote: z.string().trim().optional(),
  status: z.enum(QQ_ACCOUNT_STATUSES).optional(),
  services: z.array(z.string().trim().min(1)).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  registeredAt: z.number().int().positive().nullable().optional(),
  keepaliveIntervalDays: z.number().int().min(1).max(730).optional(),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().optional(),
})
export type UpdateQqAssetBody = z.infer<typeof UpdateQqAssetBodySchema>

export const QqAssetCheckinBodySchema = z.object({
  note: z.string().trim().max(500).default(""),
  status: z.enum(QQ_ACCOUNT_STATUSES).optional(),
})

export const QqAssetLogSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  qqNumber: z.string(),
  action: z.enum(ACCOUNT_RECORD_LOG_ACTIONS),
  result: z.enum(["ok", "warn", "fail"]),
  detail: z.string(),
  createdAt: z.number(),
})
export type QqAssetLog = z.infer<typeof QqAssetLogSchema>

// ---------------- 通用社交与开发平台 ----------------

export const PlatformAssetAccountSchema = z.object({
  id: z.string(),
  platform: z.enum(ACCOUNTS_PLATFORM_IDS),
  handle: z.string().min(1),
  displayName: z.string(),
  boundEmail: z.string(),
  boundPhone: z.string(),
  password: z.string(),
  securityNote: z.string(),
  status: z.enum(ACCOUNT_PLATFORM_STATUSES),
  services: z.array(z.string()),
  tags: z.array(z.string()),
  source: z.enum(ACCOUNT_RECORD_SOURCES),
  registeredAt: z.number().nullable(),
  keepaliveIntervalDays: z.number().int().min(1).max(730),
  lastActiveAt: z.number().nullable(),
  lastKeepaliveAt: z.number().nullable(),
  lineId: z.string(),
  browserProfile: z.string(),
  registeredIp: z.string(),
  notes: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  keepalive: AccountKeepaliveStateSchema,
})
export type PlatformAssetAccount = z.infer<typeof PlatformAssetAccountSchema>

export const PlatformAssetStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  attention: z.number().int().nonnegative(),
  restricted: z.number().int().nonnegative(),
  banned: z.number().int().nonnegative(),
  disabled: z.number().int().nonnegative(),
  healthy: z.number().int().nonnegative(),
  dueSoon: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
})
export type PlatformAssetStats = z.infer<typeof PlatformAssetStatsSchema>

export const PlatformAssetListResponseSchema = z.object({
  platform: z.enum(ACCOUNTS_PLATFORM_IDS),
  accounts: z.array(PlatformAssetAccountSchema),
  stats: PlatformAssetStatsSchema,
  settings: AccountsSettingsSchema,
})
export type PlatformAssetListResponse = z.infer<
  typeof PlatformAssetListResponseSchema
>

export const CreatePlatformAssetBodySchema = z.object({
  handle: z.string().trim().min(1, "请输入账号标识"),
  displayName: z.string().trim().default(""),
  boundEmail: z.string().trim().default(""),
  boundPhone: z.string().trim().default(""),
  password: z.string().default(""),
  securityNote: z.string().trim().default(""),
  status: z.enum(ACCOUNT_PLATFORM_STATUSES).default("active"),
  services: z.array(z.string().trim().min(1)).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  source: z.enum(ACCOUNT_RECORD_SOURCES).default("manual"),
  registeredAt: z.number().int().positive().nullable().optional(),
  initialCheckin: z.boolean().default(false),
  keepaliveIntervalDays: z.number().int().min(1).max(730).default(30),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().default(""),
})
export type CreatePlatformAssetBody = z.infer<
  typeof CreatePlatformAssetBodySchema
>

export const UpdatePlatformAssetBodySchema = z.object({
  handle: z.string().trim().min(1, "账号标识不能为空").optional(),
  displayName: z.string().trim().optional(),
  boundEmail: z.string().trim().optional(),
  boundPhone: z.string().trim().optional(),
  password: z.string().optional(),
  securityNote: z.string().trim().optional(),
  status: z.enum(ACCOUNT_PLATFORM_STATUSES).optional(),
  services: z.array(z.string().trim().min(1)).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  registeredAt: z.number().int().positive().nullable().optional(),
  keepaliveIntervalDays: z.number().int().min(1).max(730).optional(),
  lineId: z.string().trim().max(64).optional(),
  browserProfile: z.string().trim().max(120).optional(),
  registeredIp: z.string().trim().max(64).optional(),
  notes: z.string().optional(),
})
export type UpdatePlatformAssetBody = z.infer<
  typeof UpdatePlatformAssetBodySchema
>

export const PlatformAssetCheckinBodySchema = z.object({
  note: z.string().trim().max(500).default(""),
  status: z.enum(ACCOUNT_PLATFORM_STATUSES).optional(),
})

export const PlatformAssetLogSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  platform: z.enum(ACCOUNTS_PLATFORM_IDS),
  handle: z.string(),
  action: z.enum(ACCOUNT_RECORD_LOG_ACTIONS),
  result: z.enum(["ok", "warn", "fail"]),
  detail: z.string(),
  createdAt: z.number(),
})
export type PlatformAssetLog = z.infer<typeof PlatformAssetLogSchema>

export const AccountsSummaryResponseSchema = z.object({
  google: z.object({
    total: z.number().int().nonnegative(),
    urgent: z.number().int().nonnegative(),
  }),
  qq: z.object({
    total: z.number().int().nonnegative(),
    urgent: z.number().int().nonnegative(),
  }),
  platforms: z.array(
    z.object({
      platform: z.enum(ACCOUNTS_PLATFORM_IDS),
      total: z.number().int().nonnegative(),
      urgent: z.number().int().nonnegative(),
    })
  ),
})
export type AccountsSummaryResponse = z.infer<
  typeof AccountsSummaryResponseSchema
>

export const AccountLineBindingRecordSchema = z.object({
  accountId: z.string(),
  platform: z.string(),
  handle: z.string(),
  status: z.string(),
  lineId: z.string(),
  browserProfile: z.string(),
  registeredIp: z.string(),
})
export type AccountLineBindingRecord = z.infer<
  typeof AccountLineBindingRecordSchema
>

export const AccountsLineStatsResponseSchema = z.object({
  records: z.array(AccountLineBindingRecordSchema),
})
export type AccountsLineStatsResponse = z.infer<
  typeof AccountsLineStatsResponseSchema
>

// ---------------- 跨主机数据同步快照 ----------------

export const SyncGoogleAccountRowSchema = GoogleAssetAccountSchema.omit({
  keepalive: true,
})
export const SyncQqAccountRowSchema = QqAssetAccountSchema.omit({
  keepalive: true,
})
export const SyncPlatformAccountRowSchema = PlatformAssetAccountSchema.omit({
  keepalive: true,
})

export const AccountsSyncPayloadSchema = z.object({
  defaultKeepaliveDays: z.number().int().min(1).max(730),
  warnBeforeDays: z.number().int().min(1).max(180),
  googleAccounts: z.array(SyncGoogleAccountRowSchema),
  googleLogs: z.array(GoogleAssetLogSchema),
  qqAccounts: z.array(SyncQqAccountRowSchema),
  qqLogs: z.array(QqAssetLogSchema),
  platformAccounts: z.array(SyncPlatformAccountRowSchema),
  platformLogs: z.array(PlatformAssetLogSchema),
})
export type AccountsSyncPayload = z.infer<typeof AccountsSyncPayloadSchema>

export const AccountsSyncSnapshotSchema = AccountsSyncPayloadSchema.extend({
  version: z.literal(1),
  updatedAt: z.number().int().nonnegative(),
  digest: z.string().min(1),
})
export type AccountsSyncSnapshot = z.infer<typeof AccountsSyncSnapshotSchema>

export const PutAccountsSyncBodySchema = z.object({
  snapshot: AccountsSyncSnapshotSchema,
  expectedDigest: z.string().min(1),
})
export type PutAccountsSyncBody = z.infer<typeof PutAccountsSyncBodySchema>

export const PutAccountsSyncResponseSchema = z.object({
  applied: z.boolean(),
  previousDigest: z.string(),
  digest: z.string(),
  googleCount: z.number().int().nonnegative(),
  qqCount: z.number().int().nonnegative(),
  platformCount: z.number().int().nonnegative(),
})
export type PutAccountsSyncResponse = z.infer<
  typeof PutAccountsSyncResponseSchema
>
