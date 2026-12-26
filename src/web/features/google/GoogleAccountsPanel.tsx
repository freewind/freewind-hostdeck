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
  GoogleCredentialInspectResponse,
  GoogleCredentialSource,
  GoogleCredentialsOverview,
  GoogleIdTokenClaims,
  GoogleTokenDigest,
  GoogleTokenField,
  GoogleToolAccount,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { GoogleChromeSection } from "./GoogleChromeSection"
import {
  useInspectGoogleCredential,
  useReadGoogleCredentialSecret,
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

const formatRelativeTime = (targetMs: number | null): string | null => {
  if (targetMs === null) return null
  const diffSec = Math.round((targetMs - Date.now()) / 1000)
  const absSec = Math.abs(diffSec)
  const label =
    absSec < 60
      ? `${absSec} 秒`
      : absSec < 3600
        ? `${Math.floor(absSec / 60)} 分钟`
        : absSec < 86_400
          ? `${Math.floor(absSec / 3600)} 小时 ${Math.floor((absSec % 3600) / 60)} 分钟`
          : `${Math.floor(absSec / 86_400)} 天 ${Math.floor((absSec % 86_400) / 3600)} 小时`
  return diffSec >= 0 ? `${label}后` : `${label}前`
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

const targetKeyOf = (
  source: GoogleCredentialSource,
  accountId?: string
): string => (accountId ? `${source}:${accountId}` : source)

const secretKeyOf = (
  source: GoogleCredentialSource,
  field: GoogleTokenField,
  accountId?: string
): string => `${targetKeyOf(source, accountId)}:${field}`

const FIELD_LABELS: Record<GoogleTokenField, string> = {
  access_token: "Access Token",
  refresh_token: "Refresh Token",
  id_token: "ID Token (JWT)",
}

const TokenFieldRow = ({
  source,
  accountId,
  field,
  digest,
  revealedValue,
  loading,
  onToggleReveal,
  onCopy,
}: {
  source: GoogleCredentialSource
  accountId?: string
  field: GoogleTokenField
  digest: GoogleTokenDigest
  revealedValue: string | undefined
  loading: boolean
  onToggleReveal: (
    source: GoogleCredentialSource,
    field: GoogleTokenField,
    accountId?: string
  ) => void
  onCopy: (
    source: GoogleCredentialSource,
    field: GoogleTokenField,
    accountId?: string
  ) => void
}) => {
  if (!digest.present) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-dashed px-2.5 py-2 text-xs text-muted-foreground">
        <span className="font-medium">{FIELD_LABELS[field]}</span>
        <span>未包含</span>
      </div>
    )
  }

  return (
    <div className="space-y-1.5 rounded-md border bg-muted/20 px-2.5 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className="font-medium text-foreground">
            {FIELD_LABELS[field]}
          </span>
          <span className="font-mono text-muted-foreground">
            {digest.preview}
          </span>
          <Badge variant="outline" className="font-mono text-[10px]">
            SHA256 {digest.sha256Prefix}
          </Badge>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {digest.length} 字符
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={() => onToggleReveal(source, field, accountId)}
          >
            {revealedValue !== undefined ? (
              <>
                <EyeOff aria-hidden="true" />
                隐藏
              </>
            ) : (
              <>
                <Eye aria-hidden="true" />
                {loading ? "读取中…" : "显示"}
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => onCopy(source, field, accountId)}
          >
            <Copy aria-hidden="true" />
            复制
          </Button>
        </div>
      </div>
      {revealedValue !== undefined ? (
        <div className="break-all rounded border bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed select-all">
          {revealedValue}
        </div>
      ) : null}
    </div>
  )
}

const ExpiryBadge = ({
  expired,
  expiryMs,
}: {
  expired: boolean | null
  expiryMs: number | null
}) => {
  if (expired === null && expiryMs === null) {
    return <Badge variant="outline">过期时间未知</Badge>
  }
  const relative = formatRelativeTime(expiryMs)
  if (expired) {
    return (
      <Badge variant="destructive">
        已过期{relative ? `（${relative}）` : ""}
      </Badge>
    )
  }
  return (
    <Badge variant="secondary">有效{relative ? `（${relative}）` : ""}</Badge>
  )
}

const IdTokenClaimsBlock = ({
  claims,
}: {
  claims: GoogleIdTokenClaims | null
}) => {
  if (!claims) return null
  return (
    <div className="space-y-1.5 rounded-md border bg-muted/15 p-2.5">
      <SectionLabel>ID Token JWT 声明（本地解析）</SectionLabel>
      <DetailList columns={2}>
        <DetailItem label="邮箱" mono>
          {claims.email ?? "—"}
          {claims.emailVerified === true ? "（已验证）" : ""}
        </DetailItem>
        <DetailItem label="姓名">{claims.name ?? "—"}</DetailItem>
        <DetailItem label="签发者 (iss)" mono>
          {claims.iss ?? "—"}
        </DetailItem>
        <DetailItem label="受众 (aud)" mono>
          <span className="break-all">{claims.aud ?? "—"}</span>
        </DetailItem>
        <DetailItem label="Sub" mono>
          {claims.sub ?? "—"}
        </DetailItem>
        <DetailItem label="签发 / 过期">
          {claims.iat ? formatTimestamp(claims.iat * 1000) : "—"} /{" "}
          {claims.exp ? formatTimestamp(claims.exp * 1000) : "—"}
        </DetailItem>
      </DetailList>
    </div>
  )
}

const RemoteInspectBlock = ({
  result,
}: {
  result: GoogleCredentialInspectResponse | undefined
}) => {
  if (!result) return null
  const { userInfo, tokenInfo } = result
  return (
    <div className="space-y-3 rounded-md border border-primary/25 bg-primary/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <UserCheck className="size-3.5 text-primary" />
          Google 在线查询结果
        </span>
        <span className="text-[11px] text-muted-foreground">
          查询于 {formatTimestamp(result.checkedAt)}
        </span>
      </div>

      <div className="space-y-1.5">
        <SectionLabel>userinfo</SectionLabel>
        {userInfo.ok ? (
          <div className="flex items-start gap-3">
            {userInfo.picture ? (
              <img
                src={userInfo.picture}
                alt={userInfo.name ?? userInfo.email ?? "Google 头像"}
                className="size-10 shrink-0 rounded-full border object-cover"
                referrerPolicy="no-referrer"
              />
            ) : null}
            <DetailList columns={2} className="min-w-0 flex-1">
              <DetailItem label="姓名">{userInfo.name ?? "—"}</DetailItem>
              <DetailItem label="邮箱" mono>
                {userInfo.email ?? "—"}
                {userInfo.emailVerified === true ? "（已验证）" : ""}
              </DetailItem>
              <DetailItem label="Sub" mono>
                {userInfo.sub ?? "—"}
              </DetailItem>
              <DetailItem label="托管域 (hd)" mono>
                {userInfo.hd ?? "—"}
              </DetailItem>
            </DetailList>
          </div>
        ) : (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertTitle>
              userinfo 读取失败
              {userInfo.status ? `（HTTP ${userInfo.status}）` : ""}
            </AlertTitle>
            <AlertDescription>{userInfo.error ?? "未知错误"}</AlertDescription>
          </Alert>
        )}
      </div>

      <div className="space-y-1.5">
        <SectionLabel>tokeninfo</SectionLabel>
        {tokenInfo.ok ? (
          <div className="space-y-2">
            <DetailList columns={2}>
              <DetailItem label="剩余有效期">
                {tokenInfo.expiresIn !== null
                  ? `${tokenInfo.expiresIn} 秒（约 ${Math.round(tokenInfo.expiresIn / 60)} 分钟）`
                  : "—"}
              </DetailItem>
              <DetailItem label="access_type" mono>
                {tokenInfo.accessType ?? "—"}
              </DetailItem>
              <DetailItem label="过期时间">
                {tokenInfo.exp ? formatTimestamp(tokenInfo.exp * 1000) : "—"}
              </DetailItem>
              <DetailItem label="azp" mono>
                <span className="break-all">{tokenInfo.azp ?? "—"}</span>
              </DetailItem>
              <DetailItem label="aud" mono fullWidth>
                <span className="break-all">{tokenInfo.aud ?? "—"}</span>
              </DetailItem>
            </DetailList>
            {tokenInfo.scopes.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {tokenInfo.scopes.map((scope) => (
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
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertTitle>
              tokeninfo 校验失败
              {tokenInfo.status ? `（HTTP ${tokenInfo.status}）` : ""}
            </AlertTitle>
            <AlertDescription>{tokenInfo.error ?? "未知错误"}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  )
}

const AccountDetailDialog = ({
  account,
  onOpenChange,
}: {
  account: GoogleToolAccount | null
  onOpenChange: (open: boolean) => void
}) => (
  <Dialog open={account !== null} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
      {account ? (
        <>
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="break-all">{account.email}</span>
              {account.subscriptionTier ? (
                <Badge>{account.subscriptionTier}</Badge>
              ) : null}
            </DialogTitle>
            <DialogDescription>
              账号 ID：{account.id}
              {account.rawTier ? ` · ${account.rawTier}` : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <SectionLabel>账号元数据</SectionLabel>
              <DetailList columns={2}>
                <DetailItem label="显示名称">{account.name ?? "—"}</DetailItem>
                <DetailItem label="优先级">
                  {account.priority ?? "—"}
                </DetailItem>
                <DetailItem label="Project ID" mono>
                  {account.projectId ?? "—"}
                </DetailItem>
                <DetailItem label="OAuth Client Key" mono>
                  {account.oauthClientKey ?? "—"}
                </DetailItem>
                <DetailItem label="GCP ToS">
                  {account.isGcpTos === null
                    ? "—"
                    : account.isGcpTos
                      ? "是"
                      : "否"}
                </DetailItem>
                <DetailItem label="配额更新时间">
                  {formatTimestamp(account.quotaLastUpdated)}
                </DetailItem>
                <DetailItem label="创建时间">
                  {formatTimestamp(account.createdAt)}
                </DetailItem>
                <DetailItem label="最近使用">
                  {formatTimestamp(account.lastUsed)}
                </DetailItem>
              </DetailList>
            </div>

            {account.models.length > 0 ? (
              <div className="space-y-2">
                <SectionLabel count={account.models.length}>
                  模型配额快照
                </SectionLabel>
                <div className="space-y-2">
                  {account.models.map((model) => (
                    <div
                      key={model.name}
                      className="space-y-1.5 rounded-md border p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium">
                              {model.displayName ?? model.name}
                            </span>
                            {model.recommended ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                推荐
                              </Badge>
                            ) : null}
                            {model.supportsThinking ? (
                              <Badge variant="outline" className="text-[10px]">
                                思考
                              </Badge>
                            ) : null}
                            {model.supportsImages ? (
                              <Badge variant="outline" className="text-[10px]">
                                图像
                              </Badge>
                            ) : null}
                          </div>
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
                          value={Math.max(0, Math.min(100, model.percentage))}
                        />
                      ) : null}
                      {model.resetTime ? (
                        <p className="text-[11px] text-muted-foreground">
                          重置时间：{formatTimestamp(model.resetTime)}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {Object.keys(account.modelForwardingRules).length > 0 ? (
              <div className="space-y-2">
                <SectionLabel>模型转发规则</SectionLabel>
                <DetailList columns={1}>
                  {Object.entries(account.modelForwardingRules).map(
                    ([from, to]) => (
                      <DetailItem key={from} label={from} inline mono>
                        {to}
                      </DetailItem>
                    )
                  )}
                </DetailList>
              </div>
            ) : null}

            {account.deviceProfile ? (
              <div className="space-y-2">
                <SectionLabel>设备指纹 (device_profile)</SectionLabel>
                <DetailList columns={1}>
                  {Object.entries(account.deviceProfile).map(([key, value]) => (
                    <DetailItem key={key} label={key} mono>
                      <span className="break-all">{value}</span>
                    </DetailItem>
                  ))}
                </DetailList>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </DialogContent>
  </Dialog>
)

export const GoogleAccountsPanel = ({
  overview,
  isLoading,
  isError,
  error,
  keyword,
}: {
  overview: GoogleCredentialsOverview | undefined
  isLoading: boolean
  isError: boolean
  error: unknown
  keyword: string
}) => {
  const secretMutation = useReadGoogleCredentialSecret()
  const inspectMutation = useInspectGoogleCredential()
  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, string>
  >({})
  const [loadingSecretKey, setLoadingSecretKey] = useState<string | null>(null)
  const [inspectResults, setInspectResults] = useState<
    Record<string, GoogleCredentialInspectResponse>
  >({})
  const [inspectingKey, setInspectingKey] = useState<string | null>(null)
  const [detailAccount, setDetailAccount] = useState<GoogleToolAccount | null>(
    null
  )

  const normalized = keyword.trim().toLowerCase()

  const handleToggleReveal = async (
    source: GoogleCredentialSource,
    field: GoogleTokenField,
    accountId?: string
  ): Promise<void> => {
    const key = secretKeyOf(source, field, accountId)
    if (revealedSecrets[key] !== undefined) {
      setRevealedSecrets((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }
    setLoadingSecretKey(key)
    try {
      const result = await secretMutation.mutateAsync({
        source,
        field,
        ...(accountId ? { accountId } : {}),
      })
      setRevealedSecrets((prev) => ({ ...prev, [key]: result.value }))
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setLoadingSecretKey(null)
    }
  }

  const handleCopy = async (
    source: GoogleCredentialSource,
    field: GoogleTokenField,
    accountId?: string
  ): Promise<void> => {
    const key = secretKeyOf(source, field, accountId)
    let value = revealedSecrets[key]
    if (value === undefined) {
      setLoadingSecretKey(key)
      try {
        const result = await secretMutation.mutateAsync({
          source,
          field,
          ...(accountId ? { accountId } : {}),
        })
        value = result.value
      } catch (err) {
        toast.error(describeError(err))
        return
      } finally {
        setLoadingSecretKey(null)
      }
    }
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`已复制 ${FIELD_LABELS[field]}`)
    } catch (err) {
      toast.error(`复制失败：${describeError(err)}`)
    }
  }

  const handleInspect = async (
    source: GoogleCredentialSource,
    accountId?: string
  ): Promise<void> => {
    const key = targetKeyOf(source, accountId)
    setInspectingKey(key)
    try {
      const result = await inspectMutation.mutateAsync({
        source,
        ...(accountId ? { accountId } : {}),
      })
      setInspectResults((prev) => ({ ...prev, [key]: result }))
      if (result.userInfo.ok && result.tokenInfo.ok) {
        toast.success("已从 Google 读取最新账号与 Token 信息")
      } else {
        toast.warning("Google 在线查询已完成，部分接口返回异常")
      }
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setInspectingKey(null)
    }
  }

  if (isLoading && !overview) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        正在读取本机 Google 登录凭据…
      </p>
    )
  }

  if (isError && !overview) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="size-4" />
        <AlertTitle>读取本机凭据失败</AlertTitle>
        <AlertDescription>{describeError(error)}</AlertDescription>
      </Alert>
    )
  }

  if (!overview) return null

  const matchText = (parts: Array<string | null | undefined>): boolean => {
    if (!normalized) return true
    return parts.filter(Boolean).join("\n").toLowerCase().includes(normalized)
  }

  const showKeychain = matchText([
    "keychain",
    "钥匙串",
    "antigravity ide",
    overview.keychain.email,
    overview.keychain.authMethod,
    overview.keychain.writerId,
    overview.keychain.refreshToken.sha256Prefix,
  ])

  const showGeminiCli = matchText([
    "gemini cli",
    "oauth_creds",
    overview.geminiCli.activeAccount,
    overview.geminiCli.idTokenClaims?.email,
    overview.geminiCli.refreshToken.sha256Prefix,
    ...overview.geminiCli.scopes,
  ])

  const visibleAccounts = overview.antigravityTools.accounts.filter((acct) =>
    matchText([
      "antigravity tools",
      acct.email,
      acct.name,
      acct.id,
      acct.projectId,
      acct.subscriptionTier,
      acct.rawTier,
      acct.oauthClientKey,
      acct.refreshToken.sha256Prefix,
    ])
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant={overview.chrome.available ? "secondary" : "outline"}>
          Chrome：{overview.chrome.profiles.length} 个 Profile /{" "}
          {overview.chrome.uniqueAccountCount} 个账号
        </Badge>
        <Badge variant={overview.keychain.available ? "secondary" : "outline"}>
          钥匙串：
          {overview.keychain.available ? "已读取" : overview.keychain.status}
        </Badge>
        <Badge variant={overview.geminiCli.available ? "secondary" : "outline"}>
          Gemini CLI：
          {overview.geminiCli.available ? "已读取" : overview.geminiCli.status}
        </Badge>
        <Badge
          variant={
            overview.antigravityTools.available ? "secondary" : "outline"
          }
        >
          Tools 账号池：{overview.antigravityTools.accounts.length} 个
        </Badge>
        <span className="ml-auto">
          最近扫描：{formatTimestamp(overview.checkedAt)}
        </span>
      </div>

      <Alert>
        <KeyRound className="size-4" />
        <AlertTitle>默认脱敏展示，按需读取明文与在线信息</AlertTitle>
        <AlertDescription>
          列表默认仅显示 Token 预览、长度与 SHA256 前 16
          位。点击「显示」或「复制」才会向服务端读取对应字段明文；点击「读取在线登录态」或「读取在线信息」会直接向
          Google 查询最新账号状态，不会修改本地凭据文件。
        </AlertDescription>
      </Alert>

      <GoogleChromeSection chrome={overview.chrome} keyword={keyword} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {showKeychain ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Antigravity IDE（macOS 钥匙串）</span>
                    {overview.keychain.available ? (
                      <ExpiryBadge
                        expired={overview.keychain.expired}
                        expiryMs={overview.keychain.expiryMs}
                      />
                    ) : (
                      <Badge variant="outline">
                        {overview.keychain.status === "locked"
                          ? "需解锁授权"
                          : "不可用"}
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="font-mono text-xs">
                    svce={overview.keychain.service} · acct=
                    {overview.keychain.account}
                  </CardDescription>
                </div>
                {overview.keychain.available &&
                overview.keychain.accessToken.present ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={inspectingKey === "keychain"}
                    onClick={() => void handleInspect("keychain")}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={
                        inspectingKey === "keychain" ? "animate-spin" : ""
                      }
                    />
                    {inspectingKey === "keychain" ? "查询中…" : "读取在线信息"}
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {overview.keychain.available ? (
                <>
                  <DetailList columns={2}>
                    <DetailItem label="账号邮箱" mono>
                      {overview.keychain.email ?? "—"}
                    </DetailItem>
                    <DetailItem label="认证方式" mono>
                      {overview.keychain.authMethod ?? "—"}
                    </DetailItem>
                    <DetailItem label="过期时间">
                      {formatTimestamp(overview.keychain.expiryMs)}
                    </DetailItem>
                    <DetailItem label="Writer ID" mono>
                      <span className="break-all">
                        {overview.keychain.writerId ?? "—"}
                      </span>
                    </DetailItem>
                  </DetailList>

                  <div className="space-y-2">
                    <TokenFieldRow
                      source="keychain"
                      field="access_token"
                      digest={overview.keychain.accessToken}
                      revealedValue={
                        revealedSecrets[secretKeyOf("keychain", "access_token")]
                      }
                      loading={
                        loadingSecretKey ===
                        secretKeyOf("keychain", "access_token")
                      }
                      onToggleReveal={handleToggleReveal}
                      onCopy={handleCopy}
                    />
                    <TokenFieldRow
                      source="keychain"
                      field="refresh_token"
                      digest={overview.keychain.refreshToken}
                      revealedValue={
                        revealedSecrets[
                          secretKeyOf("keychain", "refresh_token")
                        ]
                      }
                      loading={
                        loadingSecretKey ===
                        secretKeyOf("keychain", "refresh_token")
                      }
                      onToggleReveal={handleToggleReveal}
                      onCopy={handleCopy}
                    />
                  </div>

                  <RemoteInspectBlock result={inspectResults.keychain} />
                </>
              ) : (
                <Alert variant="destructive">
                  <ShieldAlert className="size-4" />
                  <AlertTitle>未能读取钥匙串凭据</AlertTitle>
                  <AlertDescription>
                    {overview.keychain.error ?? "未找到凭据"}
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        ) : null}

        {showGeminiCli ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Gemini CLI（~/.gemini）</span>
                    {overview.geminiCli.available ? (
                      <ExpiryBadge
                        expired={overview.geminiCli.expired}
                        expiryMs={overview.geminiCli.expiryDateMs}
                      />
                    ) : (
                      <Badge variant="outline">未发现</Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="truncate font-mono text-xs">
                    {overview.geminiCli.oauthCredsPath}
                  </CardDescription>
                </div>
                {overview.geminiCli.available &&
                overview.geminiCli.accessToken.present ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={inspectingKey === "gemini-cli"}
                    onClick={() => void handleInspect("gemini-cli")}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={
                        inspectingKey === "gemini-cli" ? "animate-spin" : ""
                      }
                    />
                    {inspectingKey === "gemini-cli"
                      ? "查询中…"
                      : "读取在线信息"}
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {overview.geminiCli.available ? (
                <>
                  <DetailList columns={2}>
                    <DetailItem label="活跃账号" mono>
                      {overview.geminiCli.activeAccount ?? "—"}
                    </DetailItem>
                    <DetailItem label="过期时间">
                      {formatTimestamp(overview.geminiCli.expiryDateMs)}
                    </DetailItem>
                    <DetailItem label="Token 类型" mono>
                      {overview.geminiCli.tokenType ?? "—"}
                    </DetailItem>
                    <DetailItem label="历史账号">
                      {overview.geminiCli.oldAccounts.length > 0
                        ? overview.geminiCli.oldAccounts.join(", ")
                        : "无"}
                    </DetailItem>
                  </DetailList>

                  {overview.geminiCli.scopes.length > 0 ? (
                    <div className="space-y-1.5">
                      <SectionLabel count={overview.geminiCli.scopes.length}>
                        授权范围 (scope)
                      </SectionLabel>
                      <div className="flex flex-wrap gap-1">
                        {overview.geminiCli.scopes.map((scope) => (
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

                  <IdTokenClaimsBlock
                    claims={overview.geminiCli.idTokenClaims}
                  />

                  <div className="space-y-2">
                    <TokenFieldRow
                      source="gemini-cli"
                      field="access_token"
                      digest={overview.geminiCli.accessToken}
                      revealedValue={
                        revealedSecrets[
                          secretKeyOf("gemini-cli", "access_token")
                        ]
                      }
                      loading={
                        loadingSecretKey ===
                        secretKeyOf("gemini-cli", "access_token")
                      }
                      onToggleReveal={handleToggleReveal}
                      onCopy={handleCopy}
                    />
                    <TokenFieldRow
                      source="gemini-cli"
                      field="refresh_token"
                      digest={overview.geminiCli.refreshToken}
                      revealedValue={
                        revealedSecrets[
                          secretKeyOf("gemini-cli", "refresh_token")
                        ]
                      }
                      loading={
                        loadingSecretKey ===
                        secretKeyOf("gemini-cli", "refresh_token")
                      }
                      onToggleReveal={handleToggleReveal}
                      onCopy={handleCopy}
                    />
                    <TokenFieldRow
                      source="gemini-cli"
                      field="id_token"
                      digest={overview.geminiCli.idToken}
                      revealedValue={
                        revealedSecrets[secretKeyOf("gemini-cli", "id_token")]
                      }
                      loading={
                        loadingSecretKey ===
                        secretKeyOf("gemini-cli", "id_token")
                      }
                      onToggleReveal={handleToggleReveal}
                      onCopy={handleCopy}
                    />
                  </div>

                  <RemoteInspectBlock result={inspectResults["gemini-cli"]} />
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {overview.geminiCli.error ?? "未找到 Gemini CLI 凭据文件"}
                </p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <section className="space-y-3">
        <SectionLabel
          count={visibleAccounts.length}
          actions={
            <span className="truncate font-mono text-[11px] font-normal text-muted-foreground">
              {overview.antigravityTools.accountsIndexPath}
            </span>
          }
        >
          Antigravity Tools 本地账号池
        </SectionLabel>

        {overview.antigravityTools.status !== "ok" ? (
          <Alert>
            <AlertCircle className="size-4" />
            <AlertTitle>未读取到 Antigravity Tools 账号池</AlertTitle>
            <AlertDescription>
              {overview.antigravityTools.error ?? "目录不存在"}
            </AlertDescription>
          </Alert>
        ) : visibleAccounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">没有匹配的账号。</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {visibleAccounts.map((account) => {
              const targetKey = targetKeyOf("antigravity-tools", account.id)
              const hasIssue =
                account.disabled ||
                account.proxyDisabled ||
                account.validationBlocked ||
                account.banned ||
                account.isForbidden
              return (
                <Card key={account.id} className="flex flex-col">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <CardTitle className="flex flex-wrap items-center gap-1.5 text-sm">
                          <span className="break-all font-mono">
                            {account.email}
                          </span>
                          {account.isCurrent ? (
                            <Badge variant="default">当前账号</Badge>
                          ) : null}
                          {account.isClassicCurrent ? (
                            <Badge variant="secondary">经典版当前</Badge>
                          ) : null}
                          {account.subscriptionTier ? (
                            <Badge variant="outline">
                              {account.subscriptionTier}
                            </Badge>
                          ) : null}
                          {account.matchesKeychain ? (
                            <Badge variant="secondary" className="gap-1">
                              <CheckCircle2 className="size-3" />
                              与钥匙串一致
                            </Badge>
                          ) : null}
                        </CardTitle>
                        <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span>{account.name ?? account.id}</span>
                          {account.rawTier ? (
                            <span className="font-mono">{account.rawTier}</span>
                          ) : null}
                          <ExpiryBadge
                            expired={account.expired}
                            expiryMs={account.expiryTimestampMs}
                          />
                        </CardDescription>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={
                            !account.accessToken.present ||
                            inspectingKey === targetKey
                          }
                          onClick={() =>
                            void handleInspect("antigravity-tools", account.id)
                          }
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={
                              inspectingKey === targetKey ? "animate-spin" : ""
                            }
                          />
                          {inspectingKey === targetKey
                            ? "查询中…"
                            : "读取在线信息"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDetailAccount(account)}
                        >
                          <Sparkles aria-hidden="true" />
                          模型与详情
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3">
                    {hasIssue ? (
                      <div className="flex flex-wrap gap-1.5">
                        {account.banned ? (
                          <Badge variant="destructive">已封禁</Badge>
                        ) : null}
                        {account.validationBlocked ? (
                          <Badge variant="destructive">验证受阻</Badge>
                        ) : null}
                        {account.isForbidden ? (
                          <Badge variant="destructive">
                            配额禁止
                            {account.forbiddenReason
                              ? `：${account.forbiddenReason}`
                              : ""}
                          </Badge>
                        ) : null}
                        {account.disabled ? (
                          <Badge variant="outline">已禁用</Badge>
                        ) : null}
                        {account.proxyDisabled ? (
                          <Badge variant="outline">代理已禁用</Badge>
                        ) : null}
                      </div>
                    ) : null}

                    <DetailList columns={2}>
                      <DetailItem label="Project ID" mono>
                        {account.projectId ?? "—"}
                      </DetailItem>
                      <DetailItem label="OAuth Client" mono>
                        {account.oauthClientKey ?? "—"}
                      </DetailItem>
                      <DetailItem label="最近使用">
                        {formatTimestamp(account.lastUsed)}
                      </DetailItem>
                      <DetailItem label="配额快照时间">
                        {formatTimestamp(account.quotaLastUpdated)}
                      </DetailItem>
                    </DetailList>

                    {account.quotaGroups.length > 0 ? (
                      <div className="space-y-2 rounded-md border bg-muted/15 p-2.5">
                        <SectionLabel>配额快照</SectionLabel>
                        {account.quotaGroups.map((group) => (
                          <div key={group.displayName} className="space-y-2">
                            <p className="text-xs font-medium">
                              {group.displayName}
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {group.buckets.map((bucket) => {
                                const percent = Math.round(
                                  Math.max(
                                    0,
                                    Math.min(
                                      100,
                                      bucket.remainingFraction * 100
                                    )
                                  )
                                )
                                return (
                                  <div
                                    key={bucket.bucketId || bucket.window}
                                    className="space-y-1"
                                  >
                                    <Progress value={percent}>
                                      <div className="flex items-center justify-between gap-2">
                                        <ProgressLabel className="text-[11px]">
                                          {bucket.window || bucket.displayName}
                                        </ProgressLabel>
                                        <ProgressValue className="text-[11px]">
                                          {() => `${percent}%`}
                                        </ProgressValue>
                                      </div>
                                    </Progress>
                                    {bucket.resetTime ? (
                                      <p className="text-[10px] text-muted-foreground">
                                        重置：
                                        {formatTimestamp(bucket.resetTime)}
                                      </p>
                                    ) : null}
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <TokenFieldRow
                        source="antigravity-tools"
                        accountId={account.id}
                        field="access_token"
                        digest={account.accessToken}
                        revealedValue={
                          revealedSecrets[
                            secretKeyOf(
                              "antigravity-tools",
                              "access_token",
                              account.id
                            )
                          ]
                        }
                        loading={
                          loadingSecretKey ===
                          secretKeyOf(
                            "antigravity-tools",
                            "access_token",
                            account.id
                          )
                        }
                        onToggleReveal={handleToggleReveal}
                        onCopy={handleCopy}
                      />
                      <TokenFieldRow
                        source="antigravity-tools"
                        accountId={account.id}
                        field="refresh_token"
                        digest={account.refreshToken}
                        revealedValue={
                          revealedSecrets[
                            secretKeyOf(
                              "antigravity-tools",
                              "refresh_token",
                              account.id
                            )
                          ]
                        }
                        loading={
                          loadingSecretKey ===
                          secretKeyOf(
                            "antigravity-tools",
                            "refresh_token",
                            account.id
                          )
                        }
                        onToggleReveal={handleToggleReveal}
                        onCopy={handleCopy}
                      />
                      <TokenFieldRow
                        source="antigravity-tools"
                        accountId={account.id}
                        field="id_token"
                        digest={account.idToken}
                        revealedValue={
                          revealedSecrets[
                            secretKeyOf(
                              "antigravity-tools",
                              "id_token",
                              account.id
                            )
                          ]
                        }
                        loading={
                          loadingSecretKey ===
                          secretKeyOf(
                            "antigravity-tools",
                            "id_token",
                            account.id
                          )
                        }
                        onToggleReveal={handleToggleReveal}
                        onCopy={handleCopy}
                      />
                    </div>

                    <RemoteInspectBlock result={inspectResults[targetKey]} />
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      <AccountDetailDialog
        account={detailAccount}
        onOpenChange={(open) => {
          if (!open) setDetailAccount(null)
        }}
      />
    </div>
  )
}
