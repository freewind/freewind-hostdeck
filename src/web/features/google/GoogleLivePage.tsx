import { PageHeader } from "@freewind-ui/components/page-header"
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
import { Input } from "@freewind-ui/primitives/input"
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
  GoogleLiveItemKey,
  GoogleLiveItemResponse,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import {
  Activity,
  AlertCircle,
  AppWindow,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Globe,
  HardDrive,
  KeyRound,
  Mail,
  MapPin,
  RefreshCw,
  Search,
  UserRound,
  Wallet,
} from "lucide-react"
import { type ComponentType, useMemo, useState } from "react"
import { toast } from "sonner"
import {
  useCachedGoogleLiveItems,
  useFetchGoogleLiveItem,
  useGoogleCredentials,
} from "./queries"

type AccountOption = {
  email: string
  displayName: string | null
  sources: string[]
}

type LiveItemDef = {
  key: GoogleLiveItemKey
  title: string
  description: string
  icon: ComponentType<{ className?: string }>
}

const LIVE_ITEM_DEFS: readonly LiveItemDef[] = [
  {
    key: "chrome_sessions",
    title: "Chrome 登录态",
    description: "ListAccounts 校验各 Profile 下的 /u/i 会话",
    icon: Globe,
  },
  {
    key: "personal_info",
    title: "个人资料",
    description: "姓名、性别、邮箱、电话、生日、地址与密码更新时间",
    icon: UserRound,
  },
  {
    key: "location",
    title: "地区与语言",
    description: "账号关联国家/地区、当前检测地区与语言列表",
    icon: MapPin,
  },
  {
    key: "payments",
    title: "钱包与支付",
    description: "Google 钱包支付方式尾号、Google Play 余额等",
    icon: Wallet,
  },
  {
    key: "gmail",
    title: "Gmail 未读与最新邮件",
    description: "Atom feed 未读总数与最近 20 封主题摘要",
    icon: Mail,
  },
  {
    key: "google_one_storage",
    title: "Google One 存储空间",
    description: "one.google.com/storage 总配额与各服务占用",
    icon: HardDrive,
  },
  {
    key: "subscriptions",
    title: "Google 订阅",
    description: "myaccount.google.com/subscriptions 有效与历史订阅",
    icon: CreditCard,
  },
  {
    key: "connections",
    title: "第三方关联应用",
    description: "myaccount.google.com/connections 已授权应用列表",
    icon: AppWindow,
  },
  {
    key: "oauth",
    title: "OAuth Token 核验",
    description: "userinfo / tokeninfo 在线校验与本地配额快照",
    icon: KeyRound,
  },
]

const LIVE_ITEM_KEYS = LIVE_ITEM_DEFS.map((item) => item.key)

