import { PageHeader } from "@freewind-ui/components/page-header"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  ACCOUNT_PLATFORM_CONFIGS,
  ACCOUNTS_PLATFORM_IDS,
  type AccountPlatformId,
} from "@shared/accounts"
import { fetchAccountsSummary } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import {
  BookOpen,
  Code2,
  Globe,
  MessageCircle,
  MessageSquare,
  Network,
  Phone,
  Send,
  Settings,
  Users,
  Video,
} from "lucide-react"
import { useState } from "react"
import { ProxyLinesPage } from "../proxy-lines/ProxyLinesPage"
import { AccountsSettingsPanel } from "./AccountsSettingsPanel"
import { GoogleWorkspace } from "./GoogleWorkspace"
import { PlatformWorkspace } from "./PlatformWorkspace"
import { QqWorkspace } from "./QqWorkspace"
import { accountsKeys } from "./shared"

type AccountsSectionKey =
  | "google"
  | "qq"
  | AccountPlatformId
  | "proxy-lines"
  | "settings"

const PLATFORM_ICONS: Record<AccountPlatformId, typeof Globe> = {
  wechat: MessageCircle,
  douyin: Video,
  xiaohongshu: BookOpen,
  github: Code2,
  telegram: Send,
  whatsapp: Phone,
}

export const AccountsPage = () => {
  const [section, setSection] = useState<AccountsSectionKey>("google")

  const summaryQuery = useQuery({
    queryKey: accountsKeys.summary(),
    queryFn: fetchAccountsSummary,
  })

  const summary = summaryQuery.data

  const platformSummaryMap = new Map(
    (summary?.platforms ?? []).map((item) => [item.platform, item] as const)
  )

  const totalAccounts =
    (summary?.google.total ?? 0) +
    (summary?.qq.total ?? 0) +
    (summary?.platforms ?? []).reduce((sum, item) => sum + item.total, 0)

  const totalUrgent =
    (summary?.google.urgent ?? 0) +
    (summary?.qq.urgent ?? 0) +
    (summary?.platforms ?? []).reduce((sum, item) => sum + item.urgent, 0)

  const navItems: Array<{
    key: AccountsSectionKey
    label: string
    icon: typeof Globe
    total?: number
    urgent?: number
  }> = [
    {
      key: "google",
      label: "Google",
      icon: Globe,
      total: summary?.google.total,
      urgent: summary?.google.urgent,
    },
    {
      key: "qq",
      label: "QQ",
      icon: MessageSquare,
      total: summary?.qq.total,
      urgent: summary?.qq.urgent,
    },
    ...ACCOUNTS_PLATFORM_IDS.map((platformId) => {
      const cfg = ACCOUNT_PLATFORM_CONFIGS[platformId]
      const counts = platformSummaryMap.get(platformId)
      return {
        key: platformId,
        label: cfg.shortName,
        icon: PLATFORM_ICONS[platformId],
        total: counts?.total,
        urgent: counts?.urgent,
      }
    }),
    {
      key: "proxy-lines",
      label: "代理线路",
      icon: Network,
    },
    {
      key: "settings",
      label: "配置",
      icon: Settings,
    },
  ]

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Users className="size-4 shrink-0" />
        <PageHeader title="账号管理" loading={summaryQuery.isPending} />
        {summary ? (
          <Badge variant="secondary" className="font-mono">
            共 {totalAccounts} 个
          </Badge>
        ) : null}
        {totalUrgent > 0 ? (
          <Badge variant="destructive" className="font-mono">
            待保活 {totalUrgent}
          </Badge>
        ) : null}
      </header>
      <Separator />

      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border px-3 py-2 sm:px-4">
        {navItems.map((item) => {
          const Icon = item.icon
          const active = section === item.key
          return (
            <Button
              key={item.key}
              type="button"
              size="sm"
              variant={active ? "default" : "ghost"}
              className="shrink-0 gap-1.5"
              onClick={() => setSection(item.key)}
            >
              <Icon className="size-3.5" />
              <span>{item.label}</span>
              {typeof item.total === "number" && item.total > 0 ? (
                <Badge
                  variant={active ? "secondary" : "outline"}
                  size="sm"
                  className="font-mono"
                >
                  {item.total}
                </Badge>
              ) : null}
              {typeof item.urgent === "number" && item.urgent > 0 ? (
                <Badge variant="destructive" size="sm" className="font-mono">
                  {item.urgent}
                </Badge>
              ) : null}
            </Button>
          )
        })}
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        {section === "google" ? (
          <GoogleWorkspace />
        ) : section === "qq" ? (
          <QqWorkspace />
        ) : section === "proxy-lines" ? (
          <ProxyLinesPage />
        ) : section === "settings" ? (
          <AccountsSettingsPanel />
        ) : (
          <PlatformWorkspace key={section} platform={section} />
        )}
      </div>
    </main>
  )
}
