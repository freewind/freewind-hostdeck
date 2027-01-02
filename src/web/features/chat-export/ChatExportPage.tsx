import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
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
  AlertDialogTrigger,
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import {
  CHAT_EXPORT_FORMAT_LABELS,
  CHAT_EXPORT_FORMATS,
  type ChatExportFormat,
  type ChatExportMode,
  type ChatExportQqJob,
  type ChatExportScrollMode,
} from "@shared/api-contract"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Smartphone,
  Square,
  Users,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  chatExportKeys,
  useChatExportQqGroups,
  useChatExportQqJobs,
  useChatExportQqMessages,
  useChatExportQqMutations,
  useChatExportQqStatus,
} from "./queries"

const formatTimestamp = (sec: number | null | undefined): string => {
  if (!sec || sec <= 0) return "-"
  return new Date(sec * 1000).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const JOB_STATUS_META: Record<
  ChatExportQqJob["status"],
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  running: { label: "抓取中", variant: "default" },
  completed: { label: "已完成", variant: "secondary" },
  failed: { label: "失败", variant: "destructive" },
  cancelled: { label: "已停止", variant: "outline" },
}

const PAGE_SIZE = 50

const QqExportTab = () => {
  const qc = useQueryClient()
  const statusQuery = useChatExportQqStatus()
  const status = statusQuery.data
  const activeJob = status?.activeJob ?? null
  const hasActiveJob = Boolean(activeJob)

  const [selectedDevice, setSelectedDevice] = useState("")
  const [groupSearch, setGroupSearch] = useState("")
  const [manualGroupCode, setManualGroupCode] = useState("")
  const [selectedGroupCode, setSelectedGroupCode] = useState("")
  const [msgSearch, setMsgSearch] = useState("")
  const [onlyNew, setOnlyNew] = useState(false)
  const [order, setOrder] = useState<"asc" | "desc">("desc")
  const [pageOffset, setPageOffset] = useState(0)
  const [scrollMode, setScrollMode] = useState<ChatExportScrollMode>("full")
  const [maxRounds, setMaxRounds] = useState("80")
  const [staleStopRounds, setStaleStopRounds] = useState("5")
  const [openGroupChat, setOpenGroupChat] = useState(true)

  const groupsQuery = useChatExportQqGroups(groupSearch.trim(), hasActiveJob)
  const jobsQuery = useChatExportQqJobs(hasActiveJob)
  const mutations = useChatExportQqMutations()

  const onlineRootDevices = useMemo(
    () =>
      (status?.devices ?? []).filter(
        (d) => d.state === "device" && d.rooted && d.hasQq
      ),
    [status?.devices]
  )

  const effectiveDevice =
    selectedDevice ||
    status?.defaultDeviceSerial ||
    onlineRootDevices[0]?.serial ||
    ""

  const groups = groupsQuery.data?.items ?? []
  const effectiveGroupCode = selectedGroupCode || groups[0]?.groupCode || ""

  const messagesQuery = useChatExportQqMessages(
    {
      groupCode: effectiveGroupCode,
      q: msgSearch.trim() || undefined,
      limit: PAGE_SIZE,
      offset: pageOffset,
      order,
      onlyNew,
    },
    Boolean(effectiveGroupCode) &&
      (Boolean(status?.summary.syncedAt) ||
        (status?.summary.groupMsgCount ?? 0) > 0),
    hasActiveJob
  )

  const selectedGroup = useMemo(
    () =>
      groups.find((g) => g.groupCode === effectiveGroupCode) ??
      messagesQuery.data?.group ??
      null,
    [groups, effectiveGroupCode, messagesQuery.data?.group]
  )

  const latestJob = activeJob ?? jobsQuery.data?.items[0] ?? null
  const pendingCount = selectedGroup?.pendingExportCount ?? 0
  const hasExportedBefore = Boolean(selectedGroup?.lastExportedAt)
  const hasKeywordFilter = Boolean(msgSearch.trim())

  const handleSelectGroup = (code: string) => {
    setSelectedGroupCode(code)
    setPageOffset(0)
  }

  const handleApplyManualGroup = () => {
    const clean = manualGroupCode.trim()
    if (!/^\d{4,15}$/.test(clean)) return
    setSelectedGroupCode(clean)
    setPageOffset(0)
  }

  const handleStartScroll = () => {
    if (!effectiveGroupCode || !effectiveDevice) return
    const rounds = Math.max(1, Math.min(500, Number(maxRounds) || 80))
    const stale = Math.max(2, Math.min(20, Number(staleStopRounds) || 5))
    mutations.startScroll.mutate({
      groupCode: effectiveGroupCode,
      body: {
        deviceSerial: effectiveDevice,
        mode: scrollMode,
        maxRounds: rounds,
        staleStopRounds: stale,
        openGroupChat,
      },
    })
  }

  const handleDownload = (format: ChatExportFormat, mode: ChatExportMode) => {
    if (!effectiveGroupCode) return
    mutations.downloadExport.mutate({
      groupCode: effectiveGroupCode,
      format,
      mode,
      q: msgSearch.trim() || undefined,
    })
  }

  const totalMessages = messagesQuery.data?.total ?? 0
  const currentPage = Math.floor(pageOffset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(totalMessages / PAGE_SIZE))

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Smartphone className="size-4 text-muted-foreground" />
                设备与数据库状态
              </CardTitle>
              <CardDescription>
                从已 root 的 Android 设备拉取并解密 QQ NT
                数据库，增量合并归档到本地
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <RefreshButton
                onRefresh={() => {
                  void qc.invalidateQueries({ queryKey: chatExportKeys.all })
                }}
                loading={statusQuery.isFetching}
              />
              <Button
                onClick={() =>
                  mutations.sync.mutate({
                    deviceSerial: effectiveDevice || undefined,
                  })
                }
                disabled={
                  mutations.sync.isPending || hasActiveJob || !effectiveDevice
                }
              >
                {mutations.sync.isPending ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RefreshCw />
                )}
                同步数据库
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {statusQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>获取设备状态失败</AlertTitle>
              <AlertDescription>
                请检查后端服务是否正常运行后重试。
              </AlertDescription>
            </Alert>
          ) : null}

          {status && !status.adbAvailable ? (
            <Alert variant="destructive">
              <AlertTitle>未检测到 adb 命令</AlertTitle>
              <AlertDescription>
                请先在本机安装 Android Platform Tools（adb）。
              </AlertDescription>
            </Alert>
          ) : null}

          {status?.adbAvailable && onlineRootDevices.length === 0 ? (
            <Alert>
              <AlertTitle>未检测到可用的已 root QQ 设备</AlertTitle>
              <AlertDescription>
                请确认目标设备（如 Mi 6）已通过 USB 或无线 ADB 连接、拥有 root
                权限且已安装登录 QQ。
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qq-device-select">目标设备</Label>
              <Select
                value={effectiveDevice}
                onValueChange={(v) => setSelectedDevice(v ?? "")}
                disabled={(status?.devices ?? []).length === 0}
              >
                <SelectTrigger id="qq-device-select">
                  <SelectValue placeholder="选择 Android 设备" />
                </SelectTrigger>
                <SelectContent>
                  {(status?.devices ?? []).map((dev) => (
                    <SelectItem key={dev.serial} value={dev.serial}>
                      {dev.model} ({dev.serial})
                      {dev.rooted && dev.hasQq ? "" : " · 不可用"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1 rounded-md border bg-subtle/30 px-3 py-2">
              <span className="text-xs text-muted-foreground">当前账号</span>
              <span className="truncate text-sm font-medium">
                {status?.summary.accountUin ?? "尚未同步"}
              </span>
            </div>

            <div className="flex flex-col gap-1 rounded-md border bg-subtle/30 px-3 py-2">
              <span className="text-xs text-muted-foreground">
                本地归档数据
              </span>
              <span className="truncate text-sm font-medium">
                {status?.summary.groupCount ?? 0} 个群 ·{" "}
                {status?.summary.groupMsgCount ?? 0} 条群消息
              </span>
            </div>

            <div className="flex flex-col gap-1 rounded-md border bg-subtle/30 px-3 py-2">
              <span className="text-xs text-muted-foreground">上次同步</span>
              <span className="truncate text-sm font-medium">
                {status?.summary.syncedAt
                  ? formatTimestamp(Math.floor(status.summary.syncedAt / 1000))
                  : "未同步"}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* 左侧：群聊选择与手动指定群号 */}
        <Card className="flex min-h-0 flex-col">
          <CardHeader className="gap-2 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-muted-foreground" />
              选择 QQ 群
            </CardTitle>
            <Input
              size="sm"
              aria-label="搜索群聊"
              placeholder="搜索群名、备注或群号…"
              value={groupSearch}
              onChange={(e) => setGroupSearch(e.target.value)}
              onClear={() => setGroupSearch("")}
              startAddon={<Search aria-hidden="true" />}
              clearable
            />
            <div className="flex gap-2">
              <Input
                size="sm"
                aria-label="手动输入群号"
                placeholder="或直接输入群号…"
                value={manualGroupCode}
                inputMode="numeric"
                onChange={(e) => setManualGroupCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApplyManualGroup()
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!/^\d{4,15}$/.test(manualGroupCode.trim())}
                onClick={handleApplyManualGroup}
              >
                指定
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex max-h-[560px] min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pt-0">
            {groupsQuery.isLoading ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : groups.length === 0 ? (
              <Empty className="py-8">
                <EmptyHeader>
                  <EmptyTitle>暂无群聊数据</EmptyTitle>
                  <EmptyDescription>
                    先点击上方「同步数据库」获取群列表，或直接输入群号指定。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              groups.map((g) => {
                const selected = g.groupCode === effectiveGroupCode
                const showNewBadge =
                  Boolean(g.lastExportedAt) && g.pendingExportCount > 0
                return (
                  <button
                    key={g.groupCode}
                    type="button"
                    onClick={() => handleSelectGroup(g.groupCode)}
                    className={`flex w-full flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors ${
                      selected
                        ? "border-primary bg-primary/5"
                        : "border-border hover:bg-subtle/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {g.remarkName || g.groupName}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {showNewBadge ? (
                          <Badge variant="default">
                            +{g.pendingExportCount}
                          </Badge>
                        ) : null}
                        <Badge
                          variant={g.msgCount > 0 ? "secondary" : "outline"}
                        >
                          {g.msgCount}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{g.groupCode}</span>
                      {g.latestTime ? (
                        <span className="shrink-0">
                          {new Date(g.latestTime * 1000).toLocaleDateString(
                            "zh-CN"
                          )}
                        </span>
                      ) : (
                        <span className="shrink-0">暂无归档</span>
                      )}
                    </div>
                  </button>
                )
              })
            )}
          </CardContent>
        </Card>

        {/* 右侧：滚动获取控制台 + 增量/全量导出 + 消息预览 */}
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader className="gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <MessageSquareText className="size-4 text-muted-foreground" />
                    {selectedGroup
                      ? `${selectedGroup.remarkName || selectedGroup.groupName}`
                      : effectiveGroupCode || "未选择群聊"}
                    {effectiveGroupCode ? (
                      <Badge variant="outline">{effectiveGroupCode}</Badge>
                    ) : null}
                  </CardTitle>
                  <CardDescription>
                    {selectedGroup && selectedGroup.msgCount > 0
                      ? `已归档 ${selectedGroup.msgCount} 条消息 · 时间范围：${formatTimestamp(selectedGroup.earliestTime)} ~ ${formatTimestamp(selectedGroup.latestTime)}`
                      : effectiveGroupCode
                        ? "当前本地尚无该群归档消息，可点击「滚动获取所有数据」自动从设备拉取"
                        : "请先在左侧选择或输入一个 QQ 群号"}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeJob ? (
                    <Button
                      variant="destructive"
                      disabled={mutations.cancelJob.isPending}
                      onClick={() => mutations.cancelJob.mutate(activeJob.id)}
                    >
                      <Square />
                      停止滚动
                    </Button>
                  ) : (
                    <Button
                      disabled={
                        !effectiveGroupCode ||
                        !effectiveDevice ||
                        mutations.startScroll.isPending
                      }
                      onClick={handleStartScroll}
                    >
                      {mutations.startScroll.isPending ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <ScrollText />
                      )}
                      {scrollMode === "incremental"
                        ? "增量滚动追新"
                        : "滚动获取所有数据"}
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="qq-scroll-mode">滚动模式</Label>
                  <Select
                    value={scrollMode}
                    disabled={hasActiveJob}
                    onValueChange={(v) =>
                      setScrollMode(
                        v === "incremental" ? "incremental" : "full"
                      )
                    }
                  >
                    <SelectTrigger id="qq-scroll-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="full">全量滚动（至顶部）</SelectItem>
                      <SelectItem value="incremental">
                        增量追新（接上归档即停）
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="qq-max-rounds">最多滚动轮数</Label>
                  <Input
                    id="qq-max-rounds"
                    size="sm"
                    type="number"
                    min={1}
                    max={500}
                    value={maxRounds}
                    disabled={hasActiveJob}
                    onChange={(e) => setMaxRounds(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="qq-stale-rounds">无新增停止阈值</Label>
                  <Input
                    id="qq-stale-rounds"
                    size="sm"
                    type="number"
                    min={2}
                    max={20}
                    value={staleStopRounds}
                    disabled={hasActiveJob}
                    onChange={(e) => setStaleStopRounds(e.target.value)}
                  />
                </div>
                <div className="flex items-end gap-2 pb-1">
                  <Switch
                    id="qq-open-group"
                    checked={openGroupChat}
                    disabled={hasActiveJob}
                    onCheckedChange={setOpenGroupChat}
                  />
                  <Label htmlFor="qq-open-group" className="cursor-pointer">
                    自动打开群聊
                  </Label>
                </div>
              </div>

              {latestJob ? (
                <div className="flex flex-col gap-2 rounded-md border bg-subtle/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <Badge
                        variant={JOB_STATUS_META[latestJob.status].variant}
                      >
                        {JOB_STATUS_META[latestJob.status].label}
                      </Badge>
                      <Badge variant="outline">
                        {latestJob.mode === "incremental"
                          ? "增量追新"
                          : "全量滚动"}
                      </Badge>
                      <span>
                        {latestJob.groupName} ({latestJob.groupCode})
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      第 {latestJob.round}/{latestJob.maxRounds} 轮 · 新增 +
                      {latestJob.addedCount} · 总计 {latestJob.msgCount} 条
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {latestJob.message}
                  </p>
                  {latestJob.logs.length > 0 ? (
                    <pre className="max-h-40 overflow-auto rounded border bg-background p-2 font-mono text-xs leading-5">
                      {latestJob.logs.slice(-15).join("\n")}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              {/* 导出与增量游标区 */}
              <div className="flex flex-col gap-3 border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <History className="size-3.5" />
                    {hasExportedBefore ? (
                      <span>
                        上次导出：
                        {formatTimestamp(
                          Math.floor(
                            (selectedGroup?.lastExportedAt ?? 0) / 1000
                          )
                        )}
                        （累计 {selectedGroup?.totalExportedCount ?? 0}{" "}
                        条，游标至{" "}
                        {formatTimestamp(selectedGroup?.lastExportedMsgTime)}）
                      </span>
                    ) : (
                      <span>该群尚未导出过，首次导出将自动记录游标位置</span>
                    )}
                  </div>
                  {hasExportedBefore && effectiveGroupCode ? (
                    <AlertDialog>
                      <AlertDialogTrigger
                        render={
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={mutations.resetCursor.isPending}
                          >
                            <RotateCcw />
                            重置导出进度
                          </Button>
                        }
                      />
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            重置群 {effectiveGroupCode} 的导出进度？
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            重置后不会删除本地已归档的消息，只清空上次导出游标。下次点击「增量导出」时会从头导出该群全部已归档消息。
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>取消</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() =>
                              mutations.resetCursor.mutate(effectiveGroupCode)
                            }
                          >
                            确认重置
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-foreground">
                    增量导出（新增 {pendingCount} 条）：
                  </span>
                  {CHAT_EXPORT_FORMATS.map((fmt) => (
                    <Button
                      key={`inc-${fmt}`}
                      size="sm"
                      disabled={
                        !effectiveGroupCode ||
                        pendingCount === 0 ||
                        mutations.downloadExport.isPending
                      }
                      onClick={() => handleDownload(fmt, "incremental")}
                    >
                      <Download />
                      {CHAT_EXPORT_FORMAT_LABELS[fmt]}
                    </Button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    全量导出（{selectedGroup?.msgCount ?? 0} 条）：
                  </span>
                  {CHAT_EXPORT_FORMATS.map((fmt) => (
                    <Button
                      key={`full-${fmt}`}
                      size="sm"
                      variant="outline"
                      disabled={
                        !effectiveGroupCode ||
                        (selectedGroup?.msgCount ?? 0) === 0 ||
                        mutations.downloadExport.isPending
                      }
                      onClick={() => handleDownload(fmt, "full")}
                    >
                      <Download />
                      {CHAT_EXPORT_FORMAT_LABELS[fmt]}
                    </Button>
                  ))}
                  {hasKeywordFilter ? (
                    <span className="text-xs text-muted-foreground">
                      已启用关键词筛选，本次导出不会推进游标
                    </span>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">消息预览</CardTitle>
                  <CardDescription>
                    共 {totalMessages} 条匹配记录
                    {onlyNew ? "（仅显示未导出的新增消息）" : ""}
                    {hasKeywordFilter ? " · 导出时也会应用当前关键词筛选" : ""}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 pr-1">
                    <Switch
                      id="qq-only-new"
                      checked={onlyNew}
                      onCheckedChange={(checked) => {
                        setOnlyNew(checked)
                        setPageOffset(0)
                      }}
                    />
                    <Label
                      htmlFor="qq-only-new"
                      className="cursor-pointer text-xs"
                    >
                      仅看新增
                    </Label>
                  </div>
                  <Input
                    size="sm"
                    aria-label="筛选消息内容或发送者"
                    placeholder="筛选关键词或发送者…"
                    value={msgSearch}
                    onChange={(e) => {
                      setMsgSearch(e.target.value)
                      setPageOffset(0)
                    }}
                    onClear={() => {
                      setMsgSearch("")
                      setPageOffset(0)
                    }}
                    startAddon={<Search aria-hidden="true" />}
                    clearable
                    className="w-52"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setOrder((prev) => (prev === "desc" ? "asc" : "desc"))
                      setPageOffset(0)
                    }}
                  >
                    <ArrowDownUp />
                    {order === "desc" ? "最新在前" : "最早在前"}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {!effectiveGroupCode ||
              (!status?.summary.syncedAt &&
                (status?.summary.groupMsgCount ?? 0) === 0) ? (
                <Empty className="py-10">
                  <EmptyHeader>
                    <EmptyTitle>等待同步并选择群聊</EmptyTitle>
                    <EmptyDescription>
                      同步设备 QQ 数据库并选择群聊后，可在这里预览和导出内容。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : messagesQuery.isLoading ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : messagesQuery.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>读取消息失败</AlertTitle>
                  <AlertDescription>
                    请尝试重新同步数据库后再查看。
                  </AlertDescription>
                </Alert>
              ) : (messagesQuery.data?.items ?? []).length === 0 ? (
                <Empty className="py-10">
                  <EmptyHeader>
                    <EmptyTitle>
                      {onlyNew ? "暂无未导出的新增消息" : "暂无匹配消息"}
                    </EmptyTitle>
                    <EmptyDescription>
                      {onlyNew
                        ? "当前归档内容已全部导出，可关闭「仅看新增」查看历史消息，或从设备追新。"
                        : "点击「滚动获取所有数据」从设备上加载历史记录，或调整筛选关键词。"}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <>
                  <div className="flex flex-col divide-y rounded-md border">
                    {(messagesQuery.data?.items ?? []).map((msg) => (
                      <div
                        key={msg.msgId || `${msg.msgSeq}-${msg.timestamp}`}
                        className="flex flex-col gap-1 px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">
                              {msg.senderCard || msg.senderName}
                            </span>
                            {msg.senderUin ? (
                              <span className="text-muted-foreground">
                                ({msg.senderUin})
                              </span>
                            ) : null}
                            <Badge variant="outline" className="text-[10px]">
                              #{msg.msgSeq}
                            </Badge>
                          </div>
                          <span className="text-muted-foreground">
                            {formatTimestamp(msg.timestamp)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {msg.text || "[空消息]"}
                        </p>
                      </div>
                    ))}
                  </div>

                  {totalMessages > PAGE_SIZE ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-muted-foreground">
                        第 {currentPage} / {totalPages} 页
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pageOffset === 0}
                          onClick={() =>
                            setPageOffset((prev) =>
                              Math.max(0, prev - PAGE_SIZE)
                            )
                          }
                        >
                          <ChevronLeft />
                          上一页
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pageOffset + PAGE_SIZE >= totalMessages}
                          onClick={() =>
                            setPageOffset((prev) => prev + PAGE_SIZE)
                          }
                        >
                          下一页
                          <ChevronRight />
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

export const ChatExportPage = () => {
  const [activeTab, setActiveTab] = useState("qq")

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <PageHeader
        title="Chat 导出"
        description="连接已 root 的 Android 设备，按群聊滚动加载、增量归档并解密导出聊天记录"
      />
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList>
          <TabsTrigger value="qq">QQ</TabsTrigger>
        </TabsList>
        <TabsContent value="qq" className="mt-4">
          <QqExportTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
