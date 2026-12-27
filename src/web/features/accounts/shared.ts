import type { AccountPlatformId, AccountPlatformStatus } from "@shared/accounts"
import type {
  AccountRecordLogAction,
  AccountRecordSource,
  GoogleAssetSource,
  GoogleAssetStatus,
  GoogleKeepaliveAction,
  KeepaliveHealth,
  QqAccountStatus,
} from "@shared/api-contract"
import type { AccountsFilterParams } from "@shared/client-api"
import type { QueryClient } from "@tanstack/react-query"

export const accountsKeys = {
  all: ["accounts"] as const,
  summary: () => ["accounts", "summary"] as const,
  settings: () => ["accounts", "settings"] as const,
  google: () => ["accounts", "google"] as const,
  googleList: (filters: AccountsFilterParams = {}) =>
    ["accounts", "google", "list", filters] as const,
  googleLogs: (accountId?: string) =>
    ["accounts", "google", "logs", accountId ?? "all"] as const,
  googleChromeScan: () => ["accounts", "google", "chrome-scan"] as const,
  qq: () => ["accounts", "qq"] as const,
  qqList: (filters: AccountsFilterParams = {}) =>
    ["accounts", "qq", "list", filters] as const,
  qqLogs: (accountId?: string) =>
    ["accounts", "qq", "logs", accountId ?? "all"] as const,
  platform: (platform: AccountPlatformId) =>
    ["accounts", "platforms", platform] as const,
  platformList: (
    platform: AccountPlatformId,
    filters: AccountsFilterParams = {}
  ) => ["accounts", "platforms", platform, "list", filters] as const,
  platformLogs: (platform: AccountPlatformId, accountId?: string) =>
    ["accounts", "platforms", platform, "logs", accountId ?? "all"] as const,
}

export const invalidateAccountsScope = async (
  queryClient: QueryClient
): Promise<void> => {
  await queryClient.invalidateQueries({ queryKey: accountsKeys.all })
}

export const KEEPALIVE_HEALTH_META: Record<
  KeepaliveHealth,
  {
    label: string
    badgeVariant: "success" | "warning" | "destructive" | "muted"
    dotTone: "success" | "warning" | "destructive" | "neutral"
  }
> = {
  healthy: { label: "健康", badgeVariant: "success", dotTone: "success" },
  due_soon: { label: "即将到期", badgeVariant: "warning", dotTone: "warning" },
  overdue: {
    label: "已超期",
    badgeVariant: "destructive",
    dotTone: "destructive",
  },
  unknown: { label: "未记录", badgeVariant: "muted", dotTone: "neutral" },
}

export const formatDaysRemainingLabel = (
  health: KeepaliveHealth,
  daysRemaining: number | null
): string => {
  if (health === "unknown" || daysRemaining === null) return "暂无活跃记录"
  if (daysRemaining <= 0) return `已超期 ${Math.abs(daysRemaining)} 天`
  return `剩余 ${daysRemaining} 天`
}

export const GOOGLE_STATUS_META: Record<
  GoogleAssetStatus,
  {
    label: string
    dotTone: "success" | "warning" | "destructive" | "neutral"
    badgeVariant: "success" | "warning" | "destructive" | "muted"
  }
> = {
  active: { label: "正常", dotTone: "success", badgeVariant: "success" },
  attention: { label: "需核查", dotTone: "warning", badgeVariant: "warning" },
  suspended: {
    label: "受限/异常",
    dotTone: "destructive",
    badgeVariant: "destructive",
  },
  disabled: { label: "已停用", dotTone: "neutral", badgeVariant: "muted" },
}

export const GOOGLE_SOURCE_LABELS: Record<GoogleAssetSource, string> = {
  chrome: "本机 Chrome",
  manual: "手动录入",
  import: "批量导入",
}

export const GOOGLE_LOG_ACTION_META: Record<
  GoogleKeepaliveAction,
  {
    label: string
    variant: "success" | "info" | "secondary" | "warning" | "muted"
  }
> = {
  checkin: { label: "保活打卡", variant: "success" },
  chrome_open: { label: "Chrome 唤起", variant: "info" },
  chrome_sync: { label: "Chrome 同步", variant: "secondary" },
  status_change: { label: "状态变更", variant: "warning" },
  import: { label: "批量导入", variant: "muted" },
}

export const QQ_STATUS_META: Record<
  QqAccountStatus,
  {
    label: string
    dotTone: "success" | "warning" | "destructive" | "neutral"
    badgeVariant: "success" | "warning" | "destructive" | "muted"
  }
> = {
  active: { label: "正常", dotTone: "success", badgeVariant: "success" },
  attention: { label: "需核查", dotTone: "warning", badgeVariant: "warning" },
  frozen: {
    label: "冻结/受限",
    dotTone: "destructive",
    badgeVariant: "destructive",
  },
  reclaimed: { label: "已回收", dotTone: "neutral", badgeVariant: "muted" },
  disabled: { label: "已停用", dotTone: "neutral", badgeVariant: "muted" },
}

export const PLATFORM_STATUS_META: Record<
  AccountPlatformStatus,
  {
    label: string
    dotTone: "success" | "warning" | "destructive" | "neutral"
    badgeVariant: "success" | "warning" | "destructive" | "muted"
  }
> = {
  active: { label: "正常", dotTone: "success", badgeVariant: "success" },
  attention: { label: "需核查", dotTone: "warning", badgeVariant: "warning" },
  restricted: {
    label: "受限/冻结",
    dotTone: "destructive",
    badgeVariant: "destructive",
  },
  banned: { label: "已封禁/销号", dotTone: "neutral", badgeVariant: "muted" },
  disabled: { label: "已停用", dotTone: "neutral", badgeVariant: "muted" },
}

export const RECORD_SOURCE_LABELS: Record<AccountRecordSource, string> = {
  manual: "手动录入",
  guided_signup: "注册向导登记",
  import: "批量导入",
}

export const RECORD_LOG_ACTION_META: Record<
  AccountRecordLogAction,
  { label: string; variant: "success" | "info" | "warning" | "muted" }
> = {
  checkin: { label: "保活打卡", variant: "success" },
  guided_signup: { label: "注册入库", variant: "info" },
  status_change: { label: "状态变更", variant: "warning" },
  import: { label: "批量导入", variant: "muted" },
}
