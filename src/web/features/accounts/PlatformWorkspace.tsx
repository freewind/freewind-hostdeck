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
  CardFooter,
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@freewind-ui/primitives/field"
import { Input, Textarea } from "@freewind-ui/primitives/input"
import { Progress } from "@freewind-ui/primitives/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Separator } from "@freewind-ui/primitives/separator"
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
  ACCOUNT_PLATFORM_STATUSES,
  type AccountPlatformId,
  formatAccountDateTime,
  formatAccountRelativeTime,
  generateAccountPassword,
  getAccountPlatformConfig,
  maskAccountSecret,
} from "@shared/accounts"
import {
  KEEPALIVE_HEALTH_LEVELS,
  type PlatformAssetAccount,
} from "@shared/api-contract"
import {
  batchCheckinPlatformAssets,
  checkinPlatformAsset,
  createPlatformAsset,
  deletePlatformAsset,
  fetchPlatformAssetLogs,
  fetchPlatformAssets,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
} from "lucide-react"
import { useState } from "react"
import { PlatformAccountDetailDrawer } from "./PlatformAccountDetailDrawer"
import { PlatformAccountFormDialog } from "./PlatformAccountFormDialog"
import { PlatformImportExportDialog } from "./PlatformImportExportDialog"
import {
  accountsKeys,
  formatDaysRemainingLabel,
  invalidateAccountsScope,
  KEEPALIVE_HEALTH_META,
  PLATFORM_STATUS_META,
  RECORD_LOG_ACTION_META,
} from "./shared"

const computeRemainingPercent = (acc: PlatformAssetAccount): number => {
  if (acc.keepalive.daysRemaining === null || acc.keepalive.daysRemaining <= 0)
    return 0
  return Math.min(
    100,
    Math.round((acc.keepalive.daysRemaining / acc.keepaliveIntervalDays) * 100)
  )
}

type PlatformWorkspaceProps = {
  platform: AccountPlatformId
}

