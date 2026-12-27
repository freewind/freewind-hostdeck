import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import { Table, TableBody, TableHeader } from "@freewind-ui/primitives/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import type {
  GlobalFeatureEntry,
  GlobalFeaturesHost,
} from "@shared/api-contract"
import {
  DEFAULT_MENU_LAYOUT_OTHER,
  DEFAULT_MENU_LAYOUT_PINNED,
  FEATURE_KEYS,
  FEATURE_LABELS,
  type FeatureKey,
  normalizeMenuLayout,
} from "@shared/features"
import { SIDEBAR_FEATURE_BY_KEY } from "@web/components/custom/app-sidebar/AppSidebar"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Blocks,
  GripVertical,
  Laptop,
  RotateCcw,
  Save,
  Server,
  TriangleAlert,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  formatSampleTime,
  MATRIX_BODY_CLASS,
  MATRIX_CARD_CLASS,
  MATRIX_CELL_CLASS,
  MATRIX_COL_TH_CLASS,
  MATRIX_CORNER_TH_CLASS,
  MATRIX_ROW_TD_CLASS,
  MATRIX_SCROLL_CLASS,
  MATRIX_TABLE_CLASS,
  MATRIX_THEAD_CLASS,
  MATRIX_TR_CLASS,
  SkippedHostsAlert,
} from "./components"
import { useGlobalFeatures, useGlobalMenuLayout } from "./queries"

const KNOWN_FEATURE_SET = new Set<string>(FEATURE_KEYS)

type PlatformFilter = "all" | "darwin" | "linux" | "android"
type GroupBucket = "pinned" | "other"

type FeatureRow = {
  key: string
  label: string
  byHost: Map<string, GlobalFeatureEntry>
}

type AvailabilitySummary = {
  state: "all" | "partial" | "none" | "unknown"
  availableCount: number
  totalHosts: number
  reason: string | null
}

const PLATFORM_OPTIONS: readonly { key: PlatformFilter; label: string }[] = [
  { key: "all", label: "全部平台" },
  { key: "darwin", label: "macOS" },
  { key: "linux", label: "Linux" },
  { key: "android", label: "Android" },
]

const cellStatus = (entry: GlobalFeatureEntry | undefined): string => {
  if (!entry) return "—"
  if (entry.enabled) return "已启用"
  if (entry.available) return "已关闭"
  return "不可用"
}

const normalizeHostPlatform = (raw: string | null): PlatformFilter | null => {
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (lower.includes("darwin") || lower.includes("mac")) return "darwin"
  if (lower.includes("android")) return "android"
  if (lower.includes("linux")) return "linux"
  return null
}

const computeAvailability = (
  key: FeatureKey,
  scopedHosts: readonly GlobalFeaturesHost[]
): AvailabilitySummary => {
  const reachable = scopedHosts.filter((h) => h.reachable && !h.error)
  if (reachable.length === 0) {
    return { state: "unknown", availableCount: 0, totalHosts: 0, reason: null }
  }
  let availableCount = 0
  let sampleReason: string | null = null
  for (const host of reachable) {
    const entry = host.features.find((f) => f.key === key)
    if (entry?.available && entry.enabled) {
      availableCount += 1
    } else if (!sampleReason && entry?.reason) {
      sampleReason = entry.reason
    }
  }
  if (availableCount === reachable.length) {
    return {
      state: "all",
      availableCount,
      totalHosts: reachable.length,
      reason: null,
    }
  }
  if (availableCount === 0) {
    return {
      state: "none",
      availableCount: 0,
      totalHosts: reachable.length,
      reason: sampleReason ?? "当前平台/主机未安装或未开启对应服务",
    }
  }
  return {
    state: "partial",
    availableCount,
    totalHosts: reachable.length,
    reason: sampleReason,
  }
}

