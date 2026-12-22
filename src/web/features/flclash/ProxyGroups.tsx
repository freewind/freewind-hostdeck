import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type { FlClashProxiesResponse, FlClashProxy } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { useTableSort } from "@web/hooks/use-table-sort"
import { ArrowDown, ArrowUp, ArrowUpDown, Gauge, Pin } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  useSelectFlClashProxy,
  useTestFlClashProxyDelay,
  useUnpinFlClashProxy,
} from "./queries"

type ProxyGroupsProps = {
  proxies: FlClashProxiesResponse | undefined
  isError: boolean
  controllerAvailable: boolean
}

const groupsOf = (proxies: FlClashProxiesResponse | undefined) =>
  (proxies?.proxies ?? []).filter((proxy) => proxy.members.length > 0)

type GroupSortKey = "name" | "members"

const GROUP_SORT_COLUMNS: Record<
  GroupSortKey,
  (group: FlClashProxy) => number | string
> = {
  name: (group) => group.name,
  members: (group) => group.members.length,
}

const isSelectableGroup = (type: string): boolean => {
  const lower = type.toLowerCase()
  return lower === "selector" || lower === "select"
}

const isPinnableAutoGroup = (type: string): boolean => {
  const lower = type.toLowerCase()
  return (
    lower === "urltest" ||
    lower === "url-test" ||
    lower === "fallback" ||
    lower === "loadbalance" ||
    lower === "load-balance"
  )
}

const latestDelayOf = (proxy: FlClashProxy | undefined): number | null => {
  if (!proxy || proxy.delays.length === 0) return null
  const last = proxy.delays.at(-1)
  return last && last.delay > 0 ? last.delay : null
}

const delayBadgeTone = (delay: number): string => {
  if (delay <= 150) {
    return "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-500/20 dark:text-emerald-300"
  }
  if (delay <= 400) {
    return "border-amber-500/35 bg-amber-500/15 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/20 dark:text-amber-300"
  }
  return "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:border-rose-400/35 dark:bg-rose-500/20 dark:text-rose-300"
}

