import { Badge } from "@freewind-ui/primitives/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import type { AccountExitBindingRecord, ProxyExit } from "@shared/api-contract"
import { AlertTriangle } from "lucide-react"

type IpGroup = {
  ip: string
  exitIds: string[]
  accounts: AccountExitBindingRecord[]
  byPlatform: Map<string, number>
}

const countByPlatform = (records: readonly AccountExitBindingRecord[]) => {
  const map = new Map<string, number>()
  for (const r of records) {
    map.set(r.platform, (map.get(r.platform) ?? 0) + 1)
  }
  return map
}

export const ExitAccountStatsCard = (props: {
  exits: readonly ProxyExit[]
  records: readonly AccountExitBindingRecord[]
  isLoading: boolean
  isError: boolean
}) => {
  const { exits, records } = props
  const exitById = new Map(exits.map((item) => [item.id, item] as const))

  const byExit = new Map<string, AccountExitBindingRecord[]>()
  for (const record of records) {
    const key = record.exitId.trim()
    if (!key) continue
    const list = byExit.get(key) ?? []
    list.push(record)
    byExit.set(key, list)
  }

  // 按当前实测 IP（或注册时 IP 快照）聚合，暴露同 IP 撞车或跨出口复用风险。
  const ipGroupsMap = new Map<string, IpGroup>()
  const ensureGroup = (ip: string): IpGroup => {
    const existing = ipGroupsMap.get(ip)
    if (existing) return existing
    const next: IpGroup = {
      ip,
      exitIds: [],
      accounts: [],
      byPlatform: new Map(),
    }
    ipGroupsMap.set(ip, next)
    return next
  }

  for (const exit of exits) {
    if (!exit.lastIp) continue
    const group = ensureGroup(exit.lastIp)
    if (!group.exitIds.includes(exit.id)) {
      group.exitIds.push(exit.id)
    }
  }

  for (const record of records) {
    const matchedExit = record.exitId ? exitById.get(record.exitId) : undefined
    const ip = matchedExit?.lastIp || record.registeredIp.trim()
    if (!ip) continue
    const group = ensureGroup(ip)
    group.accounts.push(record)
  }

  const ipGroups = [...ipGroupsMap.values()]
    .map((group) => ({
      ...group,
      byPlatform: countByPlatform(group.accounts),
    }))
    .sort((a, b) => b.accounts.length - a.accounts.length)

  const boundCount = records.filter((r) => Boolean(r.exitId.trim())).length
  const unboundCount = records.length - boundCount

  return (
    <Card size="sm" className="min-w-0">
      <CardHeader>
        <CardTitle>按真实 IP / 出口统计已登记账号</CardTitle>
        <CardDescription>
          数据来自主控端「账号管理」（共 {records.length} 个账号：已绑定出口{" "}
          {boundCount} 个，未绑定 {unboundCount} 个）。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {props.isError ? (
          <p className="text-xs text-destructive">读取账号绑定统计失败</p>
        ) : props.isLoading ? (
          <p className="text-xs text-muted-foreground">正在统计账号绑定…</p>
        ) : ipGroups.length === 0 && byExit.size === 0 ? (
          <p className="text-xs text-muted-foreground">
            暂无可统计的出口 IP 或已绑定账号。先对出口执行「测
            IP」，并在「账号管理」编辑账号时填入对应出口 ID。
          </p>
        ) : (
          <div className="space-y-3">
            {ipGroups.map((group) => {
              const hasCollision = group.exitIds.length >= 2
              return (
                <div
                  key={group.ip}
                  className="space-y-2 rounded-md border p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium break-all">
                      {group.ip}
                    </span>
                    <Badge variant="secondary">
                      {group.accounts.length} 个账号
                    </Badge>
                    {group.exitIds.map((id) => (
                      <Badge key={id} variant="outline">
                        出口: {id}
                      </Badge>
                    ))}
                    {hasCollision ? (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        同 IP 撞车
                      </Badge>
                    ) : null}
                  </div>
                  {group.byPlatform.size > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {[...group.byPlatform.entries()].map(
                        ([platform, count]) => (
                          <Badge key={platform} variant="outline">
                            {platform}: {count}
                          </Badge>
                        )
                      )}
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      此 IP 当前暂无已绑定账号
                    </p>
                  )}
                  {group.accounts.length > 0 ? (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                      {group.accounts.map((acc) => (
                        <span
                          key={`${acc.platform}-${acc.accountId}`}
                          className="break-all"
                        >
                          [{acc.platform}] {acc.handle}
                          {acc.browserProfile
                            ? `（${acc.browserProfile}）`
                            : ""}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
