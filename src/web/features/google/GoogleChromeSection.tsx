import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { SectionLabel } from "@freewind-ui/primitives/detail-list"
import type {
  GoogleChromeInspectResponse,
  GoogleChromeOverview,
  GoogleChromeSecretKind,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  AlertCircle,
  Cookie,
  Copy,
  Eye,
  EyeOff,
  Globe,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useInspectGoogleChromeProfile,
  useReadGoogleChromeSecret,
} from "./queries"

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

const secretKeyOf = (
  profileDir: string,
  kind: GoogleChromeSecretKind,
  accountId?: string
): string =>
  accountId ? `${profileDir}:${kind}:${accountId}` : `${profileDir}:${kind}`

export const GoogleChromeSection = ({
  chrome,
  keyword,
}: {
  chrome: GoogleChromeOverview
  keyword: string
}) => {
  const secretMutation = useReadGoogleChromeSecret()
  const inspectMutation = useInspectGoogleChromeProfile()
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const [liveMap, setLiveMap] = useState<
    Record<string, GoogleChromeInspectResponse>
  >({})
  const [inspectingDir, setInspectingDir] = useState<string | null>(null)

  const normalized = keyword.trim().toLowerCase()
  const visibleProfiles = chrome.profiles.filter((profile) => {
    if (!normalized) return true
    const haystack = [
      "chrome",
      profile.dirName,
      profile.displayName,
      profile.userName,
      profile.gaiaName,
      profile.gaiaId,
      profile.hostedDomain,
      ...profile.accounts.flatMap((acct) => [
        acct.email,
        acct.fullName,
        acct.accountId,
        acct.hostedDomain,
        acct.refreshToken.sha256Prefix,
      ]),
    ]
      .filter(Boolean)
      .join("\n")
      .toLowerCase()
    return haystack.includes(normalized)
  })

  const handleToggleReveal = async (
    profileDir: string,
    kind: GoogleChromeSecretKind,
    accountId?: string
  ): Promise<void> => {
    const key = secretKeyOf(profileDir, kind, accountId)
    if (revealed[key] !== undefined) {
      setRevealed((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }
    setLoadingKey(key)
    try {
      const result = await secretMutation.mutateAsync({
        profileDir,
        kind,
        ...(accountId ? { accountId } : {}),
      })
      setRevealed((prev) => ({ ...prev, [key]: result.value }))
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setLoadingKey(null)
    }
  }

  const handleCopy = async (
    profileDir: string,
    kind: GoogleChromeSecretKind,
    label: string,
    accountId?: string
  ): Promise<void> => {
    const key = secretKeyOf(profileDir, kind, accountId)
    let value = revealed[key]
    if (value === undefined) {
      setLoadingKey(key)
      try {
        const result = await secretMutation.mutateAsync({
          profileDir,
          kind,
          ...(accountId ? { accountId } : {}),
        })
        value = result.value
      } catch (err) {
        toast.error(describeError(err))
        return
      } finally {
        setLoadingKey(null)
      }
    }
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`已复制 ${label}`)
    } catch (err) {
      toast.error(`复制失败：${describeError(err)}`)
    }
  }

  const handleInspect = async (profileDir: string): Promise<void> => {
    setInspectingDir(profileDir)
    try {
      const result = await inspectMutation.mutateAsync({ profileDir })
      setLiveMap((prev) => ({ ...prev, [profileDir]: result }))
      if (result.ok) {
        toast.success(
          `${profileDir} 已读取 ${result.accounts.length} 个在线账号`
        )
      } else {
        toast.warning(result.error ?? "Chrome 在线查询失败")
      }
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setInspectingDir(null)
    }
  }

  return (
    <section className="space-y-3">
      <SectionLabel
        count={chrome.uniqueAccountCount}
        actions={
          <div className="flex flex-wrap items-center gap-1.5 font-normal">
            <Badge variant="outline" className="text-[10px]">
              {chrome.profiles.length} 个 Profile
            </Badge>
            <Badge
              variant={chrome.safeStorageReadable ? "secondary" : "outline"}
              className="text-[10px]"
            >
              Safe Storage：
              {chrome.safeStorageReadable ? "可解密" : "不可用"}
            </Badge>
          </div>
        }
      >
        <span className="inline-flex items-center gap-1.5">
          <Globe className="size-3.5" />
          Google Chrome 本地账号
        </span>
      </SectionLabel>

      {chrome.status !== "ok" ? (
        <Alert
          variant={chrome.status === "missing" ? "default" : "destructive"}
        >
          <AlertCircle className="size-4" />
          <AlertTitle>未能读取 Google Chrome 账号</AlertTitle>
          <AlertDescription>
            {chrome.error ?? "未找到 Chrome 数据目录"}
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {!chrome.safeStorageReadable && chrome.safeStorageError ? (
            <Alert variant="destructive">
              <ShieldAlert className="size-4" />
              <AlertTitle>Chrome Safe Storage 不可用</AlertTitle>
              <AlertDescription>
                {chrome.safeStorageError}（仍可查看账号列表与 Cookie
                统计，无法解密 token 明文）
              </AlertDescription>
            </Alert>
          ) : null}

          {visibleProfiles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              没有匹配的 Chrome Profile 或账号。
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {visibleProfiles.map((profile) => {
                const cookieKey = secretKeyOf(profile.dirName, "cookie_header")
                const cookieRevealed = revealed[cookieKey]
                const liveResult = liveMap[profile.dirName]
                return (
                  <Card key={profile.dirName} className="flex flex-col">
                    <CardHeader>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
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
                            <Badge variant="secondary" className="text-[10px]">
                              {profile.accounts.length} 个账号
                            </Badge>
                          </CardTitle>
                          <CardDescription className="text-xs">
                            最近活跃：{formatTimestamp(profile.activeTimeMs)}
                            {profile.hostedDomain
                              ? ` · 域 ${profile.hostedDomain}`
                              : ""}
                          </CardDescription>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={
                            !chrome.safeStorageReadable ||
                            !profile.cookieSummary.hasSession ||
                            inspectingDir === profile.dirName
                          }
                          onClick={() => void handleInspect(profile.dirName)}
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={
                              inspectingDir === profile.dirName
                                ? "animate-spin"
                                : ""
                            }
                          />
                          {inspectingDir === profile.dirName
                            ? "查询中…"
                            : "读取在线登录态"}
                        </Button>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3">
                      <div className="space-y-2">
                        {profile.accounts.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            该 Profile 暂无已登录的 Google 账号。
                          </p>
                        ) : (
                          profile.accounts.map((acct) => {
                            const rtKey = secretKeyOf(
                              profile.dirName,
                              "refresh_token",
                              acct.accountId
                            )
                            const rtRevealed = revealed[rtKey]
                            const rtLoading = loadingKey === rtKey
                            return (
                              <div
                                key={acct.accountId}
                                className="space-y-2 rounded-md border bg-muted/20 p-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    {acct.pictureUrl ? (
                                      <img
                                        src={acct.pictureUrl}
                                        alt={acct.fullName ?? acct.email}
                                        className="size-8 shrink-0 rounded-full border object-cover"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : null}
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="truncate font-mono text-xs font-medium">
                                          {acct.email}
                                        </span>
                                        {acct.isPrimary ? (
                                          <Badge
                                            variant="secondary"
                                            className="text-[10px]"
                                          >
                                            主账号
                                          </Badge>
                                        ) : null}
                                        {acct.hostedDomain ? (
                                          <Badge
                                            variant="outline"
                                            className="text-[10px]"
                                          >
                                            {acct.hostedDomain}
                                          </Badge>
                                        ) : null}
                                      </div>
                                      <p className="truncate text-[11px] text-muted-foreground">
                                        {acct.fullName ?? "—"} · Gaia{" "}
                                        <span className="font-mono">
                                          {acct.accountId}
                                        </span>
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                {acct.refreshToken.present ? (
                                  <div className="space-y-1.5 border-t pt-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                        <span className="font-medium">
                                          refresh_token
                                        </span>
                                        <span className="font-mono text-muted-foreground">
                                          {acct.refreshToken.preview}
                                        </span>
                                        <Badge
                                          variant="outline"
                                          className="font-mono text-[10px]"
                                        >
                                          SHA256{" "}
                                          {acct.refreshToken.sha256Prefix}
                                        </Badge>
                                        <span className="text-muted-foreground tabular-nums">
                                          {acct.refreshToken.length} 字符
                                        </span>
                                      </div>
                                      <div className="flex shrink-0 items-center gap-1">
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          disabled={rtLoading}
                                          onClick={() =>
                                            void handleToggleReveal(
                                              profile.dirName,
                                              "refresh_token",
                                              acct.accountId
                                            )
                                          }
                                        >
                                          {rtRevealed !== undefined ? (
                                            <>
                                              <EyeOff aria-hidden="true" />
                                              隐藏
                                            </>
                                          ) : (
                                            <>
                                              <Eye aria-hidden="true" />
                                              {rtLoading ? "读取中…" : "显示"}
                                            </>
                                          )}
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          disabled={rtLoading}
                                          onClick={() =>
                                            void handleCopy(
                                              profile.dirName,
                                              "refresh_token",
                                              `${acct.email} 的 refresh_token`,
                                              acct.accountId
                                            )
                                          }
                                        >
                                          <Copy aria-hidden="true" />
                                          复制
                                        </Button>
                                      </div>
                                    </div>
                                    {rtRevealed !== undefined ? (
                                      <div className="break-all rounded border bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed select-all">
                                        {rtRevealed}
                                      </div>
                                    ) : null}
                                  </div>
                                ) : (
                                  <p className="border-t pt-1.5 text-[11px] text-muted-foreground">
                                    {acct.hasTokenService
                                      ? "存在 token_service 记录，但当前无法解密。"
                                      : "Web Data 中无该账号的 refresh_token。"}
                                  </p>
                                )}
                              </div>
                            )
                          })
                        )}
                      </div>

                      <div className="space-y-1.5 rounded-md border border-dashed px-2.5 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Cookie className="size-3.5 text-muted-foreground" />
                            <span className="font-medium">Google Cookie</span>
                            <Badge
                              variant={
                                profile.cookieSummary.hasSession
                                  ? "secondary"
                                  : "outline"
                              }
                              className="text-[10px]"
                            >
                              {profile.cookieSummary.hasSession
                                ? "有会话"
                                : "无会话"}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {profile.cookieSummary.totalGoogleCookies} 条
                            </span>
                          </div>
                          {chrome.safeStorageReadable &&
                          profile.cookieSummary.totalGoogleCookies > 0 ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={loadingKey === cookieKey}
                                onClick={() =>
                                  void handleToggleReveal(
                                    profile.dirName,
                                    "cookie_header"
                                  )
                                }
                              >
                                {cookieRevealed !== undefined ? (
                                  <>
                                    <EyeOff aria-hidden="true" />
                                    隐藏
                                  </>
                                ) : (
                                  <>
                                    <Eye aria-hidden="true" />
                                    {loadingKey === cookieKey
                                      ? "读取中…"
                                      : "显示"}
                                  </>
                                )}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loadingKey === cookieKey}
                                onClick={() =>
                                  void handleCopy(
                                    profile.dirName,
                                    "cookie_header",
                                    `${profile.dirName} 的 Google Cookie`
                                  )
                                }
                              >
                                <Copy aria-hidden="true" />
                                复制
                              </Button>
                            </div>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          最近访问：
                          {formatTimestamp(profile.cookieSummary.lastAccessMs)}
                          {" · "}最晚过期：
                          {formatTimestamp(
                            profile.cookieSummary.latestExpiryMs
                          )}
                        </p>
                        {profile.cookieSummary.authCookieNames.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {profile.cookieSummary.authCookieNames.map(
                              (name) => (
                                <Badge
                                  key={name}
                                  variant="outline"
                                  className="font-mono text-[10px]"
                                >
                                  {name}
                                </Badge>
                              )
                            )}
                          </div>
                        ) : null}
                        {cookieRevealed !== undefined ? (
                          <div className="max-h-36 overflow-auto break-all rounded border bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed select-all">
                            {cookieRevealed}
                          </div>
                        ) : null}
                      </div>

                      {liveResult ? (
                        <div className="space-y-2 rounded-md border border-primary/25 bg-primary/5 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold">
                              <UserCheck className="size-3.5 text-primary" />
                              ListAccounts 在线结果
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {formatTimestamp(liveResult.checkedAt)}
                            </span>
                          </div>
                          {liveResult.ok ? (
                            liveResult.accounts.length === 0 ? (
                              <p className="text-xs text-muted-foreground">
                                Google 返回 0 个已登录账号（会话可能已退出）。
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {liveResult.accounts.map((liveAcct) => (
                                  <div
                                    key={
                                      liveAcct.gaiaId ??
                                      liveAcct.email ??
                                      String(liveAcct.sessionIndex)
                                    }
                                    className="flex flex-wrap items-center gap-2 rounded border bg-background/80 px-2 py-1.5 text-xs"
                                  >
                                    {liveAcct.pictureUrl ? (
                                      <img
                                        src={liveAcct.pictureUrl}
                                        alt={
                                          liveAcct.displayName ??
                                          liveAcct.email ??
                                          "avatar"
                                        }
                                        className="size-6 shrink-0 rounded-full object-cover"
                                        referrerPolicy="no-referrer"
                                      />
                                    ) : null}
                                    <Badge
                                      variant="outline"
                                      className="font-mono text-[10px]"
                                    >
                                      /u/{liveAcct.sessionIndex ?? "?"}
                                    </Badge>
                                    <span className="font-mono">
                                      {liveAcct.email ?? "—"}
                                    </span>
                                    <span className="text-muted-foreground">
                                      {liveAcct.displayName ?? ""}
                                    </span>
                                    {liveAcct.isDefault ? (
                                      <Badge
                                        variant="secondary"
                                        className="text-[10px]"
                                      >
                                        默认
                                      </Badge>
                                    ) : null}
                                    <Badge
                                      variant={
                                        liveAcct.isAuthValid
                                          ? "secondary"
                                          : "destructive"
                                      }
                                      className="ml-auto text-[10px]"
                                    >
                                      {liveAcct.isAuthValid
                                        ? "会话有效"
                                        : "需重新登录"}
                                    </Badge>
                                  </div>
                                ))}
                              </div>
                            )
                          ) : (
                            <Alert variant="destructive">
                              <AlertCircle className="size-4" />
                              <AlertTitle>
                                ListAccounts 查询失败
                                {liveResult.status
                                  ? `（HTTP ${liveResult.status}）`
                                  : ""}
                              </AlertTitle>
                              <AlertDescription>
                                {liveResult.error ?? "未知错误"}
                              </AlertDescription>
                            </Alert>
                          )}
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
