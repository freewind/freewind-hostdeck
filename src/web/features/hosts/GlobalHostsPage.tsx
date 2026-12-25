import {
  SortableList,
  SortableListHandle,
  SortableListItem,
} from "@freewind-ui/components/sortable-list"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import { Switch } from "@freewind-ui/primitives/switch"
import type {
  HostTestResult,
  LocalHostInfo,
  RemoteHostSummary,
} from "@shared/api-contract"
import { updateHostOrder } from "@shared/client-api"
import { describeError } from "@shared/format"
import {
  getHostOrderKey,
  type HostIconColorKey,
  type HostIconKey,
  type HostNetworkKind,
  LOCAL_HOST_ID,
  sortByHostOrder,
} from "@shared/hosts"
import { useQueryClient } from "@tanstack/react-query"
import { ConfirmMenu } from "@web/components/custom/ConfirmMenu"
import { ExpiryDatePicker } from "@web/components/custom/ExpiryDatePicker"
import { HostIconPicker } from "@web/components/custom/HostIconPicker"
import { HostNetworkKindPicker } from "@web/components/custom/HostNetworkKindPicker"
import { PageHeader } from "@web/components/custom/PageHeader"
import {
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  HostFormDialog,
  type HostFormInitialValue,
  type HostFormSubmitPayload,
} from "./HostFormDialog"
import {
  hostsKeys,
  useCreateRemoteHost,
  useDeleteRemoteHost,
  useDiscoverLanHosts,
  useHostsQuery,
  useTestRemoteHost,
  useUpdateLocalHostSettings,
  useUpdateRemoteHost,
} from "./queries"

type SortableHostItem =
  | {
      kind: "local"
      id: typeof LOCAL_HOST_ID
      instanceId: string
      host?: undefined
      port?: undefined
      data: LocalHostInfo
    }
  | {
      kind: "remote"
      id: string
      instanceId: string | null
      host: string
      port: number
      data: RemoteHostSummary
    }

const InlineNameInput = ({
  initialValue,
  ariaLabel,
  disabled,
  onSave,
}: {
  initialValue: string
  ariaLabel: string
  disabled: boolean
  onSave: (nextName: string) => Promise<void>
}) => {
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? initialValue

  const commit = (): void => {
    if (draft === null) return
    const trimmed = draft.trim()
    if (!trimmed || trimmed === initialValue) {
      setDraft(null)
      return
    }
    void onSave(trimmed).finally(() => setDraft(null))
  }

  return (
    <Input
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      className="min-w-32 max-w-52 font-medium"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur()
        } else if (e.key === "Escape") {
          setDraft(null)
        }
      }}
    />
  )
}

