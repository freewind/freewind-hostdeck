import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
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
  TreeTable,
  type TreeTableColumn,
  type TreeTableRowMeta,
} from "@freewind-ui/primitives/tree"
import {
  type GroupStageSlot,
  isLinuxQqContainer,
  isNapcatContainer,
  type LinuxQqInstance,
} from "@shared/api-contract"
import {
  fetchAiPersonasForHost,
  fetchDockerContainers,
  fetchLinuxQqInstances,
  fetchNapcatSettings,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { buildHostFeatureHref, LOCAL_HOST_ID } from "@shared/hosts"
import { useQueries, useQueryClient } from "@tanstack/react-query"
import { AndroidQqPanel } from "@web/features/android-qq/AndroidQqPanel"
import {
  androidQqKeys,
  useAndroidQqStatus,
} from "@web/features/android-qq/queries"
import { dockerKeys } from "@web/features/docker/queries"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { useHostsQuery, useHostsStatusQuery } from "@web/features/hosts/queries"
import { LinuxQqPanel } from "@web/features/linux-qq/LinuxQqPanel"
import { linuxQqKeys } from "@web/features/linux-qq/queries"
import { NapcatInstanceColumn } from "@web/features/napcat/NapcatInstanceColumn"
import { napcatKeys } from "@web/features/napcat/queries"
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  FolderPlus,
  Loader2,
  MinusCircle,
  Monitor,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  WifiOff,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  type GroupStageBoundPersona,
  GroupStageScriptPanel,
} from "./GroupStageScriptPanel"
import {
  useCreateGroupStageScene,
  useDeleteGroupStageScene,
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
      .map((item) => {
        const {
          personaId: _ignoredPersonaId,
          roleHint: _ignoredRoleHint,
          ...rest
        } = item as GroupStageSlot & {
          personaId?: unknown
          roleHint?: unknown
        }
        return {
          ...rest,
          targetIdOverride:
            typeof item.targetIdOverride === "string"
              ? item.targetIdOverride
              : "",
        }
      })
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

type DiscoveryProbeState =
  | "probing"
  | "loading"
  | "done"
  | "unavailable"
  | "offline"
  | "error"

type DiscoveryTreeRow = TreeTableRowMeta &
  (
    | {
        rowKind: "group"
        groupKey: string
        hostId: string | null
        label: string
        address: string | null
        icon: string | null
        iconColor: string | null
        isLocal: boolean
        reachable: boolean | null
        isAndroidGroup: boolean
        itemCount: number
        probeState: DiscoveryProbeState
        probeDetail: string
      }
    | {
        rowKind: "napcat"
        groupLabel: string
        remark: string | null
        host: {
          hostId: string
          hostLabel: string
          hostAddress: string | null
        }
        inst: {
          name: string
          displayName: string | null
          state: string | null
          webUiUrl: string | null
        }
      }
    | {
        rowKind: "linux-qq"
        groupLabel: string
        remark: string | null
        host: {
          hostId: string
          hostLabel: string
          hostAddress: string | null
        }
        inst: {
          name: string
          displayName: string | null
          state: string | null
        }
      }
    | {
        rowKind: "android"
        dev: {
          serial: string
          displayName: string
          hostId: string | null
          hostLabel: string
        }
      }
  )

export const GlobalGroupStagePage = () => {
  const qc = useQueryClient()
  const hostsQuery = useHostsQuery(true)
  const hostsStatusQuery = useHostsStatusQuery(true)
  const androidStatusQuery = useAndroidQqStatus()
  const scenesQuery = useGroupStageScenes()

  const [localSlots, setLocalSlots] =
    useState<GroupStageSlot[]>(readStoredSlots)
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    readStoredSceneId
  )
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("split")
  const [createOpen, setCreateOpen] = useState(false)
  const [newSceneName, setNewSceneName] = useState("")
  // 默认全部展开，仅记录用户手动收起的机器分组，避免异步发现的主机被误收起
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<
    ReadonlySet<string>
  >(() => new Set())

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

  // 从每个 QQ 实例所在主机读取其自身绑定的 AI 角色，不在编排台重复绑定
  const slotHostIds = useMemo(() => {
    const ids = new Set<string>()
    for (const slot of slots) {
      if (slot.kind === "napcat" || slot.kind === "linux-qq") {
        ids.add(slot.hostId)
      }
    }
    return [...ids]
  }, [slots])

  const linuxQqHostIds = useMemo(() => {
    const ids = new Set<string>()
    for (const slot of slots) {
      if (slot.kind === "linux-qq") ids.add(slot.hostId)
    }
    return [...ids]
  }, [slots])

  const napcatSlots = useMemo(
    () => slots.filter((slot) => slot.kind === "napcat"),
    [slots]
  )

  const slotPersonaListQueries = useQueries({
    queries: slotHostIds.map((hostId) => ({
      queryKey: napcatKeys.aiPersonas(hostId),
      queryFn: () => fetchAiPersonasForHost(hostId),
      staleTime: 15_000,
      retry: false,
    })),
  })

  const slotLinuxQqQueries = useQueries({
    queries: linuxQqHostIds.map((hostId) => ({
      queryKey: linuxQqKeys.instances(hostId),
      queryFn: () => fetchLinuxQqInstances(hostId),
      staleTime: 10_000,
      retry: false,
    })),
  })

  const slotNapcatSettingsQueries = useQueries({
    queries: napcatSlots.map((slot) => ({
      queryKey: napcatKeys.settings(slot.instanceName, slot.hostId),
      queryFn: () => fetchNapcatSettings(slot.instanceName, slot.hostId),
      staleTime: 15_000,
      retry: false,
    })),
  })

  const linuxQqInstanceBySlotId = useMemo(() => {
    const byHost = new Map<string, Map<string, LinuxQqInstance>>()
    linuxQqHostIds.forEach((hostId, idx) => {
      const list = slotLinuxQqQueries[idx]?.data?.instances
      if (!list) return
      byHost.set(hostId, new Map(list.map((inst) => [inst.name, inst])))
    })
    const map = new Map<string, LinuxQqInstance>()
    for (const slot of slots) {
      if (slot.kind !== "linux-qq") continue
      const inst = byHost.get(slot.hostId)?.get(slot.instanceName)
      if (inst) map.set(slot.id, inst)
    }
    return map
  }, [linuxQqHostIds, slotLinuxQqQueries, slots])

  const boundPersonaBySlotId = useMemo(() => {
    const personaQueryByHost = new Map<
      string,
      (typeof slotPersonaListQueries)[number]
    >()
    slotHostIds.forEach((hostId, idx) => {
      const q = slotPersonaListQueries[idx]
      if (q) personaQueryByHost.set(hostId, q)
    })

    const linuxQqQueryByHost = new Map<
      string,
      (typeof slotLinuxQqQueries)[number]
    >()
    linuxQqHostIds.forEach((hostId, idx) => {
      const q = slotLinuxQqQueries[idx]
      if (q) linuxQqQueryByHost.set(hostId, q)
    })

    const napcatQueryBySlot = new Map<
      string,
      (typeof slotNapcatSettingsQueries)[number]
    >()
    napcatSlots.forEach((slot, idx) => {
      const q = slotNapcatSettingsQueries[idx]
      if (q) napcatQueryBySlot.set(slot.id, q)
    })

    const map = new Map<string, GroupStageBoundPersona>()
    for (const slot of slots) {
      if (slot.kind === "android") {
        map.set(slot.id, { status: "unsupported" })
        continue
      }

      const personaQuery = personaQueryByHost.get(slot.hostId)
      const sourceQuery =
        slot.kind === "linux-qq"
          ? linuxQqQueryByHost.get(slot.hostId)
          : napcatQueryBySlot.get(slot.id)

      if (sourceQuery?.isError) {
        map.set(slot.id, {
          status: "error",
          message: describeError(sourceQuery.error),
        })
        continue
      }
      if (!sourceQuery?.data) {
        map.set(slot.id, { status: "loading" })
        continue
      }

      const rawPersonaId =
        slot.kind === "linux-qq"
          ? (linuxQqInstanceBySlotId.get(slot.id)?.aiPersonaId ?? "")
          : (napcatQueryBySlot.get(slot.id)?.data?.aiPersonaId ?? "")
      const personaId = rawPersonaId.trim()
      if (!personaId) {
        map.set(slot.id, { status: "none" })
        continue
      }

      if (personaQuery?.isError) {
        map.set(slot.id, {
          status: "error",
          message: describeError(personaQuery.error),
        })
        continue
      }
      if (!personaQuery?.data) {
        map.set(slot.id, { status: "loading" })
        continue
      }

      const matched = personaQuery.data.personas.find((p) => p.id === personaId)
      if (!matched) {
        map.set(slot.id, { status: "missing", personaId })
        continue
      }
      map.set(slot.id, {
        status: "bound",
        personaId,
        name: matched.name,
        badge: matched.badge,
      })
    }
    return map
  }, [
    slotHostIds,
    slotPersonaListQueries,
    linuxQqHostIds,
    slotLinuxQqQueries,
    napcatSlots,
    slotNapcatSettingsQueries,
    slots,
    linuxQqInstanceBySlotId,
  ])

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
      icon: hostsQuery.data?.local.icon ?? null,
      iconColor: hostsQuery.data?.local.iconColor ?? null,
      isLocal: true,
      reachable: true as boolean | null,
    }
    const statusById = new Map(
      (hostsStatusQuery.data?.hosts ?? []).map((item) => [item.id, item])
    )
    const remoteHosts = (hostsQuery.data?.hosts ?? [])
      .filter((item) => item.enabled)
      .filter((item) => {
        const status = statusById.get(item.id)
        if (status?.platform?.toLowerCase().includes("android")) return false
        return status ? status.reachable : false
      })
      .map((item) => ({
        id: item.id,
        name: item.name,
        host: item.host,
        icon: item.icon,
        iconColor: item.iconColor,
        isLocal: false,
        reachable: statusById.get(item.id)?.reachable ?? null,
      }))
    return [localHost, ...remoteHosts]
  }, [hostsQuery.data, hostsStatusQuery.data])

  // 统一走 Docker 容器 API 发现各主机上的 NapCat 与 Linux QQ 实例
  const dockerDiscoveryQueries = useQueries({
    queries: candidateHosts.map((host) => ({
      queryKey: dockerKeys.hostContainers(host.id),
      queryFn: () => fetchDockerContainers(host.id),
      enabled: host.reachable === true,
      staleTime: 15_000,
      retry: false,
    })),
  })

  const discoveryHostStatuses = useMemo(() => {
    if (!hostsQuery.data) {
      return [] as {
        id: string
        name: string
        address: string | null
        icon: string | null
        iconColor: string | null
        isLocal: boolean
        reachable: boolean | null
        state: DiscoveryProbeState
        detail: string
      }[]
    }

    const statusById = new Map(
      (hostsStatusQuery.data?.hosts ?? []).map((item) => [item.id, item])
    )
    const dockerByHostId = new Map(
      candidateHosts.map((host, idx) => [host.id, dockerDiscoveryQueries[idx]])
    )

    const hosts = [
      {
        id: LOCAL_HOST_ID,
        name: hostsQuery.data.local.displayName || "本机",
        address: hostsQuery.data.local.primaryIp ?? null,
        icon: hostsQuery.data.local.icon ?? null,
        iconColor: hostsQuery.data.local.iconColor ?? null,
        isLocal: true,
        reachable: true as boolean | null,
      },
      ...hostsQuery.data.hosts
        .filter((item) => item.enabled)
        .filter((item) => {
          const status = statusById.get(item.id)
          return !status?.platform?.toLowerCase().includes("android")
        })
        .map((item) => ({
          id: item.id,
          name: item.name,
          address: item.host,
          icon: item.icon ?? null,
          iconColor: item.iconColor ?? null,
          isLocal: false,
          reachable: statusById.get(item.id)?.reachable ?? null,
        })),
    ]

    return hosts.map((host) => {
      if (!host.isLocal) {
        if (hostsStatusQuery.isPending) {
          return {
            ...host,
            state: "probing" as const,
            detail: "正在探测在线状态",
          }
        }
        if (hostsStatusQuery.isError) {
          return { ...host, state: "error" as const, detail: "在线探测失败" }
        }
        const status = statusById.get(host.id)
        if (!status?.reachable) {
          return {
            ...host,
            state: "offline" as const,
            detail: "主机离线或不可达",
          }
        }
      }

      const q = dockerByHostId.get(host.id)
      if (!q || q.isPending || q.isFetching) {
        return { ...host, state: "loading" as const, detail: "正在查询实例" }
      }
      if (q.isError) {
        return {
          ...host,
          state: "error" as const,
          detail: describeError(q.error),
        }
      }
      if (q.data && !q.data.available) {
        return {
          ...host,
          state: "unavailable" as const,
          detail: q.data.unavailableMessage ?? "Docker 不可用",
        }
      }
      const count = (q.data?.containers ?? []).filter(
        (c) => isNapcatContainer(c) || isLinuxQqContainer(c)
      ).length
      return {
        ...host,
        state: "done" as const,
        detail: count > 0 ? `已完成 · ${count} 项` : "已完成 · 无实例",
      }
    })
  }, [
    hostsQuery.data,
    hostsStatusQuery.data,
    hostsStatusQuery.isPending,
    hostsStatusQuery.isError,
    candidateHosts,
    dockerDiscoveryQueries,
  ])

  const androidDiscoveryState = useMemo(() => {
    if (androidStatusQuery.isPending || androidStatusQuery.isFetching) {
      return { state: "loading" as const, detail: "正在查询真机 ADB" }
    }
    if (androidStatusQuery.isError) {
      return {
        state: "error" as const,
        detail: describeError(androidStatusQuery.error),
      }
    }
    const count = androidStatusQuery.data?.devices.length ?? 0
    return {
      state: "done" as const,
      detail: count > 0 ? `已完成 · ${count} 台` : "已完成 · 无设备",
    }
  }, [
    androidStatusQuery.isPending,
    androidStatusQuery.isFetching,
    androidStatusQuery.isError,
    androidStatusQuery.error,
    androidStatusQuery.data,
  ])

  const renderDiscoveryStatusIcon = (state: DiscoveryProbeState) => {
    switch (state) {
      case "probing":
      case "loading":
        return (
          <Loader2
            className="size-3 shrink-0 animate-spin text-muted-foreground"
            aria-hidden="true"
          />
        )
      case "done":
        return (
          <CheckCircle2
            className="size-3 shrink-0 text-emerald-600 dark:text-emerald-500"
            aria-hidden="true"
          />
        )
      case "unavailable":
        return (
          <MinusCircle
            className="size-3 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )
      case "offline":
        return (
          <WifiOff
            className="size-3 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        )
      case "error":
        return (
          <XCircle
            className="size-3 shrink-0 text-destructive"
            aria-hidden="true"
          />
        )
    }
  }

  const discoveryErrors = useMemo(() => {
    const errors: string[] = []
    if (hostsQuery.isError) {
      errors.push(`主机列表读取失败：${describeError(hostsQuery.error)}`)
    }
    if (hostsStatusQuery.isError) {
      errors.push(`主机在线探测失败：${describeError(hostsStatusQuery.error)}`)
    }
    if (androidStatusQuery.isError) {
      errors.push(
        `真机 ADB 状态读取失败：${describeError(androidStatusQuery.error)}`
      )
    }
    candidateHosts.forEach((host, idx) => {
      const q = dockerDiscoveryQueries[idx]
      if (q?.isError) {
        errors.push(`${host.name} Docker 发现失败：${describeError(q.error)}`)
      }
    })
    return errors
  }, [
    hostsQuery.isError,
    hostsQuery.error,
    hostsStatusQuery.isError,
    hostsStatusQuery.error,
    androidStatusQuery.isError,
    androidStatusQuery.error,
    candidateHosts,
    dockerDiscoveryQueries,
  ])

  const { discoveredBots, discoveredLinuxQqs } = useMemo(() => {
    const bots: {
      hostId: string
      hostLabel: string
      hostAddress: string | null
      instances: {
        name: string
        displayName: string | null
        state: string | null
        webUiUrl: string | null
      }[]
    }[] = []
    const linuxQqs: {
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
      const containers = dockerDiscoveryQueries[idx]?.data?.containers ?? []
      const napcatInstances = containers
        .filter(isNapcatContainer)
        .map((c) => ({
          name: c.name,
          displayName: c.displayName,
          state: c.state,
          webUiUrl: null,
        }))
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true })
        )
      if (napcatInstances.length > 0) {
        bots.push({
          hostId: host.id,
          hostLabel: host.name,
          hostAddress: host.host,
          instances: napcatInstances,
        })
      }

      const linuxQqInstances = containers
        .filter(isLinuxQqContainer)
        .map((c) => ({
          name: c.name,
          displayName: c.displayName,
          state: c.state,
        }))
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true })
        )
      if (linuxQqInstances.length > 0) {
        linuxQqs.push({
          hostId: host.id,
          hostLabel: host.name,
          hostAddress: host.host,
          instances: linuxQqInstances,
        })
      }
    })

    return { discoveredBots: bots, discoveredLinuxQqs: linuxQqs }
  }, [candidateHosts, dockerDiscoveryQueries])

  // 为已发现但尚未加入分栏的 Linux QQ 主机补拉实例元数据（显示名与备注）
  const extraLinuxQqHostIds = useMemo(() => {
    const existing = new Set(linuxQqHostIds)
    return discoveredLinuxQqs
      .map((group) => group.hostId)
      .filter((hostId) => !existing.has(hostId))
  }, [discoveredLinuxQqs, linuxQqHostIds])

  const extraLinuxQqQueries = useQueries({
    queries: extraLinuxQqHostIds.map((hostId) => ({
      queryKey: linuxQqKeys.instances(hostId),
      queryFn: () => fetchLinuxQqInstances(hostId),
      staleTime: 10_000,
      retry: false,
    })),
  })

  const linuxQqMetaByHostAndName = useMemo(() => {
    const map = new Map<string, LinuxQqInstance>()
    const addList = (hostId: string, list: LinuxQqInstance[] | undefined) => {
      if (!list) return
      for (const inst of list) {
        map.set(`${hostId}:${inst.name}`, inst)
      }
    }
    linuxQqHostIds.forEach((hostId, idx) => {
      addList(hostId, slotLinuxQqQueries[idx]?.data?.instances)
    })
    extraLinuxQqHostIds.forEach((hostId, idx) => {
      addList(hostId, extraLinuxQqQueries[idx]?.data?.instances)
    })
    return map
  }, [
    extraLinuxQqHostIds,
    extraLinuxQqQueries,
    linuxQqHostIds,
    slotLinuxQqQueries,
  ])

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
    dockerDiscoveryQueries.some((q) => q.isFetching)

  const refreshAll = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: dockerKeys.hostContainersAll }),
      qc.invalidateQueries({ queryKey: androidQqKeys.all }),
      scenesQuery.refetch(),
      activeSceneId ? sceneDetailQuery.refetch() : Promise.resolve(),
    ])
  }

  const renderSlotHeaderBadges = (slot: GroupStageSlot) => {
    const bound = boundPersonaBySlotId.get(slot.id)
    const isSpeaking = activeRunLine?.slotId === slot.id
    return (
      <>
        {bound?.status === "bound" ? (
          <Badge variant="secondary" className="max-w-full truncate">
            <Sparkles className="size-3 shrink-0" />
            <span className="truncate">{bound.name}</span>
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

  const discoveredHostGroups = useMemo(() => {
    const botByHostId = new Map(discoveredBots.map((g) => [g.hostId, g]))
    const linuxQqByHostId = new Map(
      discoveredLinuxQqs.map((g) => [g.hostId, g])
    )
    const groups: {
      key: string
      hostId: string | null
      label: string
      address: string | null
      icon: string | null
      iconColor: string | null
      isLocal: boolean
      reachable: boolean | null
      isAndroidGroup: boolean
      probeState: DiscoveryProbeState
      probeDetail: string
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

    for (const host of discoveryHostStatuses) {
      const botGroup = botByHostId.get(host.id)
      const linuxQqGroup = linuxQqByHostId.get(host.id)
      groups.push({
        key: `host:${host.id}`,
        hostId: host.id,
        label: host.name,
        address: host.address,
        icon: host.icon,
        iconColor: host.iconColor,
        isLocal: host.isLocal,
        reachable: host.reachable,
        isAndroidGroup: false,
        probeState: host.state,
        probeDetail: host.detail,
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

    groups.push({
      key: "android-adb",
      hostId: null,
      label: "真机 / Android 设备",
      address: null,
      icon: null,
      iconColor: null,
      isLocal: false,
      reachable: null,
      isAndroidGroup: true,
      probeState: androidDiscoveryState.state,
      probeDetail: androidDiscoveryState.detail,
      rows: discoveredAndroids.map((dev) => ({
        id: makeAndroidSlotId(dev.serial),
        kind: "android" as const,
        dev,
      })),
    })

    return groups
  }, [
    discoveryHostStatuses,
    androidDiscoveryState,
    discoveredBots,
    discoveredLinuxQqs,
    discoveredAndroids,
  ])

  const toggleDiscoveryGroup = (groupKey: string) => {
    setCollapsedGroupKeys((prev) => {
      const next = new Set(prev)
      if (next.has(groupKey)) {
        next.delete(groupKey)
      } else {
        next.add(groupKey)
      }
      return next
    })
  }

  const discoveryTreeRows: DiscoveryTreeRow[] = []
  for (const group of discoveredHostGroups) {
    const hasChildren = group.rows.length > 0
    const expanded = hasChildren && !collapsedGroupKeys.has(group.key)
    const onToggle = hasChildren
      ? () => toggleDiscoveryGroup(group.key)
      : undefined
    discoveryTreeRows.push({
      key: group.key,
      depth: 0,
      hasChildren,
      expanded,
      onToggle,
      onClick: onToggle,
      className: hasChildren
        ? "bg-muted/35 hover:bg-muted/50"
        : "bg-muted/20 cursor-default",
      rowKind: "group",
      groupKey: group.key,
      hostId: group.hostId,
      label: group.label,
      address: group.address,
      icon: group.icon,
      iconColor: group.iconColor,
      isLocal: group.isLocal,
      reachable: group.reachable,
      isAndroidGroup: group.isAndroidGroup,
      itemCount: group.rows.length,
      probeState: group.probeState,
      probeDetail: group.probeDetail,
    })
    if (!expanded) continue
    for (const row of group.rows) {
      if (row.kind === "android") {
        discoveryTreeRows.push({
          key: row.id,
          depth: 1,
          hasChildren: false,
          className: "cursor-default",
          rowKind: "android",
          dev: row.dev,
        })
      } else if (row.kind === "napcat") {
        discoveryTreeRows.push({
          key: row.id,
          depth: 1,
          hasChildren: false,
          className: "cursor-default",
          rowKind: "napcat",
          groupLabel: group.label,
          remark: row.inst.displayName?.trim() || null,
          host: row.host,
          inst: row.inst,
        })
      } else {
        const meta = linuxQqMetaByHostAndName.get(
          `${row.host.hostId}:${row.inst.name}`
        )
        const parts: string[] = []
        for (const raw of [
          meta?.displayName,
          meta?.notes,
          row.inst.displayName,
        ]) {
          const val = raw?.trim()
          if (val && !parts.includes(val)) parts.push(val)
        }
        discoveryTreeRows.push({
          key: row.id,
          depth: 1,
          hasChildren: false,
          className: "cursor-default",
          rowKind: "linux-qq",
          groupLabel: group.label,
          remark: parts.length > 0 ? parts.join(" · ") : null,
          host: row.host,
          inst: row.inst,
        })
      }
    }
  }

  const discoveryTreeColumns: TreeTableColumn<DiscoveryTreeRow>[] = [
    {
      id: "name",
      header: "实例 / 设备",
      cell: (row) => {
        if (row.rowKind === "group") {
          return (
            <div className="flex min-w-0 items-center gap-2">
              {row.isAndroidGroup ? (
                <>
                  <Smartphone className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{row.label}</span>
                </>
              ) : (
                <HostDisplay
                  hostId={row.hostId}
                  name={row.label}
                  icon={row.icon}
                  iconColor={row.iconColor}
                  isLocal={row.isLocal}
                  offline={row.reachable === false}
                  className="inline-flex min-w-0 items-center gap-2"
                  nameClassName="truncate font-medium"
                />
              )}
              {row.address ? (
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {row.address}
                </span>
              ) : null}
              <span
                role="img"
                aria-label={`${row.label} ${row.probeDetail}`}
                title={`${row.label}：${row.probeDetail}`}
                className="inline-flex shrink-0 items-center"
              >
                {renderDiscoveryStatusIcon(row.probeState)}
              </span>
              {row.itemCount > 0 ? (
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {row.itemCount} 项
                </Badge>
              ) : null}
            </div>
          )
        }
        if (row.rowKind === "android") {
          return (
            <div className="flex min-w-0 items-center gap-2">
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
          )
        }
        const isNapcat = row.rowKind === "napcat"
        return (
          <div className="flex min-w-0 items-center gap-2">
            {isNapcat ? (
              <Bot className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Monitor className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate font-medium">{row.inst.name}</span>
          </div>
        )
      },
    },
    {
      id: "kind",
      header: "类型",
      headerClassName: "w-28",
      cellClassName: "text-muted-foreground",
      cell: (row) => {
        if (row.rowKind === "group") return null
        if (row.rowKind === "android") return "Android QQ"
        return row.rowKind === "napcat" ? "NapCat" : "Linux QQ"
      },
    },
    {
      id: "state",
      header: "状态",
      headerClassName: "w-24",
      cell: (row) => {
        if (row.rowKind === "group") return null
        if (row.rowKind === "android") {
          return <Badge variant="secondary">真机 ADB</Badge>
        }
        return (
          <Badge variant={row.inst.state === "running" ? "default" : "outline"}>
            {row.inst.state === "running"
              ? "运行中"
              : (row.inst.state ?? "未知")}
          </Badge>
        )
      },
    },
    {
      id: "remark",
      header: "备注",
      headerClassName: "w-44",
      cellClassName: "max-w-52 truncate text-xs text-muted-foreground",
      cell: (row) => {
        if (row.rowKind === "group") return null
        if (row.rowKind === "android" || !row.remark) return "—"
        return (
          <span title={row.remark} className="truncate">
            {row.remark}
          </span>
        )
      },
    },
    {
      id: "container",
      header: "容器",
      headerClassName: "w-28",
      cell: (row) => {
        if (row.rowKind === "group") return null
        if (row.rowKind === "android") {
          return <span className="text-muted-foreground">—</span>
        }
        const containerHref = buildHostFeatureHref("docker", row.host.hostId, {
          dockerContainer: row.inst.name,
        })
        return (
          <a
            href={containerHref}
            aria-label={`查看 ${row.groupLabel} 的 ${row.inst.name} 容器`}
            title={row.inst.name}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <span>查看容器</span>
            <ExternalLink className="size-3 shrink-0" />
          </a>
        )
      },
    },
    {
      id: "action",
      header: "操作",
      headerClassName: "w-28 text-right",
      cellClassName: "text-right",
      cell: (row) => {
        if (row.rowKind === "group") return null
        return (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (row.rowKind === "android") {
                addAndroidSlot(row.dev)
              } else if (row.rowKind === "napcat") {
                addNapcatSlot(row.host, row.inst)
              } else {
                addLinuxQqSlot(row.host, row.inst)
              }
            }}
          >
            <Plus />
            加入分栏
          </Button>
        )
      },
    },
  ]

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
                    <HostDisplay
                      hostId={group.hostId}
                      name={group.hostLabel}
                      iconClassName="size-3 shrink-0"
                    />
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
                    <HostDisplay
                      hostId={group.hostId}
                      name={group.hostLabel}
                      iconClassName="size-3 shrink-0"
                    />
                    <span className="shrink-0 text-muted-foreground">
                      · Linux QQ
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
              boundPersonaBySlotId={boundPersonaBySlotId}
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
                  discoveryTreeRows.length === 0 ? "justify-center" : ""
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

                {discoveryErrors.length > 0 ? (
                  <Alert
                    variant="destructive"
                    className="w-full max-w-4xl shrink-0"
                  >
                    <AlertTriangle className="size-4" />
                    <AlertTitle>部分主机或设备发现失败</AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 text-xs">
                        {discoveryErrors.map((msg) => (
                          <li key={msg}>{msg}</li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </Alert>
                ) : null}

                {discoveryTreeRows.length > 0 ? (
                  <div className="w-full max-w-4xl shrink-0 overflow-x-auto rounded-lg border bg-card">
                    <TreeTable
                      rows={discoveryTreeRows}
                      columns={discoveryTreeColumns}
                      guides
                      stickyHeader={false}
                      tableClassName="min-w-[600px]"
                    />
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
                    <LinuxQqPanel
                      key={slot.id}
                      layout="column"
                      hostId={slot.hostId}
                      hostLabel={slot.hostLabel}
                      instance={{
                        ...(linuxQqInstanceBySlotId.get(slot.id) ?? {}),
                        name: slot.instanceName,
                        displayName: slot.displayName,
                        state: slot.state ?? "unknown",
                      }}
                      focused={activeRunLine?.slotId === slot.id}
                      headerSlot={renderSlotHeaderBadges(slot)}
                      onRemove={() => removeSlot(slot.id)}
                    />
                  ) : (
                    <AndroidQqPanel
                      key={slot.id}
                      layout="column"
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
