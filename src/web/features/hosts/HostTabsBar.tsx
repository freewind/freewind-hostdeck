import type { HostsOverviewResponse } from "@shared/api-contract"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { Button } from "@web/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@web/components/ui/tabs"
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

  // 当正在浏览「主机设置」页时，顶部标签不抢高亮，点击任意电脑标签即切过去看该电脑。
  const tabValue = inHostSettings ? "" : activeHostId

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2">
      <div className="min-w-0 flex-1">
        <Tabs
          value={tabValue}
          onValueChange={(value) => {
            if (typeof value === "string" && value) {
              onSelectHost(value)
            }
          }}
        >
          <TabsList variant="default" className="w-full">
            <TabsTrigger
              value={LOCAL_HOST_ID}
              title={`${localLabel}（${localSubtitle}）`}
              className="min-w-0 gap-1.5 px-2"
            >
              <Laptop aria-hidden="true" className="size-3.5" />
              <span className="truncate">{localLabel}</span>
            </TabsTrigger>
            {enabledRemotes.map((remote) => (
              <TabsTrigger
                key={remote.id}
                value={remote.id}
                title={`${remote.name}（${remote.host}:${remote.port}）`}
                className="min-w-0 gap-1.5 px-2"
              >
                <Server aria-hidden="true" className="size-3.5" />
                <span className="truncate">{remote.name}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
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
