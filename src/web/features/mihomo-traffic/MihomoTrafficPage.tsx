import { describeError, formatBytes } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import { Input } from "@web/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@web/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { useUrlTab } from "@web/hooks/use-url-tab"
import { RefreshCw, Save, X } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { ManagementTab } from "./ManagementTab"
import { OverviewTab } from "./OverviewTab"
import {
  mihomoTrafficKeys,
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

export const MihomoTrafficPage = () => {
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
  const [chain, setChain] = useState("")
  const [rule, setRule] = useState("")
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState("total")
  const [targetsPage, setTargetsPage] = useState(0)
  const [recordsPage, setRecordsPage] = useState(0)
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
      chain: chain || undefined,
      rule: rule || undefined,
      q: search.trim() || undefined,
    }),
    [fromStr, toStr, sourceIp, chain, rule, search]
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
      "http://192.168.1.2:9091"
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
    setChain("")
    setRule("")
    setSearch("")
    setTargetsPage(0)
    setRecordsPage(0)
  }

  const hasFilters = Boolean(sourceIp || chain || rule || search.trim())
  const health = statusQuery.data?.health

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader title="Mihomo 流量分析" loading={statusQuery.isPending} />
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
          <Button
            size="sm"
            variant="outline"
            className="ml-auto min-w-11"
            onClick={handleRefresh}
          >
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>

        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (TRAFFIC_TAB_KEYS.includes(next as TrafficTab)) {
              selectTab(next as TrafficTab)
            }
          }}
        >
          <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
            {TRAFFIC_TABS.map((item) => (
              <TabsTrigger key={item.key} value={item.key}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </header>

      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-auto p-4">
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
                  placeholder="http://192.168.1.2:9091"
                  value={
                    quickUrlDraft ??
                    (statusQuery.data.configured
                      ? statusQuery.data.serviceUrl
                      : "http://192.168.1.2:9091")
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

            <Select
              value={chain || "__all__"}
              onValueChange={(v) => {
                setChain(v === "__all__" || !v ? "" : v)
                setTargetsPage(0)
                setRecordsPage(0)
              }}
            >
              <SelectTrigger className="w-40" aria-label="出站节点">
                <SelectValue>{chain || "全部节点"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">全部节点</SelectItem>
                {(filtersQuery.data?.chains ?? []).map((ch) => (
                  <SelectItem key={ch} value={ch}>
                    {ch}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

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
            onFilterChain={(ch) => {
              setChain((prev) => (prev === ch ? "" : ch))
              setTargetsPage(0)
              setRecordsPage(0)
            }}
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
