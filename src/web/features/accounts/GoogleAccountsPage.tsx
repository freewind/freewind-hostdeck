import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  RichTable,
  type RichTableColumn,
} from "@freewind-ui/components/rich-table"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  DetailItem,
  DetailList,
  SectionLabel,
} from "@freewind-ui/primitives/detail-list"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@freewind-ui/primitives/progress"
import type {
  GoogleChromeAccount,
  GoogleChromeProfile,
  GoogleChromeSecretBody,
  GoogleChromeSecretKind,
  GoogleCredentialSecretBody,
  GoogleCredentialsOverview,
  GoogleGeminiCliCredential,
  GoogleKeychainCredential,
  GoogleTokenDigest,
  GoogleTokenField,
  GoogleToolAccount,
} from "@shared/api-contract"
import {
  fetchGoogleChromeSecret,
  fetchGoogleCredentialSecret,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation } from "@tanstack/react-query"
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Sparkles,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

type AccountRow =
  | {
      key: string
      kind: "chrome"
      email: string
      displayName: string | null
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      timeMs: number | null
      timeLabel: string
      profile: GoogleChromeProfile
      account: GoogleChromeAccount
    }
  | {
      key: string
      kind: "keychain"
      email: string
      displayName: string | null
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      timeMs: number | null
      timeLabel: string
      keychain: GoogleKeychainCredential
    }
  | {
      key: string
      kind: "gemini-cli"
      email: string
      displayName: string | null
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      timeMs: number | null
      timeLabel: string
      geminiCli: GoogleGeminiCliCredential
    }
  | {
      key: string
      kind: "antigravity-tools"
      email: string
      displayName: string | null
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      timeMs: number | null
      timeLabel: string
      tool: GoogleToolAccount
    }

