import type { HostsOverviewResponse } from "@shared/api-contract"
import { GLOBAL_HOST_ID, LOCAL_HOST_ID, sortByHostOrder } from "@shared/hosts"
import { ExpiryBadge } from "@web/components/custom/ExpiryBadge"
import { HostIcon } from "@web/components/custom/HostIcon"
import { Button } from "@web/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Globe, Settings2 } from "lucide-react"

type HostTabsBarProps = {
  overview: HostsOverviewResponse | undefined
  activeHostId: string
  inHostSettings: boolean
  onSelectHost: (hostId: string) => void
  onOpenHostSettings: () => void
}

export const HostTabsBar = ({
  overview,
  activeHostId,
  inHostSettings,
  onSelectHost,
  onOpenHostSettings,
}: HostTabsBarProps) => {
  const localLabel = overview?.local.displayName || "本机"
  const localSubtitle = overview?.local.primaryIp
    ? `${overview.local.primaryIp}:${overview.local.port}`
    : "本机"
  const enabledRemotes = (overview?.hosts ?? []).filter((item) => item.enabled)

  const machineOptions = sortByHostOrder(
    [
      {
        id: LOCAL_HOST_ID,
        instanceId: overview?.local.instanceId ?? null,
        name: localLabel,
        displayLabel: `${localLabel}（本机）`,
        subtitle: localSubtitle,
        kind: "local" as const,
        expiresAt: overview?.local.expiresAt ?? null,
        icon: overview?.local.icon ?? null,
        iconColor: overview?.local.iconColor ?? null,
      },
      ...enabledRemotes.map((remote) => ({
        id: remote.id,
        instanceId: remote.instanceId,
        host: remote.host,
        port: remote.port,
        name: remote.name,
        displayLabel: remote.name,
        subtitle: `${remote.host}:${remote.port}`,
        kind: "remote" as const,
        expiresAt: remote.expiresAt,
        icon: remote.icon,
        iconColor: remote.iconColor,
      })),
    ],
    overview?.hostOrder ?? []
  )

  const hostOptions = [
    {
      id: GLOBAL_HOST_ID,
      name: "全局",
      displayLabel: "全局",
      subtitle: "跨主机总览、硬盘、对比表与网络拓扑",
      kind: "global" as const,
      expiresAt: null as number | null,
      icon: null as string | null,
      iconColor: null as string | null,
    },
    ...machineOptions,
  ]

  const currentOption =
    hostOptions.find((item) => item.id === activeHostId) ??
    hostOptions.find((item) => item.id === LOCAL_HOST_ID) ??
    hostOptions[0]

  const renderHostIcon = (item: (typeof hostOptions)[number]) => {
    if (item.kind === "global") {
      return <Globe aria-hidden="true" className="size-3.5 shrink-0" />
    }
    return (
      <HostIcon
        icon={item.icon}
        iconColor={item.iconColor}
        isLocal={item.kind === "local"}
      />
    )
  }

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2">
      <div className="min-w-0 flex-1">
        <Select
          value={currentOption.id}
          onValueChange={(value) => {
            if (typeof value === "string" && value) {
              onSelectHost(value)
            }
          }}
        >
          <SelectTrigger
            aria-label="切换主机"
            title={`${currentOption.displayLabel}（${currentOption.subtitle}）`}
            className="w-full min-w-0"
          >
            <SelectValue>
              <span className="flex min-w-0 items-center gap-1.5">
                {renderHostIcon(currentOption)}
                <span className="truncate">{currentOption.displayLabel}</span>
                <ExpiryBadge
                  expiresAt={currentOption.expiresAt}
                  short
                  showIcon={false}
                  className="ml-auto px-1.5 py-0 text-[10px]"
                />
              </span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false}>
            {hostOptions.map((item) => (
              <SelectItem
                key={item.id}
                value={item.id}
                title={`${item.displayLabel}（${item.subtitle}）`}
              >
                <span className="flex w-full min-w-0 items-center gap-1.5">
                  {renderHostIcon(item)}
                  <span className="truncate">{item.displayLabel}</span>
                  <ExpiryBadge
                    expiresAt={item.expiresAt}
                    short
                    showIcon={false}
                    className="ml-auto px-1.5 py-0 text-[10px]"
                  />
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button
        type="button"
        size="icon"
        variant={inHostSettings ? "secondary" : "ghost"}
        className="shrink-0"
        aria-label="主机设置"
        title="主机设置"
        onClick={onOpenHostSettings}
      >
        <Settings2 aria-hidden="true" />
      </Button>
    </div>
  )
}
