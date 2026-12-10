import type {
  DiscoveredHostItem,
  HostTestResult,
  RemoteHostSummary,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import { Skeleton } from "@web/components/ui/skeleton"
import { useEditorKeymapStore } from "@web/hooks/use-editor-keymap"
import {
  ArrowRight,
  Laptop,
  LoaderCircle,
  Pencil,
  PlugZap,
  Plus,
  Radar,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { toast } from "sonner"
import { EDITOR_COMMANDS } from "@/components/freewind/idea-editor"
import { EditorKeymapPanel } from "@/components/freewind/idea-editor-bars"
import {
  HostFormDialog,
  type HostFormInitialValue,
  type HostFormSubmitPayload,
} from "./HostFormDialog"
import {
  useCreateRemoteHost,
  useDeleteRemoteHost,
  useDiscoverLanHosts,
  useHostsQuery,
  useTestRemoteHost,
  useUpdateLocalHostSettings,
  useUpdateRemoteHost,
} from "./queries"

const ALL_EDITOR_COMMAND_IDS = new Set(EDITOR_COMMANDS.map((cmd) => cmd.id))
const ALL_EDITOR_CAPABILITIES = new Set([
  "ast",
  "comment",
  "outline",
  "format",
] as const)

type HostSettingsPageProps = {
  onSelectHost: (hostId: string) => void
  /** 当前选中主机的每机功能与路径配置卡片（由外部传入以绑定对应主机 QueryClient）。 */
  serverConfigSlot?: ReactNode
}

export const HostSettingsPage = ({
  onSelectHost,
  serverConfigSlot,
}: HostSettingsPageProps) => {
  const editorKeymap = useEditorKeymapStore((s) => s.keymap)
  const setEditorKeymap = useEditorKeymapStore((s) => s.setKeymap)
  const query = useHostsQuery(true)
  const updateLocal = useUpdateLocalHostSettings()
  const discover = useDiscoverLanHosts()
  const createHost = useCreateRemoteHost()
  const updateHost = useUpdateRemoteHost()
  const deleteHost = useDeleteRemoteHost()
  const testHost = useTestRemoteHost()

  const local = query.data?.local
  const remoteHosts = query.data?.hosts ?? []
  const discovered = query.data?.discovered ?? []
  const scannedSubnets = query.data?.scannedSubnets ?? []
  const lastScannedAt = query.data?.lastScannedAt ?? null

  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null)
  const [formInitial, setFormInitial] = useState<HostFormInitialValue | null>(
    null
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [deletingHost, setDeletingHost] = useState<RemoteHostSummary | null>(
    null
  )
  const [testingHostId, setTestingHostId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<string, HostTestResult>
  >({})

  const currentDisplayName = displayNameDraft ?? local?.displayName ?? ""

  const handleSaveLocal = async (): Promise<void> => {
    const trimmed = currentDisplayName.trim()
    if (!trimmed) {
      toast.error("本机名称不能为空")
      return
    }
    try {
      await updateLocal.mutateAsync({
        displayName: trimmed,
      })
      setDisplayNameDraft(null)
      toast.success("已更新本机名称")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleRefreshDiscover = async (): Promise<void> => {
    try {
      const result = await discover.mutateAsync()
      if (result.scannedSubnets.length === 0) {
        toast.warning("未检测到可用的局域网 IPv4，无法扫描 /24 网段")
        return
      }
      toast.success(
        `扫描完成（${result.scannedSubnets.join("、")}），发现 ${result.discovered.length} 台主机`
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const openManualAdd = (): void => {
    setFormError(null)
    setFormInitial({
      editingHostId: null,
      name: "",
      host: "",
      port: local?.port ?? 51510,
      hasExistingPassword: false,
      source: "manual",
      instanceId: null,
      enabled: true,
    })
  }

  const openFromDiscovered = (item: DiscoveredHostItem): void => {
    setFormError(null)
    setFormInitial({
      editingHostId: null,
      name: item.name,
      host: item.ip,
      port: item.port,
      hasExistingPassword: false,
      source: "lan",
      instanceId: item.instanceId,
      enabled: true,
    })
  }

  const openEdit = (item: RemoteHostSummary): void => {
    setFormError(null)
    setFormInitial({
      editingHostId: item.id,
      name: item.name,
      host: item.host,
      port: item.port,
      hasExistingPassword: item.hasPassword,
      source: item.source,
      instanceId: item.instanceId,
      enabled: item.enabled,
    })
  }

  const handleSubmitForm = async (
    payload: HostFormSubmitPayload
  ): Promise<void> => {
    if (!formInitial) return
    setFormError(null)
    try {
      if (formInitial.editingHostId) {
        await updateHost.mutateAsync({
          hostId: formInitial.editingHostId,
          body: {
            name: payload.name,
            host: payload.host,
            port: payload.port,
            password: payload.password,
            enabled: payload.enabled,
          },
        })
        toast.success(`已更新主机「${payload.name}」`)
      } else {
        const created = await createHost.mutateAsync({
          name: payload.name,
          host: payload.host,
          port: payload.port,
          password: payload.password ?? "",
          source: payload.source,
          instanceId: payload.instanceId,
          enabled: payload.enabled,
        })
        toast.success(`已添加主机「${created.name}」`)
      }
      setFormInitial(null)
    } catch (error) {
      setFormError(describeError(error))
    }
  }

  const handleTestSaved = async (host: RemoteHostSummary): Promise<void> => {
    setTestingHostId(host.id)
    try {
      const result = await testHost.mutateAsync({ hostId: host.id })
      setTestResults((prev) => ({ ...prev, [host.id]: result }))
      if (result.reachable && result.authenticated) {
        toast.success(`${host.name}：${result.message}`)
      } else {
        toast.error(`${host.name}：${result.message}`)
      }
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setTestingHostId(null)
    }
  }

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingHost) return
    const target = deletingHost
    try {
      await deleteHost.mutateAsync(target.id)
      setDeletingHost(null)
      toast.success(`已删除主机「${target.name}」`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageHeader title="主机设置" loading={query.isLoading}>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={discover.isPending}
              onClick={() => void handleRefreshDiscover()}
            >
              {discover.isPending ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              {discover.isPending ? "扫描中…" : "扫描局域网"}
            </Button>
            <Button type="button" onClick={openManualAdd}>
              <Plus aria-hidden="true" />
              手动添加主机
            </Button>
          </div>
        </PageHeader>
      </div>

      {query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>读取主机配置失败</AlertTitle>
          <AlertDescription>{describeError(query.error)}</AlertDescription>
        </Alert>
      ) : null}

      {query.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : null}

      {local ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Laptop aria-hidden="true" className="size-4" />
                  本机监听与局域网地址
                </CardTitle>
                <CardDescription>
                  后端启动即监听 {local.listenHost}:{local.port}
                  ，自动过滤回环、隧道（utun/wg）、FakeIP（198.18/15）与
                  CGNAT（100.64/10）后确定本机局域网 IPv4。
                </CardDescription>
              </div>
              <Badge variant={local.primaryIp ? "secondary" : "outline"}>
                {local.primaryIp
                  ? `局域网 IP：${local.primaryIp}:${local.port}`
                  : "无可用局域网 IPv4"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-2">
                <Label htmlFor="local-host-name">本机显示名称</Label>
                <Input
                  id="local-host-name"
                  value={currentDisplayName}
                  disabled={updateLocal.isPending}
                  onChange={(event) => setDisplayNameDraft(event.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={updateLocal.isPending}
                onClick={() => void handleSaveLocal()}
              >
                {updateLocal.isPending ? "保存中…" : "保存本机名称"}
              </Button>
            </div>

            {local.interfaces.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  可用局域网网卡（按优先级排序）：
                </p>
                <div className="flex flex-wrap gap-2">
                  {local.interfaces.map((item) => (
                    <Badge
                      key={`${item.interfaceName}:${item.address}`}
                      variant={item.recommended ? "secondary" : "outline"}
                      className="font-mono text-xs"
                    >
                      {item.interfaceName} · {item.address}
                      {item.recommended ? "（主选）" : ""}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                当前未识别到可用局域网 IPv4（请检查 Wi-Fi /
                以太网连接或路由表）。
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Radar aria-hidden="true" className="size-4" />
                局域网扫描结果
              </CardTitle>
              <CardDescription>
                仅在手动点击「扫描局域网」时按本机可用 IPv4 推导 /24
                网段并探测目标端口（通过随机 runtimeToken 自动排除本进程回环）。
              </CardDescription>
              {lastScannedAt !== null ? (
                <p className="text-xs text-muted-foreground">
                  最近扫描：{new Date(lastScannedAt).toLocaleTimeString()}
                  {scannedSubnets.length > 0
                    ? ` · 网段 ${scannedSubnets.join("、")}`
                    : ""}
                </p>
              ) : null}
            </div>
            <Badge variant="outline">{discovered.length} 台</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {discovered.length === 0 ? (
            <Empty className="border py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Radar />
                </EmptyMedia>
                <EmptyTitle>
                  {lastScannedAt === null
                    ? "尚未扫描局域网"
                    : "未发现其他局域网主机"}
                </EmptyTitle>
                <EmptyDescription>
                  {lastScannedAt === null
                    ? "点击右上角「扫描局域网」手动探测同网段主机（不会自动扫描），或直接点击「手动添加主机」。"
                    : "请确认目标电脑已启动本服务、与本机处于同一 /24 局域网，或直接点击右上角「手动添加主机」。"}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y rounded-md border">
              {discovered.map((item) => (
                <div
                  key={`${item.instanceId}:${item.ip}:${item.port}`}
                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.name}</span>
                      {item.alreadyAddedHostId ? (
                        <Badge variant="outline">已添加</Badge>
                      ) : null}
                      {item.platform ? (
                        <Badge variant="outline">{item.platform}</Badge>
                      ) : null}
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      扫描地址：{item.ip}:{item.port}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {item.alreadyAddedHostId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onSelectHost(item.alreadyAddedHostId ?? "local")
                        }
                      >
                        <ArrowRight aria-hidden="true" />
                        切换到此主机
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openFromDiscovered(item)}
                      >
                        <Plus aria-hidden="true" />
                        添加连接
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Server aria-hidden="true" className="size-4" />
                已配置的远程主机
              </CardTitle>
              <CardDescription>
                启用的主机将显示在顶部标签栏；各主机具备不同功能或环境配置时，打开对应功能页会独立展示成功数据或错误提示。
              </CardDescription>
            </div>
            <Badge variant="outline">{remoteHosts.length} 台</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {remoteHosts.length === 0 ? (
            <Empty className="border py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Server />
                </EmptyMedia>
                <EmptyTitle>还没有配置远程主机</EmptyTitle>
                <EmptyDescription>
                  你可以从上方局域网扫描结果直接添加电脑，或手动输入 IP
                  与端口连接。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y rounded-md border">
              {remoteHosts.map((item) => {
                const probe = testResults[item.id]
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{item.name}</span>
                        <Badge variant="outline">
                          {item.source === "lan" ? "局域网扫描" : "手动"}
                        </Badge>
                        {item.hasPassword ? (
                          <Badge variant="secondary">已配密码</Badge>
                        ) : (
                          <Badge variant="outline">无密码</Badge>
                        )}
                        {!item.enabled ? (
                          <Badge variant="outline">已隐藏标签</Badge>
                        ) : null}
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {item.host}:{item.port}
                      </p>
                      {probe ? (
                        <p
                          className={
                            probe.reachable && probe.authenticated
                              ? "text-xs text-emerald-600 dark:text-emerald-400"
                              : "text-xs text-destructive"
                          }
                        >
                          {probe.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.enabled ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onSelectHost(item.id)}
                        >
                          <ArrowRight aria-hidden="true" />
                          查看
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testingHostId === item.id}
                        onClick={() => void handleTestSaved(item)}
                      >
                        {testingHostId === item.id ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="animate-spin"
                          />
                        ) : (
                          <PlugZap aria-hidden="true" />
                        )}
                        测试
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(item)}
                      >
                        <Pencil aria-hidden="true" />
                        编辑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`删除 ${item.name}`}
                        onClick={() => setDeletingHost(item)}
                      >
                        <Trash2 aria-hidden="true" />
                        删除
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {serverConfigSlot}

      <Card>
        <CardHeader>
          <CardTitle>全局编辑器快捷键</CardTitle>
          <CardDescription>
            所有文本编辑器实例共用此快捷键配置。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EditorKeymapPanel
            keymapConfig={editorKeymap}
            activeCommandIds={ALL_EDITOR_COMMAND_IDS}
            activeCapabilities={ALL_EDITOR_CAPABILITIES}
            onKeymapChange={setEditorKeymap}
            onExecuteCommand={() => {}}
          />
        </CardContent>
      </Card>

      {formInitial ? (
        <HostFormDialog
          open={formInitial !== null}
          onOpenChange={(open) => {
            if (!open && !createHost.isPending && !updateHost.isPending) {
              setFormInitial(null)
              setFormError(null)
            }
          }}
          initial={formInitial}
          submitting={createHost.isPending || updateHost.isPending}
          submitError={formError}
          onSubmit={handleSubmitForm}
        />
      ) : null}

      <AlertDialog
        open={deletingHost !== null}
        onOpenChange={(open) => {
          if (!open && !deleteHost.isPending) setDeletingHost(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除远程主机</AlertDialogTitle>
            <AlertDialogDescription>
              确认删除主机「{deletingHost?.name}」（{deletingHost?.host}:
              {deletingHost?.port}
              ）？删除后顶部标签页将移除该主机，目标电脑上的服务本身不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteHost.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteHost.isPending}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteHost.isPending ? "删除中…" : "确认删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
