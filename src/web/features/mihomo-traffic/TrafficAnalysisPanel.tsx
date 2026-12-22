import { Button } from "@freewind-ui/primitives/button"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import { describeError, formatBytes } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Badge } from "@web/components/ui/badge"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { ChevronDown, Save, X } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { ErrorsTab } from "./ErrorsTab"
import { ManagementTab } from "./ManagementTab"
import { OverviewTab } from "./OverviewTab"
import {
  mihomoTrafficKeys,
  useMihomoErrorsOverview,
  useMihomoErrorsRecent,
  useMihomoTrafficFilters,
  useMihomoTrafficOverview,
  useMihomoTrafficRecords,
  useMihomoTrafficStatus,
  useMihomoTrafficTargets,
  useUpdateMihomoTrafficServiceUrl,
} from "./queries"
import { RecordsTab } from "./RecordsTab"
import { TargetDetailDialog } from "./TargetDetailDialog"
import { TargetsTab } from "./TargetsTab"

const TRAFFIC_TABS = [
  { key: "overview", label: "概览与趋势" },
  { key: "targets", label: "按地址统计" },
  { key: "records", label: "明细记录" },
  { key: "errors", label: "异常与超时" },
  { key: "manage", label: "采集与管理" },
] as const

type TrafficTab = (typeof TRAFFIC_TABS)[number]["key"]
const TRAFFIC_TAB_KEYS: readonly TrafficTab[] = TRAFFIC_TABS.map((t) => t.key)

type TimePreset = "1h" | "24h" | "7d" | "30d"

const PRESET_SECONDS: Record<TimePreset, number> = {
  "1h": 3600,
  "24h": 24 * 3600,
  "7d": 7 * 24 * 3600,
  "30d": 30 * 24 * 3600,
}

const PRESET_LABELS: Record<TimePreset, string> = {
  "1h": "最近 1 小时",
  "24h": "最近 24 小时",
  "7d": "最近 7 天",
  "30d": "最近 30 天",
}

const PAGE_SIZE = 50