const DelayPill = ({
  delay,
  inverted = false,
}: {
  delay: number
  inverted?: boolean
}) => (
  <span
    className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[11px] leading-none font-semibold tabular-nums ${
      inverted
        ? "border-primary-foreground/30 bg-primary-foreground/15 text-primary-foreground"
        : delayBadgeTone(delay)
    }`}
  >
    {`${delay} ms`}
  </span>
)

const resolveDelayOf = (
  name: string,
  proxyByName: ReadonlyMap<string, FlClashProxy>,
  measuredDelays: Readonly<Record<string, number>>,
  visited = new Set<string>()
): number | null => {
  if (visited.has(name)) return null
  visited.add(name)
  if (Object.hasOwn(measuredDelays, name)) {
    const measured = measuredDelays[name]
    return typeof measured === "number" && measured > 0 ? measured : null
  }
  const proxy = proxyByName.get(name)
  const ownDelay = latestDelayOf(proxy)
  if (ownDelay !== null) return ownDelay
  if (proxy?.selected) {
    return resolveDelayOf(proxy.selected, proxyByName, measuredDelays, visited)
  }
  return null
}

export const ProxyGroups = ({
  proxies,
  isError,
  controllerAvailable,
}: ProxyGroupsProps) => {
  const { items: groups, sort } = useTableSort<GroupSortKey, FlClashProxy>({
    items: groupsOf(proxies),
    columns: GROUP_SORT_COLUMNS,
    initialKey: "name",
    descendingOnSwitch: () => false,
  })
  const [testingName, setTestingName] = useState<string | null>(null)
  const [testingAll, setTestingAll] = useState(false)
  const [measuredDelays, setMeasuredDelays] = useState<
    Readonly<Record<string, number>>
  >({})
  const selectProxy = useSelectFlClashProxy()
  const unpinProxy = useUnpinFlClashProxy()
  const testDelay = useTestFlClashProxyDelay()
  const proxyBusy = selectProxy.isPending || unpinProxy.isPending
  const delayBusy = testingAll || testDelay.isPending

  const proxyByName = useMemo(
    () => new Map((proxies?.proxies ?? []).map((item) => [item.name, item])),
    [proxies]
  )

  const handleSelect = async (groupName: string, member: string) => {
    if (!controllerAvailable || proxyBusy) return
    try {
      const result = await selectProxy.mutateAsync({ group: groupName, member })
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handlePin = async (groupName: string, member: string) => {
    if (!controllerAvailable || proxyBusy) return
    try {
      await selectProxy.mutateAsync({ group: groupName, member })
      toast.success(`已固定「${groupName}」至「${member}」`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleUnpin = async (groupName: string) => {
    if (!controllerAvailable || proxyBusy) return
    try {
      const result = await unpinProxy.mutateAsync(groupName)
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleTestDelay = async (name: string) => {
    if (!controllerAvailable || delayBusy) return
    setTestingName(name)
    const providerName = proxyByName.get(name)?.providerName ?? undefined
    try {
      const result = await testDelay.mutateAsync({
        name,
        isGroup: false,
        ...(providerName ? { providerName } : {}),
      })
      setMeasuredDelays((current) => {
        const next = { ...current }
        if (result.delay !== null) {
          next[name] = result.delay
        } else {
          delete next[name]
        }
        return next
      })
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setTestingName(null)
    }
  }

  const handleTestAllGroups = async () => {
    if (!controllerAvailable || delayBusy || groups.length === 0) return
    setTestingAll(true)
    try {
      const nextDelays: Record<string, number> = {}
      let succeeded = 0
      let failed = 0
      for (const group of groups) {
        try {
          const result = await testDelay.mutateAsync({
            name: group.name,
            isGroup: true,
          })
          succeeded += 1
          for (const [member, delay] of Object.entries(result.delays ?? {})) {
            nextDelays[member] = delay
          }
        } catch {
          failed += 1
        }
      }
      setMeasuredDelays((current) => ({ ...current, ...nextDelays }))
      if (succeeded === 0) {
        toast.error("全部代理组测速失败")
      } else if (failed > 0) {
        toast.warning(`已测速 ${succeeded} 个代理组，${failed} 个失败`)
      } else {
        toast.success(`全部 ${succeeded} 个代理组测速完成`)
      }
    } finally {
      setTestingAll(false)
    }
  }

  return (
    <Card size="sm" className="min-w-0">
      <CardHeader>
        <CardTitle>代理组</CardTitle>
        <CardDescription>
          {proxies?.sampledAt
            ? `采集于 ${new Date(proxies.sampledAt).toLocaleTimeString()}`
            : "尚无成功采集"}
          {" · "}
          手动选择组（Selector）可直接点选；自动组（URLTest /
          Fallback）可点图钉固定节点，点击已固定图钉可取消固定恢复自动选择
        </CardDescription>
        <CardAction>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={sort.key === "name" ? "secondary" : "outline"}
              size="sm"
              disabled={groups.length === 0}
              aria-label="按组名排序"
              onClick={() => sort.toggle("name")}
            >
              <span>组名</span>
              {sort.key !== "name" ? (
                <ArrowUpDown aria-hidden="true" className="size-3 opacity-60" />
              ) : sort.descending ? (
                <ArrowDown aria-hidden="true" className="size-3" />
              ) : (
                <ArrowUp aria-hidden="true" className="size-3" />
              )}
            </Button>
            <Button
              variant={sort.key === "members" ? "secondary" : "outline"}
              size="sm"
              disabled={groups.length === 0}
              aria-label="按成员数排序"
              onClick={() => sort.toggle("members")}
            >
              <span>成员数</span>
              {sort.key !== "members" ? (
                <ArrowUpDown aria-hidden="true" className="size-3 opacity-60" />
              ) : sort.descending ? (
                <ArrowDown aria-hidden="true" className="size-3" />
              ) : (
                <ArrowUp aria-hidden="true" className="size-3" />
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={
                !controllerAvailable || delayBusy || groups.length === 0
              }
              onClick={() => void handleTestAllGroups()}
            >
              <Gauge aria-hidden="true" />
              {testingAll ? "测速中…" : "全部测速"}
            </Button>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent>
        {groups.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {isError
              ? "读取代理组失败"
              : proxies === undefined
                ? "正在读取代理组…"
                : "内核里还没有代理组"}
          </p>
        ) : (
          <div className="grid gap-3">
            {groups.map((group) => {
              const selectable = isSelectableGroup(group.type)
              const pinnableAuto = isPinnableAutoGroup(group.type)
              const selectedDelay = group.selected
                ? resolveDelayOf(group.selected, proxyByName, measuredDelays)
                : null
              return (
                <Card key={group.name} size="sm" className="bg-muted/20">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{group.name}</span>
                      <span className="rounded border bg-background px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">
                        {group.type}
                      </span>
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {group.members.length} 项
                      </span>
                    </CardTitle>
                    <CardDescription className="flex flex-wrap items-center gap-1.5 pt-0.5 text-foreground">
                      <span className="text-xs text-muted-foreground">
                        当前：
                      </span>
                      <span className="text-xs font-medium break-all">
                        {group.selected ?? "未选择"}
                      </span>
                      {group.fixed ? (
                        pinnableAuto ? (
                          <button
                            type="button"
                            disabled={!controllerAvailable || proxyBusy}
                            aria-label={`取消固定「${group.name}」`}
                            title={`已固定至「${group.fixed}」，点击取消固定并恢复自动选择`}
                            onClick={() => void handleUnpin(group.name)}
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
                          >
                            <Pin aria-hidden="true" className="size-3" />
                          </button>
                        ) : (
                          <span
                            title={`已固定至「${group.fixed}」`}
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-primary text-primary-foreground"
                          >
                            <Pin aria-hidden="true" className="size-3" />
                          </span>
                        )
                      ) : null}
                      {selectedDelay !== null ? (
                        <DelayPill delay={selectedDelay} />
                      ) : null}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-wrap gap-1.5">
                      {group.members.map((member) => {
                        const active = group.selected === member
                        const pinned = group.fixed === member
                        const memberDelay = resolveDelayOf(
                          member,
                          proxyByName,
                          measuredDelays
                        )
                        const testingMember =
                          testDelay.isPending && testingName === member
                        if (selectable) {
                          return (
                            <Button
                              key={member}
                              size="sm"
                              variant={active ? "default" : "outline"}
                              disabled={
                                !controllerAvailable || proxyBusy || active
                              }
                              className="h-auto max-w-full whitespace-normal py-1 text-left text-xs font-normal break-all"
                              onClick={() =>
                                void handleSelect(group.name, member)
                              }
                            >
                              <span>{member}</span>
                              {memberDelay !== null ? (
                                <span className="ml-1.5">
                                  <DelayPill
                                    delay={memberDelay}
                                    inverted={active}
                                  />
                                </span>
                              ) : null}
                            </Button>
                          )
                        }
                        if (pinnableAuto) {
                          return (
                            <div
                              key={member}
                              className={`inline-flex max-w-full items-stretch overflow-hidden rounded-md border text-xs ${
                                pinned
                                  ? "border-primary bg-primary/5"
                                  : active
                                    ? "bg-secondary/60"
                                    : "bg-background"
                              }`}
                            >
                              <button
                                type="button"
                                disabled={!controllerAvailable || delayBusy}
                                title="点击测试该节点延迟"
                                onClick={() => void handleTestDelay(member)}
                                className="flex min-w-0 items-center gap-1 px-2.5 py-1 text-left break-all hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                              >
                                <span>
                                  {member}
                                  {active ? " · 当前" : ""}
                                </span>
                                {testingMember ? (
                                  <span className="opacity-75">…</span>
                                ) : memberDelay !== null ? (
                                  <span className="ml-1">
                                    <DelayPill delay={memberDelay} />
                                  </span>
                                ) : null}
                              </button>
                              <button
                                type="button"
                                disabled={!controllerAvailable || proxyBusy}
                                aria-label={
                                  pinned
                                    ? `取消固定「${member}」`
                                    : `固定「${member}」`
                                }
                                title={
                                  pinned
                                    ? "已固定此节点，点击取消固定并恢复自动选择"
                                    : "固定使用此节点（不受自动测速切换影响）"
                                }
                                onClick={() =>
                                  pinned
                                    ? void handleUnpin(group.name)
                                    : void handlePin(group.name, member)
                                }
                                className={`flex shrink-0 items-center border-l px-2 transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                                  pinned
                                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                                }`}
                              >
                                <Pin aria-hidden="true" className="size-3.5" />
                              </button>
                            </div>
                          )
                        }
                        return (
                          <Button
                            key={member}
                            size="sm"
                            variant={active ? "secondary" : "outline"}
                            disabled={!controllerAvailable || delayBusy}
                            title="点击测试该节点延迟"
                            className="h-auto max-w-full whitespace-normal py-1 text-left text-xs font-normal break-all"
                            onClick={() => void handleTestDelay(member)}
                          >
                            <span>
                              {member}
                              {active ? " · 当前" : ""}
                            </span>
                            {testingMember ? (
                              <span className="ml-1 opacity-75">…</span>
                            ) : memberDelay !== null ? (
                              <span className="ml-1.5">
                                <DelayPill delay={memberDelay} />
                              </span>
                            ) : null}
                          </Button>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