const formatTimestamp = (ms: number | string | null | undefined): string => {
  if (ms === null || ms === undefined || ms === "") return "—"
  const date = typeof ms === "number" ? new Date(ms) : new Date(ms)
  if (Number.isNaN(date.getTime())) return String(ms)
  return date.toLocaleString("zh-CN", {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const formatTokenLimit = (value: number | null): string => {
  if (value === null) return "—"
  if (value >= 1_000_000) {
    const m = value / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  if (value >= 1000) return `${Math.round(value / 1000)}K`
  return String(value)
}

const FIELD_LABELS: Record<GoogleTokenField | "cookie_header", string> = {
  access_token: "Access Token",
  refresh_token: "Refresh Token",
  id_token: "ID Token",
  cookie_header: "Google Cookie",
}

const buildAccountRows = (
  overview: GoogleCredentialsOverview | undefined
): AccountRow[] => {
  if (!overview) return []
  const rows: AccountRow[] = []

  for (const profile of overview.chrome.profiles) {
    for (const account of profile.accounts) {
      rows.push({
        key: `chrome:${profile.dirName}:${account.accountId}`,
        kind: "chrome",
        email: account.email,
        displayName: account.fullName,
        sourceLabel: `Chrome · ${profile.displayName}`,
        sourceSub: profile.dirName,
        statusLabel: profile.cookieSummary.hasSession ? "有会话" : "无会话",
        statusVariant: profile.cookieSummary.hasSession
          ? "secondary"
          : "outline",
        ok: profile.cookieSummary.hasSession,
        timeMs: profile.activeTimeMs,
        timeLabel: formatTimestamp(profile.activeTimeMs),
        profile,
        account,
      })
    }
  }

  const kc = overview.keychain
  rows.push({
    key: "keychain",
    kind: "keychain",
    email: kc.email ?? "Antigravity IDE",
    displayName: null,
    sourceLabel: "macOS 钥匙串",
    sourceSub: `${kc.service} / ${kc.account}`,
    statusLabel: !kc.available
      ? kc.status === "locked"
        ? "需解锁"
        : "不可用"
      : kc.expired
        ? "已过期"
        : "有效",
    statusVariant: !kc.available
      ? "outline"
      : kc.expired
        ? "destructive"
        : "secondary",
    ok: kc.available && kc.expired === false,
    timeMs: kc.expiryMs,
    timeLabel: formatTimestamp(kc.expiryMs),
    keychain: kc,
  })

  const cli = overview.geminiCli
  rows.push({
    key: "gemini-cli",
    kind: "gemini-cli",
    email: cli.activeAccount ?? cli.idTokenClaims?.email ?? "Gemini CLI",
    displayName: cli.idTokenClaims?.name ?? null,
    sourceLabel: "Gemini CLI",
    sourceSub: "~/.gemini/oauth_creds.json",
    statusLabel: !cli.available ? "未发现" : cli.expired ? "已过期" : "有效",
    statusVariant: !cli.available
      ? "outline"
      : cli.expired
        ? "destructive"
        : "secondary",
    ok: cli.available && cli.expired === false,
    timeMs: cli.expiryDateMs,
    timeLabel: formatTimestamp(cli.expiryDateMs),
    geminiCli: cli,
  })

  for (const tool of overview.antigravityTools.accounts) {
    const blocked =
      tool.banned || tool.validationBlocked || tool.isForbidden || tool.disabled
    rows.push({
      key: `tools:${tool.id}`,
      kind: "antigravity-tools",
      email: tool.email,
      displayName: tool.name,
      sourceLabel: "Antigravity Tools",
      sourceSub: tool.projectId ?? tool.id.slice(0, 8),
      statusLabel: blocked ? "受限 / 禁用" : tool.expired ? "已过期" : "有效",
      statusVariant: blocked || tool.expired ? "destructive" : "secondary",
      ok: !blocked && tool.expired === false,
      timeMs: tool.expiryTimestampMs,
      timeLabel: formatTimestamp(tool.expiryTimestampMs),
      tool,
    })
  }

  return rows
}

const TokenCell = ({
  digest,
  secretKey,
  revealed,
  loading,
  onToggleReveal,
  onCopy,
}: {
  digest: GoogleTokenDigest
  secretKey: string
  revealed: boolean
  loading: boolean
  onToggleReveal: (key: string) => void
  onCopy: (key: string) => void
}) => {
  if (!digest.present) {
    return <span className="text-xs text-muted-foreground">—</span>
  }
  return (
    <div className="flex items-center gap-1">
      <span
        className="truncate font-mono text-[11px] text-muted-foreground"
        title={`SHA256: ${digest.sha256Prefix} (${digest.length} 字符)`}
      >
        {digest.sha256Prefix.slice(0, 8)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={revealed ? "隐藏" : "显示"}
        disabled={loading}
        onClick={(event) => {
          event.stopPropagation()
          onToggleReveal(secretKey)
        }}
      >
        {revealed ? (
          <EyeOff className="size-3.5" aria-hidden="true" />
        ) : (
          <Eye className="size-3.5" aria-hidden="true" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="复制"
        disabled={loading}
        onClick={(event) => {
          event.stopPropagation()
          onCopy(secretKey)
        }}
      >
        <Copy className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  )
}

export const GoogleAccountsPage = ({
  overview,
  isLoading,
  isFetching,
  isError,
  error,
  keyword,
  onRefresh,
}: {
  overview: GoogleCredentialsOverview | undefined
  isLoading: boolean
  isFetching: boolean
  isError: boolean
  error: unknown
  keyword: string
  onRefresh: () => void
}) => {
  const oauthSecretMutation = useMutation({
    mutationFn: (body: GoogleCredentialSecretBody) =>
      fetchGoogleCredentialSecret(body),
  })
  const chromeSecretMutation = useMutation({
    mutationFn: (body: GoogleChromeSecretBody) => fetchGoogleChromeSecret(body),
  })

  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, string>
  >({})
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())
  const [detailAccount, setDetailAccount] = useState<GoogleToolAccount | null>(
    null
  )

  const allRows = useMemo(() => buildAccountRows(overview), [overview])
  const normalized = keyword.trim().toLowerCase()

  const rows = useMemo(() => {
    if (!normalized) return allRows
    return allRows.filter((row) =>
      [
        row.email,
        row.displayName,
        row.sourceLabel,
        row.sourceSub,
        row.statusLabel,
        row.kind === "chrome" ? row.account.refreshToken.sha256Prefix : "",
        row.kind === "chrome" ? row.account.accountId : "",
        row.kind === "keychain" ? row.keychain.refreshToken.sha256Prefix : "",
        row.kind === "gemini-cli"
          ? row.geminiCli.refreshToken.sha256Prefix
          : "",
        row.kind === "antigravity-tools"
          ? [
              row.tool.projectId,
              row.tool.subscriptionTier,
              row.tool.refreshToken.sha256Prefix,
            ].join(" ")
          : "",
      ]
        .filter(Boolean)
        .join("\n")
        .toLowerCase()
        .includes(normalized)
    )
  }, [allRows, normalized])

  const fetchSecret = async (
    row: AccountRow,
    field: GoogleTokenField | "cookie_header"
  ): Promise<string> => {
    if (row.kind === "chrome") {
      const kind: GoogleChromeSecretKind =
        field === "cookie_header" ? "cookie_header" : "refresh_token"
      const result = await chromeSecretMutation.mutateAsync({
        profileDir: row.profile.dirName,
        kind,
        ...(kind === "refresh_token"
          ? { accountId: row.account.accountId }
          : {}),
      })
      return result.value
    }
    if (field === "cookie_header") {
      throw new Error("非 Chrome 来源不包含 Cookie")
    }
    const source =
      row.kind === "keychain"
        ? "keychain"
        : row.kind === "gemini-cli"
          ? "gemini-cli"
          : "antigravity-tools"
    const result = await oauthSecretMutation.mutateAsync({
      source,
      field,
      ...(row.kind === "antigravity-tools" ? { accountId: row.tool.id } : {}),
    })
    return result.value
  }

  const secretKeyFor = (
    rowKey: string,
    field: GoogleTokenField | "cookie_header"
  ): string => `${rowKey}:${field}`

  const handleToggleReveal = async (
    row: AccountRow,
    field: GoogleTokenField | "cookie_header"
  ): Promise<void> => {
    const key = secretKeyFor(row.key, field)
    if (revealedSecrets[key] !== undefined) {
      setRevealedSecrets((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }
    setLoadingKey(key)
    try {
      const value = await fetchSecret(row, field)
      setRevealedSecrets((prev) => ({ ...prev, [key]: value }))
      // 自动展开该行以显示明文，不撑破表格行高
      setExpandedKeys((prev) => {
        const next = new Set(prev)
        next.add(row.key)
        return next
      })
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setLoadingKey(null)
    }
  }

  const handleCopy = async (
    row: AccountRow,
    field: GoogleTokenField | "cookie_header"
  ): Promise<void> => {
    const key = secretKeyFor(row.key, field)
    let value = revealedSecrets[key]
    if (value === undefined) {
      setLoadingKey(key)
      try {
        value = await fetchSecret(row, field)
      } catch (err) {
        toast.error(describeError(err))
        return
      } finally {
        setLoadingKey(null)
      }
    }
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`已复制 ${row.email} 的 ${FIELD_LABELS[field]}`)
    } catch (err) {
      toast.error(`复制失败：${describeError(err)}`)
    }
  }

  const toggleExpand = (key: string): void => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const chromeRows = useMemo(
    () => rows.filter((row) => row.kind === "chrome"),
    [rows]
  )
  const oauthRows = useMemo(
    () => rows.filter((row) => row.kind !== "chrome"),
    [rows]
  )

  const chromeColumns: RichTableColumn<AccountRow>[] = [
    {
      key: "email",
      header: "账号",
      minWidth: 230,
      sortable: true,
      sortValue: (row) => row.email,
      cell: (row) => {
        const expanded = expandedKeys.has(row.key)
        const avatar = row.kind === "chrome" ? row.account.pictureUrl : null
        return (
          <div className="flex min-w-0 items-center gap-2">
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            {avatar ? (
              <img
                src={avatar}
                alt={row.displayName ?? row.email}
                className="size-6 shrink-0 rounded-full border object-cover"
                referrerPolicy="no-referrer"
              />
            ) : null}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-mono text-xs font-medium">
                  {row.email}
                </span>
                {row.kind === "chrome" && row.account.isPrimary ? (
                  <Badge variant="outline" className="text-[10px]">
                    主
                  </Badge>
                ) : null}
              </div>
              {row.displayName ? (
                <div className="truncate text-[11px] text-muted-foreground">
                  {row.displayName}
                </div>
              ) : null}
            </div>
          </div>
        )
      },
    },
    {
      key: "profile",
      header: "Profile",
      width: 170,
      sortable: true,
      sortValue: (row) => row.sourceSub,
      cell: (row) => (
        <div className="min-w-0">
          <div className="truncate text-xs font-medium">{row.sourceLabel}</div>
          <div className="truncate font-mono text-[11px] text-muted-foreground">
            {row.sourceSub}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "状态",
      width: 96,
      sortable: true,
      sortValue: (row) => (row.ok ? 0 : 1),
      cell: (row) => (
        <Badge variant={row.statusVariant} className="gap-1">
          {row.ok ? <CheckCircle2 className="size-3" /> : null}
          {row.statusLabel}
        </Badge>
      ),
    },
    {
      key: "refresh_token",
      header: "Refresh Token",
      width: 150,
      cell: (row) => {
        if (row.kind !== "chrome") return null
        const secretKey = secretKeyFor(row.key, "refresh_token")
        return (
          <TokenCell
            digest={row.account.refreshToken}
            secretKey={secretKey}
            revealed={revealedSecrets[secretKey] !== undefined}
            loading={loadingKey === secretKey}
            onToggleReveal={() => void handleToggleReveal(row, "refresh_token")}
            onCopy={() => void handleCopy(row, "refresh_token")}
          />
        )
      },
    },
    {
      key: "cookie",
      header: "Google Cookie",
      width: 156,
      cell: (row) => {
        if (
          row.kind !== "chrome" ||
          row.profile.cookieSummary.totalGoogleCookies === 0
        ) {
          return <span className="text-xs text-muted-foreground">—</span>
        }
        const secretKey = secretKeyFor(row.key, "cookie_header")
        const revealed = revealedSecrets[secretKey] !== undefined
        const loading = loadingKey === secretKey
        return (
          <div className="flex items-center gap-1">
            <Badge
              variant={
                row.profile.cookieSummary.hasSession ? "secondary" : "outline"
              }
              className="text-[10px] tabular-nums"
            >
              {row.profile.cookieSummary.totalGoogleCookies} 条
            </Badge>
            {overview?.chrome.safeStorageReadable ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={revealed ? "隐藏 Cookie" : "显示 Cookie"}
                  disabled={loading}
                  onClick={(event) => {
                    event.stopPropagation()
                    void handleToggleReveal(row, "cookie_header")
                  }}
                >
                  {revealed ? (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="复制 Cookie"
                  disabled={loading}
                  onClick={(event) => {
                    event.stopPropagation()
                    void handleCopy(row, "cookie_header")
                  }}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                </Button>
              </>
            ) : null}
          </div>
        )
      },
    },
    {
      key: "time",
      header: "最近活跃",
      width: 140,
      align: "right",
      sortable: true,
      sortValue: (row) => row.timeMs ?? 0,
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.timeLabel}
        </span>
      ),
    },
  ]

  const oauthColumns: RichTableColumn<AccountRow>[] = [
    {
      key: "email",
      header: "账号",
      minWidth: 230,
      sortable: true,
      sortValue: (row) => row.email,
      cell: (row) => {
        const expanded = expandedKeys.has(row.key)
        return (
          <div className="flex min-w-0 items-center gap-2">
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-mono text-xs font-medium">
                  {row.email}
                </span>
                {row.kind === "antigravity-tools" && row.tool.isCurrent ? (
                  <Badge variant="default" className="text-[10px]">
                    当前
                  </Badge>
                ) : null}
                {row.kind === "antigravity-tools" &&
                row.tool.matchesKeychain ? (
                  <Badge variant="secondary" className="text-[10px]">
                    钥匙串
                  </Badge>
                ) : null}
                {row.kind === "antigravity-tools" &&
                row.tool.subscriptionTier ? (
                  <Badge variant="outline" className="text-[10px]">
                    {row.tool.subscriptionTier}
                  </Badge>
                ) : null}
              </div>
              {row.displayName ? (
                <div className="truncate text-[11px] text-muted-foreground">
                  {row.displayName}
                </div>
              ) : null}
            </div>
          </div>
        )
      },
    },
    {
      key: "source",
      header: "来源",
      width: 170,
      sortable: true,
      sortValue: (row) => `${row.kind}-${row.sourceLabel}`,
      cell: (row) => (
        <div className="min-w-0">
          <div className="truncate text-xs font-medium">{row.sourceLabel}</div>
          <div className="truncate font-mono text-[11px] text-muted-foreground">
            {row.sourceSub}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "状态",
      width: 96,
      sortable: true,
      sortValue: (row) => (row.ok ? 0 : 1),
      cell: (row) => (
        <Badge variant={row.statusVariant} className="gap-1">
          {row.ok ? <CheckCircle2 className="size-3" /> : null}
          {row.statusLabel}
        </Badge>
      ),
    },
    {
      key: "refresh_token",
      header: "Refresh Token",
      width: 150,
      cell: (row) => {
        if (row.kind === "chrome") return null
        const digest =
          row.kind === "keychain"
            ? row.keychain.refreshToken
            : row.kind === "gemini-cli"
              ? row.geminiCli.refreshToken
              : row.tool.refreshToken
        const secretKey = secretKeyFor(row.key, "refresh_token")
        return (
          <TokenCell
            digest={digest}
            secretKey={secretKey}
            revealed={revealedSecrets[secretKey] !== undefined}
            loading={loadingKey === secretKey}
            onToggleReveal={() => void handleToggleReveal(row, "refresh_token")}
            onCopy={() => void handleCopy(row, "refresh_token")}
          />
        )
      },
    },
    {
      key: "access_token",
      header: "Access Token",
      width: 150,
      cell: (row) => {
        if (row.kind === "chrome") return null
        const digest =
          row.kind === "keychain"
            ? row.keychain.accessToken
            : row.kind === "gemini-cli"
              ? row.geminiCli.accessToken
              : row.tool.accessToken
        const secretKey = secretKeyFor(row.key, "access_token")
        return (
          <TokenCell
            digest={digest}
            secretKey={secretKey}
            revealed={revealedSecrets[secretKey] !== undefined}
            loading={loadingKey === secretKey}
            onToggleReveal={() => void handleToggleReveal(row, "access_token")}
            onCopy={() => void handleCopy(row, "access_token")}
          />
        )
      },
    },
    {
      key: "time",
      header: "过期时间",
      width: 140,
      align: "right",
      sortable: true,
      sortValue: (row) => row.timeMs ?? 0,
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.timeLabel}
        </span>
      ),
    },
  ]

  const renderExpandedRow = (row: AccountRow) => {
    const shownFields = (
      ["refresh_token", "access_token", "id_token", "cookie_header"] as const
    ).filter(
      (field) => revealedSecrets[secretKeyFor(row.key, field)] !== undefined
    )

    return (
      <div className="space-y-3 bg-subtle/20 p-3 text-xs">
        {shownFields.length > 0 ? (
          <div className="space-y-2">
            {shownFields.map((field) => {
              const key = secretKeyFor(row.key, field)
              return (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{FIELD_LABELS[field]}</span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleCopy(row, field)}
                      >
                        <Copy className="size-3" />
                        复制
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setRevealedSecrets((prev) => {
                            const next = { ...prev }
                            delete next[key]
                            return next
                          })
                        }
                      >
                        <EyeOff className="size-3" />
                        隐藏
                      </Button>
                    </div>
                  </div>
                  <div className="max-h-32 overflow-auto break-all rounded border bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed select-all">
                    {revealedSecrets[key]}
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}

        {row.kind === "chrome" ? (
          <div className="space-y-2">
            <DetailList columns={3}>
              <DetailItem label="Gaia ID" mono>
                {row.account.accountId}
              </DetailItem>
              <DetailItem label="托管域" mono>
                {row.account.hostedDomain ?? "—"}
              </DetailItem>
              <DetailItem label="Profile 目录" mono>
                {row.profile.dirName}
              </DetailItem>
              <DetailItem label="Cookie 最近访问">
                {formatTimestamp(row.profile.cookieSummary.lastAccessMs)}
              </DetailItem>
              <DetailItem label="Cookie 最晚过期">
                {formatTimestamp(row.profile.cookieSummary.latestExpiryMs)}
              </DetailItem>
              <DetailItem label="token_service">
                {row.account.refreshToken.present
                  ? `已解密（${row.account.refreshToken.length} 字符）`
                  : row.account.hasTokenService
                    ? "无法解密"
                    : "无记录"}
              </DetailItem>
            </DetailList>
            {row.profile.cookieSummary.authCookieNames.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {row.profile.cookieSummary.authCookieNames.map((name) => (
                  <Badge
                    key={name}
                    variant="outline"
                    className="font-mono text-[10px]"
                  >
                    {name}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {row.kind === "keychain" ? (
          row.keychain.available ? (
            <DetailList columns={3}>
              <DetailItem label="认证方式" mono>
                {row.keychain.authMethod ?? "—"}
              </DetailItem>
              <DetailItem label="Writer ID" mono>
                {row.keychain.writerId ?? "—"}
              </DetailItem>
              <DetailItem label="过期时间">
                {formatTimestamp(row.keychain.expiryMs)}
              </DetailItem>
            </DetailList>
          ) : (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>未能读取钥匙串凭据</AlertTitle>
              <AlertDescription>
                {row.keychain.error ?? "不可用"}
              </AlertDescription>
            </Alert>
          )
        ) : null}

        {row.kind === "gemini-cli" ? (
          row.geminiCli.available ? (
            <div className="space-y-2">
              <DetailList columns={3}>
                <DetailItem label="活跃账号" mono>
                  {row.geminiCli.activeAccount ?? "—"}
                </DetailItem>
                <DetailItem label="Token 类型" mono>
                  {row.geminiCli.tokenType ?? "—"}
                </DetailItem>
                <DetailItem label="ID Token 摘要" mono>
                  {row.geminiCli.idToken.present
                    ? row.geminiCli.idToken.sha256Prefix
                    : "—"}
                </DetailItem>
              </DetailList>
              {row.geminiCli.scopes.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {row.geminiCli.scopes.map((scope) => (
                    <Badge
                      key={scope}
                      variant="outline"
                      className="max-w-full break-all font-mono text-[10px]"
                    >
                      {scope}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {row.geminiCli.error ?? "未发现 oauth_creds.json"}
            </p>
          )
        ) : null}

        {row.kind === "antigravity-tools" ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DetailList columns={3} className="min-w-0 flex-1">
                <DetailItem label="Project ID" mono>
                  {row.tool.projectId ?? "—"}
                </DetailItem>
                <DetailItem label="订阅层级" mono>
                  {row.tool.rawTier ?? row.tool.subscriptionTier ?? "—"}
                </DetailItem>
                <DetailItem label="配额更新时间">
                  {formatTimestamp(row.tool.quotaLastUpdated)}
                </DetailItem>
              </DetailList>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDetailAccount(row.tool)}
              >
                <Sparkles className="size-3.5" />
                模型与详情（{row.tool.models.length}）
              </Button>
            </div>
            {row.tool.quotaGroups.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {row.tool.quotaGroups.flatMap((group) =>
                  group.buckets.map((bucket) => {
                    const pct = Math.round(
                      Math.max(0, Math.min(100, bucket.remainingFraction * 100))
                    )
                    return (
                      <div
                        key={`${group.displayName}:${bucket.bucketId}`}
                        className="space-y-1 rounded border bg-background p-2"
                      >
                        <Progress value={pct}>
                          <div className="flex items-center justify-between gap-2">
                            <ProgressLabel className="truncate text-[11px]">
                              {group.displayName} · {bucket.window}
                            </ProgressLabel>
                            <ProgressValue className="text-[11px]">
                              {() => `${pct}%`}
                            </ProgressValue>
                          </div>
                        </Progress>
                      </div>
                    )
                  })
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">
            {rows.length} / {allRows.length} 条记录
          </Badge>
          {overview ? (
            <Badge variant="secondary">
              Chrome {overview.chrome.profiles.length} 个 Profile /{" "}
              {overview.chrome.uniqueAccountCount} 个账号
            </Badge>
          ) : null}
        </div>
        <RefreshButton
          onRefresh={onRefresh}
          loading={isFetching}
          disabled={isFetching}
        />
      </div>

      {isError && !overview ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>读取本机凭据失败</AlertTitle>
          <AlertDescription>{describeError(error)}</AlertDescription>
        </Alert>
      ) : null}

      <section className="space-y-2">
        <SectionLabel count={chromeRows.length}>Chrome 浏览器账号</SectionLabel>
        <RichTable
          rows={chromeRows}
          columns={chromeColumns}
          getRowKey={(row) => row.key}
          expandedRowKeys={expandedKeys}
          renderExpandedRow={renderExpandedRow}
          onRowClick={(row) => toggleExpand(row.key)}
          striped
          emptyText={
            isLoading ? "正在读取本机 Chrome 账号…" : "没有匹配的 Chrome 账号。"
          }
        />
      </section>

      <section className="space-y-2">
        <SectionLabel count={oauthRows.length}>
          OAuth 凭据（钥匙串 / Gemini CLI / Antigravity Tools）
        </SectionLabel>
        <RichTable
          rows={oauthRows}
          columns={oauthColumns}
          getRowKey={(row) => row.key}
          expandedRowKeys={expandedKeys}
          renderExpandedRow={renderExpandedRow}
          onRowClick={(row) => toggleExpand(row.key)}
          striped
          emptyText={
            isLoading ? "正在读取本机 OAuth 凭据…" : "没有匹配的 OAuth 凭据。"
          }
        />
      </section>

      <Dialog
        open={detailAccount !== null}
        onOpenChange={(open) => {
          if (!open) setDetailAccount(null)
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          {detailAccount ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  <span className="break-all">{detailAccount.email}</span>
                  {detailAccount.subscriptionTier ? (
                    <Badge>{detailAccount.subscriptionTier}</Badge>
                  ) : null}
                </DialogTitle>
                <DialogDescription>
                  账号 ID：{detailAccount.id}
                  {detailAccount.rawTier ? ` · ${detailAccount.rawTier}` : ""}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {detailAccount.models.length > 0 ? (
                  <div className="space-y-2">
                    <SectionLabel count={detailAccount.models.length}>
                      模型配额快照
                    </SectionLabel>
                    <div className="space-y-2">
                      {detailAccount.models.map((model) => (
                        <div
                          key={model.name}
                          className="space-y-1.5 rounded-md border p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-xs font-medium">
                                {model.displayName ?? model.name}
                              </span>
                              <p className="truncate font-mono text-[11px] text-muted-foreground">
                                {model.name}
                                {model.maxTokens
                                  ? ` · 上下文 ${formatTokenLimit(model.maxTokens)} / 输出 ${formatTokenLimit(model.maxOutputTokens)}`
                                  : ""}
                              </p>
                            </div>
                            <span className="text-xs font-medium tabular-nums">
                              {model.percentage !== null
                                ? `${model.percentage}%`
                                : "—"}
                            </span>
                          </div>
                          {model.percentage !== null ? (
                            <Progress
                              value={Math.max(
                                0,
                                Math.min(100, model.percentage)
                              )}
                            />
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {detailAccount.deviceProfile ? (
                  <div className="space-y-2">
                    <SectionLabel>设备指纹 (device_profile)</SectionLabel>
                    <DetailList columns={1}>
                      {Object.entries(detailAccount.deviceProfile).map(
                        ([key, value]) => (
                          <DetailItem key={key} label={key} mono>
                            <span className="break-all">{value}</span>
                          </DetailItem>
                        )
                      )}
                    </DetailList>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
