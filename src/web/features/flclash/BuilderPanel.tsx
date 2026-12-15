import type {
  FlClashProfile,
  FlClashProfilePreview,
  FlClashProxyGroup,
  FlClashSubscription,
} from "@shared/api-contract"
import { describeError, formatTimestamp } from "@shared/format"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import {
  CheckCircle2,
  Download,
  Eye,
  Layers,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/registry-reui/bases/base/reui/alert"
import { Badge } from "@/registry-reui/bases/base/reui/badge"
import {
  ProfileFormDialog,
  ProfilePreviewDialog,
  ProxyGroupFormDialog,
  SubscriptionFormDialog,
} from "./BuilderDialogs"
import {
  useApplyFlClashProfile,
  useDeleteFlClashProfile,
  useDeleteFlClashProxyGroup,
  useDeleteFlClashSubscription,
  useFlClashBuilderQuery,
  useImportFlClashBuilderRuntime,
  usePreviewFlClashProfile,
} from "./queries"

export const BuilderPanel = (props: { onOpenRuleSets: () => void }) => {
  const query = useFlClashBuilderQuery()
  const importRuntime = useImportFlClashBuilderRuntime()
  const deleteSub = useDeleteFlClashSubscription()
  const deleteGroup = useDeleteFlClashProxyGroup()
  const deleteProfile = useDeleteFlClashProfile()
  const previewProfile = usePreviewFlClashProfile()
  const applyProfile = useApplyFlClashProfile()

  const [subDialogOpen, setSubDialogOpen] = useState(false)
  const [editingSub, setEditingSub] = useState<FlClashSubscription | null>(null)
  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<FlClashProxyGroup | null>(
    null
  )
  const [profileDialogOpen, setProfileDialogOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<FlClashProfile | null>(
    null
  )
  const [previewData, setPreviewData] = useState<FlClashProfilePreview | null>(
    null
  )

  const [confirmApply, setConfirmApply] = useState<FlClashProfile | null>(null)
  const [confirmDeleteSub, setConfirmDeleteSub] =
    useState<FlClashSubscription | null>(null)
  const [confirmDeleteGroup, setConfirmDeleteGroup] =
    useState<FlClashProxyGroup | null>(null)
  const [confirmDeleteProfile, setConfirmDeleteProfile] =
    useState<FlClashProfile | null>(null)
  const [confirmReimport, setConfirmReimport] = useState(false)

  const applySubmit = useDialogSubmit(
    () => setConfirmApply(null),
    applyProfile.isPending
  )
  const deleteSubSubmit = useDialogSubmit(
    () => setConfirmDeleteSub(null),
    deleteSub.isPending
  )
  const deleteGroupSubmit = useDialogSubmit(
    () => setConfirmDeleteGroup(null),
    deleteGroup.isPending
  )
  const deleteProfileSubmit = useDialogSubmit(
    () => setConfirmDeleteProfile(null),
    deleteProfile.isPending
  )
  const reimportSubmit = useDialogSubmit(
    () => setConfirmReimport(false),
    importRuntime.isPending
  )

  const data = query.data

  const runImport = async () => {
    if (importRuntime.isPending) return
    try {
      const res = await importRuntime.mutateAsync()
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleImportClick = () => {
    if (
      data &&
      (data.subscriptions.length > 0 ||
        data.proxyGroups.length > 0 ||
        data.profiles.length > 0)
    ) {
      setConfirmReimport(true)
      return
    }
    void runImport()
  }

  const openPreview = async (id: string) => {
    if (previewProfile.isPending) return
    try {
      const res = await previewProfile.mutateAsync(id)
      setPreviewData(res)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const runApply = () =>
    void applySubmit.submit(async () => {
      if (!confirmApply) return false
      const res = await applyProfile.mutateAsync(confirmApply.id)
      if (res.reloaded) {
        toast.success(res.message)
      } else {
        toast.warning(res.message)
      }
      return true
    })

  if (query.isLoading) {
    return (
      <p className="text-sm text-muted-foreground">正在加载配置组装积木…</p>
    )
  }

  if (query.isError || !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>无法加载配置组装数据</AlertTitle>
        <AlertDescription>
          {query.error ? describeError(query.error) : "未知错误"}
        </AlertDescription>
      </Alert>
    )
  }

  const activeProfile =
    data.profiles.find((p) => p.id === data.activeProfileId) ?? null
  const isEmpty =
    data.subscriptions.length === 0 &&
    data.proxyGroups.length === 0 &&
    data.profiles.length === 0

  return (
    <section className="space-y-4" aria-label="可插拔配置组装与方案切换">
      <Card size="sm" className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-1.5">
                <Layers aria-hidden="true" className="size-4" />
                可插拔配置组装与切换
              </CardTitle>
              <Badge variant={data.writable ? "default" : "secondary"}>
                {data.writable
                  ? "Mihomo 宿主（支持写回热重载）"
                  : "FlClash 桌面端（只读模式）"}
              </Badge>
              {activeProfile ? (
                <Badge variant="outline">
                  {`当前方案：${activeProfile.name}`}
                </Badge>
              ) : null}
            </div>
            <CardDescription>
              把「订阅源」「自定义代理组」「规则集」拆成独立积木再按需组装成方案。切换启用后自动备份并热重载路由器{" "}
              <code className="text-xs">{data.configPath}</code>
              ，局域网统一出口会自动跟随新配置生效。
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={props.onOpenRuleSets}>
              管理规则集（{data.ruleSets.length}）
            </Button>
            <ActionButton
              variant={isEmpty ? "default" : "outline"}
              size="sm"
              busy={importRuntime.isPending}
              busyLabel="导入中…"
              onClick={handleImportClick}
            >
              <Download aria-hidden="true" />
              从运行配置导入
            </ActionButton>
          </div>
        </CardHeader>
        {data.lastAppliedAt || data.lastBackupPath ? (
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {data.lastAppliedAt
              ? `上次应用：${formatTimestamp(data.lastAppliedAt)}`
              : null}
            {data.lastBackupPath ? ` · 最近备份：${data.lastBackupPath}` : null}
          </CardContent>
        ) : null}
      </Card>

      {!data.writable ? (
        <Alert>
          <AlertTitle>桌面端仅支持组装与预览</AlertTitle>
          <AlertDescription className="text-xs">
            当前检测到 FlClash 桌面端运行环境，客户端会自行覆写 config.yaml；
            你可以在此编辑积木与预览 YAML，但「写入并热重载」仅对路由器纯 Mihomo
            宿主机开放。
          </AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="profiles">
        <TabsList className="flex-wrap">
          <TabsTrigger value="profiles">
            {`组装方案（${data.profiles.length}）`}
          </TabsTrigger>
          <TabsTrigger value="subscriptions">
            {`托管订阅（${data.subscriptions.length}）`}
          </TabsTrigger>
          <TabsTrigger value="groups">
            {`自定义代理组（${data.proxyGroups.length}）`}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profiles" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              每个方案自由勾选所需订阅、代理组和规则集优先级；启用后立刻写入并热重载
              Mihomo。
            </p>
            <Button
              size="sm"
              onClick={() => {
                setEditingProfile(null)
                setProfileDialogOpen(true)
              }}
            >
              <Plus aria-hidden="true" />
              新建方案
            </Button>
          </div>

          {data.profiles.length === 0 ? (
            <Card size="sm">
              <CardContent className="space-y-2 py-6 text-center text-sm text-muted-foreground">
                <p>还没有任何组装方案。</p>
                <p className="text-xs">
                  建议先点击上方「从运行配置导入」，把现有订阅、代理组和规则自动拆成可编辑积木。
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {data.profiles.map((profile) => {
                const isActive = data.activeProfileId === profile.id
                return (
                  <Card
                    key={profile.id}
                    size="sm"
                    className={
                      isActive ? "border-primary/60 bg-primary/[0.02]" : ""
                    }
                  >
                    <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="truncate text-base">
                            {profile.name}
                          </CardTitle>
                          {isActive ? (
                            <Badge variant="default" className="gap-1">
                              <CheckCircle2
                                aria-hidden="true"
                                className="size-3"
                              />
                              当前启用
                            </Badge>
                          ) : null}
                        </div>
                        <CardDescription className="truncate font-mono text-xs">
                          {profile.id}
                          {profile.description
                            ? ` · ${profile.description}`
                            : ""}
                        </CardDescription>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline">
                          {`${profile.subscriptionIds.length} 订阅`}
                        </Badge>
                        <Badge variant="outline">
                          {`${profile.proxyGroupNames.length} 代理组`}
                        </Badge>
                        <Badge variant="outline">
                          {`${profile.ruleSetBindings.length} 规则集`}
                        </Badge>
                        <Badge variant="secondary">
                          {`兜底：${profile.matchTarget}`}
                        </Badge>
                      </div>
                      {profile.lastAppliedAt ? (
                        <p className="text-muted-foreground">
                          {`最近启用：${formatTimestamp(profile.lastAppliedAt)}`}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={isActive ? "outline" : "default"}
                          disabled={!data.writable || applyProfile.isPending}
                          onClick={() => setConfirmApply(profile)}
                        >
                          <Play aria-hidden="true" />
                          {isActive ? "重新写入热重载" : "启用并热重载"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={previewProfile.isPending}
                          onClick={() => openPreview(profile.id)}
                        >
                          <Eye aria-hidden="true" />
                          预览 YAML
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingProfile(profile)
                            setProfileDialogOpen(true)
                          }}
                        >
                          <Pencil aria-hidden="true" />
                          编辑
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`删除方案 ${profile.name}`}
                          onClick={() => setConfirmDeleteProfile(profile)}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="subscriptions" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              管理机场订阅
              URL、自动拉取间隔与过滤正则；删除或重命名会自动同步到引用它的代理组与方案。
            </p>
            <Button
              size="sm"
              onClick={() => {
                setEditingSub(null)
                setSubDialogOpen(true)
              }}
            >
              <Plus aria-hidden="true" />
              新增订阅
            </Button>
          </div>

          {data.subscriptions.length === 0 ? (
            <Card size="sm">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
                暂无托管订阅，请点击「新增订阅」或「从运行配置导入」。
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {data.subscriptions.map((sub) => (
                <Card key={sub.id} size="sm">
                  <CardContent className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{sub.id}</span>
                        <Badge variant="outline">{`每 ${sub.interval}s`}</Badge>
                        {sub.healthCheckEnabled ? (
                          <Badge variant="secondary">健康检查</Badge>
                        ) : null}
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {sub.url}
                      </p>
                      {sub.filter || sub.excludeFilter ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {sub.filter ? `保留：${sub.filter} ` : ""}
                          {sub.excludeFilter
                            ? `排除：${sub.excludeFilter}`
                            : ""}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingSub(sub)
                          setSubDialogOpen(true)
                        }}
                      >
                        <Pencil aria-hidden="true" />
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`删除订阅 ${sub.id}`}
                        onClick={() => setConfirmDeleteSub(sub)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="groups" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              自定义 url-test / select / fallback / load-balance
              代理组，按地区或用途筛选机场节点。
            </p>
            <Button
              size="sm"
              onClick={() => {
                setEditingGroup(null)
                setGroupDialogOpen(true)
              }}
            >
              <Plus aria-hidden="true" />
              新增代理组
            </Button>
          </div>

          {data.proxyGroups.length === 0 ? (
            <Card size="sm">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
                暂无自定义代理组，请点击「新增代理组」或「从运行配置导入」。
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {data.proxyGroups.map((group) => (
                <Card key={group.name} size="sm">
                  <CardContent className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">
                          {group.name}
                        </span>
                        <Badge variant="outline">{group.type}</Badge>
                        {group.type !== "select" ? (
                          <span className="text-xs text-muted-foreground">
                            {`每 ${group.interval}s${group.tolerance !== null ? ` · 容差 ${group.tolerance}ms` : ""}`}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {group.use.map((u) => (
                          <Badge
                            key={u}
                            variant="secondary"
                            className="text-xs"
                          >
                            {u}
                          </Badge>
                        ))}
                        {group.proxies.map((p) => (
                          <Badge key={p} variant="outline" className="text-xs">
                            {p}
                          </Badge>
                        ))}
                      </div>
                      {group.filter ? (
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {`filter: ${group.filter}`}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingGroup(group)
                          setGroupDialogOpen(true)
                        }}
                      >
                        <Pencil aria-hidden="true" />
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`删除代理组 ${group.name}`}
                        onClick={() => setConfirmDeleteGroup(group)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <SubscriptionFormDialog
        open={subDialogOpen}
        initial={editingSub}
        onOpenChange={setSubDialogOpen}
      />

      <ProxyGroupFormDialog
        open={groupDialogOpen}
        initial={editingGroup}
        subscriptions={data.subscriptions}
        otherGroupNames={data.proxyGroups.map((g) => g.name)}
        onOpenChange={setGroupDialogOpen}
      />

      <ProfileFormDialog
        open={profileDialogOpen}
        initial={editingProfile}
        subscriptions={data.subscriptions}
        proxyGroups={data.proxyGroups}
        ruleSets={data.ruleSets}
        onOpenChange={setProfileDialogOpen}
      />

      <ProfilePreviewDialog
        preview={previewData}
        onClose={() => setPreviewData(null)}
      />

      <AlertDialog
        open={confirmApply !== null}
        onOpenChange={(open) => {
          if (!open && !applySubmit.busy) setConfirmApply(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmApply
                ? `确认切换到方案「${confirmApply.name}」并热重载？`
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmApply
                ? `将保留路由器 tun / dns / external-controller / 端口等基础段落，自动备份 ${data.configPath}，写入 ${confirmApply.subscriptionIds.length} 个订阅、${confirmApply.proxyGroupNames.length} 个代理组和 ${confirmApply.ruleSetBindings.length} 个规则集后调用 Mihomo 热重载；若 Mihomo 拒绝配置将自动回滚。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={applySubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              busy={applySubmit.busy}
              busyLabel="正在写入并重载…"
              onClick={runApply}
            >
              确认写入并热重载
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmDeleteSub !== null}
        onOpenChange={(open) => {
          if (!open && !deleteSubSubmit.busy) setConfirmDeleteSub(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteSub ? `删除订阅「${confirmDeleteSub.id}」？` : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              会同时从引用它的自定义代理组和组装方案中移除（不会直接修改当前正在运行的
              config.yaml，直到你重新应用某个方案）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteSubSubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleteSubSubmit.busy}
              busyLabel="删除中…"
              onClick={() =>
                void deleteSubSubmit.submit(async () => {
                  if (!confirmDeleteSub) return false
                  const res = await deleteSub.mutateAsync(confirmDeleteSub.id)
                  toast.success(res.message)
                  return true
                })
              }
            >
              确认删除订阅
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmDeleteGroup !== null}
        onOpenChange={(open) => {
          if (!open && !deleteGroupSubmit.busy) setConfirmDeleteGroup(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteGroup
                ? `删除代理组「${confirmDeleteGroup.name}」？`
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              会同时从方案列表与引用它的代理组中清理该组名。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteGroupSubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleteGroupSubmit.busy}
              busyLabel="删除中…"
              onClick={() =>
                void deleteGroupSubmit.submit(async () => {
                  if (!confirmDeleteGroup) return false
                  const res = await deleteGroup.mutateAsync(
                    confirmDeleteGroup.name
                  )
                  toast.success(res.message)
                  return true
                })
              }
            >
              确认删除代理组
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmDeleteProfile !== null}
        onOpenChange={(open) => {
          if (!open && !deleteProfileSubmit.busy) setConfirmDeleteProfile(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteProfile
                ? `删除组装方案「${confirmDeleteProfile.name}」？`
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              仅删除此组装方案本身，不会删除底层订阅、代理组和规则集积木。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteProfileSubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              variant="destructive"
              busy={deleteProfileSubmit.busy}
              busyLabel="删除中…"
              onClick={() =>
                void deleteProfileSubmit.submit(async () => {
                  if (!confirmDeleteProfile) return false
                  const res = await deleteProfile.mutateAsync(
                    confirmDeleteProfile.id
                  )
                  toast.success(res.message)
                  return true
                })
              }
            >
              确认删除方案
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmReimport}
        onOpenChange={(open) => {
          if (!open && !reimportSubmit.busy) setConfirmReimport(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认从运行配置重新导入？</AlertDialogTitle>
            <AlertDialogDescription>
              会按当前 {data.configPath} 更新同名的订阅、代理组、runtime-block-*
              规则集以及「路由器当前方案」
              (runtime-default)；你自己新建的其它规则集与方案不会被删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reimportSubmit.busy}>
              取消
            </AlertDialogCancel>
            <ActionButton
              busy={reimportSubmit.busy}
              busyLabel="正在导入…"
              onClick={() =>
                void reimportSubmit.submit(async () => {
                  const res = await importRuntime.mutateAsync()
                  toast.success(res.message)
                  return true
                })
              }
            >
              确认重新导入
            </ActionButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
