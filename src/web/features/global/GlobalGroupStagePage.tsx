import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Separator } from "@freewind-ui/primitives/separator"
import { fetchNapcatInstances } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useQueries, useQueryClient } from "@tanstack/react-query"
import { AndroidQqColumn } from "@web/features/android-qq/AndroidQqColumn"
import {
  androidQqKeys,
  useAndroidQqStatus,
} from "@web/features/android-qq/queries"
import { useHostsQuery, useHostsStatusQuery } from "@web/features/hosts/queries"
import { NapcatInstanceColumn } from "@web/features/napcat/NapcatInstanceColumn"
import { napcatKeys } from "@web/features/napcat/queries"
import {
  Bot,
  Clapperboard,
  Plus,
  Server,
  Smartphone,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"

export type GroupStageSlot =
  | {
      id: string
      kind: "napcat"
      hostId: string
      hostLabel: string
      hostAddress: string | null
      instanceName: string
      displayName: string | null
      state: string | null
      webUiUrl: string | null
    }
  | {
      id: string
      kind: "android"
      serial: string
      displayName: string
      hostId: string | null
      hostLabel: string
    }

const SLOTS_STORAGE_KEY = "hostdeck.group-stage.slots"

const readStoredSlots = (): GroupStageSlot[] => {
  try {
    const raw = window.localStorage.getItem(SLOTS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is GroupStageSlot =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as { id?: unknown }).id === "string" &&
        ((item as { kind?: unknown }).kind === "napcat" ||
          (item as { kind?: unknown }).kind === "android")
    )
  } catch {
    return []
  }
}

const persistSlots = (slots: GroupStageSlot[]): void => {
  try {
    window.localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(slots))
  } catch {
    // 忽略浏览器禁用存储
  }
}

const makeNapcatSlotId = (hostId: string, instanceName: string) =>
  `napcat:${hostId}:${instanceName}`

const makeAndroidSlotId = (serial: string) => `android:${serial}`

