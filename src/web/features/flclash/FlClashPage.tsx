import type { FlClashAvailability } from "@shared/api-contract"
import { PageHeader } from "@web/components/PageHeader"
import { Button } from "@web/components/ui/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { RefreshCw } from "lucide-react"
import { ConnectionsList } from "./ConnectionsList"
import { EffectiveRoutingPanel } from "./EffectiveRoutingPanel"
import { ExitChainCard } from "./ExitChainCard"
import { ProvidersPanel } from "./ProvidersPanel"
import { ProxyGroups } from "./ProxyGroups"
import { ResourcesPanel } from "./ResourcesPanel"
import { RuleSetsPanel } from "./RuleSetsPanel"
import { StatusCards } from "./StatusCards"
import { useFlClash } from "./useFlClash"
import { FLCLASH_TABS, type FlClashTab, useFlClashTab } from "./useFlClashTab"

const sectionNotice = (
  label: string,
  availability: FlClashAvailability | undefined
): string | null => {
  if (!availability || availability.state === "available") return null
  if (availability.message) return `${label}：${availability.message}`
  const fallback: Record<string, string> = {
    controller_disabled:
      "外部控制器未开启；请在 FlClash 设置或 config.yaml 中开启 external-controller",
    not_configured: "未发现本机 FlClash / Mihomo 控制接口",
    unauthorized: "控制接口认证失败；请检查 secret 配置",
    unavailable: "控制接口不可用；当前数据可能过期",
  }
  return `${label}：${fallback[availability.state] ?? "数据不可用"}`
}

export const FlClashPage = () => {
  const model = useFlClash()
  const { tab, selectTab } = useFlClashTab()
  const controllerAvailable = model.status?.availability.state === "available"

  const notices = [
    sectionNotice("状态", model.status?.availability),
    model.statusQueryIsError ? "状态：读取失败" : null,
    sectionNotice("代理组", model.proxies?.availability),
    sectionNotice("连接", model.connections?.availability),
  ].filter((notice): notice is string => notice !== null)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader title="FlClash / Mihomo" loading={model.isLoading} />
          {notices.length > 0 ? (
            <span
              role="status"
              aria-label="数据状态提示"
              className="min-w-0 text-xs break-words text-amber-700 dark:text-amber-400"
            >
              {notices.join("；")}
            </span>
          ) : null}
          <Button
            size="sm"
            className="ml-auto min-w-11"
            variant="outline"
            onClick={model.refresh}
            disabled={model.isFetching}
          >
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>
        <FlClashTabNav tab={tab} selectTab={selectTab} />
      </header>

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
        {tab === "status" ? (
          <div className="space-y-6">
            {model.isLoading ? (
              <p className="text-sm text-muted-foreground">
                正在读取代理内核状态…
              </p>
            ) : null}
            <StatusCards status={model.status} />
            <Tabs defaultValue="proxies">
              <TabsList>
                <TabsTrigger value="proxies">出口与代理组</TabsTrigger>
                <TabsTrigger value="connections">
                  {`活动连接（${model.connections?.total ?? 0}）`}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="proxies" className="space-y-3 pt-3">
                <ExitChainCard
                  providers={model.providers}
                  providersIsError={model.providersQueryIsError}
                  proxies={model.proxies}
                  routing={model.routing}
                />
                <ProxyGroups
                  proxies={model.proxies}
                  isError={model.proxiesQueryIsError}
                  controllerAvailable={controllerAvailable}
                />
              </TabsContent>
              <TabsContent value="connections" className="pt-3">
                <ConnectionsList
                  connections={model.connections?.connections ?? []}
                  total={model.connections?.total ?? 0}
                  truncated={model.connections?.truncated ?? false}
                  sampledAt={model.connections?.sampledAt}
                  limit={model.connections?.limit}
                  controllerAvailable={controllerAvailable}
                />
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
        {tab === "providers" ? <ProvidersPanel /> : null}
        {tab === "ruleSets" ? <RuleSetsPanel /> : null}
        {tab === "routing" ? <EffectiveRoutingPanel /> : null}
        {tab === "resources" ? <ResourcesPanel /> : null}
      </div>
    </div>
  )
}

const FlClashTabNav = (props: {
  tab: FlClashTab
  selectTab: (tab: FlClashTab) => void
}) => (
  <ToggleGroup
    variant="outline"
    className="flex-wrap"
    value={[props.tab]}
    onValueChange={(values) => {
      const next = values[0]
      if (next) props.selectTab(next as FlClashTab)
    }}
  >
    {FLCLASH_TABS.map((item) => (
      <ToggleGroupItem key={item.key} value={item.key} className="px-3">
        {item.label}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
)
