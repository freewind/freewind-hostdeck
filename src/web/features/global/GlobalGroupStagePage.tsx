import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card } from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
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
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Separator } from "@freewind-ui/primitives/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { GroupStageSlot } from "@shared/api-contract"
import { fetchLinuxQqInstances, fetchNapcatInstances } from "@shared/client-api"
import { HOST_URL_PARAM, LOCAL_HOST_ID } from "@shared/hosts"
import { useQueries, useQueryClient } from "@tanstack/react-query"
import { AndroidQqColumn } from "@web/features/android-qq/AndroidQqColumn"
import {
  androidQqKeys,
  useAndroidQqStatus,
} from "@web/features/android-qq/queries"
import { useHostsQuery, useHostsStatusQuery } from "@web/features/hosts/queries"
import { LinuxQqColumn } from "@web/features/linux-qq/LinuxQqColumn"
import { linuxQqKeys } from "@web/features/linux-qq/queries"
import { NapcatInstanceColumn } from "@web/features/napcat/NapcatInstanceColumn"
import { napcatKeys } from "@web/features/napcat/queries"
import {
  Bot,
  Clapperboard,
  ExternalLink,
  FolderPlus,
  Monitor,
  Plus,
  Server,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react"
import { Fragment, useMemo, useState } from "react"
import { GroupStageScriptPanel } from "./GroupStageScriptPanel"
import {
  useCreateGroupStageScene,
  useDeleteGroupStageScene,
  useGroupStagePersonas,
  useGroupStageScene,
  useGroupStageScenes,
  useUpdateGroupStageScene,
} from "./group-stage-queries"

export type { GroupStageSlot }

const SLOTS_STORAGE_KEY = "hostdeck.group-stage.slots"
const SCENE_STORAGE_KEY = "hostdeck.group-stage.scene-id"

type LayoutMode = "split" | "windows" | "script"

const readStoredSlots = (): GroupStageSlot[] => {
  try {
    const raw = window.localStorage.getItem(SLOTS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as { id?: unknown }).id === "string" &&
          ((item as { kind?: unknown }).kind === "napcat" ||
            (item as { kind?: unknown }).kind === "android" ||
            (item as { kind?: unknown }).kind === "linux-qq")
      )
      .map((item) => ({
        ...(item as GroupStageSlot),
        personaId: typeof item.personaId === "string" ? item.personaId : "",
        roleHint: typeof item.roleHint === "string" ? item.roleHint : "",
        targetIdOverride:
          typeof item.targetIdOverride === "string"
            ? item.targetIdOverride
            : "",
      }))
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

const readStoredSceneId = (): string | null => {
  try {
    return window.localStorage.getItem(SCENE_STORAGE_KEY) || null
  } catch {
    return null
  }
}

const persistSceneId = (sceneId: string | null): void => {
  try {
    if (sceneId) {
      window.localStorage.setItem(SCENE_STORAGE_KEY, sceneId)
    } else {
      window.localStorage.removeItem(SCENE_STORAGE_KEY)
    }
  } catch {
    // 忽略浏览器禁用存储
  }
}

const makeNapcatSlotId = (hostId: string, instanceName: string) =>
  `napcat:${hostId}:${instanceName}`

const makeLinuxQqSlotId = (hostId: string, instanceName: string) =>
  `linux-qq:${hostId}:${instanceName}`

const makeAndroidSlotId = (serial: string) => `android:${serial}`

const buildDockerContainerHref = (
  hostId: string,
  containerName: string
): string => {
  const params = new URLSearchParams()
  if (hostId && hostId !== LOCAL_HOST_ID) {
    params.set(HOST_URL_PARAM, hostId)
  }
  params.set("feature", "docker")
  params.set("dockerContainer", containerName)
  return `/?${params.toString()}`
}

export const GlobalGroupStagePage = () => {
  const qc = useQueryClient()
  const hostsQuery = useHostsQuery(true)
  const hostsStatusQuery = useHostsStatusQuery(true)
  const androidStatusQuery = useAndroidQqStatus()
  const scenesQuery = useGroupStageScenes()
  const personasQuery = useGroupStagePersonas(true)

  const [localSlots, setLocalSlots] =
    useState<GroupStageSlot[]>(readStoredSlots)
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    readStoredSceneId
  )
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("split")
  const [createOpen, setCreateOpen] = useState(false)
  const [newSceneName, setNewSceneName] = useState("")

  const scenes = scenesQuery.data?.scenes ?? []
  const activeSceneId = useMemo(() => {
    if (selectedSceneId && scenes.some((s) => s.id === selectedSceneId)) {
      return selectedSceneId
    }
    return scenes[0]?.id ?? null
  }, [selectedSceneId, scenes])

  const sceneDetailQuery = useGroupStageScene(activeSceneId)
  const createScene = useCreateGroupStageScene()
  const deleteScene = useDeleteGroupStageScene()
  const updateScene = useUpdateGroupStageScene(activeSceneId ?? "")

  const activeDetail = sceneDetailQuery.data ?? null
  const slots = activeDetail ? activeDetail.scene.slots : localSlots

  const activeRunLine = useMemo(() => {
    if (!activeDetail?.run.activeLineId) return null
    return (
      activeDetail.lines.find((l) => l.id === activeDetail.run.activeLineId) ??
      null
    )
  }, [activeDetail])

  const personaById = useMemo(
    () =>
      new Map(
        (personasQuery.data?.personas ?? []).map((persona) => [
          persona.id,
          persona,
        ])
      ),
    [personasQuery.data?.personas]
  )

  const applySlots = (nextSlots: GroupStageSlot[]) => {
    persistSlots(nextSlots)
    setLocalSlots(nextSlots)
    if (activeSceneId) {
      updateScene.mutate({ slots: nextSlots })
    }
  }

  const selectScene = (sceneId: string | null) => {
    setSelectedSceneId(sceneId)
    persistSceneId(sceneId)
  }

  const handleCreateScene = async () => {
    const trimmed = newSceneName.trim()
    if (!trimmed) return
    const created = await createScene.mutateAsync({
      name: trimmed,
      slots,
    })
    selectScene(created.scene.id)
    setNewSceneName("")
    setCreateOpen(false)
  }

  const handleDeleteActiveScene = async () => {
    if (!activeSceneId) return
    await deleteScene.mutateAsync(activeSceneId)
    selectScene(null)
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

  const linuxQqDiscoveryQueries = useQueries({
    queries: candidateHosts.map((host) => ({
      queryKey: linuxQqKeys.instances(host.id),
      queryFn: () => fetchLinuxQqInstances(host.id),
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

  const discoveredLinuxQqs = useMemo(() => {
    const groups: {
      hostId: string
      hostLabel: string
      hostAddress: string | null
      instances: {
        name: string
        displayName: string | null
        state: string | null
      }[]
    }[] = []
    candidateHosts.forEach((host, idx) => {
      const data = linuxQqDiscoveryQueries[idx]?.data
      if (!data || data.instances.length === 0) return
      groups.push({
        hostId: host.id,
        hostLabel: host.name,
        hostAddress: host.host,
        instances: data.instances,
      })
    })
    return groups
  }, [candidateHosts, linuxQqDiscoveryQueries])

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
    if (slots.some((item) => item.id === id)) return
    applySlots([
      ...slots,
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
        personaId: "",
        roleHint: "",
        targetIdOverride: "",
      },
    ])
  }

  const addLinuxQqSlot = (
    host: { hostId: string; hostLabel: string; hostAddress: string | null },
    inst: {
      name: string
      displayName: string | null
      state: string | null
    }
  ) => {
    const id = makeLinuxQqSlotId(host.hostId, inst.name)
    if (slots.some((item) => item.id === id)) return
    applySlots([
      ...slots,
      {
        id,
        kind: "linux-qq",
        hostId: host.hostId,
        hostLabel: host.hostLabel,
        hostAddress: host.hostAddress,
        instanceName: inst.name,
        displayName: inst.displayName,
        state: inst.state,
        personaId: "",
        roleHint: "",
        targetIdOverride: "",
      },
    ])
  }

  const addAndroidSlot = (device: {
    serial: string
    displayName: string
    hostId: string | null
    hostLabel: string
  }) => {
    const id = makeAndroidSlotId(device.serial)
    if (slots.some((item) => item.id === id)) return
    applySlots([
      ...slots,
      {
        id,
        kind: "android",
        serial: device.serial,
        displayName: device.displayName,
        hostId: device.hostId,
        hostLabel: device.hostLabel,
        personaId: "",
        roleHint: "",
        targetIdOverride: "",
      },
    ])
  }

  const removeSlot = (id: string) => {
    applySlots(slots.filter((item) => item.id !== id))
  }

  const clearSlots = () => {
    applySlots([])
  }

  const isDiscovering =
    hostsQuery.isFetching ||
    androidStatusQuery.isFetching ||
    napcatDiscoveryQueries.some((q) => q.isFetching) ||
    linuxQqDiscoveryQueries.some((q) => q.isFetching)

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: napcatKeys.all }),
      qc.invalidateQueries({ queryKey: linuxQqKeys.all }),
      qc.invalidateQueries({ queryKey: androidQqKeys.all }),
      scenesQuery.refetch(),
      activeSceneId ? sceneDetailQuery.refetch() : Promise.resolve(),
    ])
  }

  const renderSlotHeaderBadges = (slot: GroupStageSlot) => {
    const persona = slot.personaId ? personaById.get(slot.personaId) : null
    const isSpeaking = activeRunLine?.slotId === slot.id
    return (
      <>
        {persona ? (
          <Badge variant="secondary" className="max-w-full truncate">
            <Sparkles className="size-3 shrink-0" />
            <span className="truncate">{persona.name}</span>
          </Badge>
        ) : null}
        {isSpeaking ? (
          <Badge variant="default" className="shrink-0">
            {activeRunLine?.status === "sending" ? "发送中" : "即将发言"}
          </Badge>
        ) : null}
      </>
    )
  }

  const totalDiscoveredCount =
    discoveredBots.reduce((acc, g) => acc + g.instances.length, 0) +
    discoveredLinuxQqs.reduce((acc, g) => acc + g.instances.length, 0) +
    discoveredAndroids.length

  const discoveredHostGroups = useMemo(() => {
    const botByHostId = new Map(discoveredBots.map((g) => [g.hostId, g]))
    const linuxQqByHostId = new Map(
      discoveredLinuxQqs.map((g) => [g.hostId, g])
    )
    const groups: {
      key: string
      label: string
      address: string | null
      isAndroidGroup: boolean
      rows: (
        | {
            id: string
            kind: "napcat"
            host: (typeof discoveredBots)[number]
            inst: (typeof discoveredBots)[number]["instances"][number]
          }
        | {
            id: string
            kind: "linux-qq"
            host: (typeof discoveredLinuxQqs)[number]
            inst: (typeof discoveredLinuxQqs)[number]["instances"][number]
          }
        | {
            id: string
            kind: "android"
            dev: (typeof discoveredAndroids)[number]
          }
      )[]
    }[] = []

    for (const host of candidateHosts) {
      const botGroup = botByHostId.get(host.id)
      const linuxQqGroup = linuxQqByHostId.get(host.id)
      if (!botGroup && !linuxQqGroup) continue
      groups.push({
        key: `host:${host.id}`,
        label: host.name,
        address: host.host,
        isAndroidGroup: false,
        rows: [
          ...(botGroup
            ? botGroup.instances.map((inst) => ({
                id: makeNapcatSlotId(botGroup.hostId, inst.name),
                kind: "napcat" as const,
                host: botGroup,
                inst,
              }))
            : []),
          ...(linuxQqGroup
            ? linuxQqGroup.instances.map((inst) => ({
                id: makeLinuxQqSlotId(linuxQqGroup.hostId, inst.name),
                kind: "linux-qq" as const,
                host: linuxQqGroup,
                inst,
              }))
            : []),
        ],
      })
    }

    if (discoveredAndroids.length > 0) {
      groups.push({
        key: "android-adb",
        label: "真机 / Android 设备",
        address: null,
        isAndroidGroup: true,
        rows: discoveredAndroids.map((dev) => ({
          id: makeAndroidSlotId(dev.serial),
          kind: "android" as const,
          dev,
        })),
      })
    }

    return groups
  }, [candidateHosts, discoveredBots, discoveredLinuxQqs, discoveredAndroids])

  const showScriptPanel = layoutMode !== "windows"
  const showWindows = layoutMode !== "script"

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">
        <Clapperboard className="size-4 shrink-0" />
        <PageHeader title="群聊编排" />
        <Badge variant="outline">{slots.length} 个分栏</Badge>

        {/* 场景切换器 */}
        <div className="flex min-w-0 items-center gap-1.5">
          <select
            aria-label="切换编排场景"
            className="h-8 max-w-44 rounded-md border bg-background px-2 text-xs"
            value={activeSceneId ?? ""}
            onChange={(e) => selectScene(e.target.value || null)}
          >
            {scenes.length === 0 ? (
              <option value="">未创建场景</option>
            ) : (
              scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.name} ({scene.sentCount}/{scene.lineCount})
                </option>
              ))
            )}
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCreateOpen(true)}
          >
            <FolderPlus />
            新建场景
          </Button>
          {activeSceneId ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="删除当前场景"
              title="删除当前场景"
              disabled={activeDetail?.run.status === "running"}
              onClick={() => void handleDeleteActiveScene()}
            >
              <Trash2 />
            </Button>
          ) : null}
        </div>

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          <div className="flex shrink-0 items-center rounded-md border bg-muted/40 p-0.5">
            {(
              [
                ["split", "分屏"],
                ["windows", "仅看窗口"],
                ["script", "专注剧本"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                  layoutMode === mode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                onClick={() => setLayoutMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>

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

              {discoveredLinuxQqs.map((group) => (
                <DropdownMenuGroup key={`linux-qq:${group.hostId}`}>
                  <DropdownMenuLabel className="flex items-center gap-1.5">
                    <Monitor className="size-3" />
                    <span className="truncate">
                      {group.hostLabel} · Linux QQ
                    </span>
                  </DropdownMenuLabel>
                  {group.instances.map((inst) => {
                    const id = makeLinuxQqSlotId(group.hostId, inst.name)
                    const added = selectedIds.has(id)
                    return (
                      <DropdownMenuItem
                        key={id}
                        disabled={added}
                        onClick={() => addLinuxQqSlot(group, inst)}
                      >
                        <Monitor className="size-3.5 shrink-0" />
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

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4 md:flex-row md:overflow-hidden">
        {/* 左侧：剧本编排面板 */}
        {showScriptPanel ? (
          activeDetail ? (
            <GroupStageScriptPanel
              key={activeDetail.scene.id}
              detail={activeDetail}
              onSlotsChange={applySlots}
              className={
                layoutMode === "script"
                  ? "w-full max-w-4xl flex-1"
                  : "w-full shrink-0 md:w-[390px] lg:w-[420px]"
              }
            />
          ) : (
            <Card
              size="sm"
              className={`flex shrink-0 flex-col items-center justify-center p-4 ${
                layoutMode === "script"
                  ? "w-full max-w-xl flex-1"
                  : "w-full md:w-[320px]"
              }`}
            >
              <Empty>
                <EmptyHeader>
                  <EmptyTitle className="text-sm">创建剧本场景</EmptyTitle>
                  <EmptyDescription className="text-xs">
                    保存参演账号、角色人设、参考素材和自动执行剧本。
                  </EmptyDescription>
                </EmptyHeader>
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <FolderPlus />
                  新建场景
                </Button>
              </Empty>
            </Card>
          )
        ) : null}

        {/* 右侧：跨主机多端实时窗口 */}
        {showWindows ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col md:overflow-x-auto md:overflow-y-hidden">
            {slots.length === 0 ? (
              <div
                className={`flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto py-4 ${
                  totalDiscoveredCount === 0 ? "justify-center" : ""
                }`}
              >
                <Empty className="max-w-lg">
                  <EmptyHeader>
                    <EmptyTitle>
                      把多台机器的 QQ 机器人、Linux QQ 与真机放到一页
                    </EmptyTitle>
                    <EmptyDescription>
                      点击下方表格中的「加入分栏」或右上角「添加端」，即可竖排并列查看与操控各主机的
                      NapCat 机器人、Linux QQ 窗口与真机 QQ 画面。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>

                {discoveredHostGroups.length > 0 ? (
                  <div className="w-full max-w-4xl overflow-x-auto rounded-lg border bg-card">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>实例 / 设备</TableHead>
                          <TableHead>类型</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead>容器</TableHead>
                          <TableHead className="text-right">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {discoveredHostGroups.map((group) => (
                          <Fragment key={group.key}>
                            <TableRow className="bg-muted/40 hover:bg-muted/40">
                              <TableCell colSpan={5} className="py-2">
                                <div className="flex items-center gap-2">
                                  {group.isAndroidGroup ? (
                                    <Smartphone className="size-3.5 shrink-0 text-muted-foreground" />
                                  ) : (
                                    <Server className="size-3.5 shrink-0 text-muted-foreground" />
                                  )}
                                  <span className="font-medium">
                                    {group.label}
                                  </span>
                                  {group.address ? (
                                    <span className="font-mono text-xs text-muted-foreground">
                                      {group.address}
                                    </span>
                                  ) : null}
                                  <Badge
                                    variant="outline"
                                    className="ml-auto text-[10px]"
                                  >
                                    {group.rows.length} 项
                                  </Badge>
                                </div>
                              </TableCell>
                            </TableRow>
                            {group.rows.map((row) => {
                              if (row.kind === "android") {
                                return (
                                  <TableRow key={row.id}>
                                    <TableCell>
                                      <div className="flex items-center gap-2">
                                        <Smartphone className="size-4 shrink-0 text-muted-foreground" />
                                        <div className="min-w-0">
                                          <div className="truncate font-medium">
                                            {row.dev.displayName}
                                          </div>
                                          <div className="truncate font-mono text-xs text-muted-foreground">
                                            {row.dev.serial}
                                          </div>
                                        </div>
                                      </div>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      Android QQ
                                    </TableCell>
                                    <TableCell>
                                      <Badge variant="secondary">
                                        真机 ADB
                                      </Badge>
                                    </TableCell>
                                    <TableCell className="text-muted-foreground">
                                      —
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => addAndroidSlot(row.dev)}
                                      >
                                        <Plus />
                                        加入分栏
                                      </Button>
                                    </TableCell>
                                  </TableRow>
                                )
                              }

                              const isNapcat = row.kind === "napcat"
                              const title =
                                row.inst.displayName || row.inst.name
                              const showSubtitle =
                                Boolean(row.inst.displayName) &&
                                row.inst.displayName !== row.inst.name
                              const containerHref = buildDockerContainerHref(
                                row.host.hostId,
                                row.inst.name
                              )

                              return (
                                <TableRow key={row.id}>
                                  <TableCell>
                                    <div className="flex items-center gap-2">
                                      {isNapcat ? (
                                        <Bot className="size-4 shrink-0 text-muted-foreground" />
                                      ) : (
                                        <Monitor className="size-4 shrink-0 text-muted-foreground" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="truncate font-medium">
                                          {title}
                                        </div>
                                        {showSubtitle ? (
                                          <div className="truncate font-mono text-xs text-muted-foreground">
                                            {row.inst.name}
                                          </div>
                                        ) : null}
                                      </div>
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-muted-foreground">
                                    {isNapcat ? "NapCat" : "Linux QQ"}
                                  </TableCell>
                                  <TableCell>
                                    <Badge
                                      variant={
                                        row.inst.state === "running"
                                          ? "default"
                                          : "outline"
                                      }
                                    >
                                      {row.inst.state === "running"
                                        ? "运行中"
                                        : (row.inst.state ?? "未知")}
                                    </Badge>
                                  </TableCell>
                                  <TableCell>
                                    <a
                                      href={containerHref}
                                      aria-label={`查看 ${group.label} 的 ${row.inst.name} 容器`}
                                      title={row.inst.name}
                                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                    >
                                      <span>查看容器</span>
                                      <ExternalLink className="size-3 shrink-0" />
                                    </a>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        isNapcat
                                          ? addNapcatSlot(row.host, row.inst)
                                          : addLinuxQqSlot(row.host, row.inst)
                                      }
                                    >
                                      <Plus />
                                      加入分栏
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                          </Fragment>
                        ))}
                      </TableBody>
                    </Table>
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
                      focused={activeRunLine?.slotId === slot.id}
                      headerSlot={renderSlotHeaderBadges(slot)}
                      instance={{
                        name: slot.instanceName,
                        displayName: slot.displayName,
                        state: slot.state,
                        instanceDir: null,
                        webUiUrl: slot.webUiUrl,
                      }}
                      onRemove={() => removeSlot(slot.id)}
                    />
                  ) : slot.kind === "linux-qq" ? (
                    <LinuxQqColumn
                      key={slot.id}
                      hostId={slot.hostId}
                      hostLabel={slot.hostLabel}
                      instanceName={slot.instanceName}
                      displayName={slot.displayName}
                      state={slot.state}
                      focused={activeRunLine?.slotId === slot.id}
                      headerSlot={renderSlotHeaderBadges(slot)}
                      onRemove={() => removeSlot(slot.id)}
                    />
                  ) : (
                    <AndroidQqColumn
                      key={slot.id}
                      serial={slot.serial}
                      displayName={slot.displayName}
                      hostId={slot.hostId}
                      hostLabel={slot.hostLabel}
                      focused={activeRunLine?.slotId === slot.id}
                      headerSlot={renderSlotHeaderBadges(slot)}
                      onRemove={() => removeSlot(slot.id)}
                    />
                  )
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新建群聊编排场景</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-group-stage-scene-name">场景名称</Label>
            <Input
              id="new-group-stage-scene-name"
              value={newSceneName}
              placeholder="如：周三晚新群冷启动"
              onChange={(e) => setNewSceneName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateScene()
              }}
            />
            <p className="text-xs text-muted-foreground">
              当前已选的 {slots.length} 个分栏端会自动作为该场景的参演账号。
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!newSceneName.trim() || createScene.isPending}
              onClick={() => void handleCreateScene()}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