export const PlatformWorkspace = ({ platform }: PlatformWorkspaceProps) => {
  const config = getAccountPlatformConfig(platform)
  const queryClient = useQueryClient()

  const [subTab, setSubTab] = useState<"accounts" | "register" | "keepalive">(
    "accounts"
  )
  const [searchText, setSearchText] = useState("")
  const [statusFilter, setStatusFilter] = useState("all")
  const [healthFilter, setHealthFilter] = useState("all")
  const [serviceFilter, setServiceFilter] = useState("all")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [editingAccount, setEditingAccount] =
    useState<PlatformAssetAccount | null>(null)
  const [detailAccountId, setDetailAccountId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<PlatformAssetAccount | null>(
    null
  )
  const [batchBusy, setBatchBusy] = useState(false)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // 注册向导状态（外层按 key={platform} 挂载，切换平台自然重置）
  const [regDisplayName, setRegDisplayName] = useState("")
  const [regBoundEmail, setRegBoundEmail] = useState("")
  const [regBoundPhone, setRegBoundPhone] = useState("")
  const [regPassword, setRegPassword] = useState(() =>
    generateAccountPassword(16)
  )
  const [regShowPassword, setRegShowPassword] = useState(true)
  const [regSecurityNote, setRegSecurityNote] = useState("")
  const [regServices, setRegServices] = useState<string[]>(
    config.services[0] ? [config.services[0]] : []
  )
  const [regTagsText, setRegTagsText] = useState("新注册")
  const [regIntervalDays, setRegIntervalDays] = useState(
    config.defaultKeepaliveDays
  )
  const [regNotes, setRegNotes] = useState("")
  const [regHandle, setRegHandle] = useState("")
  const [regInitialCheckin, setRegInitialCheckin] = useState(true)
  const [regSubmitting, setRegSubmitting] = useState(false)
  const [regError, setRegError] = useState<string | null>(null)
  const [regLastSavedHandle, setRegLastSavedHandle] = useState<string | null>(
    null
  )

  const filters = {
    q: searchText.trim(),
    status: statusFilter,
    health: healthFilter,
    service: serviceFilter,
  }

  const filteredQuery = useQuery({
    queryKey: accountsKeys.platformList(platform, filters),
    queryFn: () => fetchPlatformAssets(platform, filters),
  })
  const fullQuery = useQuery({
    queryKey: accountsKeys.platformList(platform, {}),
    queryFn: () => fetchPlatformAssets(platform, {}),
  })
  const logsQuery = useQuery({
    queryKey: accountsKeys.platformLogs(platform),
    queryFn: () => fetchPlatformAssetLogs(platform, { limit: 50 }),
    enabled: subTab === "keepalive",
  })

  const accounts = filteredQuery.data?.accounts ?? []
  const allAccounts = fullQuery.data?.accounts ?? []
  const stats = fullQuery.data?.stats ?? filteredQuery.data?.stats
  const detailAccount =
    allAccounts.find((item) => item.id === detailAccountId) ?? null
  const urgentCount = (stats?.overdue ?? 0) + (stats?.dueSoon ?? 0)

  const refreshAll = async () => {
    await invalidateAccountsScope(queryClient)
  }

  const handleQuickCheckin = async (acc: PlatformAssetAccount) => {
    setRowBusyId(acc.id)
    try {
      await checkinPlatformAsset(platform, acc.id, {
        note: `${config.name} 快速保活打卡`,
      })
      toast.success(`已为 ${config.name} 账号 ${acc.handle} 完成保活打卡`)
      await refreshAll()
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setRowBusyId(null)
    }
  }

  const handleBatchCheckin = async (ids: string[], note: string) => {
    if (ids.length === 0) return
    setBatchBusy(true)
    try {
      const res = await batchCheckinPlatformAssets(platform, { ids, note })
      toast.success(res.message)
      setSelectedIds([])
      await refreshAll()
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setBatchBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deletePlatformAsset(platform, deleteTarget.id)
      toast.success(`已删除 ${config.name} 账号 ${deleteTarget.handle}`)
      setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id))
      if (detailAccountId === deleteTarget.id) setDetailAccountId(null)
      setDeleteTarget(null)
      await refreshAll()
    } catch (err) {
      toast.error(describeError(err))
    } finally {
      setDeleting(false)
    }
  }

  const normalizedRegHandle = config.normalizeHandle(regHandle)
  const regHandleError = config.validateHandle(normalizedRegHandle)
  const regHandleValid =
    normalizedRegHandle.length > 0 && regHandleError === null

  const handleResetRegDraft = () => {
    setRegHandle("")
    setRegPassword(generateAccountPassword(16))
    setRegShowPassword(true)
    setRegError(null)
  }

  const handleRegisterSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setRegError(null)
    if (regHandleError) {
      setRegError(regHandleError)
      return
    }
    const parsedTags = regTagsText
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean)

    setRegSubmitting(true)
    try {
      await createPlatformAsset(platform, {
        handle: normalizedRegHandle,
        displayName: regDisplayName.trim(),
        boundEmail: regBoundEmail.trim(),
        boundPhone: regBoundPhone.trim(),
        password: regPassword,
        securityNote: regSecurityNote.trim(),
        status: "active",
        services: regServices,
        tags: parsedTags,
        source: "guided_signup",
        registeredAt: Date.now(),
        initialCheckin: regInitialCheckin,
        keepaliveIntervalDays: regIntervalDays,
        notes: regNotes,
      })
      toast.success(
        `新 ${config.name} 账号 ${normalizedRegHandle} 已登记入库并开启保活跟踪`
      )
      setRegLastSavedHandle(normalizedRegHandle)
      handleResetRegDraft()
      await refreshAll()
    } catch (error) {
      setRegError(describeError(error))
    } finally {
      setRegSubmitting(false)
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
        a.status !== "banned" &&
        (a.keepalive.health === "overdue" ||
          a.keepalive.health === "due_soon" ||
          a.keepalive.health === "unknown")
    )
    .sort(
      (a, b) =>
        (a.keepalive.daysRemaining ?? -9999) -
        (b.keepalive.daysRemaining ?? -9999)
    )

  const healthyAccounts = allAccounts
    .filter((a) => a.keepalive.health === "healthy")
    .sort(
      (a, b) =>
        (a.keepalive.daysRemaining ?? 9999) -
        (b.keepalive.daysRemaining ?? 9999)
    )

  const recentGuided = allAccounts
    .filter((acc) => acc.source === "guided_signup")
    .slice(0, 6)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{config.name} 账号管理</h2>
          <p className="text-xs text-muted-foreground">{config.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton
            onRefresh={refreshAll}
            loading={filteredQuery.isFetching || fullQuery.isFetching}
          />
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
            <span>新增 {config.shortName}</span>
          </Button>
        </div>
      </div>

      <Tabs
        value={subTab}
        onValueChange={(val) =>
          setSubTab(val as "accounts" | "register" | "keepalive")
        }
      >
        <TabsList variant="line">
          <TabsTrigger value="accounts">
            <Layers />
            <span>账号资产</span>
            {stats ? (
              <Badge variant="secondary" size="sm">
                {stats.total}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="register">
            <UserPlus />
            <span>注册向导</span>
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
        </TabsList>

        <TabsContent value="accounts" className="flex flex-col gap-4 pt-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              title={`${config.shortName} 总数`}
              value={stats?.total ?? 0}
              icon={<Layers />}
              description={`保活健康 ${stats?.healthy ?? 0} 个`}
            />
            <StatCard
              title="状态正常"
              value={stats?.active ?? 0}
              icon={<ShieldCheck />}
              description={`需核查 ${stats?.attention ?? 0} 个`}
            />
            <StatCard
              title="保活预警 / 超期"
              value={urgentCount}
              icon={<AlertTriangle />}
              description={`超期 ${stats?.overdue ?? 0} · 即将到期 ${stats?.dueSoon ?? 0}`}
            />
            <StatCard
              title="受限 / 封禁"
              value={(stats?.restricted ?? 0) + (stats?.banned ?? 0)}
              icon={<ShieldAlert />}
              description={`受限 ${stats?.restricted ?? 0} · 封禁 ${stats?.banned ?? 0}`}
            />
          </div>

          {filteredQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>读取 {config.name} 账号列表失败</AlertTitle>
              <AlertDescription>
                {describeError(filteredQuery.error)}
              </AlertDescription>
            </Alert>
          ) : null}

          <Card size="sm">
            <Toolbar variant="surface" border="bottom" size="sm">
              <ToolbarGroup className="min-w-[180px] flex-1 sm:max-w-xs">
                <Input
                  size="sm"
                  clearable
                  startAddon={<Search />}
                  placeholder={`搜${config.handleLabel}、昵称、手机、标签...`}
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
                        : PLATFORM_STATUS_META[
                            statusFilter as keyof typeof PLATFORM_STATUS_META
                          ]?.label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部状态</SelectItem>
                    {ACCOUNT_PLATFORM_STATUSES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {PLATFORM_STATUS_META[key].label}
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
                      {serviceFilter === "all" ? "全部用途" : serviceFilter}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部用途</SelectItem>
                    {config.services.map((srv) => (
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
                      void handleBatchCheckin(
                        selectedIds,
                        `列表批量 ${config.name} 保活打卡`
                      )
                    }
                  >
                    <CheckCircle2 />
                    <span>批量打卡</span>
                  </Button>
                </ToolbarGroup>
              ) : null}
            </Toolbar>

            <CardContent className="p-0">
              {accounts.length === 0 && !filteredQuery.isLoading ? (
                <div className="p-6">
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia>
                        <Layers />
                      </EmptyMedia>
                      <EmptyTitle>
                        {hasActiveFilter
                          ? `没有符合条件的 ${config.name} 账号`
                          : `还没有登记任何 ${config.name} 账号`}
                      </EmptyTitle>
                      <EmptyDescription>
                        {hasActiveFilter
                          ? "尝试清空搜索词或重置筛选条件。"
                          : `可以使用官方注册向导边注册边建档，或批量导入 / 手动新增自有 ${config.name} 账号。`}
                      </EmptyDescription>
                    </EmptyHeader>
                    {!hasActiveFilter ? (
                      <EmptyContent>
                        <Button size="sm" onClick={() => setSubTab("register")}>
                          <UserPlus />
                          <span>打开注册向导</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setImportOpen(true)}
                        >
                          <ArrowUpDown />
                          <span>批量导入</span>
                        </Button>
                      </EmptyContent>
                    ) : null}
                  </Empty>
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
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
                          <TableHead>{config.handleLabel} / 昵称</TableHead>
                          <TableHead>绑定手机 / 邮箱</TableHead>
                          <TableHead>用途与标签</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead>保活健康</TableHead>
                          <TableHead>密码 / PIN（脱敏）</TableHead>
                          <TableHead className="text-right">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {accounts.map((acc) => {
                          const statusMeta = PLATFORM_STATUS_META[acc.status]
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
                                  aria-label={`选择 ${acc.handle}`}
                                  checked={selected}
                                  onCheckedChange={(checked) =>
                                    setSelectedIds((prev) =>
                                      checked
                                        ? Array.from(new Set([...prev, acc.id]))
                                        : prev.filter((x) => x !== acc.id)
                                    )
                                  }
                                />
                              </TableCell>
                              <TableCell>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setDetailAccountId(acc.id)}
                                      className="font-mono font-semibold text-foreground hover:text-primary hover:underline"
                                    >
                                      {acc.handle}
                                    </button>
                                    <CopyButton
                                      value={acc.handle}
                                      size="icon-sm"
                                      copyLabel={`复制 ${config.handleLabel}`}
                                    />
                                  </div>
                                  <div className="truncate text-xs text-muted-foreground">
                                    {acc.displayName || "未设名称"}
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                <div className="font-mono">
                                  {acc.boundPhone || "—"}
                                </div>
                                {acc.boundEmail ? (
                                  <div className="truncate font-mono text-[11px]">
                                    {acc.boundEmail}
                                  </div>
                                ) : null}
                              </TableCell>
                              <TableCell>
                                <div className="flex max-w-52 flex-wrap gap-1">
                                  {acc.services.slice(0, 3).map((srv) => (
                                    <Badge
                                      key={srv}
                                      variant="secondary"
                                      size="sm"
                                    >
                                      {srv}
                                    </Badge>
                                  ))}
                                  {acc.services.length > 3 ? (
                                    <Badge variant="muted" size="sm">
                                      +{acc.services.length - 3}
                                    </Badge>
                                  ) : null}
                                  {acc.tags.slice(0, 2).map((tag) => (
                                    <Badge
                                      key={tag}
                                      variant="outline"
                                      size="sm"
                                    >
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
                                    活跃：
                                    {formatAccountRelativeTime(
                                      acc.keepalive.lastTouchAt
                                    )}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>
                                {acc.password ? (
                                  <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                                    <span>
                                      {maskAccountSecret(acc.password)}
                                    </span>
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
                                    aria-label={`为 ${acc.handle} 保活打卡`}
                                    loading={rowBusyId === acc.id}
                                    onClick={() => void handleQuickCheckin(acc)}
                                  >
                                    <HeartPulse />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`查看 ${acc.handle} 详情`}
                                    onClick={() => setDetailAccountId(acc.id)}
                                  >
                                    <Eye />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`编辑 ${acc.handle}`}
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
                                    aria-label={`删除 ${acc.handle}`}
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

                  <div className="flex flex-col divide-y divide-border md:hidden">
                    {accounts.map((acc) => {
                      const statusMeta = PLATFORM_STATUS_META[acc.status]
                      const healthMeta =
                        KEEPALIVE_HEALTH_META[acc.keepalive.health]
                      return (
                        <div
                          key={acc.id}
                          className="flex flex-col gap-2.5 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setDetailAccountId(acc.id)}
                                className="font-mono text-base font-semibold text-foreground"
                              >
                                {acc.handle}
                              </button>
                              <p className="text-xs text-muted-foreground">
                                {acc.displayName || "未设名称"} · 活跃{" "}
                                {formatAccountRelativeTime(
                                  acc.keepalive.lastTouchAt
                                )}
                              </p>
                            </div>
                            <Badge variant={healthMeta.badgeVariant} size="sm">
                              {formatDaysRemainingLabel(
                                acc.keepalive.health,
                                acc.keepalive.daysRemaining
                              )}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusDot
                              tone={statusMeta.dotTone}
                              label={statusMeta.label}
                            />
                            {acc.boundPhone ? (
                              <Badge
                                variant="outline"
                                size="sm"
                                className="font-mono"
                              >
                                {acc.boundPhone}
                              </Badge>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <Button
                              size="sm"
                              variant="outline"
                              loading={rowBusyId === acc.id}
                              onClick={() => void handleQuickCheckin(acc)}
                            >
                              <HeartPulse />
                              <span>打卡</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDetailAccountId(acc.id)}
                            >
                              详情
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingAccount(acc)
                                setFormOpen(true)
                              }}
                            >
                              编辑
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="register" className="flex flex-col gap-4 pt-2">
          <Alert variant="info">
            <Shield />
            <AlertTitle>合规人工注册边界</AlertTitle>
            <AlertDescription>
              本向导用于准备个人密码/资料草稿、打开 {config.name}{" "}
              官方入口以及注册完成后的本地建档，不包含任何自动批量注册、接码平台或验证码/风控绕过逻辑。
            </AlertDescription>
          </Alert>

          {regLastSavedHandle ? (
            <Alert variant="success">
              <CheckCircle2 />
              <AlertTitle>
                已成功登记 {config.name} 账号 {regLastSavedHandle}
              </AlertTitle>
              <AlertDescription>
                已写入本地资产库并开启每 {regIntervalDays} 天保活提醒。
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.35fr_1fr]">
            <form
              onSubmit={(e) => void handleRegisterSubmit(e)}
              className="flex flex-col gap-4"
            >
              <Card>
                <CardHeader className="border-b border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="default">步骤 1</Badge>
                      <CardTitle className="text-base">
                        准备注册资料草稿
                      </CardTitle>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setRegPassword(generateAccountPassword(16))
                      }
                    >
                      <RefreshCw />
                      <span>换一个强密码</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="pf-reg-name">
                          {config.displayNameLabel}
                        </FieldLabel>
                        <Input
                          id="pf-reg-name"
                          placeholder={config.displayNamePlaceholder}
                          value={regDisplayName}
                          onChange={(e) => setRegDisplayName(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="pf-reg-phone">
                          {config.boundPhoneLabel}
                        </FieldLabel>
                        <Input
                          id="pf-reg-phone"
                          className="font-mono"
                          placeholder={config.boundPhonePlaceholder}
                          value={regBoundPhone}
                          onChange={(e) => setRegBoundPhone(e.target.value)}
                        />
                      </Field>
                    </div>

                    <Field>
                      <FieldLabel htmlFor="pf-reg-email">
                        {config.boundEmailLabel}
                      </FieldLabel>
                      <Input
                        id="pf-reg-email"
                        className="font-mono"
                        placeholder={config.boundEmailPlaceholder}
                        value={regBoundEmail}
                        onChange={(e) => setRegBoundEmail(e.target.value)}
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="pf-reg-pass">
                        {config.passwordLabel}
                      </FieldLabel>
                      <div className="flex items-center gap-2">
                        <Input
                          id="pf-reg-pass"
                          type={regShowPassword ? "text" : "password"}
                          className="font-mono"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          endAddon={
                            <button
                              type="button"
                              aria-label={
                                regShowPassword ? "隐藏密码" : "显示密码"
                              }
                              onClick={() =>
                                setRegShowPassword((prev) => !prev)
                              }
                              className="text-muted-foreground hover:text-foreground"
                            >
                              {regShowPassword ? (
                                <EyeOff className="size-3.5" />
                              ) : (
                                <Eye className="size-3.5" />
                              )}
                            </button>
                          }
                        />
                        <CopyButton
                          value={regPassword}
                          variant="outline"
                          size="md"
                          showLabel
                          copyLabel="复制密码"
                        />
                      </div>
                      <FieldDescription>{config.passwordHint}</FieldDescription>
                    </Field>

                    <Field>
                      <FieldLabel>保活周期</FieldLabel>
                      <div className="flex flex-wrap gap-1.5">
                        {config.keepalivePresetDays.map((preset) => (
                          <Button
                            key={preset.days}
                            type="button"
                            size="sm"
                            variant={
                              regIntervalDays === preset.days
                                ? "default"
                                : "outline"
                            }
                            onClick={() => setRegIntervalDays(preset.days)}
                          >
                            {preset.label}
                          </Button>
                        ))}
                      </div>
                    </Field>

                    <Field>
                      <FieldLabel>规划用途</FieldLabel>
                      <div className="flex flex-wrap gap-1.5">
                        {config.services.map((srv) => {
                          const active = regServices.includes(srv)
                          return (
                            <button
                              key={srv}
                              type="button"
                              onClick={() =>
                                setRegServices((prev) =>
                                  prev.includes(srv)
                                    ? prev.filter((item) => item !== srv)
                                    : [...prev, srv]
                                )
                              }
                              className="cursor-pointer rounded-full"
                            >
                              <Badge
                                variant={active ? "default" : "outline"}
                                size="lg"
                              >
                                {srv}
                              </Badge>
                            </button>
                          )
                        })}
                      </div>
                    </Field>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="pf-reg-tags">标签</FieldLabel>
                        <Input
                          id="pf-reg-tags"
                          value={regTagsText}
                          onChange={(e) => setRegTagsText(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="pf-reg-sec">
                          {config.securityNoteLabel}
                        </FieldLabel>
                        <Input
                          id="pf-reg-sec"
                          placeholder={config.securityNotePlaceholder}
                          value={regSecurityNote}
                          onChange={(e) => setRegSecurityNote(e.target.value)}
                        />
                      </Field>
                    </div>

                    <Field>
                      <FieldLabel htmlFor="pf-reg-notes">备注</FieldLabel>
                      <Textarea
                        id="pf-reg-notes"
                        rows={2}
                        value={regNotes}
                        onChange={(e) => setRegNotes(e.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-border">
                  <div className="flex items-center gap-2">
                    <Badge variant="default">步骤 3</Badge>
                    <CardTitle className="text-base">
                      回填新 {config.name} {config.handleLabel} 并入库
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    {regError ? <FieldError>{regError}</FieldError> : null}
                    <Field>
                      <FieldLabel htmlFor="pf-reg-handle">
                        新注册的 {config.handleLabel} *
                      </FieldLabel>
                      <Input
                        id="pf-reg-handle"
                        required
                        className="font-mono text-base"
                        placeholder={config.handlePlaceholder}
                        value={regHandle}
                        onChange={(e) => setRegHandle(e.target.value)}
                      />
                      <FieldDescription>
                        {regHandleValid
                          ? `格式有效，规范化标识：${normalizedRegHandle}`
                          : config.handleHint}
                      </FieldDescription>
                    </Field>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="pf-reg-checkin"
                        checked={regInitialCheckin}
                        onCheckedChange={(checked) =>
                          setRegInitialCheckin(Boolean(checked))
                        }
                      />
                      <label
                        htmlFor="pf-reg-checkin"
                        className="cursor-pointer text-sm text-foreground"
                      >
                        入库同时标记首次保活打卡（{regIntervalDays} 天倒计时）
                      </label>
                    </div>
                  </FieldGroup>
                </CardContent>
                <CardFooter className="justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleResetRegDraft}
                  >
                    重置标识与密码
                  </Button>
                  <Button
                    type="submit"
                    loading={regSubmitting}
                    disabled={!regHandleValid}
                  >
                    <Sparkles />
                    <span>登记入库并开启保活</span>
                  </Button>
                </CardFooter>
              </Card>
            </form>

            <div className="flex flex-col gap-4">
              <Card>
                <CardHeader className="border-b border-border">
                  <div className="flex items-center gap-2">
                    <Badge variant="info">步骤 2</Badge>
                    <CardTitle className="text-base">
                      前往 {config.name} 官方入口
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-border bg-subtle/30 p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {config.name} 官方入口
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {config.officialSignupUrl.replace(/^https?:\/\//, "")}
                      </p>
                    </div>
                    <a
                      href={config.officialSignupUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button type="button" size="sm">
                        <ExternalLink />
                        <span>{config.officialSignupLabel}</span>
                      </Button>
                    </a>
                  </div>

                  <div className="rounded-[var(--radius-lg)] border border-border bg-subtle/20 p-3 text-xs leading-relaxed text-muted-foreground">
                    <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
                      <Smartphone className="size-3.5" />
                      <span>注册与保活建议</span>
                    </div>
                    <ul className="list-disc space-y-1 pl-4">
                      {config.signupTips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </div>

                  <Separator />

                  <div className="flex flex-col gap-2">
                    <SectionLabel>随手复制当前草稿</SectionLabel>
                    <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border px-3 py-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <KeyRound className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate font-mono">
                          {regPassword}
                        </span>
                      </div>
                      <CopyButton
                        value={regPassword}
                        size="icon-sm"
                        copyLabel="复制密码"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="border-b border-border">
                  <CardTitle className="text-base">
                    最近通过向导登记 ({recentGuided.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {recentGuided.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      尚未通过注册向导登记 {config.name} 账号。
                    </p>
                  ) : (
                    recentGuided.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="truncate font-mono font-semibold text-foreground">
                            {acc.handle}
                          </span>
                          <p className="truncate text-muted-foreground">
                            {acc.displayName || "未设名称"} ·{" "}
                            {formatAccountDateTime(
                              acc.registeredAt ?? acc.createdAt
                            )}
                          </p>
                        </div>
                        <Badge variant="success" size="sm">
                          每 {acc.keepaliveIntervalDays} 天
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="keepalive" className="flex flex-col gap-4 pt-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              title="已超期"
              value={stats?.overdue ?? 0}
              icon={<AlertTriangle />}
              description="超过设定保活周期"
            />
            <StatCard
              title="即将到期"
              value={stats?.dueSoon ?? 0}
              icon={<Clock />}
              description="进入提前预警窗口"
            />
            <StatCard
              title="保活健康"
              value={stats?.healthy ?? 0}
              icon={<ShieldCheck />}
              description="周期内活跃"
            />
            <StatCard
              title="未记录时间"
              value={stats?.unknown ?? 0}
              icon={<HeartPulse />}
              description="建议登录后首次打卡"
            />
          </div>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionLabel count={urgentAccounts.length}>
                待关注 / 需保活 {config.name} 队列
              </SectionLabel>
              {urgentAccounts.length > 0 ? (
                <Button
                  size="sm"
                  loading={batchBusy}
                  onClick={() =>
                    void handleBatchCheckin(
                      urgentAccounts.map((a) => a.id),
                      `${config.name} 保活看板一键确认待处理账号`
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
                        当前没有超期或即将到期的 {config.name} 账号
                      </EmptyTitle>
                      <EmptyDescription>
                        所有活跃 {config.name} 账号均在保活周期内。
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {urgentAccounts.map((acc) => {
                  const meta = KEEPALIVE_HEALTH_META[acc.keepalive.health]
                  return (
                    <Card key={acc.id} size="sm">
                      <CardHeader>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <CardTitle className="truncate font-mono text-sm">
                              {acc.handle}
                            </CardTitle>
                            <CardDescription>
                              {acc.displayName || "未设名称"} · 周期{" "}
                              {acc.keepaliveIntervalDays} 天 · 最近活跃{" "}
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
                        <Progress
                          value={computeRemainingPercent(acc)}
                          trackClassName="h-1.5"
                          aria-label={`${acc.handle} 保活剩余进度`}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-xs text-muted-foreground">
                            {acc.boundPhone ||
                              acc.boundEmail ||
                              "未登记绑定信息"}
                          </span>
                          <Button
                            size="sm"
                            loading={rowBusyId === acc.id}
                            onClick={() => void handleQuickCheckin(acc)}
                          >
                            <CheckCircle2 />
                            <span>已登录打卡</span>
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </section>

          {healthyAccounts.length > 0 ? (
            <section className="flex flex-col gap-3">
              <SectionLabel count={healthyAccounts.length}>
                健康周期内 {config.name} 账号
              </SectionLabel>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {healthyAccounts.map((acc) => (
                  <Card key={acc.id} size="sm">
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="truncate font-mono text-sm">
                          {acc.handle}
                        </CardTitle>
                        <Badge variant="success" size="sm">
                          剩余 {acc.keepalive.daysRemaining} 天
                        </Badge>
                      </div>
                      <CardDescription>
                        {acc.displayName || "未设名称"} · 下次建议{" "}
                        {formatAccountDateTime(acc.keepalive.nextDueAt)}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2.5 pt-0">
                      <Progress
                        value={computeRemainingPercent(acc)}
                        trackClassName="h-1.5"
                        aria-label={`${acc.handle} 保活进度`}
                      />
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          variant="outline"
                          loading={rowBusyId === acc.id}
                          onClick={() => void handleQuickCheckin(acc)}
                        >
                          <HeartPulse />
                          <span>打卡</span>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ) : null}

          <section className="flex flex-col gap-3">
            <SectionLabel count={logsQuery.data?.logs.length}>
              {config.name} 保活与注册流水
            </SectionLabel>
            <Card size="sm">
              <CardContent className="p-0">
                {(logsQuery.data?.logs.length ?? 0) === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground">
                    暂无操作流水
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>时间</TableHead>
                          <TableHead>动作</TableHead>
                          <TableHead>{config.handleLabel}</TableHead>
                          <TableHead>详情</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {logsQuery.data?.logs.map((entry) => {
                          const meta = RECORD_LOG_ACTION_META[entry.action]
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
                                {entry.handle}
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
                )}
              </CardContent>
            </Card>
          </section>
        </TabsContent>
      </Tabs>

      <PlatformAccountFormDialog
        config={config}
        open={formOpen}
        onOpenChange={setFormOpen}
        account={editingAccount}
        onSaved={refreshAll}
      />

      <PlatformImportExportDialog
        config={config}
        open={importOpen}
        onOpenChange={setImportOpen}
        accounts={allAccounts}
        onImported={refreshAll}
      />

      <PlatformAccountDetailDrawer
        config={config}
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
            <AlertDialogTitle>删除 {config.name} 账号记录？</AlertDialogTitle>
            <AlertDialogDescription>
              将从本地资产库移除{" "}
              <span className="font-mono font-medium text-foreground">
                {deleteTarget?.handle}
              </span>{" "}
              及其保活流水记录。仅删除本地台账，不影响平台侧账号本身。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              确认删除账号记录
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
