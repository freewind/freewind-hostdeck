import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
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
import type { GoogleLiveSnapshotResponse } from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Globe,
  KeyRound,
  Mail,
  UserCheck,
} from "lucide-react"
import { toast } from "sonner"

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

export const GoogleLiveTab = ({
  snapshot,
  isPending,
  isError,
  error,
  keyword,
  onRefresh,
}: {
  snapshot: GoogleLiveSnapshotResponse | undefined
  isPending: boolean
  isError: boolean
  error: unknown
  keyword: string
  onRefresh: () => Promise<GoogleLiveSnapshotResponse>
}) => {
  const normalized = keyword.trim().toLowerCase()

  const handleRefresh = async (): Promise<void> => {
    try {
      const next = await onRefresh()
      toast.success(
        `已刷新：Chrome 有效 ${next.summary.chromeAccountsValid} / 异常 ${next.summary.chromeAccountsInvalid}，Gmail 未读 ${next.summary.totalUnreadGmail}，OAuth 有效 ${next.summary.oauthOk}/${next.summary.oauthChecked}`
      )
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const visibleChromeProfiles = (snapshot?.chromeProfiles ?? []).filter(
    (profile) => {
      if (!normalized) return true
      const haystack = [
        profile.dirName,
        profile.displayName,
        ...profile.accounts.flatMap((acct) => [
          acct.email,
          acct.displayName,
          acct.gaiaId,
        ]),
      ]
        .filter(Boolean)
        .join("\n")
        .toLowerCase()
      return haystack.includes(normalized)
    }
  )

  const visibleOAuthResults = (snapshot?.oauthResults ?? []).filter((item) => {
    if (!normalized) return true
    const haystack = [
      item.label,
      item.source,
      item.localEmail,
      item.userInfo.email,
      item.userInfo.name,
      item.subscriptionTier,
      ...item.tokenInfo.scopes,
    ]
      .filter(Boolean)
      .join("\n")
      .toLowerCase()
    return haystack.includes(normalized)
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <Activity className="size-4 text-primary" />
            一次按需拉取全部在线 Google 数据
          </p>
          <p className="text-xs text-muted-foreground">
            {snapshot
              ? `上次刷新：${formatTimestamp(snapshot.checkedAt)} · 耗时 ${(snapshot.durationMs / 1000).toFixed(2)}s`
              : "默认不自动请求 Google；点击右侧按钮一次并发拉取全部 Chrome 登录态、Gmail 未读数及本机 OAuth Token 状态。"}
          </p>
        </div>
        <RefreshButton
          label={snapshot ? "刷新在线数据" : "拉取在线数据"}
          loading={isPending}
          disabled={isPending}
          variant="default"
          onRefresh={() => void handleRefresh()}
        />
      </div>

      {isError && !snapshot ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>在线数据拉取失败</AlertTitle>
          <AlertDescription>{describeError(error)}</AlertDescription>
        </Alert>
      ) : null}

      {!snapshot ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">点击上方按钮将一次性获取</CardTitle>
            <CardDescription>
              所有请求均为只读，不会修改 Chrome Cookie 或本地 Token 文件。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li className="flex items-center gap-2">
                <Globe className="size-3.5 shrink-0 text-foreground" />
                全部 Chrome Profile 的在线账号列表（`/u/0`、`/u/1`…
                是否有效、是否需重新登录）
              </li>
              <li className="flex items-center gap-2">
                <Mail className="size-3.5 shrink-0 text-foreground" />
                各有效 Chrome 账号的 Gmail
                收件箱未读数（仅统计数量，不读取邮件正文）
              </li>
              <li className="flex items-center gap-2">
                <KeyRound className="size-3.5 shrink-0 text-foreground" />
                本机全部 OAuth access_token（钥匙串、Gemini CLI、Antigravity
                Tools）的 userinfo、tokeninfo 与配额快照
              </li>
            </ul>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Chrome 在线账号
                </CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {snapshot.summary.chromeAccountsValid} 有效
                  {snapshot.summary.chromeAccountsInvalid > 0 ? (
                    <span className="ml-1.5 text-sm font-medium text-destructive">
                      / {snapshot.summary.chromeAccountsInvalid} 异常
                    </span>
                  ) : null}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Profile 成功 {snapshot.summary.chromeProfilesOk} /{" "}
                {snapshot.summary.chromeProfilesChecked}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  Gmail 总未读数
                </CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {snapshot.summary.totalUnreadGmail.toLocaleString("zh-CN")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                仅统计会话有效的 Chrome 账号
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  OAuth Token 有效
                </CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {snapshot.summary.oauthOk} / {snapshot.summary.oauthChecked}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                {snapshot.summary.oauthFailed > 0
                  ? `${snapshot.summary.oauthFailed} 个已过期或失败`
                  : "全部可用"}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">本次耗时</CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {(snapshot.durationMs / 1000).toFixed(2)}s
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                {formatTimestamp(snapshot.checkedAt)}
              </CardContent>
            </Card>
          </div>

          <section className="space-y-3">
            <SectionLabel count={visibleChromeProfiles.length}>
              <span className="inline-flex items-center gap-1.5">
                <Globe className="size-3.5" />
                Chrome 在线登录态与 Gmail 未读
              </span>
            </SectionLabel>

            {visibleChromeProfiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                没有匹配的 Chrome Profile。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {visibleChromeProfiles.map((profile) => (
                  <Card key={profile.dirName}>
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span>{profile.displayName}</span>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            {profile.dirName}
                          </Badge>
                          {profile.isLastUsed ? (
                            <Badge variant="default">最近使用</Badge>
                          ) : profile.isLastActive ? (
                            <Badge variant="secondary">活跃</Badge>
                          ) : null}
                        </CardTitle>
                        <Badge
                          variant={profile.ok ? "secondary" : "destructive"}
                          className="text-[10px]"
                        >
                          {profile.ok
                            ? `${profile.accounts.length} 个账号`
                            : `失败${profile.status ? ` HTTP ${profile.status}` : ""}`}
                        </Badge>
                      </div>
                      {!profile.ok && profile.error ? (
                        <CardDescription className="text-xs text-destructive">
                          {profile.error}
                        </CardDescription>
                      ) : null}
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {profile.accounts.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {profile.ok
                            ? "未返回在线账号。"
                            : "无法获取账号列表。"}
                        </p>
                      ) : (
                        profile.accounts.map((acct) => (
                          <div
                            key={
                              acct.gaiaId ??
                              acct.email ??
                              String(acct.sessionIndex)
                            }
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-2.5 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {acct.pictureUrl ? (
                                <img
                                  src={acct.pictureUrl}
                                  alt={acct.displayName ?? acct.email ?? "头像"}
                                  className="size-7 shrink-0 rounded-full border object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className="font-mono text-[10px]"
                                  >
                                    /u/{acct.sessionIndex ?? "?"}
                                  </Badge>
                                  <span className="truncate font-mono font-medium">
                                    {acct.email ?? "—"}
                                  </span>
                                  {acct.isDefault ? (
                                    <Badge
                                      variant="secondary"
                                      className="text-[10px]"
                                    >
                                      默认
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {acct.displayName ?? "—"}
                                  {acct.gmail?.modified
                                    ? ` · Gmail 更新于 ${formatTimestamp(acct.gmail.modified)}`
                                    : ""}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {acct.gmail ? (
                                acct.gmail.ok &&
                                acct.gmail.unreadCount !== null ? (
                                  <Badge
                                    variant="outline"
                                    className="gap-1 tabular-nums"
                                  >
                                    <Mail className="size-3" />
                                    {acct.gmail.unreadCount.toLocaleString(
                                      "zh-CN"
                                    )}{" "}
                                    未读
                                  </Badge>
                                ) : (
                                  <Badge variant="outline">Gmail 不可用</Badge>
                                )
                              ) : null}
                              <Badge
                                variant={
                                  acct.isAuthValid ? "secondary" : "destructive"
                                }
                              >
                                {acct.isAuthValid ? (
                                  <>
                                    <CheckCircle2 className="mr-1 size-3" />
                                    会话有效
                                  </>
                                ) : (
                                  "需重新登录"
                                )}
                              </Badge>
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <SectionLabel count={visibleOAuthResults.length}>
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="size-3.5" />
                OAuth Token 在线核验与配额
              </span>
            </SectionLabel>

            {visibleOAuthResults.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                没有匹配的 OAuth 凭据。
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {visibleOAuthResults.map((item) => {
                  const ok = item.userInfo.ok && item.tokenInfo.ok
                  return (
                    <Card key={item.key}>
                      <CardHeader>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {item.userInfo.picture ? (
                              <img
                                src={item.userInfo.picture}
                                alt={
                                  item.userInfo.name ??
                                  item.localEmail ??
                                  "avatar"
                                }
                                className="size-9 shrink-0 rounded-full border object-cover"
                                referrerPolicy="no-referrer"
                              />
                            ) : null}
                            <div className="min-w-0">
                              <CardTitle className="flex flex-wrap items-center gap-1.5 text-sm">
                                <span>{item.label}</span>
                                {item.subscriptionTier ? (
                                  <Badge variant="outline">
                                    {item.subscriptionTier}
                                  </Badge>
                                ) : null}
                              </CardTitle>
                              <CardDescription className="truncate font-mono text-xs">
                                {item.userInfo.email ?? item.localEmail ?? "—"}
                                {item.userInfo.name
                                  ? ` · ${item.userInfo.name}`
                                  : ""}
                              </CardDescription>
                            </div>
                          </div>
                          <Badge variant={ok ? "secondary" : "destructive"}>
                            {ok ? "有效" : "异常 / 已过期"}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <DetailList columns={2}>
                          <DetailItem label="userinfo 状态">
                            {item.userInfo.ok
                              ? `HTTP ${item.userInfo.status ?? 200}${item.userInfo.emailVerified ? "（已验证）" : ""}`
                              : `${item.userInfo.error ?? "失败"}${item.userInfo.status ? ` (HTTP ${item.userInfo.status})` : ""}`}
                          </DetailItem>
                          <DetailItem label="剩余有效期">
                            {item.tokenInfo.ok
                              ? formatExpiresIn(item.tokenInfo.expiresIn)
                              : `${item.tokenInfo.error ?? "失败"}${item.tokenInfo.status ? ` (HTTP ${item.tokenInfo.status})` : ""}`}
                          </DetailItem>
                          <DetailItem label="Scope 数">
                            {item.tokenInfo.ok
                              ? `${item.tokenInfo.scopes.length} 个`
                              : "—"}
                          </DetailItem>
                          <DetailItem label="订阅层级" mono>
                            {item.rawTier ?? item.subscriptionTier ?? "—"}
                          </DetailItem>
                        </DetailList>

                        {item.quotaSummary.length > 0 ? (
                          <div className="grid grid-cols-1 gap-2 rounded-md border bg-muted/15 p-2.5 sm:grid-cols-2">
                            {item.quotaSummary.map((q) => (
                              <div
                                key={`${q.group}:${q.window}`}
                                className="space-y-1"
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
                        ) : null}

                        {item.tokenInfo.scopes.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {item.tokenInfo.scopes.map((scope) => (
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
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