type LiveTableRow = {
  def: LiveItemDef
  result: GoogleLiveItemResponse | undefined
  loading: boolean
  errorText: string | null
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

const renderRowSummary = (row: LiveTableRow) => {
  if (row.loading) {
    return <span className="text-xs text-muted-foreground">正在读取…</span>
  }
  if (row.errorText && !row.result) {
    return <span className="text-xs text-destructive">{row.errorText}</span>
  }
  const res = row.result
  if (!res) {
    return (
      <span className="text-xs text-muted-foreground">
        点击右侧「刷新」按需获取
      </span>
    )
  }
  if (!res.ok && res.error) {
    return <span className="text-xs text-destructive">{res.error}</span>
  }

  switch (row.def.key) {
    case "chrome_sessions": {
      const profiles = res.chromeProfiles ?? []
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {profiles.flatMap((profile) =>
            profile.accounts.map((acct) => (
              <Badge
                key={`${profile.dirName}:${acct.gaiaId ?? acct.sessionIndex}`}
                variant={acct.isAuthValid ? "secondary" : "destructive"}
                className="font-mono text-[10px]"
              >
                {profile.dirName} /u/{acct.sessionIndex ?? "?"}
                {acct.isDefault ? " 默认" : ""}
                {acct.isAuthValid ? "" : " 需重登"}
              </Badge>
            ))
          )}
        </div>
      )
    }
    case "personal_info": {
      const fields = res.personalInfo ?? []
      const nameField = fields.find((f) => f.route === "profile/name")
      const phoneField = fields.find((f) => f.route === "phone")
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {fields.length} 项资料
          </Badge>
          {nameField ? (
            <span className="font-medium">{nameField.value}</span>
          ) : null}
          {phoneField ? (
            <span className="text-muted-foreground">已绑定电话</span>
          ) : null}
        </div>
      )
    }
    case "location": {
      const loc = res.location
      if (!loc) return <span className="text-xs text-muted-foreground">—</span>
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {loc.associatedCountry ? (
            <Badge variant="secondary" className="font-mono text-[10px]">
              关联地区 {loc.associatedCountry}
            </Badge>
          ) : null}
          {loc.detectedCountry ? (
            <Badge variant="outline" className="font-mono text-[10px]">
              当前检测 {loc.detectedCountry}
            </Badge>
          ) : null}
          {loc.languages.length > 0 ? (
            <span className="truncate text-muted-foreground">
              {loc.languages.map((l) => l.name).join("、")}
            </span>
          ) : null}
        </div>
      )
    }
    case "payments": {
      const pay = res.payments
      if (!pay) return <span className="text-xs text-muted-foreground">—</span>
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {pay.paymentMethods.length} 种支付方式
          </Badge>
          {pay.playBalance ? (
            <Badge variant="outline" className="text-[10px] tabular-nums">
              余额 {pay.playBalance}
            </Badge>
          ) : null}
          {pay.paymentMethods[0] ? (
            <span className="truncate text-muted-foreground">
              {pay.paymentMethods[0]}
            </span>
          ) : null}
        </div>
      )
    }
    case "gmail": {
      const gmail = res.gmail
      if (!gmail)
        return <span className="text-xs text-muted-foreground">—</span>
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="outline" className="tabular-nums">
            {(gmail.unreadCount ?? 0).toLocaleString("zh-CN")} 未读
          </Badge>
          {gmail.recentMessages.length > 0 ? (
            <span className="truncate text-muted-foreground">
              最新：{gmail.recentMessages[0]?.title}
            </span>
          ) : null}
        </div>
      )
    }
    case "google_one_storage": {
      const s = res.storage
      if (!s) return <span className="text-xs text-muted-foreground">—</span>
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium tabular-nums">
            {s.usedLabel ?? "—"} / {s.totalLabel ?? "—"}
          </span>
          {s.usedPercent !== null ? (
            <Badge
              variant={s.usedPercent >= 90 ? "destructive" : "secondary"}
              className="text-[10px] tabular-nums"
            >
              {s.usedPercent}%
            </Badge>
          ) : null}
          {s.freeLabel ? (
            <span className="text-muted-foreground">剩余 {s.freeLabel}</span>
          ) : null}
        </div>
      )
    }
    case "subscriptions": {
      const subs = res.subscriptions ?? []
      const activeCount = subs.filter((s) => s.active).length
      const inactiveCount = subs.length - activeCount
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {activeCount} 个生效中
          </Badge>
          {inactiveCount > 0 ? (
            <Badge variant="outline" className="text-[10px] tabular-nums">
              {inactiveCount} 个已过期
            </Badge>
          ) : null}
          {subs.slice(0, 2).map((sub) => (
            <span
              key={`${sub.appName}:${sub.planName}`}
              className="text-muted-foreground"
            >
              {sub.appName}
            </span>
          ))}
        </div>
      )
    }
    case "connections": {
      const apps = res.connections ?? []
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary" className="text-[10px] tabular-nums">
            {apps.length} 个应用
          </Badge>
          <span className="truncate text-muted-foreground">
            {apps
              .slice(0, 4)
              .map((a) => a.name)
              .join("、")}
            {apps.length > 4 ? "…" : ""}
          </span>
        </div>
      )
    }
    case "oauth": {
      const list = res.oauthResults ?? []
      if (list.length === 0) {
        return (
          <span className="text-xs text-muted-foreground">
            本机无该账号的 OAuth Token
          </span>
        )
      }
      const okCount = list.filter(
        (item) => item.userInfo.ok && item.tokenInfo.ok
      ).length
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge
            variant={okCount > 0 ? "secondary" : "destructive"}
            className="text-[10px] tabular-nums"
          >
            {okCount} / {list.length} 有效
          </Badge>
          {list
            .filter((item) => item.subscriptionTier)
            .slice(0, 1)
            .map((item) => (
              <Badge key={item.key} variant="outline" className="text-[10px]">
                {item.subscriptionTier}
              </Badge>
            ))}
          {list.find((item) => item.tokenInfo.ok)?.tokenInfo.expiresIn !=
          null ? (
            <span className="text-muted-foreground">
              剩余{" "}
              {formatExpiresIn(
                list.find((item) => item.tokenInfo.ok)?.tokenInfo.expiresIn ??
                  null
              )}
            </span>
          ) : null}
        </div>
      )
    }
  }
}

