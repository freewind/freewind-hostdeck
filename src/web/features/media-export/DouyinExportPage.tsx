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
import type {
  MediaExportDouyinItem,
  MediaExportSettings,
} from "@shared/api-contract"
import { getMediaExportFileUrl } from "@shared/client-api"
import { useQueryClient } from "@tanstack/react-query"
import {
  Download,
  ExternalLink,
  FolderSync,
  Globe,
  Link2,
  ListMusic,
  Plus,
  ScanLine,
  Settings2,
  ShieldCheck,
  Trash2,
  Video,
} from "lucide-react"
import { useMemo, useState } from "react"
import {
  mediaExportKeys,
  useDouyinBrowserStatus,
  useMediaExportDouyinItems,
  useMediaExportJobs,
  useMediaExportMutations,
  useMediaExportStatus,
} from "./queries"
import {
  ActiveJobCard,
  formatBytes,
  formatDuration,
  JobHistoryCard,
} from "./shared"

export const DouyinExportPage = () => {
  const qc = useQueryClient()
  const statusQuery = useMediaExportStatus()
  const browserQuery = useDouyinBrowserStatus()
  const status = statusQuery.data
  const browser = browserQuery.data
  const activeJob = status?.activeJob ?? null
  const hasActiveJob = Boolean(activeJob)

  const jobsQuery = useMediaExportJobs(hasActiveJob)
  const mutations = useMediaExportMutations()

  const [activeTab, setActiveTab] = useState("items")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [createProfileOpen, setCreateProfileOpen] = useState(false)
  const [newProfileName, setNewProfileName] = useState("Douyin")
  const [draftSettings, setDraftSettings] =
    useState<MediaExportSettings | null>(null)

  const [douyinFilter, setDouyinFilter] = useState<
    "all" | "pending" | "exported" | "failed"
  >("all")
  const [douyinSearch, setDouyinSearch] = useState("")
  const [douyinScanLimit, setDouyinScanLimit] = useState("20")
  const [linkText, setLinkText] = useState("")
  const [selectedDouyinIds, setSelectedDouyinIds] = useState<string[]>([])
  const [deleteTarget, setDeleteTarget] =
    useState<MediaExportDouyinItem | null>(null)
  const [deleteLocalFile, setDeleteLocalFile] = useState(false)

  const douyinQuery = useMediaExportDouyinItems(
    { status: douyinFilter, q: douyinSearch.trim() || undefined },
    hasActiveJob
  )

  const douyinJobs = useMemo(
    () =>
      (jobsQuery.data?.items ?? []).filter((job) =>
        job.kind.startsWith("douyin_")
      ),
    [jobsQuery.data?.items]
  )

  const configuredProfileId =
    browser?.configuredProfileId ??
    status?.settings.douyinEgoProfileId ??
    "Default"

  const loginCheckResult = mutations.checkBrowser.data

  const openSettings = () => {
    if (!status) return
    setDraftSettings({ ...status.settings })
    setSettingsOpen(true)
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

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="抖音收藏导出"
        description="使用 Ego Lite 中指定的浏览器 Profile 复用登录态，直接通过浏览器扫描并下载收藏视频"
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
              loading={statusQuery.isFetching || browserQuery.isFetching}
              onRefresh={() =>
                void qc.invalidateQueries({ queryKey: mediaExportKeys.all })
              }
            />
          </div>
        }
      />

      {/* Ego Lite 浏览器与 Profile */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="size-4 text-muted-foreground" />
              <CardTitle className="text-base">
                Ego Lite 浏览器与 Profile
              </CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={browser?.available ? "secondary" : "destructive"}>
                Ego Lite {browser?.available ? "就绪" : "不可用"}
              </Badge>
              {browser?.activeSpace ? (
                <Badge variant="outline">
                  空间：{browser.activeSpace.name}
                </Badge>
              ) : null}
              {loginCheckResult ? (
                <Badge
                  variant={loginCheckResult.loggedIn ? "secondary" : "outline"}
                >
                  {loginCheckResult.loggedIn
                    ? `已登录${loginCheckResult.nickname ? ` · ${loginCheckResult.nickname}` : ""}`
                    : "未登录"}
                </Badge>
              ) : null}
              {status ? (
                <Badge variant="outline">
                  已导出 {status.summary.douyinExported}/
                  {status.summary.douyinItems}
                </Badge>
              ) : null}
            </div>
          </div>
          <CardDescription>
            登录态随所选 Ego Lite Profile 持久保存，重启 HostDeck
            或浏览器后无需重新登录。不同 Profile 之间 Cookie
            完全隔离，可直接点击「新建 Profile」创建专属环境。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {browserQuery.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Label
                  htmlFor="dy-ego-profile"
                  className="whitespace-nowrap text-xs text-muted-foreground"
                >
                  浏览器 Profile
                </Label>
                <Select
                  value={configuredProfileId}
                  disabled={
                    !browser?.available ||
                    browser.profiles.length === 0 ||
                    mutations.saveSettings.isPending
                  }
                  onValueChange={(val) => {
                    if (!val) return
                    mutations.saveSettings.mutate({ douyinEgoProfileId: val })
                  }}
                >
                  <SelectTrigger id="dy-ego-profile" className="w-64">
                    <SelectValue placeholder="选择 Ego Lite Profile" />
                  </SelectTrigger>
                  <SelectContent>
                    {(browser?.profiles ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}（{p.id}）{p.isDefault ? " · 默认" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">
                  空间标识：
                  {browser?.spaceName ??
                    `hostdeck:douyin:${configuredProfileId}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !browser?.available || mutations.createProfile.isPending
                  }
                  onClick={() => {
                    setNewProfileName("Douyin")
                    setCreateProfileOpen(true)
                  }}
                >
                  <Plus className="size-4" />
                  新建 Profile
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    !browser?.available || mutations.checkBrowser.isPending
                  }
                  onClick={() => mutations.checkBrowser.mutate()}
                >
                  <ShieldCheck className="size-4" />
                  检测登录态
                </Button>
                <Button
                  size="sm"
                  disabled={
                    !browser?.available || mutations.openBrowser.isPending
                  }
                  onClick={() => mutations.openBrowser.mutate()}
                >
                  <ExternalLink className="size-4" />
                  打开浏览器登录
                </Button>
              </div>
            </div>
          )}

          {browser?.error ? (
            <Alert variant="destructive">
              <AlertTitle>Ego Lite 状态异常</AlertTitle>
              <AlertDescription>{browser.error}</AlertDescription>
            </Alert>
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
          <TabsTrigger value="items" className="gap-1.5">
            <Video className="size-4" />
            收藏视频
          </TabsTrigger>
          <TabsTrigger value="jobs" className="gap-1.5">
            <ListMusic className="size-4" />
            任务记录
          </TabsTrigger>
        </TabsList>

        <TabsContent value="items" className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  从 Ego Lite 扫描收藏
                </CardTitle>
                <CardDescription>
                  在绑定的浏览器 Profile
                  中打开「我的收藏」，拦截页面响应并自动滚动加载
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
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
                <Button
                  disabled={
                    !browser?.available ||
                    hasActiveJob ||
                    mutations.scanDouyin.isPending
                  }
                  onClick={() =>
                    mutations.scanDouyin.mutate({
                      limit: Number.parseInt(douyinScanLimit, 10) || 0,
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
                  支持一次粘贴多条 v.douyin.com 链接或视频
                  ID，解析后统一用浏览器下载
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
                    !browser?.available ||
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
                  用浏览器下载已选（{selectedDouyinIds.length}）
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
                      点击「同步本地文件」导入已有 MP4，或通过 Ego Lite
                      扫描/粘贴链接添加。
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

        <TabsContent value="jobs" className="mt-4">
          <JobHistoryCard jobs={douyinJobs} loading={jobsQuery.isLoading} />
        </TabsContent>
      </Tabs>

      <Dialog open={createProfileOpen} onOpenChange={setCreateProfileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建隔离 Ego Lite Profile</DialogTitle>
            <DialogDescription>
              通过 CLI 增量添加一个全新干净的浏览器 Profile（不重启 Ego
              Lite，不影响现有 Default 账号），创建后自动绑定给抖音收藏导出。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5 py-2">
            <Label htmlFor="me-dy-new-profile-name">Profile 名称</Label>
            <Input
              id="me-dy-new-profile-name"
              placeholder="例如 Douyin"
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCreateProfileOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={
                !newProfileName.trim() || mutations.createProfile.isPending
              }
              onClick={() => {
                mutations.createProfile.mutate(
                  { name: newProfileName.trim() },
                  { onSuccess: () => setCreateProfileOpen(false) }
                )
              }}
            >
              创建并绑定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>抖音导出设置</DialogTitle>
            <DialogDescription>
              配置视频保存目录与复用的 Ego Lite 浏览器 Profile
            </DialogDescription>
          </DialogHeader>
          {draftSettings ? (
            <div className="flex flex-col gap-4 py-2">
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
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="me-dy-profile-id">Ego Lite Profile ID</Label>
                <Input
                  id="me-dy-profile-id"
                  value={draftSettings.douyinEgoProfileId}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      douyinEgoProfileId: e.target.value,
                    })
                  }
                />
                <p className="text-xs text-muted-foreground">
                  需与 Ego Lite 中已存在的 Profile ID 一致（如 Default 或新建的
                  Profile 目录名），登录态会随该 Profile 长期保存。
                </p>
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
    </div>
  )
}
