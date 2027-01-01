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
import {
  type MediaExportSettings,
  SODA_QUALITIES,
  SODA_QUALITY_LABELS,
  type SodaQuality,
} from "@shared/api-contract"
import { getMediaExportFileUrl } from "@shared/client-api"
import { useQueryClient } from "@tanstack/react-query"
import {
  Download,
  FolderSync,
  ListMusic,
  Music2,
  Play,
  PlugZap,
  ScanLine,
  Settings2,
  Smartphone,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  mediaExportKeys,
  useMediaExportJobs,
  useMediaExportMutations,
  useMediaExportSodaPlaylists,
  useMediaExportSodaTracks,
  useMediaExportStatus,
} from "./queries"
import { ActiveJobCard, formatBytes, JobHistoryCard } from "./shared"

export const SodaExportPage = () => {
  const qc = useQueryClient()
  const statusQuery = useMediaExportStatus()
  const status = statusQuery.data
  const activeJob = status?.activeJob ?? null
  const hasActiveJob = Boolean(activeJob)

  const jobsQuery = useMediaExportJobs(hasActiveJob)
  const playlistsQuery = useMediaExportSodaPlaylists(hasActiveJob)
  const mutations = useMediaExportMutations()

  const [activeTab, setActiveTab] = useState("playlists")
  const [selectedDevice, setSelectedDevice] = useState("")
  const [connectAddr, setConnectAddr] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draftSettings, setDraftSettings] =
    useState<MediaExportSettings | null>(null)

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

  const sodaJobs = useMemo(
    () =>
      (jobsQuery.data?.items ?? []).filter((job) =>
        job.kind.startsWith("soda_")
      ),
    [jobsQuery.data?.items]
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

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="汽水音乐导出"
        description="驱动已连接的 Android 设备自动扫描汽水音乐歌单，批量勾选导出到本地并随时下载"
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

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="size-4 text-muted-foreground" />
              <CardTitle className="text-base">Android 设备与环境</CardTitle>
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
                  已导出 {status.summary.sodaExported}/
                  {status.summary.sodaTracks}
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

      {activeJob ? (
        <ActiveJobCard
          job={activeJob}
          cancelling={mutations.cancelJob.isPending}
          onCancel={(id) => mutations.cancelJob.mutate(id)}
        />
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2 md:w-fit">
          <TabsTrigger value="playlists" className="gap-1.5">
            <Music2 className="size-4" />
            歌单管理
          </TabsTrigger>
          <TabsTrigger value="jobs" className="gap-1.5">
            <ListMusic className="size-4" />
            任务记录
          </TabsTrigger>
        </TabsList>

        <TabsContent value="playlists" className="mt-4 flex flex-col gap-4">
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

        <TabsContent value="jobs" className="mt-4">
          <JobHistoryCard jobs={sodaJobs} loading={jobsQuery.isLoading} />
        </TabsContent>
      </Tabs>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>汽水导出设置</DialogTitle>
            <DialogDescription>
              配置默认保存目录、音质与手机自动化时的音量策略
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
