import { Button } from "@freewind-ui/primitives/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type {
  FlClashAvailability,
  FlClashClientKind,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { ConfirmMenu } from "@web/components/custom/ConfirmMenu"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { TrafficAnalysisPanel } from "@web/features/mihomo-traffic/TrafficAnalysisPanel"
import { RotateCcw } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import { BuilderPanel } from "./BuilderPanel"
import { ConnectionsList } from "./ConnectionsList"
import { EffectiveRoutingPanel } from "./EffectiveRoutingPanel"
import { ExitChainCard } from "./ExitChainCard"
import { LanSubscriptionCard } from "./LanSubscriptionCard"
import { ProvidersPanel } from "./ProvidersPanel"
import { ProxyGroups } from "./ProxyGroups"
import { ProxyGroupsPanel } from "./ProxyGroupsPanel"
import { useRestartFlClash } from "./queries"
import { ResourcesPanel } from "./ResourcesPanel"
import { RuleSetsPanel } from "./RuleSetsPanel"
import { StatusCards } from "./StatusCards"
import { useFlClash } from "./useFlClash"
import { FLCLASH_TABS, type FlClashTab, useFlClashTab } from "./useFlClashTab"

const sectionNotice = (
  label: string,
  availability: FlClashAvailability | undefined,
  clientKind: FlClashClientKind | undefined
): string | null => {
  if (!availability || availability.state === "available") return null
  if (availability.message) return `${label}：${availability.message}`
  const isMihomo = clientKind === "mihomo"
  const fallback: Record<string, string> = {
    controller_disabled: isMihomo
      ? "外部控制器未开启；请在 Mihomo config.yaml 中开启 external-controller"
      : "外部控制器未开启；请在 FlClash 设置或 config.yaml 中开启 external-controller",
    not_configured: isMihomo
      ? "未发现本机 Mihomo 控制接口"
      : "未发现本机 FlClash / Mihomo 控制接口",
    unauthorized: "控制接口认证失败；请检查 secret 配置",
    unavailable: "控制接口不可用；当前数据可能过期",
  }
  return `${label}：${fallback[availability.state] ?? "数据不可用"}`
}

export const FlClashPage = () => {
  const model = useFlClash()
  const { tab, selectTab } = useFlClashTab()
  const restartMihomo = useRestartFlClash()
  const [confirmRestart, setConfirmRestart] = useState(false)
  const clientKind = model.status?.clientKind ?? model.providers?.clientKind
  const controllerAvailable = model.status?.availability.state === "available"

  const runRestart = async () => {
    if (restartMihomo.isPending) return false
    try {
      const result = await restartMihomo.mutateAsync()
      toast.success(result.message)
      setConfirmRestart(false)
      return true
    } catch (error) {
      toast.error(describeError(error))
      return false
    }
  }

  const notices = [
    sectionNotice("状态", model.status?.availability, clientKind),
    model.statusQueryIsError ? "状态：读取失败" : null,
    sectionNotice("代理组", model.proxies?.availability, clientKind),
    sectionNotice("连接", model.connections?.availability, clientKind),
  ].filter((notice): notice is string => notice !== null)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader title="Mihomo/FLClash" loading={model.isLoading} />
          {clientKind ? (
            <Badge variant="secondary" className="text-xs">
              {clientKind === "mihomo"
                ? "纯 Mihomo 核心（已隐藏 FlClash 专有功能）"
                : "FlClash 托管（内嵌 Mihomo）"}
            </Badge>
          ) : null}
          {notices.length > 0 ? (
            <span
              role="status"
              aria-label="数据状态提示"
              className="min-w-0 text-xs break-words text-amber-700 dark:text-amber-400"
            >
              {notices.join("；")}
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            {clientKind === "mihomo" ? (
              <Button
                variant="outline"
                size="sm"
                disabled={restartMihomo.isPending}
                onClick={() => setConfirmRestart(true)}
              >
                <RotateCcw
                  className={
                    restartMihomo.isPending ? "animate-spin" : undefined
                  }
                  aria-hidden="true"
                />
                重启 Mihomo
              </Button>
            ) : null}
            <RefreshButton
              className="min-w-11"
              onRefresh={model.refresh}
              refreshing={model.isFetching && !model.isLoading}
              disabled={model.isFetching}
              autoRefreshIntervalMs={5000}
              lastUpdatedAt={model.updatedAt}
            />
          </div>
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
            <StatusCards
              status={model.status}
              proxies={model.proxies}
              routing={model.routing}
              connections={model.connections?.connections}
            />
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
        {tab === "lanSubscription" ? <LanSubscriptionCard /> : null}
        {tab === "builder" ? (
          <BuilderPanel onOpenRuleSets={() => selectTab("ruleSets")} />
        ) : null}
        {tab === "providers" ? (
          <ProvidersPanel
            clientKind={clientKind}
            controllerAvailable={
              model.status !== undefined ? controllerAvailable : undefined
            }
          />
        ) : null}
        {tab === "proxyGroups" ? <ProxyGroupsPanel /> : null}
        {tab === "ruleSets" ? <RuleSetsPanel clientKind={clientKind} /> : null}
        {tab === "routing" ? <EffectiveRoutingPanel /> : null}
        {tab === "resources" ? (
          <ResourcesPanel clientKind={clientKind} />
        ) : null}
        {tab === "traffic" ? <TrafficAnalysisPanel /> : null}
      </div>
      <ConfirmMenu
        open={confirmRestart}
        onOpenChange={(open) => {
          if (!open && !restartMihomo.isPending) setConfirmRestart(false)
        }}
        title="重启 Mihomo 服务（mihomo.service）？会短暂中断经由路由器的外网连接，并重建全部代理组内存状态。"
        actionText="重启 Mihomo"
        variant="destructive"
        busy={restartMihomo.isPending}
        onConfirm={() => void runRestart()}
      />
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