const renderExpandedDetails = (row: LiveTableRow) => {
  const res = row.result
  if (!res) {
    return (
      <p className="bg-muted/20 p-3 text-xs text-muted-foreground">
        尚未拉取该项数据，点击右侧「刷新」即可获取。
      </p>
    )
  }

  return (
    <div className="space-y-3 bg-muted/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          {res.sourceLabel ? <span>来源：{res.sourceLabel}</span> : null}
          {res.status !== null ? <span>HTTP {res.status}</span> : null}
          <span>耗时 {(res.durationMs / 1000).toFixed(2)}s</span>
        </div>
        {res.sourceUrl ? (
          <a
            href={res.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => event.stopPropagation()}
            className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
          >
            打开来源 URL
            <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>

      {!res.ok && res.error ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>{row.def.title} 读取失败</AlertTitle>
          <AlertDescription>{res.error}</AlertDescription>
        </Alert>
      ) : null}

      {row.def.key === "chrome_sessions" && res.chromeProfiles ? (
        <div className="space-y-2">
          {res.chromeProfiles.map((profile) => (
            <div
              key={profile.dirName}
              className="rounded-md border bg-background p-2.5"
            >
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="font-medium">{profile.displayName}</span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {profile.dirName}
                </Badge>
                {!profile.ok && profile.error ? (
                  <span className="text-destructive">{profile.error}</span>
                ) : null}
              </div>
              {profile.accounts.map((acct) => (
                <DetailList
                  key={acct.gaiaId ?? String(acct.sessionIndex)}
                  columns={3}
                >
                  <DetailItem label="会话索引" mono>
                    /u/{acct.sessionIndex ?? "?"}
                    {acct.isDefault ? "（默认）" : ""}
                  </DetailItem>
                  <DetailItem label="显示名">
                    {acct.displayName ?? "—"}
                  </DetailItem>
                  <DetailItem label="Gaia ID" mono>
                    {acct.gaiaId ?? "—"}
                  </DetailItem>
                </DetailList>
              ))}
            </div>
          ))}
        </div>
      ) : null}

      {row.def.key === "personal_info" && res.personalInfo ? (
        res.personalInfo.length === 0 ? (
          <p className="text-muted-foreground">未提取到个人资料字段。</p>
        ) : (
          <DetailList columns={3}>
            {res.personalInfo.map((field) => (
              <DetailItem
                key={`${field.route ?? field.label}:${field.label}`}
                label={field.label}
              >
                {field.value}
              </DetailItem>
            ))}
          </DetailList>
        )
      ) : null}

      {row.def.key === "location" && res.location ? (
        <div className="space-y-2">
          <DetailList columns={3}>
            <DetailItem label="账号关联国家/地区" mono>
              {res.location.associatedCountry ?? "—"}
            </DetailItem>
            <DetailItem label="当前检测地区" mono>
              {res.location.detectedCountry ?? "—"}
            </DetailItem>
            <DetailItem label="语言设置">
              {res.location.languages.length > 0
                ? res.location.languages
                    .map((l) => (l.code ? `${l.name} (${l.code})` : l.name))
                    .join("、")
                : "—"}
            </DetailItem>
          </DetailList>
          {res.location.errorNote ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              部分子项读取异常：{res.location.errorNote}
            </p>
          ) : null}
          {res.location.languageSourceUrl ? (
            <a
              href={res.location.languageSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
            >
              打开语言设置页
              <ExternalLink className="size-3" />
            </a>
          ) : null}
        </div>
      ) : null}

      {row.def.key === "payments" && res.payments ? (
        <div className="space-y-3">
          <DetailList columns={2}>
            <DetailItem label="支付方式">
              {res.payments.paymentMethods.length > 0
                ? res.payments.paymentMethods.join(" · ")
                : "未绑定"}
            </DetailItem>
            <DetailItem label="Google Play 余额">
              {res.payments.playBalance ?? "—"}
            </DetailItem>
          </DetailList>
          {res.payments.groups.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {res.payments.groups.map((group) => (
                <div
                  key={group.title}
                  className="space-y-1 rounded-md border bg-background p-2.5"
                >
                  <p className="font-medium">{group.title}</p>
                  <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                    {group.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
          {res.payments.manageUrl ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <span>完整卡详情需在 Google 页面完成二次验证。</span>
              <a
                href={res.payments.manageUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
              >
                前往管理付款方式
                <ExternalLink className="size-3" />
              </a>
            </div>
          ) : null}
        </div>
      ) : null}

      {row.def.key === "gmail" && res.gmail ? (
        <div className="space-y-2">
          <DetailList columns={3}>
            <DetailItem label="未读总数">
              {(res.gmail.unreadCount ?? 0).toLocaleString("zh-CN")} 封
            </DetailItem>
            <DetailItem label="Feed 标题">
              {res.gmail.feedTitle ?? "—"}
            </DetailItem>
            <DetailItem label="最近更新">
              {formatTimestamp(res.gmail.modified)}
            </DetailItem>
          </DetailList>
          {res.gmail.recentMessages.length > 0 ? (
            <div className="space-y-1.5">
              <SectionLabel count={res.gmail.recentMessages.length}>
                最新未读邮件
              </SectionLabel>
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {res.gmail.recentMessages.map((msg, idx) => (
                  <div
                    key={msg.id ?? String(idx)}
                    className="rounded-md border bg-background px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {msg.title}
                      </span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {formatTimestamp(msg.issued)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {msg.authorName ?? msg.authorEmail ?? "未知发件人"}
                      {msg.authorName && msg.authorEmail
                        ? ` <${msg.authorEmail}>`
                        : ""}
                    </p>
                    {msg.summary ? (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground/90">
                        {msg.summary}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {row.def.key === "google_one_storage" && res.storage ? (
        <div className="space-y-3">
          <div className="space-y-1.5 rounded-md border bg-background p-2.5">
            <Progress value={res.storage.usedPercent ?? 0}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ProgressLabel className="text-xs">
                  {res.storage.summaryText ??
                    `${res.storage.usedLabel ?? "—"} / ${res.storage.totalLabel ?? "—"}`}
                </ProgressLabel>
                <ProgressValue className="text-xs">
                  {() =>
                    res.storage?.usedPercent !== null &&
                    res.storage?.usedPercent !== undefined
                      ? `${res.storage.usedPercent}%`
                      : "—"
                  }
                </ProgressValue>
              </div>
            </Progress>
            <DetailList columns={3} className="pt-1">
              <DetailItem label="当前方案" mono>
                {res.storage.planLabel ?? res.storage.planSku ?? "—"}
              </DetailItem>
              <DetailItem label="已用空间">
                {res.storage.usedLabel ?? "—"}
              </DetailItem>
              <DetailItem label="剩余空间">
                {res.storage.freeLabel ?? "—"}
              </DetailItem>
            </DetailList>
          </div>
          {res.storage.breakdown.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {res.storage.breakdown.map((item) => (
                <div
                  key={item.label}
                  className="space-y-1 rounded-md border bg-background p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                      {item.iconUrl ? (
                        <img
                          src={item.iconUrl}
                          alt={item.label}
                          className="size-4 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {item.usedLabel ?? "—"}
                    </span>
                  </div>
                  <Progress value={Math.min(100, item.percent ?? 0)} />
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    占比 {item.percent ?? 0}%
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {row.def.key === "subscriptions" && res.subscriptions ? (
        res.subscriptions.length === 0 ? (
          <p className="text-muted-foreground">该账号暂无订阅记录。</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {res.subscriptions.map((sub) => (
              <div
                key={`${sub.appName}:${sub.planName ?? ""}:${sub.statusText ?? ""}:${String(sub.active)}`}
                className="flex items-start gap-2.5 rounded-md border bg-background p-2.5"
              >
                {sub.iconUrl ? (
                  <img
                    src={sub.iconUrl}
                    alt={sub.appName}
                    className="size-8 shrink-0 rounded-md border object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{sub.appName}</span>
                    <Badge
                      variant={sub.active ? "secondary" : "outline"}
                      className="text-[10px]"
                    >
                      {sub.active ? "生效中" : "已过期"}
                    </Badge>
                  </div>
                  {sub.planName ? <p>{sub.planName}</p> : null}
                  {sub.statusText ? (
                    <p className="text-[11px] text-muted-foreground">
                      {sub.statusText}
                    </p>
                  ) : null}
                </div>
                {sub.manageUrl ? (
                  <a
                    href={sub.manageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    aria-label={`管理 ${sub.appName} 订阅`}
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        )
      ) : null}

      {row.def.key === "connections" && res.connections ? (
        res.connections.length === 0 ? (
          <p className="text-muted-foreground">该账号暂无第三方关联应用。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {res.connections.map((app) => (
              <Badge
                key={app.name}
                variant="outline"
                className="gap-1.5 bg-background py-1"
              >
                {app.iconUrl ? (
                  <img
                    src={app.iconUrl}
                    alt={app.name}
                    className="size-3.5 rounded-sm object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <span>{app.name}</span>
              </Badge>
            ))}
          </div>
        )
      ) : null}

      {row.def.key === "oauth" && res.oauthResults ? (
        res.oauthResults.length === 0 ? (
          <p className="text-muted-foreground">
            本机钥匙串、Gemini CLI 和 Antigravity Tools 中均未找到该邮箱的 OAuth
            Token。
          </p>
        ) : (
          <div className="space-y-2">
            {res.oauthResults.map((item) => {
              const ok = item.userInfo.ok && item.tokenInfo.ok
              return (
                <div
                  key={item.key}
                  className="space-y-2 rounded-md border bg-background p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{item.label}</span>
                    <Badge variant={ok ? "secondary" : "destructive"}>
                      {ok ? "有效" : "异常 / 已过期"}
                    </Badge>
                  </div>
                  <DetailList columns={3}>
                    <DetailItem label="userinfo">
                      {item.userInfo.ok
                        ? `${item.userInfo.name ?? item.userInfo.email ?? "OK"}${item.userInfo.emailVerified ? "（已验证）" : ""}`
                        : (item.userInfo.error ?? "失败")}
                    </DetailItem>
                    <DetailItem label="剩余有效期">
                      {item.tokenInfo.ok
                        ? formatExpiresIn(item.tokenInfo.expiresIn)
                        : (item.tokenInfo.error ?? "失败")}
                    </DetailItem>
                    <DetailItem label="订阅层级" mono>
                      {item.rawTier ?? item.subscriptionTier ?? "—"}
                    </DetailItem>
                  </DetailList>
                  {item.quotaSummary.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                </div>
              )
            })}
          </div>
        )
      ) : null}
    </div>
  )
}

export const GoogleLivePage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const credentialsQuery = useGoogleCredentials()
  const [selectedEmail, setSelectedEmail] = useState("")
  const [keyword, setKeyword] = useState("")

  const accountOptions = useMemo(
    () => collectAccountOptions(credentialsQuery.data),
    [credentialsQuery.data]
  )
  const effectiveEmail =
    selectedEmail &&
    accountOptions.some(
      (item) => item.email.toLowerCase() === selectedEmail.toLowerCase()
    )
      ? selectedEmail
      : (accountOptions[0]?.email ?? "")

  const itemMutation = useFetchGoogleLiveItem()
  const [, setVersion] = useState(0)
  const [loadingItems, setLoadingItems] = useState<Record<string, boolean>>({})
  const [errorMap, setErrorMap] = useState<Record<string, string>>({})
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())

  const cachedMap = useCachedGoogleLiveItems(effectiveEmail, LIVE_ITEM_KEYS)
  const selectedOption = accountOptions.find(
    (item) => item.email.toLowerCase() === effectiveEmail.toLowerCase()
  )

  const stateKeyOf = (email: string, item: GoogleLiveItemKey): string =>
    `${email.trim().toLowerCase()}:${item}`

  const runItemFetch = async (item: GoogleLiveItemKey): Promise<void> => {
    if (!effectiveEmail) return
    const key = stateKeyOf(effectiveEmail, item)
    setLoadingItems((prev) => ({ ...prev, [key]: true }))
    setErrorMap((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    try {
      await itemMutation.mutateAsync({ email: effectiveEmail, item })
      setVersion((v) => v + 1)
    } catch (err) {
      const msg = describeError(err)
      setErrorMap((prev) => ({ ...prev, [key]: msg }))
      toast.error(msg)
    } finally {
      setLoadingItems((prev) => ({ ...prev, [key]: false }))
    }
  }

  const runRefreshAll = async (): Promise<void> => {
    if (!effectiveEmail) return
    await Promise.allSettled(LIVE_ITEM_KEYS.map((item) => runItemFetch(item)))
  }

  const anyLoading = LIVE_ITEM_KEYS.some(
    (item) => loadingItems[stateKeyOf(effectiveEmail, item)]
  )

  const normalized = keyword.trim().toLowerCase()
  const rows: LiveTableRow[] = LIVE_ITEM_DEFS.map((def) => {
    const key = stateKeyOf(effectiveEmail, def.key)
    return {
      def,
      result: cachedMap[def.key],
      loading: Boolean(loadingItems[key]),
      errorText: errorMap[key] ?? null,
    }
  }).filter((row) => {
    if (!normalized) return true
    return [row.def.title, row.def.description, row.result?.sourceLabel ?? ""]
      .join("\n")
      .toLowerCase()
      .includes(normalized)
  })

  const toggleExpand = (key: string): void => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const columns: RichTableColumn<LiveTableRow>[] = [
    {
      key: "item",
      header: "数据项",
      minWidth: 210,
      cell: (row) => {
        const Icon = row.def.icon
        const expanded = expandedKeys.has(row.def.key)
        return (
          <div className="flex min-w-0 items-center gap-1.5">
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">
                {row.def.title}
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {row.def.description}
              </div>
            </div>
          </div>
        )
      },
    },
    {
      key: "status",
      header: "状态",
      width: 100,
      cell: (row) => {
        if (row.loading) return <Badge variant="outline">拉取中…</Badge>
        if (row.errorText && !row.result) {
          return <Badge variant="destructive">请求失败</Badge>
        }
        if (!row.result) return <Badge variant="outline">未拉取</Badge>
        if (row.result.ok) {
          return (
            <Badge variant="secondary" className="gap-1">
              <CheckCircle2 className="size-3" />
              正常
            </Badge>
          )
        }
        return <Badge variant="destructive">异常</Badge>
      },
    },
    {
      key: "summary",
      header: "数据摘要",
      minWidth: 240,
      cell: (row) => renderRowSummary(row),
    },
    {
      key: "time",
      header: "更新时间",
      width: 140,
      align: "right",
      cell: (row) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.result ? formatTimestamp(row.result.checkedAt) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "操作",
      width: 96,
      align: "right",
      cell: (row) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!effectiveEmail || row.loading}
          onClick={(event) => {
            event.stopPropagation()
            void runItemFetch(row.def.key)
          }}
        >
          <RefreshCw
            aria-hidden="true"
            className={row.loading ? "animate-spin" : ""}
          />
          刷新
        </Button>
      ),
    },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Activity className="size-4" />
        <PageHeader title="Google 在线数据" />
        {accountOptions.length > 0 ? (
          <Badge variant="secondary">{accountOptions.length} 个账号</Badge>
        ) : null}
        <Input
          startAddon={<Search aria-hidden="true" />}
          className="ml-auto w-full sm:w-64"
          autoFocus={autoFocusSearch}
          placeholder="搜索数据项或来源"
          aria-label="搜索 Google 在线数据项"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={effectiveEmail || null}
            onValueChange={(next) => {
              if (typeof next === "string") {
                setSelectedEmail(next)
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
            label="刷新全部"
            loading={anyLoading}
            disabled={!effectiveEmail || anyLoading}
            variant="default"
            onRefresh={() => void runRefreshAll()}
          />

          {selectedOption ? (
            <span className="text-xs text-muted-foreground">
              {selectedOption.sources.join(" · ")}
            </span>
          ) : null}
        </div>

        <div className="overflow-hidden rounded-lg border">
          <RichTable
            rows={rows}
            columns={columns}
            getRowKey={(row) => row.def.key}
            expandedRowKeys={expandedKeys}
            renderExpandedRow={renderExpandedDetails}
            onRowClick={(row) => toggleExpand(row.def.key)}
            emptyText="没有匹配的数据项。"
          />
        </div>
      </div>
    </div>
  )
}
