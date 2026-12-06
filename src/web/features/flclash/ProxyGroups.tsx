import type { FlClashProxiesResponse, FlClashProxy } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { SortableTableHead } from "@web/components/SortableTableHead"
import { Badge } from "@web/components/ui/badge"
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
import { Gauge } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useSelectFlClashProxy, useTestFlClashProxyDelay } from "./queries"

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

const isSelectableGroup = (type: string): boolean =>
  type.toLowerCase() === "selector" || type.toLowerCase() === "select"

const latestDelayOf = (proxy: FlClashProxy | undefined): number | null => {
  if (!proxy || proxy.delays.length === 0) return null
  const last = proxy.delays.at(-1)
  return last && last.delay > 0 ? last.delay : null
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
  const selectProxy = useSelectFlClashProxy()
  const testDelay = useTestFlClashProxyDelay()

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
    if (!controllerAvailable || selectProxy.isPending) return
    try {
      const result = await selectProxy.mutateAsync({ group: groupName, member })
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
          {" · "}手动选择组（Selector）可直接点选节点，点击测速按需刷新延迟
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
                const selectedDelay = group.selected
                  ? latestDelayOf(proxyByName.get(group.selected))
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
                        {selectedDelay !== null ? (
                          <Badge variant="secondary" className="tabular-nums">
                            {`${selectedDelay} ms`}
                          </Badge>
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
                      </div>
                      {open ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {group.members.map((member) => {
                            const active = group.selected === member
                            const memberDelay = latestDelayOf(
                              proxyByName.get(member)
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
                                    !controllerAvailable ||
                                    selectProxy.isPending ||
                                    active
                                  }
                                  className="h-auto max-w-full whitespace-normal py-1 text-left text-xs font-normal break-all"
                                  onClick={() =>
                                    void handleSelect(group.name, member)
                                  }
                                >
                                  <span>{member}</span>
                                  {memberDelay !== null ? (
                                    <span className="ml-1 opacity-75 tabular-nums">
                                      {`${memberDelay}ms`}
                                    </span>
                                  ) : null}
                                </Button>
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
                                  <span className="ml-1 text-muted-foreground tabular-nums">
                                    {`${memberDelay}ms`}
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
