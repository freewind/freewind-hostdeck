import type { FlClashProxiesResponse, FlClashProxy } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { SortableTableHead } from "@web/components/custom/SortableTableHead"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import { useTableSort } from "@web/hooks/use-table-sort"
import { Gauge, Pin, PinOff } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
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
  const [openNames, setOpenNames] = useState<readonly string[]>([])
  const [testingName, setTestingName] = useState<string | null>(null)
  const [measuredDelays, setMeasuredDelays] = useState<
    Readonly<Record<string, number>>
  >({})
  const selectProxy = useSelectFlClashProxy()
  const unpinProxy = useUnpinFlClashProxy()
  const testDelay = useTestFlClashProxyDelay()
  const proxyBusy = selectProxy.isPending || unpinProxy.isPending

  const proxyByName = useMemo(
    () => new Map((proxies?.proxies ?? []).map((item) => [item.name, item])),
    [proxies]
  )

  const toggle = (name: string) => {
    setOpenNames((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name]
    )
  }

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

  const handleTestDelay = async (name: string, isGroup: boolean) => {
    if (!controllerAvailable || testDelay.isPending) return
    setTestingName(name)
    try {
      const result = await testDelay.mutateAsync({ name, isGroup })
      if (isGroup) {
        const groupMembers = proxyByName.get(name)?.members ?? []
        const groupDelays = result.delays ?? {}
        setMeasuredDelays((current) => {
          const next = { ...current }
          for (const member of groupMembers) {
            delete next[member]
          }
          for (const [member, delay] of Object.entries(groupDelays)) {
            next[member] = delay
          }
          return next
        })
        setOpenNames((current) =>
          current.includes(name) ? current : [...current, name]
        )
      } else {
        setMeasuredDelays((current) => {
          const next = { ...current }
          if (result.delay !== null) {
            next[name] = result.delay
          } else {
            delete next[name]
          }
          return next
        })
      }
      toast.success(result.message)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setTestingName(null)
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
          Fallback）可点图钉固定节点或取消固定恢复自动选择
        </CardDescription>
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
          <Table>
            <TableHeader>
              <TableRow>
                <SortableTableHead
                  sort={sort}
                  column="name"
                  label="组名"
                  className="min-w-[100px]"
                />
                <TableHead className="min-w-[80px]">类型</TableHead>
                <TableHead className="min-w-[180px]">当前选中</TableHead>
                <SortableTableHead
                  sort={sort}
                  column="members"
                  label="成员数"
                  className="min-w-[60px]"
                />
                <TableHead className="w-full min-w-[120px]">
                  操作与节点
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => {
                const open = openNames.includes(group.name)
                const selectable = isSelectableGroup(group.type)
                const pinnableAuto = isPinnableAutoGroup(group.type)
                const selectedDelay = group.selected
                  ? resolveDelayOf(group.selected, proxyByName, measuredDelays)
                  : null
                const testingThisGroup =
                  testDelay.isPending && testingName === group.name
                return (
                  <TableRow key={group.name}>
                    <TableCell className="max-w-0 truncate text-left font-medium">
                      {group.name}
                    </TableCell>
                    <TableCell className="text-left text-muted-foreground">
                      {group.type}
                    </TableCell>
                    <TableCell className="text-left break-all">
                      <span className="flex flex-wrap items-center gap-1">
                        <span>{group.selected ?? "未选择"}</span>
                        {group.fixed ? (
                          <Badge variant="default" className="gap-1">
                            <Pin aria-hidden="true" className="size-3" />
                            已固定
                          </Badge>
                        ) : null}
                        {selectedDelay !== null ? (
                          <DelayPill delay={selectedDelay} />
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="text-left text-muted-foreground tabular-nums">
                      {group.members.length}
                    </TableCell>
                    <TableCell className="w-full text-left align-top">
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={open}
                          aria-label={`${open ? "收起" : "展开"}「${group.name}」的节点`}
                          onClick={() => toggle(group.name)}
                        >
                          {open ? "收起节点" : "展开节点"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!controllerAvailable || testDelay.isPending}
                          aria-label={`测速「${group.name}」`}
                          onClick={() => void handleTestDelay(group.name, true)}
                        >
                          <Gauge aria-hidden="true" />
                          {testingThisGroup ? "测速中…" : "整组测速"}
                        </Button>
                        {pinnableAuto && group.fixed ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!controllerAvailable || proxyBusy}
                            aria-label={`取消固定「${group.name}」`}
                            onClick={() => void handleUnpin(group.name)}
                          >
                            <PinOff aria-hidden="true" />
                            取消固定
                          </Button>
                        ) : null}
                      </div>
                      {open ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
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
                                    disabled={
                                      !controllerAvailable ||
                                      testDelay.isPending
                                    }
                                    title="点击测试该节点延迟"
                                    onClick={() =>
                                      void handleTestDelay(member, false)
                                    }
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
                                    <Pin
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                  </button>
                                </div>
                              )
                            }
                            return (
                              <Button
                                key={member}
                                size="sm"
                                variant={active ? "secondary" : "outline"}
                                disabled={
                                  !controllerAvailable || testDelay.isPending
                                }
                                title="点击测试该节点延迟"
                                className="h-auto max-w-full whitespace-normal py-1 text-left text-xs font-normal break-all"
                                onClick={() =>
                                  void handleTestDelay(member, false)
                                }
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
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