const AvailabilityBadge = ({ summary }: { summary: AvailabilitySummary }) => {
  if (summary.state === "unknown") return null
  if (summary.state === "all") {
    return (
      <Badge variant="outline" className="text-[11px]">
        全部可用（{summary.availableCount}/{summary.totalHosts}）
      </Badge>
    )
  }
  if (summary.state === "partial") {
    return (
      <Badge
        variant="secondary"
        title={summary.reason ?? undefined}
        className="text-[11px]"
      >
        部分可用（{summary.availableCount}/{summary.totalHosts}）
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      title={summary.reason ?? undefined}
      className="text-[11px] text-muted-foreground"
    >
      自动归入不可用
    </Badge>
  )
}

const SortableFeatureRow = ({
  featureKey,
  bucket,
  summary,
  onMoveBucket,
}: {
  featureKey: FeatureKey
  bucket: GroupBucket
  summary: AvailabilitySummary
  onMoveBucket: (key: FeatureKey, target: GroupBucket) => void
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: featureKey })

  const meta = SIDEBAR_FEATURE_BY_KEY.get(featureKey)
  const Icon = meta?.icon ?? Blocks
  const label = meta?.label ?? FEATURE_LABELS[featureKey] ?? featureKey
  const style = transform
    ? {
        transform: `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`,
        transition,
      }
    : { transition }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm transition-colors ${
        isDragging ? "z-10 opacity-60 shadow-md" : ""
      } ${summary.state === "none" ? "opacity-65" : ""}`}
    >
      <button
        type="button"
        aria-label={`拖拽排序 ${label}`}
        className="cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate font-medium">{label}</span>
      <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
        {featureKey}
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <AvailabilityBadge summary={summary} />
        {bucket === "pinned" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="移到不常用"
            onClick={() => onMoveBucket(featureKey, "other")}
          >
            <ArrowDown className="size-3.5" />
            <span className="hidden sm:inline">移到不常用</span>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="移到常用"
            onClick={() => onMoveBucket(featureKey, "pinned")}
          >
            <ArrowUp className="size-3.5" />
            <span className="hidden sm:inline">移到常用</span>
          </Button>
        )}
      </div>
    </div>
  )
}

const DroppableGroupCard = ({
  id,
  title,
  description,
  items,
  summaryMap,
  onMoveBucket,
}: {
  id: GroupBucket
  title: string
  description: string
  items: FeatureKey[]
  summaryMap: Map<FeatureKey, AvailabilitySummary>
  onMoveBucket: (key: FeatureKey, target: GroupBucket) => void
}) => {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <Card
      className={`min-w-0 shrink-0 transition-colors ${
        isOver ? "ring-2 ring-primary/50" : ""
      }`}
    >
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">
              {title}（{items.length}）
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent ref={setNodeRef} className="space-y-1.5">
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          {items.length === 0 ? (
            <div className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
              将功能拖到此处
            </div>
          ) : (
            items.map((key) => (
              <SortableFeatureRow
                key={key}
                featureKey={key}
                bucket={id}
                summary={
                  summaryMap.get(key) ?? {
                    state: "unknown",
                    availableCount: 0,
                    totalHosts: 0,
                    reason: null,
                  }
                }
                onMoveBucket={onMoveBucket}
              />
            ))
          )}
        </SortableContext>
      </CardContent>
    </Card>
  )
}

export const GlobalFeaturesPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { featuresQuery, refresh } = useGlobalFeatures()
  const { menuLayoutQuery, updateMutation } = useGlobalMenuLayout()
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>("all")
  const [draft, setDraft] = useState<{
    pinned: FeatureKey[]
    other: FeatureKey[]
  } | null>(null)
  const [activeDragKey, setActiveDragKey] = useState<FeatureKey | null>(null)

  const data = featuresQuery.data
  const hosts = data?.hosts ?? []

  const savedLayout = useMemo(
    () =>
      normalizeMenuLayout(
        menuLayoutQuery.data?.layout
          ? {
              pinned: menuLayoutQuery.data.layout.pinned,
              other: menuLayoutQuery.data.layout.other,
              updatedAt: menuLayoutQuery.data.layout.updatedAt,
            }
          : undefined
      ),
    [menuLayoutQuery.data]
  )

  const currentLayout = draft ?? {
    pinned: savedLayout.pinned,
    other: savedLayout.other,
  }

  const scopedHosts = useMemo(() => {
    if (platformFilter === "all") return hosts
    return hosts.filter(
      (h) => normalizeHostPlatform(h.platform) === platformFilter
    )
  }, [hosts, platformFilter])

  const summaryMap = useMemo(() => {
    const map = new Map<FeatureKey, AvailabilitySummary>()
    for (const key of FEATURE_KEYS) {
      map.set(key, computeAvailability(key, scopedHosts))
    }
    return map
  }, [scopedHosts])

  const unavailableKeys = useMemo(() => {
    const ordered = [...currentLayout.pinned, ...currentLayout.other]
    return ordered.filter((key) => summaryMap.get(key)?.state === "none")
  }, [currentLayout, summaryMap])

  const isDirty = useMemo(() => {
    if (!draft) return false
    return (
      draft.pinned.join(",") !== savedLayout.pinned.join(",") ||
      draft.other.join(",") !== savedLayout.other.join(",")
    )
  }, [draft, savedLayout])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const findContainer = (
    id: string,
    layout: { pinned: FeatureKey[]; other: FeatureKey[] }
  ): GroupBucket | null => {
    if (id === "pinned" || id === "other") return id
    if (layout.pinned.includes(id as FeatureKey)) return "pinned"
    if (layout.other.includes(id as FeatureKey)) return "other"
    return null
  }

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragKey(String(event.active.id) as FeatureKey)
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return
    const activeId = String(active.id) as FeatureKey
    const overId = String(over.id)

    setDraft((prev) => {
      const base = prev ?? {
        pinned: [...savedLayout.pinned],
        other: [...savedLayout.other],
      }
      const fromContainer = findContainer(activeId, base)
      const toContainer = findContainer(overId, base)
      if (!fromContainer || !toContainer || fromContainer === toContainer) {
        return prev
      }
      const nextFrom = base[fromContainer].filter((k) => k !== activeId)
      const destItems = [...base[toContainer]]
      const overIndex = destItems.indexOf(overId as FeatureKey)
      const insertAt = overIndex >= 0 ? overIndex : destItems.length
      destItems.splice(insertAt, 0, activeId)
      return {
        ...base,
        [fromContainer]: nextFrom,
        [toContainer]: destItems,
      }
    })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveDragKey(null)
    if (!over) return
    const activeId = String(active.id) as FeatureKey
    const overId = String(over.id)

    setDraft((prev) => {
      const base = prev ?? {
        pinned: [...savedLayout.pinned],
        other: [...savedLayout.other],
      }
      const fromContainer = findContainer(activeId, base)
      const toContainer = findContainer(overId, base)
      if (!fromContainer || !toContainer) return prev
      if (fromContainer !== toContainer) {
        const nextFrom = base[fromContainer].filter((k) => k !== activeId)
        const destItems = [...base[toContainer]]
        const overIndex = destItems.indexOf(overId as FeatureKey)
        destItems.splice(
          overIndex >= 0 ? overIndex : destItems.length,
          0,
          activeId
        )
        return { ...base, [fromContainer]: nextFrom, [toContainer]: destItems }
      }
      const items = base[fromContainer]
      const oldIdx = items.indexOf(activeId)
      const newIdx = items.indexOf(overId as FeatureKey)
      if (oldIdx < 0 || newIdx < 0 || oldIdx === newIdx) return prev
      return { ...base, [fromContainer]: arrayMove(items, oldIdx, newIdx) }
    })
  }

  const handleMoveBucket = (key: FeatureKey, target: GroupBucket) => {
    setDraft((prev) => {
      const base = prev ?? {
        pinned: [...savedLayout.pinned],
        other: [...savedLayout.other],
      }
      const source: GroupBucket = target === "pinned" ? "other" : "pinned"
      if (base[target].includes(key)) return prev
      return {
        ...base,
        [source]: base[source].filter((k) => k !== key),
        [target]: [...base[target], key],
      }
    })
  }

  const handleSave = async () => {
    const res = await updateMutation.mutateAsync({
      pinned: currentLayout.pinned,
      other: currentLayout.other,
    })
    if (res.layout) {
      setDraft(null)
    }
  }

  const handleResetDefault = () => {
    setDraft({
      pinned: [...DEFAULT_MENU_LAYOUT_PINNED],
      other: [...DEFAULT_MENU_LAYOUT_OTHER],
    })
  }

  const rows = useMemo<FeatureRow[]>(() => {
    const map = new Map<string, FeatureRow>()
    for (const host of hosts) {
      for (const feat of host.features) {
        let row = map.get(feat.key)
        if (!row) {
          row = {
            key: feat.key,
            label: feat.label,
            byHost: new Map(),
          }
          map.set(feat.key, row)
        }
        row.byHost.set(host.id, feat)
      }
    }
    return [...map.values()].filter((row) => {
      if (!onlyDiff) return true
      const values = new Set(
        hosts
          .filter((h) => h.reachable && !h.error)
          .map((h) => cellStatus(row.byHost.get(h.id)))
      )
      return values.size > 1
    })
  }, [hosts, onlyDiff])

  const activeDragMeta = activeDragKey
    ? SIDEBAR_FEATURE_BY_KEY.get(activeDragKey)
    : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Blocks className="size-4" />
          <PageHeader
            title="功能与菜单"
            loading={featuresQuery.isLoading || menuLayoutQuery.isLoading}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              loading={featuresQuery.isFetching}
              disabled={featuresQuery.isFetching}
            />
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Tabs defaultValue="layout" className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
            <TabsList>
              <TabsTrigger value="layout">菜单分组（全局同步）</TabsTrigger>
              <TabsTrigger value="matrix">主机对比矩阵</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent
            value="layout"
            className="mt-0 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
          >
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {PLATFORM_OPTIONS.map((opt) => (
                  <Button
                    key={opt.key}
                    type="button"
                    size="sm"
                    variant={platformFilter === opt.key ? "default" : "outline"}
                    onClick={() => setPlatformFilter(opt.key)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleResetDefault}
                  disabled={updateMutation.isPending}
                >
                  <RotateCcw className="size-3.5" />
                  恢复默认
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!isDirty || updateMutation.isPending}
                  onClick={() => void handleSave()}
                >
                  <Save className="size-3.5" />
                  {updateMutation.isPending
                    ? "保存并同步中…"
                    : "保存并同步到全部主机"}
                </Button>
              </div>
            </div>

            <Alert className="shrink-0">
              <Blocks className="size-4" />
              <AlertTitle>全局统一排序规则</AlertTitle>
              <AlertDescription>
                拖拽或点击箭头在「常用」与「不常用」之间移动并调整顺序。保存后会自动同步到所有已启用主机。
                「不可用」组无需手动拖入——任一主机没有对应服务或未开启时，该功能会自动落到侧边栏最底部的「不可用」组。
              </AlertDescription>
            </Alert>

            {updateMutation.data &&
            updateMutation.data.failedHosts.length > 0 ? (
              <Alert className="shrink-0">
                <TriangleAlert className="size-4" />
                <AlertTitle>部分主机未同步</AlertTitle>
                <AlertDescription>
                  {updateMutation.data.failedHosts
                    .map((item) => `${item.name}（${item.reason}）`)
                    .join("、")}
                </AlertDescription>
              </Alert>
            ) : null}

            <SkippedHostsAlert hosts={hosts} />

            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragEnd={handleDragEnd}
            >
              <div className="grid shrink-0 gap-4 lg:grid-cols-2">
                <DroppableGroupCard
                  id="pinned"
                  title="常用"
                  description="始终置于侧边栏最顶部，默认展开且不提供折叠。"
                  items={currentLayout.pinned}
                  summaryMap={summaryMap}
                  onMoveBucket={handleMoveBucket}
                />
                <DroppableGroupCard
                  id="other"
                  title="不常用"
                  description="可用但不常用，侧边栏默认折叠、可展开。"
                  items={currentLayout.other}
                  summaryMap={summaryMap}
                  onMoveBucket={handleMoveBucket}
                />
              </div>

              <DragOverlay>
                {activeDragKey ? (
                  <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm shadow-lg">
                    <GripVertical className="size-4 text-muted-foreground" />
                    {activeDragMeta ? (
                      <activeDragMeta.icon className="size-4 text-muted-foreground" />
                    ) : null}
                    <span className="font-medium">
                      {activeDragMeta?.label ?? FEATURE_LABELS[activeDragKey]}
                    </span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>

            <Card className="min-w-0 shrink-0">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  不可用（自动归集，{unavailableKeys.length}）
                </CardTitle>
                <CardDescription>
                  {platformFilter === "all"
                    ? "当前全部在线主机均未探测到对应服务的功能；切到具体主机时按该主机实时状态自动归入。"
                    : `在「${PLATFORM_OPTIONS.find((p) => p.key === platformFilter)?.label}」主机上当前不可用的功能，侧边栏会自动将其移至底部「不可用」组。`}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {unavailableKeys.length === 0 ? (
                  <div className="text-xs text-muted-foreground">
                    当前筛选范围内没有全部不可用的功能。
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {unavailableKeys.map((key) => {
                      const meta = SIDEBAR_FEATURE_BY_KEY.get(key)
                      const Icon = meta?.icon ?? Blocks
                      const reason = summaryMap.get(key)?.reason ?? undefined
                      return (
                        <Badge
                          key={key}
                          variant="outline"
                          title={reason}
                          className="gap-1.5 py-1 text-muted-foreground"
                        >
                          <Icon className="size-3.5" />
                          {meta?.label ?? FEATURE_LABELS[key]}
                        </Badge>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent
            value="matrix"
            className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className={MATRIX_BODY_CLASS}>
              <div className="flex shrink-0 items-center justify-end">
                <Button
                  variant={onlyDiff ? "default" : "outline"}
                  size="sm"
                  onClick={() => setOnlyDiff((prev) => !prev)}
                >
                  {onlyDiff ? "显示全部项" : "仅看差异项"}
                </Button>
              </div>

              {featuresQuery.isError ? (
                <Alert variant="destructive" className="shrink-0">
                  <TriangleAlert className="size-4" />
                  <AlertTitle>加载功能矩阵失败</AlertTitle>
                  <AlertDescription>
                    {featuresQuery.error instanceof Error
                      ? featuresQuery.error.message
                      : "请检查控制端服务状态后重试"}
                  </AlertDescription>
                </Alert>
              ) : null}

              <SkippedHostsAlert hosts={hosts} />

              {featuresQuery.isLoading ? (
                <Skeleton className="h-96 w-full" />
              ) : null}

              {data ? (
                <div className={MATRIX_CARD_CLASS}>
                  <div className={MATRIX_SCROLL_CLASS}>
                    <Table className={MATRIX_TABLE_CLASS}>
                      <TableHeader className={MATRIX_THEAD_CLASS}>
                        <tr>
                          <th className={`${MATRIX_CORNER_TH_CLASS} min-w-40`}>
                            功能模块
                          </th>
                          {hosts.map((host) => (
                            <th
                              key={host.id}
                              className={`${MATRIX_COL_TH_CLASS} min-w-36`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenHostFeature(host.id, "hosts")
                                }
                                className="flex w-full cursor-pointer flex-col items-start gap-1 text-left hover:text-primary"
                              >
                                <span className="flex items-center gap-1.5 font-semibold">
                                  <StatusDot
                                    role="img"
                                    tone={
                                      host.reachable && !host.error
                                        ? "success"
                                        : "destructive"
                                    }
                                    aria-label={
                                      host.reachable ? "在线" : "不可达"
                                    }
                                  />
                                  {host.isLocal ? (
                                    <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
                                  ) : (
                                    <Server className="size-3.5 shrink-0 text-muted-foreground" />
                                  )}
                                  <span className="truncate">{host.name}</span>
                                  <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                                </span>
                                <span className="font-mono text-[11px] font-normal text-muted-foreground">
                                  {host.error
                                    ? host.error
                                    : (host.osLabel ?? host.platform ?? "—")}
                                </span>
                              </button>
                            </th>
                          ))}
                        </tr>
                      </TableHeader>
                      <TableBody>
                        {rows.map((row) => (
                          <tr key={row.key} className={MATRIX_TR_CLASS}>
                            <td className={MATRIX_ROW_TD_CLASS}>{row.label}</td>
                            {hosts.map((host) => {
                              const entry = row.byHost.get(host.id)
                              if (!entry) {
                                return (
                                  <td
                                    key={host.id}
                                    className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                  >
                                    —
                                  </td>
                                )
                              }
                              if (entry.enabled) {
                                return (
                                  <td
                                    key={host.id}
                                    className={MATRIX_CELL_CLASS}
                                  >
                                    {KNOWN_FEATURE_SET.has(row.key) ? (
                                      <Badge
                                        variant="outline"
                                        className="cursor-pointer"
                                        onClick={() =>
                                          onOpenHostFeature(
                                            host.id,
                                            row.key as FeatureKey
                                          )
                                        }
                                      >
                                        已启用
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline">已启用</Badge>
                                    )}
                                  </td>
                                )
                              }
                              if (entry.available) {
                                return (
                                  <td
                                    key={host.id}
                                    className={MATRIX_CELL_CLASS}
                                  >
                                    <Badge variant="secondary">已关闭</Badge>
                                  </td>
                                )
                              }
                              return (
                                <td
                                  key={host.id}
                                  title={entry.reason ?? undefined}
                                  className={`${MATRIX_CELL_CLASS} text-muted-foreground`}
                                >
                                  —
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