export const GlobalHostsPage = () => {
  const queryClient = useQueryClient()
  const query = useHostsQuery(true)
  const updateLocal = useUpdateLocalHostSettings()
  const updateHost = useUpdateRemoteHost()
  const createHost = useCreateRemoteHost()
  const deleteHost = useDeleteRemoteHost()
  const discover = useDiscoverLanHosts()
  const testHost = useTestRemoteHost()

  const local: LocalHostInfo | undefined = query.data?.local
  const remoteHosts = query.data?.hosts ?? []
  const hostOrder = query.data?.hostOrder ?? []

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
  const [reordering, setReordering] = useState(false)
  const [optimisticOrderIds, setOptimisticOrderIds] = useState<string[] | null>(
    null
  )

  const combinedHosts: SortableHostItem[] = sortByHostOrder(
    [
      ...(local
        ? [
            {
              kind: "local" as const,
              id: LOCAL_HOST_ID,
              instanceId: local.instanceId,
              data: local,
            },
          ]
        : []),
      ...remoteHosts.map((host) => ({
        kind: "remote" as const,
        id: host.id,
        instanceId: host.instanceId,
        host: host.host,
        port: host.port,
        data: host,
      })),
    ],
    hostOrder
  )

  const orderedHosts = optimisticOrderIds
    ? optimisticOrderIds
        .map((id) => combinedHosts.find((h) => h.id === id))
        .filter((h): h is SortableHostItem => Boolean(h))
    : combinedHosts

  const invalidateAll = (): void => {
    void queryClient.invalidateQueries({ queryKey: hostsKeys.overview })
    void queryClient.invalidateQueries({ queryKey: ["global"] })
  }

  const persistOrder = async (nextList: SortableHostItem[]): Promise<void> => {
    setOptimisticOrderIds(nextList.map((h) => h.id))
    setReordering(true)
    try {
      const orderKeys = nextList.map((item) => getHostOrderKey(item))
      const res = await updateHostOrder({ order: orderKeys })
      invalidateAll()
      if (res.failedHosts.length > 0) {
        toast.warning(
          `已保存本机顺序，已同步 ${res.syncedHosts.length} 台，${res.failedHosts.length} 台未同步（${res.failedHosts.map((f) => `${f.name}:${f.reason}`).join("、")}）`
        )
      } else {
        toast.success(
          res.syncedHosts.length > 0
            ? `已保存并同步排序到 ${res.syncedHosts.length} 台主机`
            : "已保存主机排序"
        )
      }
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setOptimisticOrderIds(null)
      setReordering(false)
    }
  }

  const handleReorder = (nextIds: string[]): void => {
    const byId = new Map(orderedHosts.map((item) => [item.id, item]))
    const next = nextIds
      .map((id) => byId.get(id))
      .filter((item): item is SortableHostItem => Boolean(item))
    if (next.length !== orderedHosts.length) return
    void persistOrder(next)
  }

  const handleSaveLocalPatch = async (patch: {
    displayName?: string
    expiresAt?: number | null
    icon?: HostIconKey | null
    iconColor?: HostIconColorKey | null
    networkKind?: HostNetworkKind | null
  }): Promise<void> => {
    if (!local) return
    try {
      await updateLocal.mutateAsync({
        displayName: patch.displayName ?? local.displayName,
        expiresAt: patch.expiresAt,
        icon: patch.icon,
        iconColor: patch.iconColor,
        networkKind: patch.networkKind,
      })
      invalidateAll()
      toast.success("已更新本机配置")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveRemotePatch = async (
    host: RemoteHostSummary,
    patch: {
      name?: string
      enabled?: boolean
      expiresAt?: number | null
      icon?: HostIconKey | null
      iconColor?: HostIconColorKey | null
      networkKind?: HostNetworkKind | null
    }
  ): Promise<void> => {
    try {
      await updateHost.mutateAsync({
        hostId: host.id,
        body: patch,
      })
      invalidateAll()
      toast.success(`已更新「${patch.name ?? host.name}」`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleDiscover = async (): Promise<void> => {
    try {
      const res = await discover.mutateAsync()
      if (res.scannedSubnets.length === 0) {
        toast.warning("未检测到可用局域网 IPv4")
        return
      }
      toast.success(`扫描完成，发现 ${res.discovered.length} 台主机`)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const openAdd = (): void => {
    setFormError(null)
    setFormInitial({
      editingHostId: null,
      name: "",
      host: "",
      port: local?.port ?? 51510,
      source: "manual",
      instanceId: null,
      enabled: true,
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
    })
  }

  const openEdit = (item: RemoteHostSummary): void => {
    setFormError(null)
    setFormInitial({
      editingHostId: item.id,
      name: item.name,
      host: item.host,
      port: item.port,
      source: item.source,
      instanceId: item.instanceId,
      enabled: item.enabled,
      expiresAt: item.expiresAt,
      icon: item.icon,
      iconColor: item.iconColor,
      networkKind: item.networkKind,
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
            enabled: payload.enabled,
            expiresAt: payload.expiresAt,
            icon: payload.icon,
            iconColor: payload.iconColor,
            networkKind: payload.networkKind,
          },
        })
        toast.success(`已更新主机「${payload.name}」`)
      } else {
        const created = await createHost.mutateAsync({
          name: payload.name,
          host: payload.host,
          port: payload.port,
          source: payload.source,
          instanceId: payload.instanceId,
          enabled: payload.enabled,
          expiresAt: payload.expiresAt,
          icon: payload.icon,
          iconColor: payload.iconColor,
          networkKind: payload.networkKind,
        })
        toast.success(`已添加主机「${created.name}」`)
      }
      invalidateAll()
      setFormInitial(null)
    } catch (error) {
      setFormError(describeError(error))
    }
  }

  const handleTest = async (host: RemoteHostSummary): Promise<void> => {
    setTestingHostId(host.id)
    try {
      const result = await testHost.mutateAsync({ hostId: host.id })
      setTestResults((prev) => ({ ...prev, [host.id]: result }))
      if (result.reachable) toast.success(`${host.name}：${result.message}`)
      else toast.error(`${host.name}：${result.message}`)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setTestingHostId(null)
    }
  }

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingHost) return
    try {
      await deleteHost.mutateAsync(deletingHost.id)
      invalidateAll()
      toast.success(`已删除主机「${deletingHost.name}」`)
      setDeletingHost(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <SlidersHorizontal className="size-4" />
        <PageHeader title="主机管理" loading={query.isLoading} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={discover.isPending}
            onClick={() => void handleDiscover()}
          >
            {discover.isPending ? (
              <Spinner aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            扫描局域网
          </Button>
          <Button type="button" size="sm" onClick={openAdd}>
            <Plus className="size-3.5" />
            添加主机
          </Button>
        </div>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {query.isError ? (
          <Alert variant="destructive">
            <AlertTitle>加载主机列表失败</AlertTitle>
            <AlertDescription>{describeError(query.error)}</AlertDescription>
          </Alert>
        ) : null}

        {query.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : null}

        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium">
                主机列表（{orderedHosts.length}）
              </CardTitle>
              <span className="text-xs text-muted-foreground">拖拽排序</span>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <SortableList
              orientation="vertical"
              value={orderedHosts.map((item) => item.id)}
              onValueChange={handleReorder}
              disabled={reordering}
              render={<ul />}
              className="gap-0 divide-y"
            >
              {orderedHosts.map((item) => {
                const isRemote = item.kind === "remote"
                const probe = isRemote ? testResults[item.id] : undefined
                return (
                  <SortableListItem
                    key={item.id}
                    value={item.id}
                    render={<li />}
                    className={[
                      "flex-wrap gap-2.5 rounded-none border-0 bg-transparent px-4 py-3 transition-colors",
                      isRemote && !item.data.enabled ? "bg-muted/30" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <SortableListHandle />

                    {item.kind === "local" ? (
                      <>
                        <HostIconPicker
                          icon={item.data.icon}
                          iconColor={item.data.iconColor}
                          isLocal
                          compact
                          disabled={updateLocal.isPending}
                          onChange={(next) => void handleSaveLocalPatch(next)}
                        />

                        <InlineNameInput
                          initialValue={item.data.displayName}
                          ariaLabel="本机名称"
                          disabled={updateLocal.isPending}
                          onSave={(displayName) =>
                            handleSaveLocalPatch({ displayName })
                          }
                        />

                        <ExpiryDatePicker
                          value={item.data.expiresAt}
                          compact
                          disabled={updateLocal.isPending}
                          onChange={(expiresAt) =>
                            void handleSaveLocalPatch({ expiresAt })
                          }
                        />

                        <HostNetworkKindPicker
                          value={item.data.networkKind}
                          disabled={updateLocal.isPending}
                          onChange={(networkKind) =>
                            void handleSaveLocalPatch({ networkKind })
                          }
                        />

                        <span className="font-mono text-xs text-muted-foreground">
                          {item.data.primaryIp
                            ? `${item.data.primaryIp}:${item.data.port}`
                            : `0.0.0.0:${item.data.port}`}
                        </span>

                        <Badge variant="secondary" className="ml-auto">
                          本机
                        </Badge>
                      </>
                    ) : (
                      <>
                        <HostIconPicker
                          icon={item.data.icon}
                          iconColor={item.data.iconColor}
                          compact
                          disabled={updateHost.isPending}
                          onChange={(next) =>
                            void handleSaveRemotePatch(item.data, next)
                          }
                        />

                        <InlineNameInput
                          initialValue={item.data.name}
                          ariaLabel={`${item.data.name} 名称`}
                          disabled={updateHost.isPending}
                          onSave={(name) =>
                            handleSaveRemotePatch(item.data, { name })
                          }
                        />

                        <ExpiryDatePicker
                          value={item.data.expiresAt}
                          compact
                          disabled={updateHost.isPending}
                          onChange={(expiresAt) =>
                            void handleSaveRemotePatch(item.data, { expiresAt })
                          }
                        />

                        <HostNetworkKindPicker
                          value={item.data.networkKind}
                          disabled={updateHost.isPending}
                          onChange={(networkKind) =>
                            void handleSaveRemotePatch(item.data, {
                              networkKind,
                            })
                          }
                        />

                        <span className="font-mono text-xs text-muted-foreground">
                          {item.data.host}:{item.data.port}
                        </span>

                        <div className="ml-auto flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Switch
                              checked={item.data.enabled}
                              aria-label={`启用 ${item.data.name}`}
                              disabled={updateHost.isPending}
                              onCheckedChange={(checked) =>
                                void handleSaveRemotePatch(item.data, {
                                  enabled: checked,
                                })
                              }
                            />
                            <span>{item.data.enabled ? "显示" : "隐藏"}</span>
                          </div>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`测试 ${item.data.name}`}
                            title="测试连接"
                            disabled={testingHostId === item.data.id}
                            onClick={() => void handleTest(item.data)}
                          >
                            {testingHostId === item.data.id ? (
                              <Spinner aria-hidden="true" />
                            ) : (
                              <PlugZap className="size-3.5" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`编辑 ${item.data.name}`}
                            title="编辑地址与端口"
                            onClick={() => openEdit(item.data)}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`删除 ${item.data.name}`}
                            title="删除主机"
                            onClick={() => setDeletingHost(item.data)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>

                        {probe ? (
                          <div
                            className={
                              probe.reachable
                                ? "w-full pl-6 text-xs text-emerald-600 dark:text-emerald-400"
                                : "w-full pl-6 text-xs text-destructive"
                            }
                          >
                            {probe.message}
                          </div>
                        ) : null}
                      </>
                    )}
                  </SortableListItem>
                )
              })}
            </SortableList>
          </CardContent>
        </Card>
      </div>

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

      <ConfirmMenu
        open={deletingHost !== null}
        onOpenChange={(open) => {
          if (!open && !deleteHost.isPending) setDeletingHost(null)
        }}
        actionText="删除主机"
        variant="destructive"
        busy={deleteHost.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  )
}
