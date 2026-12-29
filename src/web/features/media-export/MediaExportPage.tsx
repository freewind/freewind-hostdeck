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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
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
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  type MediaExportDouyinItem,
  type MediaExportJob,
  type MediaExportSettings,
  SODA_QUALITIES,
  SODA_QUALITY_LABELS,
  type SodaQuality,
} from "@shared/api-contract"
import {
  getMediaExportFileUrl,
  getMediaExportJobScreenshotUrl,
} from "@shared/client-api"
import { useQueryClient } from "@tanstack/react-query"
import {
  Download,
  FolderSync,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  Play,
  PlugZap,
  ScanLine,
  Settings2,
  Smartphone,
  Square,
  Trash2,
  Video,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  mediaExportKeys,
  useMediaExportDouyinItems,
  useMediaExportJobs,
  useMediaExportMutations,
  useMediaExportSodaPlaylists,
  useMediaExportSodaTracks,
  useMediaExportStatus,
} from "./queries"

const formatBytes = (bytes: number | null | undefined): string => {
  if (!bytes || bytes <= 0) return "-"
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  }
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

const formatDuration = (sec: number | null | undefined): string => {
  if (!sec || sec <= 0) return "-"
  const total = Math.round(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

const JOB_KIND_LABELS: Record<MediaExportJob["kind"], string> = {
  soda_scan: "汽水歌单扫描",
  soda_export: "汽水音乐导出",
  douyin_scan: "抖音收藏扫描",
  douyin_export: "抖音视频导出",
}

const JOB_STATUS_BADGES: Record<
  MediaExportJob["status"],
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  running: { label: "执行中", variant: "default" },
  completed: { label: "已完成", variant: "secondary" },
  failed: { label: "失败", variant: "destructive" },
  cancelled: { label: "已取消", variant: "outline" },
}

const formatTime = (ts: number): string => {
  const d = new Date(ts)
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export const MediaExportPage = () => {
  const qc = useQueryClient()
  const statusQuery = useMediaExportStatus()
  const status = statusQuery.data
  const activeJob = status?.activeJob ?? null
  const hasActiveJob = Boolean(activeJob)

  const jobsQuery = useMediaExportJobs(hasActiveJob)
  const playlistsQuery = useMediaExportSodaPlaylists(hasActiveJob)
  const mutations = useMediaExportMutations()

  const [activeTab, setActiveTab] = useState("soda")
  const [selectedDevice, setSelectedDevice] = useState("")
  const [connectAddr, setConnectAddr] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draftSettings, setDraftSettings] =
    useState<MediaExportSettings | null>(null)

  // 汽水状态
  const [selectedPlaylists, setSelectedPlaylists] = useState<string[]>([])
  const [expandedPlaylist, setExpandedPlaylist] = useState<string | null>(null)
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([])
  const [sodaQuality, setSodaQuality] = useState<SodaQuality>("medium")
  const [skipHarvestIfCached, setSkipHarvestIfCached] = useState(true)
  const [deletePlaylistTargets, setDeletePlaylistTargets] = useState<string[]>(
    []
  )
  const [deletePlaylistFiles, setDeletePlaylistFiles] = useState(false)
  const tracksQuery = useMediaExportSodaTracks(
    { playlistName: expandedPlaylist ?? undefined },
    Boolean(expandedPlaylist),
    hasActiveJob
  )

  // 抖音状态
  const [douyinFilter, setDouyinFilter] = useState<
    "all" | "pending" | "exported" | "failed"
  >("all")
  const [douyinSearch, setDouyinSearch] = useState("")
  const [douyinScanLimit, setDouyinScanLimit] = useState("20")
  const [douyinStartFromTop, setDouyinStartFromTop] = useState(true)
  const [linkText, setLinkText] = useState("")
  const [selectedDouyinIds, setSelectedDouyinIds] = useState<string[]>([])
  const [deleteTarget, setDeleteTarget] =
    useState<MediaExportDouyinItem | null>(null)
  const [deleteLocalFile, setDeleteLocalFile] = useState(false)

  const douyinQuery = useMediaExportDouyinItems(
    { status: douyinFilter, q: douyinSearch.trim() || undefined },
    hasActiveJob
  )

  const onlineDevices = useMemo(
    () => (status?.devices ?? []).filter((d) => d.state === "device"),
    [status?.devices]
  )
  const effectiveSerial =
    selectedDevice ||
    status?.settings.deviceSerial ||
    onlineDevices[0]?.serial ||
    ""

  const currentQuality: SodaQuality =
    sodaQuality || status?.settings.sodaQuality || "medium"

  const openSettings = () => {
    if (!status) return
    setDraftSettings({ ...status.settings })
    setSettingsOpen(true)
  }

  const togglePlaylist = (name: string) => {
    setSelectedPlaylists((prev) =>
      prev.includes(name)
        ? prev.filter((item) => item !== name)
        : [...prev, name]
    )
  }

  const toggleAllPlaylists = () => {
    const items = playlistsQuery.data?.items ?? []
    if (selectedPlaylists.length === items.length && items.length > 0) {
      setSelectedPlaylists([])
    } else {
      setSelectedPlaylists(items.map((p) => p.name))
    }
  }

  const toggleTrack = (id: string) => {
    setSelectedTrackIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleDouyinId = (id: string) => {
    setSelectedDouyinIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleAllDouyin = () => {
    const items = douyinQuery.data?.items ?? []
    if (selectedDouyinIds.length === items.length && items.length > 0) {
      setSelectedDouyinIds([])
    } else {
      setSelectedDouyinIds(items.map((item) => item.awemeId))
    }
  }

  const progressPercent =
    activeJob && activeJob.progressTotal > 0
      ? Math.min(
          100,
          Math.round(
            (activeJob.progressCurrent / activeJob.progressTotal) * 100
          )
        )
      : null

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="汽水抖音导出"
        description="驱动已连接的 Android 设备自动扫描歌单与收藏，批量勾选导出到本地并随时下载"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={mutations.syncLocal.isPending}
              onClick={() => mutations.syncLocal.mutate()}
            >
              <FolderSync className="size-4" />
              同步本地文件
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!status}
              onClick={openSettings}
            >
              <Settings2 className="size-4" />
              导出设置
            </Button>
            <RefreshButton
              loading={statusQuery.isFetching}
              onRefresh={() =>
                void qc.invalidateQueries({ queryKey: mediaExportKeys.all })
              }
            />
          </div>
        }
      />

      {/* 设备状态与环境检查 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="size-4 text-muted-foreground" />
              <CardTitle className="text-base">设备与环境</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={status?.adbAvailable ? "secondary" : "destructive"}
              >
                ADB {status?.adbAvailable ? "就绪" : "缺失"}
              </Badge>
              <Badge
                variant={status?.ffmpegAvailable ? "secondary" : "destructive"}
              >
                FFmpeg {status?.ffmpegAvailable ? "就绪" : "缺失"}
              </Badge>
              {status ? (
                <Badge variant="outline">
                  汽水 {status.summary.sodaExported}/{status.summary.sodaTracks}
                  {" · "}
                  抖音 {status.summary.douyinExported}/
                  {status.summary.douyinItems}
                </Badge>
              ) : null}
            </div>
          </div>
          <CardDescription>
            选择目标手机，支持无线 IP 变动后从 mDNS 列表一键重连
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {statusQuery.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : statusQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>无法读取设备状态</AlertTitle>
              <AlertDescription>
                请检查服务是否正常运行后重试。
              </AlertDescription>
            </Alert>
          ) : (
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <Select
                  value={effectiveSerial || undefined}
                  onValueChange={(val) => {
                    if (val) setSelectedDevice(val)
                  }}
                >
                  <SelectTrigger className="w-full md:w-80">
                    <SelectValue placeholder="未检测到在线 Android 设备" />
                  </SelectTrigger>
                  <SelectContent>
                    {onlineDevices.map((dev) => (
                      <SelectItem key={dev.serial} value={dev.serial}>
                        {dev.model}（{dev.serial}）{dev.rooted ? " · Root" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {onlineDevices
                  .filter((d) => d.serial === effectiveSerial)
                  .map((dev) => (
                    <div key={dev.serial} className="flex flex-wrap gap-1.5">
                      <Badge variant={dev.rooted ? "default" : "outline"}>
                        {dev.rooted ? "已 Root" : "未 Root"}
                      </Badge>
                      <Badge variant={dev.hasSoda ? "secondary" : "outline"}>
                        汽水{dev.hasSoda ? "已装" : "未装"}
                      </Badge>
                      <Badge variant={dev.hasDouyin ? "secondary" : "outline"}>
                        抖音{dev.hasDouyin ? "已装" : "未装"}
                      </Badge>
                      {dev.mediaVolume !== null ? (
                        <Badge variant="outline">音量 {dev.mediaVolume}</Badge>
                      ) : null}
                    </div>
                  ))}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  placeholder="IP:5555 重连"
                  value={connectAddr}
                  onChange={(e) => setConnectAddr(e.target.value)}
                  className="w-40"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !connectAddr.trim() || mutations.connectDevice.isPending
                  }
                  onClick={() =>
                    mutations.connectDevice.mutate({
                      address: connectAddr.trim(),
                    })
                  }
                >
                  <PlugZap className="size-4" />
                  连接
                </Button>
              </div>
            </div>
          )}

          {status && status.mdnsDevices.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>局域网发现：</span>
              {status.mdnsDevices.map((mdns) => (
                <Button
                  key={`${mdns.serviceName}-${mdns.address}`}
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={mutations.connectDevice.isPending}
                  onClick={() =>
                    mutations.connectDevice.mutate({ address: mdns.address })
                  }
                >
                  {mdns.serviceName} ({mdns.address})
                </Button>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 当前运行中的后台任务 */}
      {activeJob ? (
        <Card className="border-primary/40">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin text-primary" />
                <CardTitle className="text-base">
                  {JOB_KIND_LABELS[activeJob.kind]}
                </CardTitle>
                <Badge variant="default">执行中</Badge>
              </div>
              <Button
                variant="destructive"
                size="sm"
                disabled={mutations.cancelJob.isPending}
                onClick={() => mutations.cancelJob.mutate(activeJob.id)}
              >
                <Square className="size-3.5" />
                取消任务
              </Button>
            </div>
            <CardDescription>{activeJob.message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {progressPercent !== null ? (
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            ) : null}
            {activeJob.logs.length > 0 ? (
              <pre className="max-h-40 overflow-auto rounded-md bg-muted p-2 text-xs leading-relaxed">
                {activeJob.logs.slice(-20).join("\n")}
              </pre>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 主标签页 */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-3 md:w-fit">
          <TabsTrigger value="soda" className="gap-1.5">
            <Music2 className="size-4" />
            汽水音乐
          </TabsTrigger>
          <TabsTrigger value="douyin" className="gap-1.5">
            <Video className="size-4" />
            抖音收藏
          </TabsTrigger>
          <TabsTrigger value="jobs" className="gap-1.5">
            <ListMusic className="size-4" />
            任务记录
          </TabsTrigger>
        </TabsList>

        {/* 汽水音乐 Tab */}
        <TabsContent value="soda" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <CardTitle className="text-base">汽水音乐歌单</CardTitle>
                  <CardDescription>
                    勾选歌单后自动切歌采集并按所选音质导出（不消耗会员下载配额）
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={currentQuality}
                    onValueChange={(v) => setSodaQuality(v as SodaQuality)}
                  >
                    <SelectTrigger className="w-32">
                      <SelectValue>
                        {SODA_QUALITY_LABELS[currentQuality]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {SODA_QUALITIES.map((q) => (
                        <SelectItem key={q} value={q}>
                          {SODA_QUALITY_LABELS[q]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Switch
                      id="me-skip-harvest"
                      checked={skipHarvestIfCached}
                      onCheckedChange={setSkipHarvestIfCached}
                    />
                    <Label
                      htmlFor="me-skip-harvest"
                      className="text-xs font-normal text-muted-foreground"
                    >
                      复用已采直链
                    </Label>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={hasActiveJob || mutations.scanSoda.isPending}
                    onClick={() =>
                      mutations.scanSoda.mutate({
                        deviceSerial: effectiveSerial || undefined,
                      })
                    }
                  >
                    <ScanLine className="size-4" />
                    扫描歌单
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      hasActiveJob ||
                      mutations.deleteSodaPlaylists.isPending ||
                      selectedPlaylists.length === 0
                    }
                    onClick={() => {
                      setDeletePlaylistTargets([...selectedPlaylists])
                      setDeletePlaylistFiles(false)
                    }}
                  >
                    <Trash2 className="size-4" />
                    删除已选（{selectedPlaylists.length}）
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      hasActiveJob ||
                      mutations.exportSoda.isPending ||
                      (selectedPlaylists.length === 0 &&
                        selectedTrackIds.length === 0)
                    }
                    onClick={() =>
                      mutations.exportSoda.mutate({
                        deviceSerial: effectiveSerial || undefined,
                        playlistNames: selectedPlaylists,
                        trackIds: selectedTrackIds,
                        quality: currentQuality,
                        skipHarvestIfCached,
                      })
                    }
                  >
                    <Play className="size-4" />
                    导出已选（
                    {selectedPlaylists.length > 0
                      ? `${selectedPlaylists.length} 歌单`
                      : `${selectedTrackIds.length} 首`}
                    ）
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {playlistsQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (playlistsQuery.data?.items.length ?? 0) === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>还没有歌单记录</EmptyTitle>
                    <EmptyDescription>
                      点击「同步本地文件」导入已有目录，或点击「扫描歌单」读取手机上的汽水音乐。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            aria-label="全选歌单"
                            checked={
                              selectedPlaylists.length > 0 &&
                              selectedPlaylists.length ===
                                (playlistsQuery.data?.items.length ?? 0)
                            }
                            onCheckedChange={toggleAllPlaylists}
                          />
                        </TableHead>
                        <TableHead>歌单</TableHead>
                        <TableHead>来源</TableHead>
                        <TableHead className="text-right">
                          已导出 / 已扫 / 预计
                        </TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {playlistsQuery.data?.items.map((pl) => (
                        <TableRow key={pl.name}>
                          <TableCell>
                            <Checkbox
                              aria-label={`选择歌单 ${pl.name}`}
                              checked={selectedPlaylists.includes(pl.name)}
                              onCheckedChange={() => togglePlaylist(pl.name)}
                            />
                          </TableCell>
                          <TableCell className="font-medium">
                            {pl.name}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {pl.section === "collected" ? "收藏" : "自建"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {pl.exportedCount} / {pl.scannedCount} /{" "}
                            {pl.expectedCount}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setExpandedPlaylist(
                                    expandedPlaylist === pl.name
                                      ? null
                                      : pl.name
                                  )
                                  setSelectedTrackIds([])
                                }}
                              >
                                {expandedPlaylist === pl.name
                                  ? "收起"
                                  : "查看曲目"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`删除歌单 ${pl.name}`}
                                disabled={
                                  mutations.deleteSodaPlaylists.isPending
                                }
                                onClick={() => {
                                  setDeletePlaylistTargets([pl.name])
                                  setDeletePlaylistFiles(false)
                                }}
                              >
                                <Trash2 className="size-4 text-muted-foreground" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {expandedPlaylist ? (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      曲目明细：{expandedPlaylist}
                    </CardTitle>
                    <CardDescription>
                      已导出文件可直接点击下载到当前设备
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={hasActiveJob || selectedTrackIds.length === 0}
                    onClick={() =>
                      mutations.exportSoda.mutate({
                        deviceSerial: effectiveSerial || undefined,
                        playlistNames: [],
                        trackIds: selectedTrackIds,
                        quality: currentQuality,
                        skipHarvestIfCached,
                      })
                    }
                  >
                    导出勾选曲目（{selectedTrackIds.length}）
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {tracksQuery.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : (tracksQuery.data?.items.length ?? 0) === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>该歌单尚未采集曲目</EmptyTitle>
                      <EmptyDescription>
                        勾选该歌单并点击「导出已选」即可自动采集并导出。
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="max-h-96 overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10" />
                          <TableHead>歌名</TableHead>
                          <TableHead>歌手</TableHead>
                          <TableHead className="text-right">大小</TableHead>
                          <TableHead>状态</TableHead>
                          <TableHead className="text-right">文件</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tracksQuery.data?.items.map((tr) => (
                          <TableRow key={tr.id}>
                            <TableCell>
                              <Checkbox
                                aria-label={`选择曲目 ${tr.name}`}
                                checked={selectedTrackIds.includes(tr.id)}
                                onCheckedChange={() => toggleTrack(tr.id)}
                              />
                            </TableCell>
                            <TableCell className="max-w-[240px] truncate font-medium">
                              {tr.name}
                            </TableCell>
                            <TableCell className="max-w-[160px] truncate text-muted-foreground">
                              {tr.artists.join("、") || "-"}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatBytes(tr.exportedSize)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  tr.status === "exported"
                                    ? "secondary"
                                    : tr.status === "failed"
                                      ? "destructive"
                                      : "outline"
                                }
                              >
                                {tr.status === "exported"
                                  ? "已导出"
                                  : tr.status === "failed"
                                    ? "失败"
                                    : tr.hasUrl
                                      ? "待导出"
                                      : "待采集"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {tr.exportedPath ? (
                                <a
                                  href={getMediaExportFileUrl(tr.exportedPath)}
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  <Download className="size-3.5" />
                                  下载
                                </a>
                              ) : (
                                "-"
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        {/* 抖音收藏 Tab */}
        <TabsContent value="douyin" className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">自动扫描手机收藏</CardTitle>
                <CardDescription>
                  通过「分享 → 复制链接」批量采集无水印 1080p 元数据入库
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="dy-limit" className="whitespace-nowrap">
                      扫描条数
                    </Label>
                    <Input
                      id="dy-limit"
                      type="number"
                      min={0}
                      max={500}
                      value={douyinScanLimit}
                      onChange={(e) => setDouyinScanLimit(e.target.value)}
                      className="w-24"
                    />
                    <span className="text-xs text-muted-foreground">
                      0 为扫到末尾
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Switch
                      id="me-dy-from-top"
                      checked={douyinStartFromTop}
                      onCheckedChange={setDouyinStartFromTop}
                    />
                    <Label
                      htmlFor="me-dy-from-top"
                      className="text-xs font-normal text-muted-foreground"
                    >
                      从收藏顶部开始
                    </Label>
                  </div>
                </div>
                <Button
                  disabled={hasActiveJob || mutations.scanDouyin.isPending}
                  onClick={() =>
                    mutations.scanDouyin.mutate({
                      deviceSerial: effectiveSerial || undefined,
                      limit: Number.parseInt(douyinScanLimit, 10) || 0,
                      startFromTop: douyinStartFromTop,
                    })
                  }
                >
                  <ScanLine className="size-4" />
                  开始扫描收藏
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">直接粘贴分享链接</CardTitle>
                <CardDescription>
                  支持一次粘贴多条 v.douyin.com 链接或视频 ID，无需连手机
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <Textarea
                  rows={2}
                  placeholder="粘贴抖音分享口令 / 链接 / 19 位视频 ID…"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                />
                <Button
                  variant="secondary"
                  disabled={
                    !linkText.trim() || mutations.addDouyinLinks.isPending
                  }
                  onClick={() => {
                    mutations.addDouyinLinks.mutate(
                      { text: linkText.trim() },
                      { onSuccess: () => setLinkText("") }
                    )
                  }}
                >
                  <Link2 className="size-4" />
                  解析并加入清单
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">视频清单</CardTitle>
                  <Select
                    value={douyinFilter}
                    onValueChange={(v) =>
                      setDouyinFilter(
                        v as "all" | "pending" | "exported" | "failed"
                      )
                    }
                  >
                    <SelectTrigger className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部</SelectItem>
                      <SelectItem value="pending">待导出</SelectItem>
                      <SelectItem value="exported">已导出</SelectItem>
                      <SelectItem value="failed">失败</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="搜作者 / 标题 / ID"
                    value={douyinSearch}
                    onChange={(e) => setDouyinSearch(e.target.value)}
                    className="w-44"
                  />
                </div>
                <Button
                  size="sm"
                  disabled={
                    hasActiveJob ||
                    selectedDouyinIds.length === 0 ||
                    mutations.exportDouyin.isPending
                  }
                  onClick={() =>
                    mutations.exportDouyin.mutate({
                      awemeIds: selectedDouyinIds,
                    })
                  }
                >
                  <Download className="size-4" />
                  导出已选（{selectedDouyinIds.length}）
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {douyinQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (douyinQuery.data?.items.length ?? 0) === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>还没有视频记录</EmptyTitle>
                    <EmptyDescription>
                      点击「同步本地文件」导入已有 MP4，或扫描/粘贴链接添加。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            aria-label="全选视频"
                            checked={
                              selectedDouyinIds.length > 0 &&
                              selectedDouyinIds.length ===
                                (douyinQuery.data?.items.length ?? 0)
                            }
                            onCheckedChange={toggleAllDouyin}
                          />
                        </TableHead>
                        <TableHead>视频</TableHead>
                        <TableHead>作者</TableHead>
                        <TableHead className="text-right">时长</TableHead>
                        <TableHead className="text-right">
                          分辨率 / 大小
                        </TableHead>
                        <TableHead>状态</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {douyinQuery.data?.items.map((item) => (
                        <TableRow key={item.awemeId}>
                          <TableCell>
                            <Checkbox
                              aria-label={`选择视频 ${item.awemeId}`}
                              checked={selectedDouyinIds.includes(item.awemeId)}
                              onCheckedChange={() =>
                                toggleDouyinId(item.awemeId)
                              }
                            />
                          </TableCell>
                          <TableCell className="max-w-[280px]">
                            <div className="truncate font-medium">
                              {item.desc}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {item.awemeId}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {item.author}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatDuration(item.duration)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {item.width && item.height
                              ? `${item.width}×${item.height} · `
                              : ""}
                            {formatBytes(item.exportedSize)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                item.status === "exported"
                                  ? "secondary"
                                  : item.status === "failed"
                                    ? "destructive"
                                    : "outline"
                              }
                            >
                              {item.status === "exported"
                                ? "已导出"
                                : item.status === "failed"
                                  ? "失败"
                                  : "待导出"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              {item.exportedPath ? (
                                <a
                                  href={getMediaExportFileUrl(
                                    item.exportedPath
                                  )}
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  <Download className="size-3.5" />
                                  下载
                                </a>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="删除记录"
                                onClick={() => {
                                  setDeleteTarget(item)
                                  setDeleteLocalFile(false)
                                }}
                              >
                                <Trash2 className="size-4 text-muted-foreground" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 任务记录 Tab */}
        <TabsContent value="jobs" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">历史任务</CardTitle>
              <CardDescription>
                后台独立执行，刷新网页或切后台不会中断任务
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {jobsQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : (jobsQuery.data?.items.length ?? 0) === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>暂无任务记录</EmptyTitle>
                    <EmptyDescription>
                      发起扫描或导出后，这里会保留执行日志和结果。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                jobsQuery.data?.items.map((job) => {
                  const badge = JOB_STATUS_BADGES[job.status]
                  return (
                    <div key={job.id} className="rounded-lg border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">
                            {JOB_KIND_LABELS[job.kind]}
                          </span>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {job.progressTotal > 0 ? (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {job.progressCurrent}/{job.progressTotal}
                            </span>
                          ) : null}
                        </div>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatTime(job.startedAt)}
                          {job.finishedAt
                            ? ` → ${formatTime(job.finishedAt)}`
                            : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {job.message}
                      </p>
                      {job.hasScreenshot ? (
                        <div className="mt-2">
                          <a
                            href={getMediaExportJobScreenshotUrl(job.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block overflow-hidden rounded border"
                          >
                            <img
                              src={getMediaExportJobScreenshotUrl(job.id)}
                              alt="异常现场截图"
                              className="max-h-64 w-auto object-contain"
                            />
                          </a>
                        </div>
                      ) : null}
                      {job.logs.length > 0 ? (
                        <pre className="mt-2 max-h-36 overflow-auto rounded bg-muted p-2 text-xs">
                          {job.logs.slice(-15).join("\n")}
                        </pre>
                      ) : null}
                    </div>
                  )
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 导出设置 Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>导出设置</DialogTitle>
            <DialogDescription>
              配置默认保存目录、默认音质与手机自动化时的音量策略
            </DialogDescription>
          </DialogHeader>
          {draftSettings ? (
            <div className="flex flex-col gap-4 py-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="me-soda-dir">汽水音乐导出目录</Label>
                <Input
                  id="me-soda-dir"
                  value={draftSettings.sodaOutputDir}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      sodaOutputDir: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="me-dy-dir">抖音视频导出目录</Label>
                <Input
                  id="me-dy-dir"
                  value={draftSettings.douyinOutputDir}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      douyinOutputDir: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex items-center justify-between">
                <Label>默认音质</Label>
                <Select
                  value={draftSettings.sodaQuality}
                  onValueChange={(v) =>
                    setDraftSettings({
                      ...draftSettings,
                      sodaQuality: v as SodaQuality,
                    })
                  }
                >
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SODA_QUALITIES.map((q) => (
                      <SelectItem key={q} value={q}>
                        {SODA_QUALITY_LABELS[q]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between">
                <Label>自动化期间自动静音</Label>
                <Switch
                  checked={draftSettings.autoMute}
                  onCheckedChange={(checked) =>
                    setDraftSettings({ ...draftSettings, autoMute: checked })
                  }
                />
              </div>
              <div className="flex items-center justify-between">
                <Label>任务结束后恢复音量</Label>
                <Switch
                  checked={draftSettings.restoreVolume}
                  onCheckedChange={(checked) =>
                    setDraftSettings({
                      ...draftSettings,
                      restoreVolume: checked,
                    })
                  }
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!draftSettings || mutations.saveSettings.isPending}
              onClick={() => {
                if (!draftSettings) return
                mutations.saveSettings.mutate(draftSettings, {
                  onSuccess: () => setSettingsOpen(false),
                })
              }}
            >
              保存设置
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除抖音记录确认 AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这条抖音视频记录？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `${deleteTarget.author} - ${deleteTarget.desc}`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteTarget?.exportedPath ? (
            <div className="flex items-center gap-2 text-sm">
              <Checkbox
                id="me-dy-delete-file"
                checked={deleteLocalFile}
                onCheckedChange={(v) => setDeleteLocalFile(Boolean(v))}
              />
              <Label htmlFor="me-dy-delete-file" className="font-normal">
                同时删除本地已导出的 MP4 文件
              </Label>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!deleteTarget) return
                mutations.deleteDouyinItem.mutate({
                  awemeId: deleteTarget.awemeId,
                  deleteFile: deleteLocalFile,
                })
                setDeleteTarget(null)
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* 删除汽水歌单确认 AlertDialog */}
      <AlertDialog
        open={deletePlaylistTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) setDeletePlaylistTargets([])
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除 {deletePlaylistTargets.length} 个汽水歌单记录？
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletePlaylistTargets.join("、")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox
              id="me-soda-delete-files"
              checked={deletePlaylistFiles}
              onCheckedChange={(v) => setDeletePlaylistFiles(Boolean(v))}
            />
            <Label htmlFor="me-soda-delete-files" className="font-normal">
              同时删除本地对应的已导出歌单目录与音频文件
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const names = [...deletePlaylistTargets]
                mutations.deleteSodaPlaylists.mutate(
                  { names, deleteFiles: deletePlaylistFiles },
                  {
                    onSuccess: () => {
                      setSelectedPlaylists((prev) =>
                        prev.filter((item) => !names.includes(item))
                      )
                      if (
                        expandedPlaylist &&
                        names.includes(expandedPlaylist)
                      ) {
                        setExpandedPlaylist(null)
                        setSelectedTrackIds([])
                      }
                    },
                  }
                )
                setDeletePlaylistTargets([])
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