export const GlobalGroupStagePage = () => {
  const qc = useQueryClient()
  const hostsQuery = useHostsQuery(true)
  const hostsStatusQuery = useHostsStatusQuery(true)
  const androidStatusQuery = useAndroidQqStatus()

  const [slots, setSlots] = useState<GroupStageSlot[]>(readStoredSlots)

  const updateSlots = (
    updater: (prev: GroupStageSlot[]) => GroupStageSlot[]
  ) => {
    setSlots((prev) => {
      const next = updater(prev)
      persistSlots(next)
      return next
    })
  }

  const candidateHosts = useMemo(() => {
    const localHost = {
      id: LOCAL_HOST_ID,
      name: hostsQuery.data?.local.displayName || "本机",
      host: hostsQuery.data?.local.primaryIp ?? null,
      reachable: true,
    }
    const statusById = new Map(
      (hostsStatusQuery.data?.hosts ?? []).map((item) => [item.id, item])
    )
    const remoteHosts = (hostsQuery.data?.hosts ?? [])
      .filter((item) => item.enabled)
      .filter((item) => {
        const status = statusById.get(item.id)
        if (status?.platform?.toLowerCase().includes("android")) return false
        return status ? status.reachable : true
      })
      .map((item) => ({
        id: item.id,
        name: item.name,
        host: item.host,
        reachable: statusById.get(item.id)?.reachable ?? true,
      }))
    return [localHost, ...remoteHosts]
  }, [hostsQuery.data, hostsStatusQuery.data])

  const napcatDiscoveryQueries = useQueries({
    queries: candidateHosts.map((host) => ({
      queryKey: napcatKeys.instances(host.id),
      queryFn: () => fetchNapcatInstances(host.id),
      staleTime: 15_000,
      retry: false,
    })),
  })

  const discoveredBots = useMemo(() => {
    const groups: {
      hostId: string
      hostLabel: string
      hostAddress: string | null
      instances: {
        name: string
        displayName: string | null
        state: string | null
        webUiUrl: string | null
        instanceDir: string | null
      }[]
    }[] = []
    candidateHosts.forEach((host, idx) => {
      const data = napcatDiscoveryQueries[idx]?.data
      if (!data || data.instances.length === 0) return
      groups.push({
        hostId: host.id,
        hostLabel: host.name,
        hostAddress: host.host,
        instances: data.instances,
      })
    })
    return groups
  }, [candidateHosts, napcatDiscoveryQueries])

  const discoveredAndroids = useMemo(() => {
    const hostsByIp = new Map(
      (hostsQuery.data?.hosts ?? []).map((item) => [item.host.trim(), item])
    )
    return (androidStatusQuery.data?.devices ?? []).map((device) => {
      const ip = device.serial.split(":")[0]?.trim() ?? ""
      const matchedHost = ip ? hostsByIp.get(ip) : undefined
      return {
        serial: device.serial,
        model: device.model,
        displayName: matchedHost?.name || device.model || device.serial,
        hostId: matchedHost?.id ?? null,
        hostLabel: matchedHost ? `${matchedHost.name} · 真机` : "真机 ADB",
      }
    })
  }, [androidStatusQuery.data?.devices, hostsQuery.data?.hosts])

  const selectedIds = useMemo(
    () => new Set(slots.map((slot) => slot.id)),
    [slots]
  )

  const addNapcatSlot = (
    host: { hostId: string; hostLabel: string; hostAddress: string | null },
    inst: {
      name: string
      displayName: string | null
      state: string | null
      webUiUrl: string | null
    }
  ) => {
    const id = makeNapcatSlotId(host.hostId, inst.name)
    updateSlots((prev) => {
      if (prev.some((item) => item.id === id)) return prev
      return [
        ...prev,
        {
          id,
          kind: "napcat",
          hostId: host.hostId,
          hostLabel: host.hostLabel,
          hostAddress: host.hostAddress,
          instanceName: inst.name,
          displayName: inst.displayName,
          state: inst.state,
          webUiUrl: inst.webUiUrl,
        },
      ]
    })
  }

  const addAndroidSlot = (device: {
    serial: string
    displayName: string
    hostId: string | null
    hostLabel: string
  }) => {
    const id = makeAndroidSlotId(device.serial)
    updateSlots((prev) => {
      if (prev.some((item) => item.id === id)) return prev
      return [
        ...prev,
        {
          id,
          kind: "android",
          serial: device.serial,
          displayName: device.displayName,
          hostId: device.hostId,
          hostLabel: device.hostLabel,
        },
      ]
    })
  }

  const removeSlot = (id: string) => {
    updateSlots((prev) => prev.filter((item) => item.id !== id))
  }

  const clearSlots = () => {
    updateSlots(() => [])
  }

  const isDiscovering =
    hostsQuery.isFetching ||
    androidStatusQuery.isFetching ||
    napcatDiscoveryQueries.some((q) => q.isFetching)

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: napcatKeys.all }),
      qc.invalidateQueries({ queryKey: androidQqKeys.all }),
    ])
  }

  const totalDiscoveredCount =
    discoveredBots.reduce((acc, g) => acc + g.instances.length, 0) +
    discoveredAndroids.length

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">
        <Clapperboard className="size-4 shrink-0" />
        <PageHeader title="群聊编排" />
        <Badge variant="outline">{slots.length} 个分栏</Badge>
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size="sm" variant="default">
                  <Plus />
                  添加端
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-72">
              {discoveredBots.map((group) => (
                <DropdownMenuGroup key={group.hostId}>
                  <DropdownMenuLabel className="flex items-center gap-1.5">
                    <Server className="size-3" />
                    <span className="truncate">{group.hostLabel}</span>
                  </DropdownMenuLabel>
                  {group.instances.map((inst) => {
                    const id = makeNapcatSlotId(group.hostId, inst.name)
                    const added = selectedIds.has(id)
                    return (
                      <DropdownMenuItem
                        key={id}
                        disabled={added}
                        onClick={() => addNapcatSlot(group, inst)}
                      >
                        <Bot className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {inst.displayName || inst.name}
                        </span>
                        <Badge
                          variant={
                            inst.state === "running" ? "secondary" : "outline"
                          }
                          className="shrink-0 text-[10px]"
                        >
                          {added
                            ? "已添加"
                            : inst.state === "running"
                              ? "运行中"
                              : (inst.state ?? "未知")}
                        </Badge>
                      </DropdownMenuItem>
                    )
                  })}
                  <DropdownMenuSeparator />
                </DropdownMenuGroup>
              ))}

              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-1.5">
                  <Smartphone className="size-3" />
                  <span>真机 / Android 设备</span>
                </DropdownMenuLabel>
                {discoveredAndroids.length === 0 ? (
                  <DropdownMenuItem disabled>
                    <span className="text-xs text-muted-foreground">
                      暂无已连接 ADB 设备
                    </span>
                  </DropdownMenuItem>
                ) : (
                  discoveredAndroids.map((dev) => {
                    const id = makeAndroidSlotId(dev.serial)
                    const added = selectedIds.has(id)
                    return (
                      <DropdownMenuItem
                        key={id}
                        disabled={added}
                        onClick={() => addAndroidSlot(dev)}
                      >
                        <Smartphone className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {dev.displayName}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {added ? "已添加" : dev.serial}
                        </span>
                      </DropdownMenuItem>
                    )
                  })
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {slots.length > 0 ? (
            <Button size="sm" variant="outline" onClick={clearSlots}>
              <Trash2 />
              清空
            </Button>
          ) : null}

          <RefreshButton
            onRefresh={() => void refreshAll()}
            loading={isDiscovering}
            disabled={isDiscovering}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 md:overflow-x-auto md:overflow-y-hidden">
        {slots.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto py-4">
            <Empty className="max-w-lg">
              <EmptyHeader>
                <EmptyTitle>把多台机器的 QQ 机器人与真机放到一页</EmptyTitle>
                <EmptyDescription>
                  点击下方卡片或右上角「添加端」，即可竖排并列查看与操控各主机的
                  NapCat 机器人聊天窗口与真机 QQ 画面。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>

            {totalDiscoveredCount > 0 ? (
              <div className="grid w-full max-w-4xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {discoveredBots.flatMap((group) =>
                  group.instances.map((inst) => (
                    <Card key={makeNapcatSlotId(group.hostId, inst.name)}>
                      <CardHeader className="pb-2">
                        <CardTitle className="flex items-center gap-1.5 text-sm">
                          <Bot className="size-4 shrink-0" />
                          <span className="truncate">
                            {inst.displayName || inst.name}
                          </span>
                        </CardTitle>
                        <CardDescription className="flex items-center gap-1.5 text-xs">
                          <Server className="size-3 shrink-0" />
                          <span className="truncate">{group.hostLabel}</span>
                          <span className="font-mono text-[11px]">
                            {inst.name}
                          </span>
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between gap-2 pt-0">
                        <Badge
                          variant={
                            inst.state === "running" ? "default" : "outline"
                          }
                        >
                          {inst.state === "running"
                            ? "运行中"
                            : (inst.state ?? "未知")}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => addNapcatSlot(group, inst)}
                        >
                          <Plus />
                          加入分栏
                        </Button>
                      </CardContent>
                    </Card>
                  ))
                )}

                {discoveredAndroids.map((dev) => (
                  <Card key={makeAndroidSlotId(dev.serial)}>
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center gap-1.5 text-sm">
                        <Smartphone className="size-4 shrink-0" />
                        <span className="truncate">{dev.displayName}</span>
                      </CardTitle>
                      <CardDescription className="font-mono text-xs">
                        {dev.serial}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between gap-2 pt-0">
                      <Badge variant="secondary">真机 ADB</Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => addAndroidSlot(dev)}
                      >
                        <Plus />
                        加入分栏
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-3 md:h-full md:min-h-0 md:flex-1 md:flex-row">
            {slots.map((slot) =>
              slot.kind === "napcat" ? (
                <NapcatInstanceColumn
                  key={slot.id}
                  hostId={slot.hostId}
                  hostLabel={slot.hostLabel}
                  hostAddress={slot.hostAddress}
                  instance={{
                    name: slot.instanceName,
                    displayName: slot.displayName,
                    state: slot.state,
                    instanceDir: null,
                    webUiUrl: slot.webUiUrl,
                  }}
                  onRemove={() => removeSlot(slot.id)}
                />
              ) : (
                <AndroidQqColumn
                  key={slot.id}
                  serial={slot.serial}
                  displayName={slot.displayName}
                  hostId={slot.hostId}
                  hostLabel={slot.hostLabel}
                  onRemove={() => removeSlot(slot.id)}
                />
              )
            )}
          </div>
        )}
      </div>
    </main>
  )
}