const MultiSelectFilter = ({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string
  allLabel: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
}) => {
  const triggerText =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? selected[0]
        : `${label} (${selected.length})`

  const toggle = (value: string) => {
    if (selected.includes(value)) {
      onChange(selected.filter((item) => item !== value))
    } else {
      onChange([...selected, value])
    }
  }

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={label}
            className="max-w-48 justify-between gap-2 font-normal"
          >
            <span className="truncate">{triggerText}</span>
            <ChevronDown
              className="size-3.5 shrink-0 opacity-60"
              aria-hidden="true"
            />
          </Button>
        }
      />
      <PopoverContent align="start" className="w-64 p-2">
        <div className="mb-1.5 flex items-center justify-between border-b pb-1.5 text-xs">
          <span className="font-medium text-muted-foreground">
            多选{label}（已选 {selected.length}）
          </span>
          {selected.length > 0 ? (
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => onChange([])}
            >
              清空
            </button>
          ) : null}
        </div>
        {options.length === 0 ? (
          <p className="py-3 text-center text-xs text-muted-foreground">
            暂无可选项
          </p>
        ) : (
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {options.map((opt) => {
              const id = `multi-${label}-${opt}`
              const checked = selected.includes(opt)
              return (
                <div
                  key={opt}
                  className="flex items-center gap-2 rounded-sm px-1.5 py-1 hover:bg-muted/60"
                >
                  <Checkbox
                    id={id}
                    aria-label={opt}
                    checked={checked}
                    onCheckedChange={() => toggle(opt)}
                  />
                  <Label
                    htmlFor={id}
                    className="min-w-0 flex-1 cursor-pointer truncate text-xs font-normal"
                  >
                    {opt}
                  </Label>
                </div>
              )
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

export const TrafficAnalysisPanel = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const queryClient = useQueryClient()
  const { tab, selectTab } = useUrlTab<TrafficTab>(
    "mihomoTrafficTab",
    TRAFFIC_TAB_KEYS,
    "overview"
  )

  const [preset, setPreset] = useState<TimePreset>("24h")
  const [anchorSec, setAnchorSec] = useState<number>(() =>
    Math.floor(Date.now() / 1000)
  )
  const [sourceIp, setSourceIp] = useState("")
  const [selectedProviders, setSelectedProviders] = useState<string[]>([])
  const [selectedChains, setSelectedChains] = useState<string[]>([])
  const [rule, setRule] = useState("")
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState("total")
  const [targetsPage, setTargetsPage] = useState(0)
  const [recordsPage, setRecordsPage] = useState(0)
  const [errorsPage, setErrorsPage] = useState(0)
  const [errorKind, setErrorKind] = useState("")
  const [errorChain, setErrorChain] = useState("")
  const [errorTarget, setErrorTarget] = useState("")
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null)
  const [quickUrlDraft, setQuickUrlDraft] = useState<string | null>(null)

  const statusQuery = useMihomoTrafficStatus()
  const updateUrl = useUpdateMihomoTrafficServiceUrl()
  const reachable = Boolean(statusQuery.data?.reachable)

  const fromStr = String(anchorSec - PRESET_SECONDS[preset])
  const toStr = String(anchorSec)

  const sharedParams = useMemo(
    () => ({
      from: fromStr,
      to: toStr,
      sourceIp: sourceIp || undefined,
      provider: selectedProviders.length > 0 ? selectedProviders : undefined,
      chain: selectedChains.length > 0 ? selectedChains : undefined,
      rule: rule || undefined,
      q: search.trim() || undefined,
    }),
    [fromStr, toStr, sourceIp, selectedProviders, selectedChains, rule, search]
  )

  const filtersQuery = useMihomoTrafficFilters(
    { from: fromStr, to: toStr },
    reachable
  )
  const overviewQuery = useMihomoTrafficOverview(
    sharedParams,
    reachable && tab === "overview"
  )
  const targetsQuery = useMihomoTrafficTargets(
    {
      ...sharedParams,
      sort: sortBy,
      limit: String(PAGE_SIZE),
      offset: String(targetsPage * PAGE_SIZE),
    },
    reachable && tab === "targets"
  )
  const recordsQuery = useMihomoTrafficRecords(
    {
      ...sharedParams,
      limit: String(PAGE_SIZE),
      offset: String(recordsPage * PAGE_SIZE),
    },
    reachable && tab === "records"
  )
  const errorsOverviewQuery = useMihomoErrorsOverview(
    {
      from: fromStr,
      to: toStr,
      chain: errorChain || undefined,
      target: errorTarget || undefined,
      kind: errorKind || undefined,
    },
    reachable && tab === "errors"
  )
  const errorsRecentQuery = useMihomoErrorsRecent(
    {
      chain: errorChain || undefined,
      target: errorTarget || undefined,
      kind: errorKind || undefined,
      limit: String(PAGE_SIZE),
      offset: String(errorsPage * PAGE_SIZE),
    },
    reachable && tab === "errors"
  )

  const handleRefresh = () => {
    setAnchorSec(Math.floor(Date.now() / 1000))
    void queryClient.invalidateQueries({ queryKey: mihomoTrafficKeys.all })
  }

  const handlePresetChange = (next: TimePreset) => {
    setPreset(next)
    setAnchorSec(Math.floor(Date.now() / 1000))
    setTargetsPage(0)
    setRecordsPage(0)
  }

  const handleQuickSaveUrl = async () => {
    const val = (
      quickUrlDraft ??
      statusQuery.data?.serviceUrl ??
      "http://127.0.0.1:9091"
    ).trim()
    try {
      const res = await updateUrl.mutateAsync(val)
      setQuickUrlDraft(null)
      if (res.reachable) {
        toast.success(`已连接流量服务：${res.serviceUrl}`)
      } else {
        toast.warning(res.error ?? "已保存服务地址，但仍不可达")
      }
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const clearFilters = () => {
    setSourceIp("")
    setSelectedProviders([])
    setSelectedChains([])
    setRule("")
    setSearch("")
    setTargetsPage(0)
    setRecordsPage(0)
  }

  const hasFilters = Boolean(
    sourceIp ||
      selectedProviders.length > 0 ||
      selectedChains.length > 0 ||
      rule ||
      search.trim()
  )
  const health = statusQuery.data?.health

  const toggleSelection = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string
  ) => {
    setter((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value]
    )
    setTargetsPage(0)
    setRecordsPage(0)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (TRAFFIC_TAB_KEYS.includes(next as TrafficTab)) {
              selectTab(next as TrafficTab)
            }
          }}
        >
          <TabsList>
            {TRAFFIC_TABS.map((item) => (
              <TabsTrigger key={item.key} value={item.key}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          {health ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={health.paused ? "secondary" : "outline"}>
                {health.paused ? "采集已暂停" : "采集中"}
              </Badge>
              <Badge
                variant={health.mihomoReachable ? "outline" : "destructive"}
              >
                {health.mihomoReachable
                  ? `Mihomo ${health.mihomoVersion || "在线"} · ${health.activeConnections} 连接`
                  : "Mihomo 不可达"}
              </Badge>
              <Badge variant="secondary" className="hidden sm:inline-flex">
                库 {formatBytes(health.dbSizeBytes)}
              </Badge>
            </div>
          ) : null}
          <RefreshButton
            className="min-w-11"
            onRefresh={handleRefresh}
            refreshing={statusQuery.isFetching && !statusQuery.isPending}
            autoRefreshIntervalMs={15_000}
            lastUpdatedAt={statusQuery.dataUpdatedAt}
          />
        </div>
      </div>

      <div className="space-y-4">
        {statusQuery.isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              获取流量服务状态失败：{describeError(statusQuery.error)}
            </AlertDescription>
          </Alert>
        ) : null}

        {statusQuery.data && !statusQuery.data.reachable ? (
          <Alert>
            <AlertTitle>未连接到 Mihomo 流量服务</AlertTitle>
            <AlertDescription className="mt-2 space-y-2">
              <p className="text-xs">
                {statusQuery.data.error ??
                  `当前地址 ${statusQuery.data.serviceUrl} 不可达`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Mihomo 流量服务地址"
                  className="max-w-xs"
                  placeholder="http://127.0.0.1:9091"
                  value={
                    quickUrlDraft ??
                    (statusQuery.data.configured
                      ? statusQuery.data.serviceUrl
                      : "http://127.0.0.1:9091")
                  }
                  onChange={(e) => setQuickUrlDraft(e.target.value)}
                />
                <Button
                  size="sm"
                  onClick={handleQuickSaveUrl}
                  disabled={updateUrl.isPending}
                >
                  <Save aria-hidden="true" />
                  {updateUrl.isPending ? "连接中…" : "保存并连接"}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}

        {tab !== "manage" && reachable ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
            <ToggleGroup
              value={[preset]}
              onValueChange={(vals) => {
                const next = vals[0] as TimePreset | undefined
                if (next && next in PRESET_SECONDS) {
                  handlePresetChange(next)
                }
              }}
            >
              {(Object.keys(PRESET_SECONDS) as TimePreset[]).map((key) => (
                <ToggleGroupItem key={key} value={key} size="sm">
                  {PRESET_LABELS[key]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <InputGroup className="w-full sm:w-56">
              <InputGroupInput
                autoFocus={autoFocusSearch}
                placeholder="搜索目标域名或 IP"
                aria-label="搜索目标域名或 IP"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setTargetsPage(0)
                  setRecordsPage(0)
                }}
              />
              {search ? (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="清除搜索"
                    onClick={() => setSearch("")}
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              ) : null}
            </InputGroup>

            <Select
              value={sourceIp || "__all__"}
              onValueChange={(v) => {
                setSourceIp(v === "__all__" || !v ? "" : v)
                setTargetsPage(0)
                setRecordsPage(0)
              }}
            >
              <SelectTrigger className="w-36" aria-label="来源设备">
                <SelectValue>{sourceIp || "全部设备"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部设备</SelectItem>
                {(filtersQuery.data?.sources ?? []).map((src) => (
                  <SelectItem key={src} value={src}>
                    {src}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <MultiSelectFilter
              label="订阅"
              allLabel="全部订阅"
              options={filtersQuery.data?.providers ?? []}
              selected={selectedProviders}
              onChange={(next) => {
                setSelectedProviders(next)
                setTargetsPage(0)
                setRecordsPage(0)
              }}
            />

            <MultiSelectFilter
              label="节点"
              allLabel="全部节点"
              options={filtersQuery.data?.chains ?? []}
              selected={selectedChains}
              onChange={(next) => {
                setSelectedChains(next)
                setTargetsPage(0)
                setRecordsPage(0)
              }}
            />

            <Select
              value={rule || "__all__"}
              onValueChange={(v) => {
                setRule(v === "__all__" || !v ? "" : v)
                setTargetsPage(0)
                setRecordsPage(0)
              }}
            >
              <SelectTrigger className="w-40" aria-label="命中规则">
                <SelectValue>{rule || "全部规则"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部规则</SelectItem>
                {(filtersQuery.data?.rules ?? []).map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {hasFilters ? (
              <Button size="sm" variant="ghost" onClick={clearFilters}>
                重置筛选
              </Button>
            ) : null}
          </div>
        ) : null}

        {tab === "overview" && reachable ? (
          <OverviewTab
            overview={overviewQuery.data}
            isPending={overviewQuery.isPending}
            isError={overviewQuery.isError}
            error={overviewQuery.error}
            onSelectTarget={(target) => setSelectedTarget(target)}
            onFilterSource={(src) => {
              setSourceIp((prev) => (prev === src ? "" : src))
              setTargetsPage(0)
              setRecordsPage(0)
            }}
            onFilterProvider={(p) => toggleSelection(setSelectedProviders, p)}
            onFilterChain={(ch) => toggleSelection(setSelectedChains, ch)}
            onFilterRule={(r) => {
              setRule((prev) => (prev === r ? "" : r))
              setTargetsPage(0)
              setRecordsPage(0)
            }}
          />
        ) : null}

        {tab === "targets" && reachable ? (
          <TargetsTab
            data={targetsQuery.data}
            isPending={targetsQuery.isPending}
            isError={targetsQuery.isError}
            error={targetsQuery.error}
            sortBy={sortBy}
            onSortChange={(next) => {
              setSortBy(next)
              setTargetsPage(0)
            }}
            page={targetsPage}
            pageSize={PAGE_SIZE}
            onPageChange={setTargetsPage}
            onSelectTarget={(target) => setSelectedTarget(target)}
          />
        ) : null}

        {tab === "records" && reachable ? (
          <RecordsTab
            data={recordsQuery.data}
            isPending={recordsQuery.isPending}
            isError={recordsQuery.isError}
            error={recordsQuery.error}
            page={recordsPage}
            pageSize={PAGE_SIZE}
            onPageChange={setRecordsPage}
            onSelectTarget={(target) => setSelectedTarget(target)}
          />
        ) : null}

        {tab === "errors" && reachable ? (
          <ErrorsTab
            overview={errorsOverviewQuery.data}
            recent={errorsRecentQuery.data}
            isPending={
              errorsOverviewQuery.isPending || errorsRecentQuery.isPending
            }
            isError={errorsOverviewQuery.isError || errorsRecentQuery.isError}
            error={errorsOverviewQuery.error ?? errorsRecentQuery.error}
            page={errorsPage}
            pageSize={PAGE_SIZE}
            onPageChange={setErrorsPage}
            onFilterChain={(ch) => {
              setErrorChain((prev) => (prev === ch ? "" : ch))
              setErrorsPage(0)
            }}
            onFilterTarget={(t) => {
              setErrorTarget((prev) => (prev === t ? "" : t))
              setErrorsPage(0)
            }}
            onFilterKind={(k) => {
              setErrorKind((prev) => (prev === k ? "" : k))
              setErrorsPage(0)
            }}
          />
        ) : null}

        {tab === "manage" ? <ManagementTab status={statusQuery.data} /> : null}
      </div>

      <TargetDetailDialog
        target={selectedTarget}
        from={fromStr}
        to={toStr}
        onClose={() => setSelectedTarget(null)}
      />
    </div>
  )
}
