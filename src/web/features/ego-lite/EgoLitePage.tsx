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
import type { EgoLiteProfile, EgoLiteSpace } from "@shared/api-contract"
import { useQueryClient } from "@tanstack/react-query"
import {
  Download,
  ExternalLink,
  Globe,
  Layers,
  Plus,
  Trash2,
  Users,
} from "lucide-react"
import { useState } from "react"
import {
  egoLiteKeys,
  useEgoLiteImportSources,
  useEgoLiteMutations,
  useEgoLiteStatus,
} from "./queries"

const SPACE_STATE_BADGE: Record<
  string,
  { label: string; variant: "default" | "secondary" | "outline" }
> = {
  ready: { label: "就绪", variant: "secondary" },
  finished: { label: "已结束", variant: "outline" },
  user_control: { label: "用户控制中", variant: "default" },
}

export const EgoLitePage = () => {
  const qc = useQueryClient()
  const statusQuery = useEgoLiteStatus()
  const status = statusQuery.data
  const mutations = useEgoLiteMutations()

  const [activeTab, setActiveTab] = useState("profiles")
  const [importLoaded, setImportLoaded] = useState(false)
  const importSourcesQuery = useEgoLiteImportSources(importLoaded)

  const [createOpen, setCreateOpen] = useState(false)
  const [newProfileName, setNewProfileName] = useState("")

  const [openSpaceDialog, setOpenSpaceDialog] = useState(false)
  const [spaceName, setSpaceName] = useState("")
  const [spaceProfileId, setSpaceProfileId] = useState("Default")
  const [spaceUrl, setSpaceUrl] = useState("")

  const [closeTarget, setCloseTarget] = useState<EgoLiteSpace | null>(null)
  const [deleteProfileTarget, setDeleteProfileTarget] =
    useState<EgoLiteProfile | null>(null)
  const [importConfirm, setImportConfirm] = useState<{
    browser: string
    browserLabel: string
    profileDirName: string
    displayName: string
  } | null>(null)

  const openNewSpaceModal = (presetProfileId?: string, presetName?: string) => {
    setSpaceProfileId(presetProfileId ?? status?.profiles[0]?.id ?? "Default")
    setSpaceName(presetName ?? "")
    setSpaceUrl("")
    setOpenSpaceDialog(true)
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="Ego Lite"
        description="统一管理 Ego Lite 浏览器、隔离 Profile 与任务空间（TaskSpace），供抖音导出等模块共享调用"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!status?.available}
              onClick={() => openNewSpaceModal()}
            >
              <ExternalLink className="size-4" />
              打开任务空间
            </Button>
            <RefreshButton
              loading={statusQuery.isFetching}
              onRefresh={() =>
                void qc.invalidateQueries({ queryKey: egoLiteKeys.all })
              }
            />
          </div>
        }
      />

      {/* 状态总览 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="size-4 text-muted-foreground" />
              <CardTitle className="text-base">运行环境</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={status?.available ? "secondary" : "destructive"}>
                {status?.available ? "CLI 就绪" : "不可用"}
              </Badge>
              {status?.version.egoBrowser ? (
                <Badge variant="outline">
                  ego-browser {status.version.egoBrowser}
                </Badge>
              ) : null}
              {status?.version.chromium ? (
                <Badge variant="outline">
                  Chromium {status.version.chromium}
                </Badge>
              ) : null}
              {status?.version.node ? (
                <Badge variant="outline">Node {status.version.node}</Badge>
              ) : null}
            </div>
          </div>
          <CardDescription>
            {status?.binaryPath
              ? `CLI 路径：${status.binaryPath}`
              : "未检测到本机 ego-browser 可执行文件"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {statusQuery.isLoading ? (
            <Skeleton className="h-12 w-full" />
          ) : status?.error ? (
            <Alert variant="destructive">
              <AlertTitle>无法读取 Ego Lite 状态</AlertTitle>
              <AlertDescription>{status.error}</AlertDescription>
            </Alert>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">
                  隔离 Profile
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">
                  {status?.profiles.length ?? 0}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">
                  当前 TaskSpace
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">
                  {status?.spaces.length ?? 0}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">
                  Agent 托管空间
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">
                  {status?.spaces.filter((s) => s.ownership !== "user")
                    .length ?? 0}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2 md:w-fit">
          <TabsTrigger value="profiles" className="gap-1.5">
            <Users className="size-4" />
            Profile 管理
          </TabsTrigger>
          <TabsTrigger value="spaces" className="gap-1.5">
            <Layers className="size-4" />
            任务空间
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profiles" className="mt-4 flex flex-col gap-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">已存在的 Profile</CardTitle>
                  <CardDescription>
                    不同 Profile 之间 Cookie / LocalStorage 完全隔离；同一
                    Profile 下的多个 TaskSpace 共享登录态。
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={
                    !status?.available || mutations.createProfile.isPending
                  }
                  onClick={() => {
                    setNewProfileName("")
                    setCreateOpen(true)
                  }}
                >
                  <Plus className="size-4" />
                  新建 Profile
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {statusQuery.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : (status?.profiles.length ?? 0) === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>未检测到 Profile</EmptyTitle>
                    <EmptyDescription>
                      确认 Ego Lite 已安装后，点击「新建 Profile」创建。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>名称</TableHead>
                        <TableHead>Profile ID</TableHead>
                        <TableHead>类型</TableHead>
                        <TableHead className="text-right">关联空间</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {status?.profiles.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium">
                            {p.name}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {p.id}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={p.isDefault ? "secondary" : "outline"}
                            >
                              {p.isDefault ? "默认" : "独立隔离"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {p.spaceCount}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openNewSpaceModal(p.id)}
                              >
                                <ExternalLink className="size-3.5" />
                                打开空间
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`删除 Profile ${p.name}`}
                                disabled={
                                  p.isDefault ||
                                  mutations.deleteProfile.isPending
                                }
                                onClick={() => setDeleteProfileTarget(p)}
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

          {/* 从本机浏览器增量导入 */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    从本机浏览器增量导入
                  </CardTitle>
                  <CardDescription>
                    调用 ego-browser import --no-default 增量新增，不重启 Ego
                    Lite、不覆盖已有 Profile。
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!status?.available || importSourcesQuery.isFetching}
                  onClick={() => {
                    if (!importLoaded) {
                      setImportLoaded(true)
                    } else {
                      void importSourcesQuery.refetch()
                    }
                  }}
                >
                  <Download className="size-4" />
                  {importLoaded ? "重新检测" : "检测可导入浏览器"}
                </Button>
              </div>
            </CardHeader>
            {importLoaded ? (
              <CardContent className="flex flex-col gap-3">
                {importSourcesQuery.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : importSourcesQuery.isError ? (
                  <Alert variant="destructive">
                    <AlertTitle>检测失败</AlertTitle>
                    <AlertDescription>
                      无法读取本机浏览器 Profile 列表。
                    </AlertDescription>
                  </Alert>
                ) : (importSourcesQuery.data?.sources.length ?? 0) === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>未检测到可导入的浏览器</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  importSourcesQuery.data?.sources.map((src) => (
                    <div
                      key={src.browserSource}
                      className="rounded-lg border p-3"
                    >
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="font-medium">{src.displayName}</span>
                        {src.sourceVersion ? (
                          <Badge variant="outline">v{src.sourceVersion}</Badge>
                        ) : null}
                        {src.isDefaultBrowser ? (
                          <Badge variant="secondary">系统默认</Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {src.profiles.map((prof) => (
                          <Button
                            key={`${src.browserSource}-${prof.dirName}`}
                            variant="outline"
                            size="sm"
                            disabled={mutations.importProfile.isPending}
                            onClick={() =>
                              setImportConfirm({
                                browser: src.browserSource,
                                browserLabel: src.displayName,
                                profileDirName: prof.dirName,
                                displayName: prof.displayName,
                              })
                            }
                          >
                            <Download className="size-3.5" />
                            {prof.displayName}（{prof.dirName}）
                            {prof.email ? ` · ${prof.email}` : ""}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>
        </TabsContent>

        <TabsContent value="spaces" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">TaskSpace 列表</CardTitle>
              <CardDescription>
                每个业务模块使用独立的 TaskSpace
                名称隔离标签页与控制权，支持跨重启复用。
              </CardDescription>
            </CardHeader>
            <CardContent>
              {statusQuery.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : (status?.spaces.length ?? 0) === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>当前没有活动任务空间</EmptyTitle>
                    <EmptyDescription>
                      点击右上角「打开任务空间」或在抖音导出等业务页触发后会自动创建。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>空间名称</TableHead>
                        <TableHead>绑定 Profile</TableHead>
                        <TableHead>归属 / 状态</TableHead>
                        <TableHead>最近标签页</TableHead>
                        <TableHead className="text-right">操作</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {status?.spaces.map((sp) => {
                        const stateInfo = sp.state
                          ? (SPACE_STATE_BADGE[sp.state] ?? {
                              label: sp.state,
                              variant: "outline" as const,
                            })
                          : null
                        const isUserOwned = sp.ownership === "user"
                        return (
                          <TableRow key={sp.id}>
                            <TableCell className="max-w-[260px]">
                              <div className="truncate font-medium">
                                {sp.name || `#${sp.id}`}
                              </div>
                              <div className="text-xs text-muted-foreground tabular-nums">
                                ID {sp.id}
                              </div>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <span className="text-sm">
                                {sp.profileName ?? sp.profileId}
                              </span>
                              <div className="font-mono text-xs text-muted-foreground">
                                {sp.profileId}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1.5">
                                <Badge variant="outline">
                                  {isUserOwned ? "用户" : "Agent"}
                                </Badge>
                                {stateInfo ? (
                                  <Badge variant={stateInfo.variant}>
                                    {stateInfo.label}
                                  </Badge>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell className="max-w-[280px] truncate text-xs text-muted-foreground">
                              {sp.recentTabTitles.join(" · ") || "-"}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={
                                    sp.state === "user_control" ||
                                    mutations.openSpace.isPending
                                  }
                                  onClick={() =>
                                    mutations.openSpace.mutate({
                                      name: sp.name,
                                      profileId: sp.profileId,
                                    })
                                  }
                                >
                                  复用
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`关闭空间 ${sp.name || sp.id}`}
                                  disabled={
                                    isUserOwned ||
                                    sp.state === "user_control" ||
                                    mutations.closeSpace.isPending
                                  }
                                  onClick={() => setCloseTarget(sp)}
                                >
                                  <Trash2 className="size-4 text-muted-foreground" />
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
      </Tabs>

      {/* 新建隔离 Profile */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建隔离 Profile</DialogTitle>
            <DialogDescription>
              调用原生 ego.createProfile() 创建全新隔离的 Ego Lite
              Profile，不重启浏览器、不影响现有账号，且支持后续直接通过 CLI
              删除。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5 py-2">
            <Label htmlFor="ego-new-profile-name">Profile 名称</Label>
            <Input
              id="ego-new-profile-name"
              placeholder="例如 Work、Shop、Test"
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              disabled={
                !newProfileName.trim() || mutations.createProfile.isPending
              }
              onClick={() => {
                mutations.createProfile.mutate(
                  { name: newProfileName.trim() },
                  { onSuccess: () => setCreateOpen(false) }
                )
              }}
            >
              {mutations.createProfile.isPending ? "创建中…" : "创建 Profile"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建/打开任务空间 */}
      <Dialog open={openSpaceDialog} onOpenChange={setOpenSpaceDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>打开 TaskSpace</DialogTitle>
            <DialogDescription>
              指定空间名称与绑定 Profile；若空间已存在则直接复用。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ego-space-name">空间名称</Label>
              <Input
                id="ego-space-name"
                placeholder="例如 hostdeck:manual:test"
                value={spaceName}
                onChange={(e) => setSpaceName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ego-space-profile">绑定 Profile</Label>
              <Select
                value={spaceProfileId}
                onValueChange={(v) => {
                  if (v) setSpaceProfileId(v)
                }}
              >
                <SelectTrigger id="ego-space-profile">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(status?.profiles ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}（{p.id}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ego-space-url">初始 URL（可选）</Label>
              <Input
                id="ego-space-url"
                placeholder="https://example.com"
                value={spaceUrl}
                onChange={(e) => setSpaceUrl(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenSpaceDialog(false)}>
              取消
            </Button>
            <Button
              disabled={
                !spaceName.trim() ||
                !spaceProfileId ||
                mutations.openSpace.isPending
              }
              onClick={() => {
                mutations.openSpace.mutate(
                  {
                    name: spaceName.trim(),
                    profileId: spaceProfileId,
                    url: spaceUrl.trim() || undefined,
                  },
                  { onSuccess: () => setOpenSpaceDialog(false) }
                )
              }}
            >
              打开空间
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 导入 Profile 确认 */}
      <AlertDialog
        open={Boolean(importConfirm)}
        onOpenChange={(open) => {
          if (!open) setImportConfirm(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>增量导入浏览器 Profile？</AlertDialogTitle>
            <AlertDialogDescription>
              {importConfirm
                ? `将从 ${importConfirm.browserLabel} 导入「${importConfirm.displayName}（${importConfirm.profileDirName}）」为新的 Ego Lite Profile，不影响已有账号，也不会修改系统默认浏览器。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!importConfirm) return
                mutations.importProfile.mutate({
                  browser: importConfirm.browser,
                  profileDirName: importConfirm.profileDirName,
                })
                setImportConfirm(null)
              }}
            >
              开始导入
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 删除 Profile 确认 */}
      <AlertDialog
        open={Boolean(deleteProfileTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteProfileTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这个 Profile？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteProfileTarget
                ? `将删除隔离 Profile「${deleteProfileTarget.name}（${deleteProfileTarget.id}）」及其 Cookie 与本地数据。${deleteProfileTarget.spaceCount > 0 ? `当前有 ${deleteProfileTarget.spaceCount} 个关联任务空间。` : ""}注意：仅由原生 ego.createProfile() 创建的 Profile 支持通过 CLI 删除。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!deleteProfileTarget) return
                mutations.deleteProfile.mutate(deleteProfileTarget.id)
                setDeleteProfileTarget(null)
              }}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 关闭 TaskSpace 确认 */}
      <AlertDialog
        open={Boolean(closeTarget)}
        onOpenChange={(open) => {
          if (!open) setCloseTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>关闭这个任务空间？</AlertDialogTitle>
            <AlertDialogDescription>
              {closeTarget
                ? `将关闭 Agent 托管空间「${closeTarget.name || closeTarget.id}」内由 Agent 打开的标签页。Profile 本身的登录态不会受到影响。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!closeTarget) return
                mutations.closeSpace.mutate({
                  idOrName: closeTarget.id,
                })
                setCloseTarget(null)
              }}
            >
              确认关闭
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
