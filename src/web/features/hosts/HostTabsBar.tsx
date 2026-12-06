import type { HostsOverviewResponse } from "@shared/api-contract"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { Badge } from "@web/components/ui/badge"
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
  const localSubtitle = overview?.local.registeredIp
    ? `${overview.local.registeredIp}:${overview.local.port}`
    : "本机"
  const enabledRemotes = (overview?.hosts ?? []).filter((item) => item.enabled)

  // 当正在浏览「主机设置」页时，顶部标签不抢高亮，点击任意电脑标签即切过去看该电脑。
  const tabValue = inHostSettings ? "" : activeHostId

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2 border-b bg-muted/20 px-2 py-1.5">
      <div className="min-w-0 flex-1 overflow-x-auto">
        <Tabs
          value={tabValue}
          onValueChange={(value) => {
            if (typeof value === "string" && value) {
              onSelectHost(value)
            }
          }}
        >
          <TabsList variant="default" className="h-8 w-max max-w-none">
            <TabsTrigger
              value={LOCAL_HOST_ID}
              title={`${localLabel}（${localSubtitle}）`}
              className="flex-none gap-1.5 px-2.5"
            >
              <Laptop aria-hidden="true" className="size-3.5" />
              <span>{localLabel}</span>
              <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                本机
              </Badge>
            </TabsTrigger>
            {enabledRemotes.map((remote) => (
              <TabsTrigger
                key={remote.id}
                value={remote.id}
                title={`${remote.name}（${remote.host}:${remote.port}）`}
                className="flex-none gap-1.5 px-2.5"
              >
                <Server aria-hidden="true" className="size-3.5" />
                <span>{remote.name}</span>
                <span className="hidden text-[11px] text-muted-foreground sm:inline">
                  {remote.host}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <Button
        type="button"
        size="sm"
        variant={inHostSettings ? "secondary" : "outline"}
        className="shrink-0"
        onClick={onOpenHostSettings}
      >
        <Settings2 aria-hidden="true" />
        <span className="hidden sm:inline">主机设置</span>
        <span className="sm:hidden">主机</span>
      </Button>
    </div>
  )
}
