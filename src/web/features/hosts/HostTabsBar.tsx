import type { HostsOverviewResponse } from "@shared/api-contract"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { Button } from "@web/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Laptop, Server, Settings2 } from "lucide-react"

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

  const hostOptions = [
    {
      id: LOCAL_HOST_ID,
      name: localLabel,
      displayLabel: `${localLabel}（本机）`,
      subtitle: localSubtitle,
      isLocal: true,
    },
    ...enabledRemotes.map((remote) => ({
      id: remote.id,
      name: remote.name,
      displayLabel: remote.name,
      subtitle: `${remote.host}:${remote.port}`,
      isLocal: false,
    })),
  ]

  const currentOption =
    hostOptions.find((item) => item.id === activeHostId) ?? hostOptions[0]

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
                {currentOption.isLocal ? (
                  <Laptop aria-hidden="true" className="size-3.5 shrink-0" />
                ) : (
                  <Server aria-hidden="true" className="size-3.5 shrink-0" />
                )}
                <span className="truncate">{currentOption.displayLabel}</span>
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
                <span className="flex min-w-0 items-center gap-1.5">
                  {item.isLocal ? (
                    <Laptop aria-hidden="true" className="size-3.5 shrink-0" />
                  ) : (
                    <Server aria-hidden="true" className="size-3.5 shrink-0" />
                  )}
                  <span className="truncate">{item.displayLabel}</span>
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
