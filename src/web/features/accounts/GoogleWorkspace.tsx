import { CopyButton } from "@freewind-ui/components/copy-button"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { SectionLabel } from "@freewind-ui/primitives/detail-list"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Progress } from "@freewind-ui/primitives/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { toast } from "@freewind-ui/primitives/sonner"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import {
  Toolbar,
  ToolbarGroup,
  ToolbarSpacer,
} from "@freewind-ui/primitives/toolbar"
import {
  formatAccountDateTime,
  formatAccountRelativeTime,
  GOOGLE_SERVICE_PRESETS,
  maskAccountSecret,
} from "@shared/accounts"
import {
  GOOGLE_ASSET_STATUSES,
  type GoogleAssetAccount,
  KEEPALIVE_HEALTH_LEVELS,
} from "@shared/api-contract"
import {
  batchCheckinGoogleAssets,
  checkinGoogleAsset,
  deleteGoogleAsset,
  fetchGoogleAssetLogs,
  fetchGoogleAssets,
  fetchGoogleCredentials,
  openGoogleAssetInChrome,
  scanGoogleChromeProfiles,
  syncGoogleChromeProfiles,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Eye,
  FolderSearch,
  Globe,
  HeartPulse,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
} from "lucide-react"
import { useState } from "react"
import { GoogleAccountDetailDrawer } from "./GoogleAccountDetailDrawer"
import { GoogleAccountFormDialog } from "./GoogleAccountFormDialog"
import { GoogleAccountsPage } from "./GoogleAccountsPage"
import { GoogleAndroidSignupPanel } from "./GoogleAndroidSignupPanel"
import { GoogleImportExportDialog } from "./GoogleImportExportDialog"
import {
  accountsKeys,
  formatDaysRemainingLabel,
  GOOGLE_LOG_ACTION_META,
  GOOGLE_STATUS_META,
  invalidateAccountsScope,
  KEEPALIVE_HEALTH_META,
} from "./shared"

const SYNC_STATUS_BADGE = {
  new: { label: "新发现", variant: "info" as const },
  updatable: { label: "有更新", variant: "warning" as const },
  synced: { label: "已同步", variant: "success" as const },
}

