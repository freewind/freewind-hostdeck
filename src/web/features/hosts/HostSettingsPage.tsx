import type {
  DiscoveredHostItem,
  HostTestResult,
  RemoteHostSummary,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { PageHeader } from "@web/components/PageHeader"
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
import { Checkbox } from "@web/components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  ArrowRight,
  Laptop,
  LoaderCircle,
  Pencil,
  PlugZap,
  Plus,
  Radio,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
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

const AUTO_IP_VALUE = "__auto__"

type HostSettingsPageProps = {
  onSelectHost: (hostId: string) => void
}

export const HostSettingsPage = ({ onSelectHost }: HostSettingsPageProps) => {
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

  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null)
  const [mdnsEnabledDraft, setMdnsEnabledDraft] = useState<boolean | null>(null)
  const [preferredIpDraft, setPreferredIpDraft] = useState<
    string | null | undefined
  >(undefined)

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

  // 进入主机设置时主动发起一次 mDNS 广播刷新，尽快呈现局域网邻居。
  const triggerDiscover = discover.mutate
  useEffect(() => {
    triggerDiscover()
  }, [triggerDiscover])

  const currentDisplayName = displayNameDraft ?? local?.displayName ?? ""
  const currentMdnsEnabled = mdnsEnabledDraft ?? local?.mdnsEnabled ?? true
  const currentPreferredIp =
    preferredIpDraft !== undefined
      ? preferredIpDraft
      : (local?.mdnsPreferredIp ?? null)

  const handleSaveLocal = async (): Promise<void> => {
    const trimmed = currentDisplayName.trim()
    if (!trimmed) {
      toast.error("本机名称不能为空")
      return
    }
    try {
      await updateLocal.mutateAsync({
        displayName: trimmed,
        mdnsEnabled: currentMdnsEnabled,
        mdnsPreferredIp: currentPreferredIp,
      })
      setDisplayNameDraft(null)
      setMdnsEnabledDraft(null)
      setPreferredIpDraft(undefined)
      toast.success("已更新本机名称与 mDNS 广播配置")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleRefreshDiscover = async (): Promise<void> => {
    try {
      const result = await discover.mutateAsync()
      toast.success(`扫描完成，发现 ${result.discovered.length} 台主机`)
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
      mdnsId: null,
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
      source: "mdns",
      mdnsId: item.instanceId,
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
      mdnsId: item.mdnsId,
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
          mdnsId: payload.mdnsId,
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

  const selectedIpLabel = (() => {
    if (!currentPreferredIp) {
      const first = local?.interfaces[0]
      return first
        ? `自动优选（当前：${first.interfaceName} · ${first.address}）`
        : "自动优选物理局域网 IP"
    }
    const matched = local?.interfaces.find(
      (item) => item.address === currentPreferredIp
    )
    return matched
      ? `${matched.interfaceName} · ${matched.address}`
      : currentPreferredIp
  })()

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
              扫描局域网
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
                  本机监听与 mDNS 广播
                </CardTitle>
                <CardDescription>
                  后端启动即监听 {local.listenHost}:{local.port}
                  ，多网卡环境下通过 mDNS 仅注册下方选定的局域网
                  IP，避免虚拟网卡 IP 导致无法连接。
                </CardDescription>
              </div>
              <Badge variant={local.registeredIp ? "secondary" : "outline"}>
                {local.mdnsEnabled && local.registeredIp
                  ? `mDNS 已注册：${local.registeredIp}:${local.port}`
                  : local.mdnsEnabled
                    ? "无可用局域网 IPv4"
                    : "mDNS 已关闭"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="local-host-name">本机显示名称</Label>
                <Input
                  id="local-host-name"
                  value={currentDisplayName}
                  disabled={updateLocal.isPending}
                  onChange={(event) => setDisplayNameDraft(event.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>mDNS 注册广播 IP</Label>
                <Select
                  value={currentPreferredIp ?? AUTO_IP_VALUE}
                  onValueChange={(value) => {
                    if (value === null) return
                    setPreferredIpDraft(value === AUTO_IP_VALUE ? null : value)
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>{selectedIpLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_IP_VALUE}>
                      自动优选物理局域网 IP
                    </SelectItem>
                    {local.interfaces.map((item) => (
                      <SelectItem key={item.address} value={item.address}>
                        {`${item.interfaceName} · ${item.address}${item.recommended ? "（推荐）" : ""}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="local-mdns-enabled"
                  checked={currentMdnsEnabled}
                  disabled={updateLocal.isPending}
                  onCheckedChange={(checked) =>
                    setMdnsEnabledDraft(checked === true)
                  }
                />
                <Label htmlFor="local-mdns-enabled">
                  启用 mDNS 局域网广播（_computer-mgr._tcp）
                </Label>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={updateLocal.isPending}
                onClick={() => void handleSaveLocal()}
              >
                {updateLocal.isPending ? "保存中…" : "保存本机设置"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Radio aria-hidden="true" className="size-4" />
                局域网发现的主机（mDNS）
              </CardTitle>
              <CardDescription>
                列表中的 IP 为目标主机通过 mDNS
                注册的可连地址；点击「添加连接」可带入 IP 与端口。
              </CardDescription>
            </div>
            <Badge variant="outline">{discovered.length} 台</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {discovered.length === 0 ? (
            <Empty className="border py-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Radio />
                </EmptyMedia>
                <EmptyTitle>暂未发现其他局域网主机</EmptyTitle>
                <EmptyDescription>
                  请确认目标电脑已启动本服务、与本机处于同一局域网并开启了
                  mDNS，或直接点击右上角「手动添加主机」。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="divide-y rounded-md border">
              {discovered.map((item) => (
                <div
                  key={item.instanceId}
                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.name}</span>
                      {item.isSelf ? (
                        <Badge variant="secondary">本机</Badge>
                      ) : null}
                      {item.alreadyAddedHostId ? (
                        <Badge variant="outline">已添加</Badge>
                      ) : null}
                      {item.platform ? (
                        <Badge variant="outline">{item.platform}</Badge>
                      ) : null}
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      mDNS 注册地址：{item.ip}:{item.port}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {item.isSelf ? null : item.alreadyAddedHostId ? (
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
                  你可以从上方 mDNS 列表直接添加局域网电脑，或手动输入 IP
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
                          {item.source === "mdns" ? "mDNS" : "手动"}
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
