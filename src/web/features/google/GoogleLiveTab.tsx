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
import {
  DetailItem,
  DetailList,
  SectionLabel,
} from "@freewind-ui/primitives/detail-list"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@freewind-ui/primitives/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import type {
  GoogleCredentialsOverview,
  GoogleLiveChromeAccount,
  GoogleLiveChromeProfile,
  GoogleLiveOAuthResult,
  GoogleLiveSnapshotResponse,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Mail,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useGoogleLiveSnapshot } from "./queries"

type AccountOption = {
  email: string
  displayName: string | null
  sources: string[]
}

type LiveRow =
  | {
      key: string
      kind: "chrome"
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      summaryText: string
      timeLabel: string
      sortTime: number
      profile: GoogleLiveChromeProfile
      account: GoogleLiveChromeAccount | null
    }
  | {
      key: string
      kind: "oauth"
      sourceLabel: string
      sourceSub: string
      statusLabel: string
      statusVariant: "secondary" | "destructive" | "outline"
      ok: boolean
      summaryText: string
      timeLabel: string
      sortTime: number
      oauth: GoogleLiveOAuthResult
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

const formatExpiresIn = (seconds: number | null): string => {
  if (seconds === null) return "—"
  if (seconds <= 0) return "已过期"
  if (seconds < 60) return `${seconds} 秒`
  const mins = Math.round(seconds / 60)
  return mins < 60
    ? `${mins} 分钟`
    : `${Math.floor(mins / 60)} 小时 ${mins % 60} 分钟`
}

const collectAccountOptions = (
  overview: GoogleCredentialsOverview | undefined
): AccountOption[] => {
  if (!overview) return []
  const byEmail = new Map<
    string,
    { email: string; displayName: string | null; sources: Set<string> }
  >()
  const add = (
    email: string | null | undefined,
    source: string,
    displayName?: string | null
  ): void => {
    const trimmed = email?.trim()
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    const existing = byEmail.get(key)
    if (existing) {
      existing.sources.add(source)
      if (!existing.displayName && displayName) {
        existing.displayName = displayName
      }
      return
    }
    byEmail.set(key, {
      email: trimmed,
      displayName: displayName ?? null,
      sources: new Set([source]),
    })
  }

  for (const profile of overview.chrome.profiles) {
    for (const acct of profile.accounts) {
      add(acct.email, `Chrome ${profile.dirName}`, acct.fullName)
    }
  }
  if (overview.keychain.available) {
    add(overview.keychain.email, "钥匙串")
  }
  if (overview.geminiCli.available) {
    add(
      overview.geminiCli.activeAccount ??
        overview.geminiCli.idTokenClaims?.email,
      "Gemini CLI",
      overview.geminiCli.idTokenClaims?.name
    )
  }
  for (const acct of overview.antigravityTools.accounts) {
    add(acct.email, "Tools 账号池", acct.name)
  }

  return [...byEmail.values()].map((item) => ({
    email: item.email,
    displayName: item.displayName,
    sources: [...item.sources],
  }))
}

const buildLiveRows = (
  snapshot: GoogleLiveSnapshotResponse | undefined,
  keyword: string
): LiveRow[] => {
  if (!snapshot) return []
  const rows: LiveRow[] = []

  for (const profile of snapshot.chromeProfiles) {
    if (!profile.ok || profile.accounts.length === 0) {
      rows.push({
        key: `chrome:${profile.dirName}`,
        kind: "chrome",
        sourceLabel: `Chrome · ${profile.displayName}`,
        sourceSub: profile.dirName,
        statusLabel: profile.ok ? "未登录" : "查询失败",
        statusVariant: profile.ok ? "outline" : "destructive",
        ok: false,
        summaryText:
          profile.error ??
          (profile.ok ? "ListAccounts 中未返回该账号" : "无法获取登录态"),
        timeLabel: "—",
        sortTime: 0,
        profile,
        account: null,
      })
      continue
    }

    for (const acct of profile.accounts) {
      const gmail = acct.gmail
      const modifiedMs = gmail?.modified ? Date.parse(gmail.modified) : 0
      const parts = [
        `/u/${acct.sessionIndex ?? "?"}`,
        acct.isDefault ? "默认" : null,
        acct.displayName,
        gmail?.ok && gmail.unreadCount !== null
          ? `Gmail ${gmail.unreadCount.toLocaleString("zh-CN")} 未读`
          : gmail && !gmail.ok
            ? `Gmail 不可用`
            : null,
      ].filter(Boolean)

      rows.push({
        key: `chrome:${profile.dirName}:${acct.gaiaId ?? acct.email ?? String(acct.sessionIndex)}`,
        kind: "chrome",
        sourceLabel: `Chrome · ${profile.displayName}`,
        sourceSub: profile.dirName,
        statusLabel: acct.isAuthValid ? "会话有效" : "需重新登录",
        statusVariant: acct.isAuthValid ? "secondary" : "destructive",
        ok: acct.isAuthValid,
        summaryText: parts.join(" · "),
        timeLabel: gmail?.modified ? formatTimestamp(gmail.modified) : "—",
        sortTime: Number.isFinite(modifiedMs) ? modifiedMs : 0,
        profile,
        account: acct,
      })
    }
  }

  for (const item of snapshot.oauthResults) {
    const ok = item.userInfo.ok && item.tokenInfo.ok
    const expMs = item.tokenInfo.exp ? item.tokenInfo.exp * 1000 : 0
    const quotaText = item.quotaSummary
      .map((q) => `${q.group} ${q.window} ${q.remainingPercent}%`)
      .join(" · ")
    const summaryText = ok
      ? [
          item.subscriptionTier,
          `剩余 ${formatExpiresIn(item.tokenInfo.expiresIn)}`,
          `${item.tokenInfo.scopes.length} 个 scope`,
          quotaText || null,
        ]
          .filter(Boolean)
          .join(" · ")
      : (item.tokenInfo.error ?? item.userInfo.error ?? "已过期或验证失败")

    rows.push({
      key: `oauth:${item.key}`,
      kind: "oauth",
      sourceLabel: item.label,
      sourceSub: item.source,
      statusLabel: ok ? "有效" : "异常 / 已过期",
      statusVariant: ok ? "secondary" : "destructive",
      ok,
      summaryText,
      timeLabel: item.tokenInfo.ok
        ? formatExpiresIn(item.tokenInfo.expiresIn)
        : "—",
      sortTime: expMs,
      oauth: item,
    })
  }

  const normalized = keyword.trim().toLowerCase()
  if (!normalized) return rows
  return rows.filter((row) =>
    [
      row.sourceLabel,
      row.sourceSub,
      row.statusLabel,
      row.summaryText,
      row.kind === "oauth" ? row.oauth.tokenInfo.scopes.join(" ") : "",
    ]
      .join("\n")
      .toLowerCase()
      .includes(normalized)
  )
}

export const GoogleLiveTab = ({
  overview,
  keyword,
  selectedEmail,
  onSelectEmail,
}: {
  overview: GoogleCredentialsOverview | undefined
  keyword: string
  selectedEmail: string
  onSelectEmail: (email: string) => void
}) => {
  const accountOptions = useMemo(
    () => collectAccountOptions(overview),
    [overview]
  )
  const effectiveEmail =
    selectedEmail &&
    accountOptions.some(
      (item) => item.email.toLowerCase() === selectedEmail.toLowerCase()
    )
      ? selectedEmail
      : (accountOptions[0]?.email ?? "")

  const liveSnapshot = useGoogleLiveSnapshot(effectiveEmail)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())

  const selectedOption = accountOptions.find(
    (item) => item.email.toLowerCase() === effectiveEmail.toLowerCase()
  )
  const rows = useMemo(
    () => buildLiveRows(liveSnapshot.data, keyword),
    [liveSnapshot.data, keyword]
  )

  const handleRefresh = async (): Promise<void> => {
    if (!effectiveEmail) return
    try {
      const next = await liveSnapshot.refresh()
      setExpandedKeys(new Set())
      toast.success(
        `${next.email} 已刷新：Chrome ${next.summary.chromeAccountsValid} 有效 / ${next.summary.chromeAccountsInvalid} 异常，OAuth ${next.summary.oauthOk}/${next.summary.oauthChecked}`
      )
    } catch (err) {
      toast.error(describeError(err))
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

  const columns: RichTableColumn<LiveRow>[] = [
    {
      key: "source",
      header: "来源",
      minWidth: 200,
      sortable: true,
      sortValue: (row) => `${row.kind}-${row.sourceLabel}`,
      cell: (row) => {
        const expanded = expandedKeys.has(row.key)
        return (
          <div className="flex min-w-0 items-center gap-1.5">
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">
                {row.sourceLabel}
              </div>
              <div className="truncate font-mono text-[11px] text-muted-foreground">
                {row.sourceSub}
              </div>
            </div>
          </div>
        )
      },
    },
    {
      key: "kind",
      header: "类型",
      width: 100,
      sortable: true,
      sortValue: (row) => row.kind,
      cell: (row) => (
        <Badge variant="outline" className="text-[10px]">
          {row.kind === "chrome" ? "Chrome 会话" : "OAuth Token"}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "状态",
      width: 120,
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
      key: "detail",
      header: "数据摘要",
      minWidth: 260,
      cell: (row) => {
        if (row.kind === "chrome" && row.account) {
          const gmail = row.account.gmail
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {row.account.pictureUrl ? (
                <img
                  src={row.account.pictureUrl}
                  alt={row.account.displayName ?? row.account.email ?? "头像"}
                  className="size-5 shrink-0 rounded-full border object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <Badge variant="outline" className="font-mono text-[10px]">
                /u/{row.account.sessionIndex ?? "?"}
              </Badge>
              {row.account.isDefault ? (
                <Badge variant="secondary" className="text-[10px]">
                  默认
                </Badge>
              ) : null}
              {gmail?.ok && gmail.unreadCount !== null ? (
                <Badge variant="outline" className="gap-1 tabular-nums">
                  <Mail className="size-3" />
                  {gmail.unreadCount.toLocaleString("zh-CN")} 未读
                </Badge>
              ) : gmail && !gmail.ok ? (
                <span className="text-muted-foreground">Gmail 不可用</span>
              ) : null}
              {row.account.displayName ? (
                <span className="truncate text-muted-foreground">
                  {row.account.displayName}
                </span>
              ) : null}
            </div>
          )
        }
        if (row.kind === "oauth") {
          const { oauth } = row
          const ok = oauth.userInfo.ok && oauth.tokenInfo.ok
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {oauth.subscriptionTier ? (
                <Badge variant="outline" className="text-[10px]">
                  {oauth.subscriptionTier}
                </Badge>
              ) : null}
              {ok ? (
                <>
                  <span className="text-muted-foreground">
                    {oauth.tokenInfo.scopes.length} 个 scope
                  </span>
                  {oauth.quotaSummary.map((q) => (
                    <Badge
                      key={`${q.group}:${q.window}`}
                      variant="secondary"
                      className="text-[10px] tabular-nums"
                    >
                      {q.window} {q.remainingPercent}%
                    </Badge>
                  ))}
                </>
              ) : (
                <span className="text-destructive">{row.summaryText}</span>
              )}
            </div>
          )
        }
        return (
          <span className="text-xs text-muted-foreground">
            {row.summaryText}
          </span>
        )
      },
    },
    {
      key: "time",
      header: "更新 / 剩余",
      width: 150,
      align: "right",
      sortable: true,
      sortValue: (row) => row.sortTime,
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.timeLabel}
        </span>
      ),
    },
  ]

  const renderExpandedRow = (row: LiveRow) => {
    if (row.kind === "chrome") {
      const { profile, account } = row
      return (
        <div className="space-y-2 bg-muted/20 p-3 text-xs">
          {!profile.ok && profile.error ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>
                ListAccounts 查询失败
                {profile.status ? `（HTTP ${profile.status}）` : ""}
              </AlertTitle>
              <AlertDescription>{profile.error}</AlertDescription>
            </Alert>
          ) : null}
          {account ? (
            <DetailList columns={3}>
              <DetailItem label="邮箱" mono>
                {account.email ?? "—"}
              </DetailItem>
              <DetailItem label="显示名">
                {account.displayName ?? "—"}
              </DetailItem>
              <DetailItem label="Gaia ID" mono>
                {account.gaiaId ?? "—"}
              </DetailItem>
              <DetailItem label="Profile 目录" mono>
                {profile.dirName}
              </DetailItem>
              <DetailItem label="Gmail 状态">
                {account.gmail
                  ? account.gmail.ok
                    ? `${account.gmail.unreadCount ?? 0} 封未读`
                    : (account.gmail.error ?? "失败")
                  : "—"}
              </DetailItem>
              <DetailItem label="Gmail 更新">
                {account.gmail?.modified
                  ? formatTimestamp(account.gmail.modified)
                  : "—"}
              </DetailItem>
            </DetailList>
          ) : null}
        </div>
      )
    }

    const { oauth } = row
    return (
      <div className="space-y-3 bg-muted/20 p-3 text-xs">
        <DetailList columns={3}>
          <DetailItem label="userinfo">
            {oauth.userInfo.ok
              ? `HTTP ${oauth.userInfo.status ?? 200}${oauth.userInfo.emailVerified ? "（已验证）" : ""}`
              : `${oauth.userInfo.error ?? "失败"}${oauth.userInfo.status ? ` (HTTP ${oauth.userInfo.status})` : ""}`}
          </DetailItem>
          <DetailItem label="剩余有效期">
            {oauth.tokenInfo.ok
              ? formatExpiresIn(oauth.tokenInfo.expiresIn)
              : `${oauth.tokenInfo.error ?? "失败"}${oauth.tokenInfo.status ? ` (HTTP ${oauth.tokenInfo.status})` : ""}`}
          </DetailItem>
          <DetailItem label="订阅层级" mono>
            {oauth.rawTier ?? oauth.subscriptionTier ?? "—"}
          </DetailItem>
          <DetailItem label="姓名">{oauth.userInfo.name ?? "—"}</DetailItem>
          <DetailItem label="Sub" mono>
            {oauth.userInfo.sub ?? "—"}
          </DetailItem>
          <DetailItem label="过期时间">
            {oauth.tokenInfo.exp
              ? formatTimestamp(oauth.tokenInfo.exp * 1000)
              : "—"}
          </DetailItem>
        </DetailList>

        {oauth.quotaSummary.length > 0 ? (
          <div className="space-y-1.5">
            <SectionLabel>配额快照</SectionLabel>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {oauth.quotaSummary.map((q) => (
                <div
                  key={`${q.group}:${q.window}`}
                  className="space-y-1 rounded-md border bg-background p-2"
                >
                  <Progress value={q.remainingPercent}>
                    <div className="flex items-center justify-between gap-2">
                      <ProgressLabel className="truncate text-[11px]">
                        {q.group} · {q.window}
                      </ProgressLabel>
                      <ProgressValue className="text-[11px]">
                        {() => `${q.remainingPercent}%`}
                      </ProgressValue>
                    </div>
                  </Progress>
                  {q.resetTime ? (
                    <p className="text-[10px] text-muted-foreground">
                      重置：{formatTimestamp(q.resetTime)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {oauth.tokenInfo.scopes.length > 0 ? (
          <div className="space-y-1.5">
            <SectionLabel count={oauth.tokenInfo.scopes.length}>
              授权范围 (scope)
            </SectionLabel>
            <div className="flex flex-wrap gap-1">
              {oauth.tokenInfo.scopes.map((scope) => (
                <Badge
                  key={scope}
                  variant="outline"
                  className="max-w-full break-all font-mono text-[10px]"
                >
                  {scope}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={effectiveEmail || null}
          onValueChange={(next) => {
            if (typeof next === "string") {
              onSelectEmail(next)
              setExpandedKeys(new Set())
            }
          }}
          disabled={accountOptions.length === 0}
        >
          <SelectTrigger
            aria-label="选择 Google 账号"
            className="w-full sm:w-80"
          >
            <SelectValue placeholder="先选择一个账号">
              {() =>
                selectedOption ? (
                  <span className="truncate font-mono text-xs">
                    {selectedOption.email}
                  </span>
                ) : (
                  "先选择一个账号"
                )
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {accountOptions.map((option) => (
              <SelectItem key={option.email} value={option.email}>
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="truncate font-mono text-xs">
                    {option.email}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {option.sources.length} 个来源
                  </span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <RefreshButton
          label={liveSnapshot.data ? "刷新" : "拉取数据"}
          loading={liveSnapshot.isPending}
          disabled={!effectiveEmail || liveSnapshot.isPending}
          variant="default"
          onRefresh={() => void handleRefresh()}
        />

        {selectedOption ? (
          <span className="text-xs text-muted-foreground">
            {selectedOption.sources.join(" · ")}
          </span>
        ) : null}

        {liveSnapshot.data ? (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            更新于 {formatTimestamp(liveSnapshot.data.checkedAt)} ·{" "}
            {(liveSnapshot.data.durationMs / 1000).toFixed(2)}s
          </span>
        ) : null}
      </div>

      {liveSnapshot.isError && !liveSnapshot.data ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>拉取在线数据失败</AlertTitle>
          <AlertDescription>
            {describeError(liveSnapshot.error)}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="overflow-hidden rounded-lg border">
        <RichTable
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.key}
          expandedRowKeys={expandedKeys}
          renderExpandedRow={renderExpandedRow}
          onRowClick={(row) => toggleExpand(row.key)}
          emptyText={
            accountOptions.length === 0
              ? "第一个 Tab 暂未读取到任何账号。"
              : !effectiveEmail
                ? "请先在上方选择一个账号。"
                : !liveSnapshot.data
                  ? `已选择 ${effectiveEmail}，点击「拉取数据」按需获取该账号的在线状态与配额。`
                  : "没有匹配的在线数据。"
          }
        />
      </div>
    </div>
  )
}