export const GoogleWorkspace = () => {
  const queryClient = useQueryClient()
  const [subTab, setSubTab] = useState<
    "accounts" | "register" | "keepalive" | "chrome" | "tokens"
  >("accounts")
  const [tokensKeyword, setTokensKeyword] = useState("")
  const [searchText, setSearchText] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [healthFilter, setHealthFilter] = useState("all")
  const [serviceFilter, setServiceFilter] = useState("all")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedChromeEmails, setSelectedChromeEmails] = useState<string[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [editingAccount, setEditingAccount] =
    useState<GoogleAssetAccount | null>(null)
  const [detailAccountId, setDetailAccountId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<GoogleAssetAccount | null>(
    null
  )
  const [syncingChrome, setSyncingChrome] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const filters = {
    q: searchText.trim(),
    status: statusFilter,
    health: healthFilter,
    service: serviceFilter,
  }
  const accountsQuery = useQuery({
    queryKey: accountsKeys.googleList(filters),
    queryFn: () => fetchGoogleAssets(filters),
  })
  const allAccountsQuery = useQuery({
    queryKey: accountsKeys.googleList({}),
    queryFn: () => fetchGoogleAssets({}),
  })
  const logsQuery = useQuery({
    queryKey: accountsKeys.googleLogs(),
    queryFn: () => fetchGoogleAssetLogs({ limit: 50 }),
    enabled: subTab === "keepalive",
  })
  const scanQuery = useQuery({
    queryKey: accountsKeys.googleChromeScan(),
    queryFn: scanGoogleChromeProfiles,
    enabled: subTab === "chrome",
  })

  const credentialsQuery = useQuery({
    queryKey: ["accounts", "google-credentials"],
    queryFn: fetchGoogleCredentials,
    enabled: subTab === "tokens",
  })

  const accounts = accountsQuery.data?.accounts ?? []
  const allAccounts = allAccountsQuery.data?.accounts ?? accounts
  const stats = allAccountsQuery.data?.stats ?? accountsQuery.data?.stats
  const defaultKeepaliveDays =
    allAccountsQuery.data?.settings.defaultKeepaliveDays ?? 30
  const detailAccount =
    allAccounts.find((item) => item.id === detailAccountId) ?? null
  const logs = logsQuery.data?.logs ?? []
  const scanData = scanQuery.data
  const scanAccounts = scanData?.accounts ?? []
  const scanProfiles = scanData?.profiles ?? []

  const refreshAll = async () => {
    await invalidateAccountsScope(queryClient)
  }

  const handleChromeSync = async (emails?: string[]) => {
    setSyncingChrome(true)
    try {
      const res = await syncGoogleChromeProfiles(emails)
      toast.success(
        `Chrome 同步完成：新增 ${res.added} 个，更新 ${res.updated} 个（扫描共 ${res.totalScanned} 个）`
      )
      setSelectedChromeEmails([])
      await refreshAll()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setSyncingChrome(false)
    }
  }

  const handleQuickCheckin = async (acc: GoogleAssetAccount) => {
    setRowBusyId(`checkin:${acc.id}`)
    try {
      await checkinGoogleAsset(acc.id, { note: "列表快速保活打卡" })
      toast.success(`已为 ${acc.email} 完成保活打卡`)
      await refreshAll()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setRowBusyId(null)
    }
  }

  const handleQuickOpenChrome = async (acc: GoogleAssetAccount) => {
    const firstProfile = acc.chromeProfiles[0]
    if (!firstProfile) return
    setRowBusyId(`chrome:${acc.id}`)
    try {
      const res = await openGoogleAssetInChrome(acc.id, {
        profileDir: firstProfile.profileDir,
        target: "myaccount",
      })
      toast.success(res.message)
      await refreshAll()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setRowBusyId(null)
    }
  }

  const handleBatchCheckin = async (ids: string[], note: string) => {
    if (ids.length === 0) return
    setBatchBusy(true)
    try {
      const res = await batchCheckinGoogleAssets({ ids, note })
      toast.success(res.message)
      setSelectedIds([])
      await refreshAll()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setBatchBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteGoogleAsset(deleteTarget.id)
      toast.success(`已删除 ${deleteTarget.email}`)
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id))
      if (detailAccountId === deleteTarget.id) setDetailAccountId(null)
      setDeleteTarget(null)
      await refreshAll()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setDeleting(false)
    }
  }

  const visibleIds = accounts.map((a) => a.id)
  const selectedVisibleCount = visibleIds.filter((id) =>
    selectedIds.includes(id)
  ).length
  const allVisibleSelected =
    visibleIds.length > 0 && selectedVisibleCount === visibleIds.length
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected
  const hasActiveFilter =
    searchText.trim().length > 0 ||
    statusFilter !== "all" ||
    healthFilter !== "all" ||
    serviceFilter !== "all"

  const urgentAccounts = allAccounts
    .filter(
      (a) =>
        a.status !== "disabled" &&
        (a.keepalive.health === "overdue" ||
          a.keepalive.health === "due_soon" ||
          a.keepalive.health === "unknown")
    )
    .sort(
      (a, b) =>
        (a.keepalive.daysRemaining ?? -9999) -
        (b.keepalive.daysRemaining ?? -9999)
    )
  const healthyAccounts = allAccounts.filter(
    (a) => a.keepalive.health === "healthy"
  )
  const urgentCount = (stats?.overdue ?? 0) + (stats?.dueSoon ?? 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Google 账号资产</h2>
          <p className="text-xs text-muted-foreground">
            本机 Chrome 只读发现同步、凭据备忘、保活跟踪（支持跨主机全局同步）。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton
            onRefresh={refreshAll}
            loading={accountsQuery.isFetching || scanQuery.isFetching}
          />
          <Button
            variant="outline"
            size="sm"
            loading={syncingChrome}
            onClick={() => void handleChromeSync()}
          >
            <Globe />
            <span>同步本机 Chrome</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
          >
            <ArrowUpDown />
            <span>导入 / 导出</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingAccount(null)
              setFormOpen(true)
            }}
          >
            <Plus />
            <span>新增 Google</span>
          </Button>
        </div>
      </div>

      <Tabs
        value={subTab}
        onValueChange={(val) =>
          setSubTab(
            val as "accounts" | "register" | "keepalive" | "chrome" | "tokens"
          )
        }
      >
        <TabsList variant="line">
          <TabsTrigger value="accounts">
            <Users />
            <span>账号台账</span>
            {stats ? (
              <Badge variant="secondary" size="sm">
                {stats.total}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="register">
            <Smartphone />
            <span>Android 注册</span>
          </TabsTrigger>
          <TabsTrigger value="keepalive">
            <HeartPulse />
            <span>保活看板</span>
            {urgentCount > 0 ? (
              <Badge variant="destructive" size="sm">
                {urgentCount}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="chrome">
            <Globe />
            <span>本机 Chrome 发现</span>
          </TabsTrigger>
          <TabsTrigger value="tokens">
            <KeyRound />
            <span>账号与 Token</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="accounts" className="flex flex-col gap-4 pt-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              title="账号总数"
              value={stats?.total ?? 0}
              icon={<Users />}
              description={`Chrome 关联 ${stats?.chromeLinked ?? 0} 个`}
            />
            <StatCard
              title="状态正常"
              value={stats?.active ?? 0}
              icon={<ShieldCheck />}
              description={`需核查 ${stats?.attention ?? 0} · 异常 ${stats?.suspended ?? 0}`}
            />
            <StatCard
              title="预警 / 超期"
              value={urgentCount}
              icon={<AlertTriangle />}
              description={`超期 ${stats?.overdue ?? 0} · 即将到期 ${stats?.dueSoon ?? 0}`}
            />
            <StatCard
              title="保活健康"
              value={stats?.healthy ?? 0}
              icon={<Activity />}
              description={`未记录 ${stats?.unknown ?? 0} 个`}
            />
          </div>

          <Card size="sm">
            <Toolbar variant="surface" border="bottom" size="sm">
              <ToolbarGroup className="min-w-[200px] flex-1 sm:max-w-xs">
                <Input
                  size="sm"
                  clearable
                  startAddon={<Search />}
                  placeholder="搜邮箱、姓名、Profile、标签..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onClear={() => setSearchText("")}
                />
              </ToolbarGroup>
              <ToolbarGroup>
                <Select
                  value={statusFilter}
                  onValueChange={(val) => setStatusFilter(val ?? "all")}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {statusFilter === "all"
                        ? "全部状态"
                        : GOOGLE_STATUS_META[
                            statusFilter as keyof typeof GOOGLE_STATUS_META
                          ]?.label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    {GOOGLE_ASSET_STATUSES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {GOOGLE_STATUS_META[key].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={healthFilter}
                  onValueChange={(val) => setHealthFilter(val ?? "all")}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {healthFilter === "all"
                        ? "全部保活态"
                        : KEEPALIVE_HEALTH_META[
                            healthFilter as keyof typeof KEEPALIVE_HEALTH_META
                          ]?.label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部保活态</SelectItem>
                    {KEEPALIVE_HEALTH_LEVELS.map((key) => (
                      <SelectItem key={key} value={key}>
                        {KEEPALIVE_HEALTH_META[key].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={serviceFilter}
                  onValueChange={(val) => setServiceFilter(val ?? "all")}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {serviceFilter === "all" ? "全部服务" : serviceFilter}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部服务</SelectItem>
                    {GOOGLE_SERVICE_PRESETS.map((srv) => (
                      <SelectItem key={srv} value={srv}>
                        {srv}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {hasActiveFilter ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearchText("")
                      setStatusFilter("all")
                      setHealthFilter("all")
                      setServiceFilter("all")
                    }}
                  >
                    重置
                  </Button>
                ) : null}
              </ToolbarGroup>
              <ToolbarSpacer />
              {selectedIds.length > 0 ? (
                <ToolbarGroup>
                  <Badge variant="info" size="lg">
                    已选 {selectedIds.length} 项
                  </Badge>
                  <Button
                    size="sm"
                    loading={batchBusy}
                    onClick={() =>
                      void handleBatchCheckin(selectedIds, "列表批量保活打卡")
                    }
                  >
                    <CheckCircle2 />
                    <span>批量保活打卡</span>
                  </Button>
                </ToolbarGroup>
              ) : null}
            </Toolbar>

            <CardContent className="p-0">
              {accounts.length === 0 && !accountsQuery.isLoading ? (
                <div className="p-6">
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia>
                        <Users />
                      </EmptyMedia>
                      <EmptyTitle>
                        {hasActiveFilter
                          ? "没有符合条件的 Google 账号"
                          : "尚未登记 Google 账号"}
                      </EmptyTitle>
                      <EmptyDescription>
                        可一键同步本机 Chrome 已登录账号，或手动添加 /
                        批量导入。
                      </EmptyDescription>
                    </EmptyHeader>
                    {!hasActiveFilter ? (
                      <EmptyContent>
                        <Button
                          size="sm"
                          loading={syncingChrome}
                          onClick={() => void handleChromeSync()}
                        >
                          <Globe />
                          <span>同步本机 Chrome</span>
                        </Button>
                      </EmptyContent>
                    ) : null}
                  </Empty>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            aria-label="全选当前列表"
                            checked={allVisibleSelected}
                            indeterminate={someVisibleSelected}
                            onCheckedChange={(checked) =>
                              setSelectedIds(checked ? visibleIds : [])
                            }
                          />
                        </TableHead>
                        <TableHead>账号</TableHead>
                        <TableHead>Chrome Profile</TableHead>
                        <TableHead>服务与标签</TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead>保活健康</TableHead>
                        <TableHead>密码（脱敏）</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accounts.map((acc) => {
                        const statusMeta = GOOGLE_STATUS_META[acc.status]
                        const healthMeta =
                          KEEPALIVE_HEALTH_META[acc.keepalive.health]
                        const selected = selectedIds.includes(acc.id)
                        return (
                          <TableRow
                            key={acc.id}
                            data-selected={selected ? "true" : undefined}
                          >
                            <TableCell>
                              <Checkbox
                                aria-label={`选择 ${acc.email}`}
                                checked={selected}
                                onCheckedChange={(checked) =>
                                  setSelectedIds((prev) =>
                                    checked
                                      ? [...new Set([...prev, acc.id])]
                                      : prev.filter((x) => x !== acc.id)
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                {acc.avatarUrl ? (
                                  <img
                                    src={acc.avatarUrl}
                                    alt={acc.displayName || acc.email}
                                    className="size-7 shrink-0 rounded-full border border-border object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                    {(acc.displayName || acc.email)
                                      .slice(0, 1)
                                      .toUpperCase()}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setDetailAccountId(acc.id)}
                                      className="truncate font-medium text-foreground hover:text-primary hover:underline"
                                    >
                                      {acc.email}
                                    </button>
                                    <CopyButton
                                      value={acc.email}
                                      size="icon-sm"
                                      copyLabel="复制邮箱"
                                    />
                                  </div>
                                  <div className="truncate text-xs text-muted-foreground">
                                    {acc.displayName || "未设名称"}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              {acc.chromeProfiles.length === 0 ? (
                                <span className="text-xs text-muted-foreground">
                                  未关联
                                </span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {acc.chromeProfiles.map((p) => (
                                    <Badge
                                      key={p.profileDir}
                                      variant={p.isPrimary ? "info" : "outline"}
                                      size="sm"
                                    >
                                      <Globe />
                                      <span>{p.profileName}</span>
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex max-w-48 flex-wrap gap-1">
                                {acc.services.slice(0, 3).map((srv) => (
                                  <Badge
                                    key={srv}
                                    variant="secondary"
                                    size="sm"
                                  >
                                    {srv}
                                  </Badge>
                                ))}
                                {acc.tags.slice(0, 2).map((tag) => (
                                  <Badge key={tag} variant="outline" size="sm">
                                    #{tag}
                                  </Badge>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell>
                              <StatusDot
                                tone={statusMeta.dotTone}
                                label={statusMeta.label}
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-0.5">
                                <Badge
                                  variant={healthMeta.badgeVariant}
                                  size="sm"
                                  className="w-fit"
                                >
                                  {formatDaysRemainingLabel(
                                    acc.keepalive.health,
                                    acc.keepalive.daysRemaining
                                  )}
                                </Badge>
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                  {formatAccountRelativeTime(
                                    acc.keepalive.lastTouchAt
                                  )}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              {acc.password ? (
                                <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                                  <span>{maskAccountSecret(acc.password)}</span>
                                  <CopyButton
                                    value={acc.password}
                                    size="icon-sm"
                                    copyLabel="复制密码"
                                  />
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`为 ${acc.email} 打卡`}
                                  loading={rowBusyId === `checkin:${acc.id}`}
                                  onClick={() => void handleQuickCheckin(acc)}
                                >
                                  <HeartPulse />
                                </Button>
                                {acc.chromeProfiles.length > 0 ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`在 Chrome 打开 ${acc.email}`}
                                    loading={rowBusyId === `chrome:${acc.id}`}
                                    onClick={() =>
                                      void handleQuickOpenChrome(acc)
                                    }
                                  >
                                    <Globe />
                                  </Button>
                                ) : null}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`查看 ${acc.email}`}
                                  onClick={() => setDetailAccountId(acc.id)}
                                >
                                  <Eye />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`编辑 ${acc.email}`}
                                  onClick={() => {
                                    setEditingAccount(acc)
                                    setFormOpen(true)
                                  }}
                                >
                                  <Pencil />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`删除 ${acc.email}`}
                                  onClick={() => setDeleteTarget(acc)}
                                >
                                  <Trash2 className="text-destructive" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="keepalive" className="flex flex-col gap-4 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionLabel count={urgentAccounts.length}>
              待关注 / 需保活队列
            </SectionLabel>
            {urgentAccounts.length > 0 ? (
              <Button
                size="sm"
                loading={batchBusy}
                onClick={() =>
                  void handleBatchCheckin(
                    urgentAccounts.map((a) => a.id),
                    "保活看板一键打卡待处理账号"
                  )
                }
              >
                <CheckCircle2 />
                <span>一键打卡待处理 ({urgentAccounts.length})</span>
              </Button>
            ) : null}
          </div>
          {urgentAccounts.length === 0 ? (
            <Card size="sm">
              <CardContent>
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia>
                      <ShieldCheck />
                    </EmptyMedia>
                    <EmptyTitle>
                      当前没有超期或即将到期的 Google 账号
                    </EmptyTitle>
                  </EmptyHeader>
                </Empty>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {urgentAccounts.map((acc) => {
                const meta = KEEPALIVE_HEALTH_META[acc.keepalive.health]
                const pct =
                  acc.keepalive.daysRemaining && acc.keepalive.daysRemaining > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (acc.keepalive.daysRemaining /
                            acc.keepaliveIntervalDays) *
                            100
                        )
                      )
                    : 0
                return (
                  <Card key={acc.id} size="sm">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="truncate text-sm">
                            {acc.email}
                          </CardTitle>
                          <CardDescription>
                            周期 {acc.keepaliveIntervalDays} 天 · 最近活跃{" "}
                            {formatAccountRelativeTime(
                              acc.keepalive.lastTouchAt
                            )}
                          </CardDescription>
                        </div>
                        <Badge variant={meta.badgeVariant}>
                          {formatDaysRemainingLabel(
                            acc.keepalive.health,
                            acc.keepalive.daysRemaining
                          )}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 pt-0">
                      <Progress value={pct} trackClassName="h-1.5" />
                      <div className="flex flex-wrap gap-2">
                        {acc.chromeProfiles.length > 0 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleQuickOpenChrome(acc)}
                          >
                            <Globe />
                            <span>
                              打开 {acc.chromeProfiles[0]?.profileName}
                            </span>
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          loading={rowBusyId === `checkin:${acc.id}`}
                          onClick={() => void handleQuickCheckin(acc)}
                        >
                          <Clock />
                          <span>打卡确认</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
          {healthyAccounts.length > 0 ? (
            <section className="flex flex-col gap-2">
              <SectionLabel count={healthyAccounts.length}>
                健康周期内账号
              </SectionLabel>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {healthyAccounts.map((acc) => (
                  <Card key={acc.id} size="sm">
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="truncate text-sm">
                          {acc.email}
                        </CardTitle>
                        <Badge variant="success" size="sm">
                          剩余 {acc.keepalive.daysRemaining} 天
                        </Badge>
                      </div>
                      <CardDescription>
                        下次建议：
                        {formatAccountDateTime(acc.keepalive.nextDueAt)}
                      </CardDescription>
                    </CardHeader>
                  </Card>
                ))}
              </div>
            </section>
          ) : null}
          <section className="flex flex-col gap-2">
            <SectionLabel count={logs.length}>保活与同步流水</SectionLabel>
            <Card size="sm">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>时间</TableHead>
                        <TableHead>动作</TableHead>
                        <TableHead>账号</TableHead>
                        <TableHead>详情</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {logs.map((entry) => {
                        const meta = GOOGLE_LOG_ACTION_META[entry.action]
                        return (
                          <TableRow key={entry.id}>
                            <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">
                              {formatAccountDateTime(entry.createdAt)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={meta.variant} size="sm">
                                {meta.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {entry.accountEmail}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {entry.detail}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </section>
        </TabsContent>

        <TabsContent value="chrome" className="flex flex-col gap-4 pt-2">
          <Alert variant="info">
            <Shield />
            <AlertTitle>只读元数据边界</AlertTitle>
            <AlertDescription>
              仅读取本机 Chrome 的明文 Local State 与 Preferences
              元数据，不访问钥匙串、不解密 Cookies 或密码库。
            </AlertDescription>
          </Alert>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <FolderSearch className="size-4" />
              <span>
                发现 {scanProfiles.length} 个 Profile / {scanAccounts.length}{" "}
                个账号
              </span>
            </div>
            <Button
              size="sm"
              loading={syncingChrome}
              disabled={scanAccounts.length === 0}
              onClick={() =>
                void handleChromeSync(
                  selectedChromeEmails.length > 0
                    ? selectedChromeEmails
                    : undefined
                )
              }
            >
              <RefreshCw />
              <span>
                {selectedChromeEmails.length > 0
                  ? `同步已选 (${selectedChromeEmails.length})`
                  : `同步全部 (${scanAccounts.length})`}
              </span>
            </Button>
          </div>
          <Card size="sm">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox
                          aria-label="全选发现账号"
                          checked={
                            scanAccounts.length > 0 &&
                            selectedChromeEmails.length === scanAccounts.length
                          }
                          onCheckedChange={(checked) =>
                            setSelectedChromeEmails(
                              checked ? scanAccounts.map((a) => a.email) : []
                            )
                          }
                        />
                      </TableHead>
                      <TableHead>Google 账号</TableHead>
                      <TableHead>所在 Profiles</TableHead>
                      <TableHead>最近活跃</TableHead>
                      <TableHead>同步状态</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scanAccounts.map((acc) => {
                      const badge = SYNC_STATUS_BADGE[acc.syncStatus]
                      return (
                        <TableRow key={acc.email}>
                          <TableCell>
                            <Checkbox
                              aria-label={`选择 ${acc.email}`}
                              checked={selectedChromeEmails.includes(acc.email)}
                              onCheckedChange={(val) =>
                                setSelectedChromeEmails((prev) =>
                                  val
                                    ? [...new Set([...prev, acc.email])]
                                    : prev.filter((x) => x !== acc.email)
                                )
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{acc.email}</div>
                            <div className="text-xs text-muted-foreground">
                              {acc.displayName || "未设名称"}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              {acc.chromeProfiles.map((p) => (
                                <Badge
                                  key={p.profileDir}
                                  variant={p.isPrimary ? "info" : "outline"}
                                  size="sm"
                                >
                                  {p.profileName} ({p.profileDir})
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                            {formatAccountDateTime(acc.activeTimeMs)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="register" className="pt-2">
          <GoogleAndroidSignupPanel
            defaultKeepaliveDays={defaultKeepaliveDays}
            onRegistered={async () => {
              await refreshAll()
              setSubTab("accounts")
            }}
          />
        </TabsContent>

        <TabsContent value="tokens" className="flex flex-col gap-3 pt-2">
          <Input
            startAddon={<Search aria-hidden="true" />}
            className="w-full sm:w-80"
            placeholder="搜索邮箱、来源、项目或 SHA256"
            aria-label="搜索 Google 账号与 Token"
            value={tokensKeyword}
            onChange={(event) => setTokensKeyword(event.target.value)}
          />
          <GoogleAccountsPage
            overview={credentialsQuery.data}
            isLoading={credentialsQuery.isLoading}
            isFetching={credentialsQuery.isFetching}
            isError={credentialsQuery.isError}
            error={credentialsQuery.error}
            keyword={tokensKeyword}
            onRefresh={() => void credentialsQuery.refetch()}
          />
        </TabsContent>
      </Tabs>

      <GoogleAccountFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        account={editingAccount}
        defaultKeepaliveDays={defaultKeepaliveDays}
        onSaved={refreshAll}
      />
      <GoogleImportExportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        accounts={allAccounts}
        defaultKeepaliveDays={defaultKeepaliveDays}
        onImported={refreshAll}
      />
      <GoogleAccountDetailDrawer
        account={detailAccount}
        open={detailAccount !== null}
        onOpenChange={(open) => {
          if (!open) setDetailAccountId(null)
        }}
        onEdit={(acc) => {
          setEditingAccount(acc)
          setFormOpen(true)
        }}
        onMutated={refreshAll}
      />
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除 Google 账号记录？</AlertDialogTitle>
            <AlertDialogDescription>
              将从当前主机移除{" "}
              <span className="font-mono font-medium text-foreground">
                {deleteTarget?.email}
              </span>{" "}
              及其流水。不影响浏览器或远程 Google 账号本身。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              确认删除账号
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
