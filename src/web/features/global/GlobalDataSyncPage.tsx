import { CopyButton } from "@freewind-ui/components/copy-button"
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
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type {
  GlobalDataSyncExecuteResult,
  GlobalDataSyncHostNode,
  GlobalDataSyncItem,
  GlobalDataSyncItemStatus,
  GlobalDataSyncTargetResult,
} from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import {
  formatIsoDateTime,
  formatShortEtag,
} from "@web/features/password-vault/vault-file"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  DownloadCloud,
  FileLock2,
  Info,
  Play,
  Server,
  Users,
  XCircle,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { formatSampleTime } from "./components"
import { useGlobalDataSync } from "./queries"

const ITEM_STATUS_META: Record<
  GlobalDataSyncItemStatus,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  synced: { label: "已同步", variant: "default" },
  partial: { label: "部分缺失", variant: "secondary" },
  diverged: { label: "存在分叉", variant: "destructive" },
  empty: { label: "暂无数据", variant: "outline" },
}

const OUTCOME_META: Record<
  GlobalDataSyncTargetResult["outcome"],
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  succeeded: { label: "已同步", variant: "default" },
  skipped: { label: "已跳过", variant: "secondary" },
  conflict: { label: "冲突已拒绝", variant: "destructive" },
  failed: { label: "失败", variant: "destructive" },
  unknown: { label: "结果未知", variant: "outline" },
}

type ConfirmPayload = {
  itemKey: GlobalDataSyncItem["key"]
  itemLabel: string
  fileName: string
  sourceHost: GlobalDataSyncHostNode
  targets: GlobalDataSyncHostNode[]
}

const canBeSource = (node: GlobalDataSyncHostNode): boolean =>
  node.reachable && node.supported && node.exists && Boolean(node.etag)

const canBeTarget = (
  node: GlobalDataSyncHostNode,
  source: GlobalDataSyncHostNode | null
): boolean => {
  if (!source) return false
  if (node.id === source.id) return false
  if (!node.reachable || !node.supported) return false
  return node.etag !== source.etag
}

export const GlobalDataSyncPage = () => {
  const { online } = usePwaStatus()
  const { dataSyncQuery, executeMutation, refresh } = useGlobalDataSync()

  const [selectedSourceByItem, setSelectedSourceByItem] = useState<
    Record<string, string>
  >({})
  const [selectedTargetsByItem, setSelectedTargetsByItem] = useState<
    Record<string, string[]>
  >({})
  const [confirmPayload, setConfirmPayload] = useState<ConfirmPayload | null>(
    null
  )
  const [lastResults, setLastResults] = useState<
    Record<string, GlobalDataSyncExecuteResult>
  >({})
  const [syncError, setSyncError] = useState<string | null>(null)

  const data = dataSyncQuery.data

  const resolveSource = (
    item: GlobalDataSyncItem
  ): GlobalDataSyncHostNode | null => {
    const explicitId = selectedSourceByItem[item.key]
    if (explicitId) {
      const found = item.hosts.find((node) => node.id === explicitId)
      if (found && canBeSource(found)) return found
    }
    if (item.recommendedSourceHostId) {
      const recommended = item.hosts.find(
        (node) => node.id === item.recommendedSourceHostId
      )
      if (recommended && canBeSource(recommended)) return recommended
    }
    return null
  }

  const resolveSelectedTargetIds = (
    item: GlobalDataSyncItem,
    source: GlobalDataSyncHostNode | null
  ): string[] => {
    if (!source) return []
    const eligibleIds = item.hosts
      .filter((node) => canBeTarget(node, source))
      .map((node) => node.id)
    const explicit = selectedTargetsByItem[item.key]
    if (explicit === undefined) {
      // 默认只勾选缺失数据的目标主机，绝不默认勾选会被覆盖的已有数据主机
      return item.hosts
        .filter((node) => canBeTarget(node, source) && !node.exists)
        .map((node) => node.id)
    }
    const eligibleSet = new Set(eligibleIds)
    return explicit.filter((id) => eligibleSet.has(id))
  }

  const handleSelectSource = (
    item: GlobalDataSyncItem,
    sourceId: string
  ): void => {
    setSelectedSourceByItem((prev) => ({ ...prev, [item.key]: sourceId }))
    setSelectedTargetsByItem((prev) => {
      const next = { ...prev }
      delete next[item.key]
      return next
    })
  }

  const handleToggleTarget = (
    item: GlobalDataSyncItem,
    source: GlobalDataSyncHostNode | null,
    targetId: string,
    checked: boolean
  ): void => {
    const current = resolveSelectedTargetIds(item, source)
    const next = checked
      ? [...new Set([...current, targetId])]
      : current.filter((id) => id !== targetId)
    setSelectedTargetsByItem((prev) => ({ ...prev, [item.key]: next }))
  }

  const handleConfirmExecute = async () => {
    if (!confirmPayload || executeMutation.isPending) return
    const payload = confirmPayload
    if (!payload.sourceHost.etag) return
    setConfirmPayload(null)
    setSyncError(null)

    const targetExpectedEtags: Record<string, string | null> = {}
    for (const target of payload.targets) {
      targetExpectedEtags[target.id] = target.exists ? target.etag : null
    }

    try {
      const result = await executeMutation.mutateAsync({
        itemKey: payload.itemKey,
        sourceHostId: payload.sourceHost.id,
        targetHostIds: payload.targets.map((item) => item.id),
        expectedSourceEtag: payload.sourceHost.etag,
        targetExpectedEtags,
      })
      setLastResults((prev) => ({ ...prev, [payload.itemKey]: result }))
      setSelectedTargetsByItem((prev) => {
        const next = { ...prev }
        delete next[payload.itemKey]
        return next
      })
      if (result.status === "succeeded") {
        toast.success(
          `已完成「${payload.itemLabel}」同步（${result.targets.length} 台主机）`
        )
      } else if (result.status === "partial") {
        toast.warning(
          `「${payload.itemLabel}」部分主机同步成功，请检查下方冲突或失败项`
        )
      } else {
        toast.error(`「${payload.itemLabel}」同步未完成，请检查下方结果`)
      }
    } catch (error) {
      const message = describeError(error)
      setSyncError(message)
      toast.error(message)
      refresh()
    }
  }

  const overwriteCount = confirmPayload
    ? confirmPayload.targets.filter((item) => item.exists).length
    : 0

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <ArrowLeftRight className="size-4 shrink-0" />
        <PageHeader title="数据同步" loading={dataSyncQuery.isPending} />
        {data ? (
          <Badge variant="outline" className="font-mono">
            {formatSampleTime(data.sampledAt)}
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={refresh}
            loading={dataSyncQuery.isFetching}
            disabled={dataSyncQuery.isFetching}
          />
        </div>
      </header>
      <Separator />

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <div className="flex flex-col gap-3">
          {!online ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>当前处于离线状态</AlertTitle>
              <AlertDescription>
                离线时无法校验各主机 ETag 基线，已禁用同步执行。
              </AlertDescription>
            </Alert>
          ) : null}

          {dataSyncQuery.error ? (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>获取跨主机同步状态失败</AlertTitle>
              <AlertDescription>{dataSyncQuery.error.message}</AlertDescription>
            </Alert>
          ) : null}

          {syncError ? (
            <Alert variant="destructive">
              <XCircle className="size-4" />
              <AlertTitle>同步已中止</AlertTitle>
              <AlertDescription>{syncError}</AlertDescription>
            </Alert>
          ) : null}

          {dataSyncQuery.isPending ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-64 w-full" />
            </div>
          ) : data ? (
            data.items.map((item) => {
              const statusMeta = ITEM_STATUS_META[item.status]
              const source = resolveSource(item)
              const selectedTargetIds = resolveSelectedTargetIds(item, source)
              const selectedTargetSet = new Set(selectedTargetIds)
              const selectedTargets = item.hosts.filter((node) =>
                selectedTargetSet.has(node.id)
              )
              const eligibleTargets = item.hosts.filter((node) =>
                canBeTarget(node, source)
              )
              const itemOverwriteCount = selectedTargets.filter(
                (node) => node.exists
              ).length
              const itemCreateCount =
                selectedTargets.length - itemOverwriteCount
              const lastResult = lastResults[item.key]

              return (
                <Card key={item.key} className="min-w-0">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                          {item.key === "host-config" ? (
                            <Server className="size-4 shrink-0" />
                          ) : item.key === "downloads-index" ? (
                            <DownloadCloud className="size-4 shrink-0" />
                          ) : item.key === "accounts" ? (
                            <Users className="size-4 shrink-0" />
                          ) : (
                            <FileLock2 className="size-4 shrink-0" />
                          )}
                          <span>{item.label}</span>
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {item.description}
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-3">
                    {item.status === "diverged" ? (
                      <Alert variant="destructive">
                        <AlertTriangle className="size-4" />
                        <AlertTitle>检测到多版本分叉</AlertTitle>
                        <AlertDescription>
                          {item.key === "password-vault"
                            ? "不同主机的密码库密文不一致且为端到端加密，HostDeck 无法解密合并。请先在 Freewind Password 桌面端和手机端分别点击「立即同步」完成条目级双向合并；在此处覆盖会丢失另一台主机未同步的记录。已取消自动推荐源主机与默认覆盖勾选。"
                            : item.key === "accounts"
                              ? "不同主机的账号资产快照内容不一致，无法自动合并，已取消自动推荐源主机与默认覆盖勾选。请先核对覆盖范围后再手动选择源主机与目标主机（目标主机本地 Chrome 目录配置会被保留）。"
                              : "不同主机的同步内容不一致，无法自动合并，已取消自动推荐源主机与默认覆盖勾选。请先核对覆盖范围后再手动选择源主机与目标主机。"}
                        </AlertDescription>
                      </Alert>
                    ) : null}

                    {item.status === "empty" ? (
                      <Alert>
                        <Info className="size-4" />
                        <AlertTitle>
                          {item.key === "accounts"
                            ? "暂无可同步的账号资产数据"
                            : "暂无可同步的数据"}
                        </AlertTitle>
                        <AlertDescription>
                          {item.key === "accounts"
                            ? "请先在任意一台主机的「账号管理」页面录入或同步账号。"
                            : "请先在任意一台主机的对应功能页面创建或上传数据。"}
                        </AlertDescription>
                      </Alert>
                    ) : null}

                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {item.hosts.map((node) => {
                        const isSource = source?.id === node.id
                        const isRecommended =
                          item.recommendedSourceHostId === node.id
                        const eligibleSource = canBeSource(node)
                        const eligibleTarget = canBeTarget(node, source)
                        const checked = selectedTargetSet.has(node.id)

                        let stateBadge: {
                          label: string
                          variant:
                            | "default"
                            | "secondary"
                            | "destructive"
                            | "outline"
                        }
                        if (!node.reachable) {
                          stateBadge = { label: "不可达", variant: "outline" }
                        } else if (!node.supported) {
                          stateBadge = { label: "未支持", variant: "outline" }
                        } else if (isSource) {
                          stateBadge = { label: "源主机", variant: "default" }
                        } else if (source && node.etag === source.etag) {
                          stateBadge = { label: "一致", variant: "default" }
                        } else if (node.exists) {
                          stateBadge = {
                            label: source ? "待覆盖" : "已存在",
                            variant: source ? "destructive" : "secondary",
                          }
                        } else {
                          stateBadge = {
                            label: source ? "缺失待补" : "缺失",
                            variant: "secondary",
                          }
                        }

                        return (
                          <div
                            key={node.id}
                            className={`flex min-w-0 flex-col gap-2 rounded-md border p-3 text-xs ${
                              isSource ? "border-primary bg-primary/5" : ""
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <Checkbox
                                  id={`sync-target-${item.key}-${node.id}`}
                                  aria-label={`选择同步目标 ${node.name}`}
                                  checked={checked}
                                  disabled={
                                    !eligibleTarget ||
                                    !online ||
                                    executeMutation.isPending
                                  }
                                  onCheckedChange={(value) =>
                                    handleToggleTarget(
                                      item,
                                      source,
                                      node.id,
                                      value === true
                                    )
                                  }
                                />
                                <label
                                  htmlFor={`sync-target-${item.key}-${node.id}`}
                                  className="truncate font-medium"
                                >
                                  {node.name}
                                </label>
                                <Badge variant="outline" className="shrink-0">
                                  {node.isLocal ? "本机" : "远程"}
                                </Badge>
                                {node.relayOrigin ? (
                                  <Badge variant="outline" className="shrink-0">
                                    中转
                                  </Badge>
                                ) : null}
                              </div>
                              <Badge
                                variant={stateBadge.variant}
                                className="shrink-0"
                              >
                                {stateBadge.label}
                              </Badge>
                            </div>

                            {!node.reachable || !node.supported ? (
                              <p className="break-all text-muted-foreground">
                                {node.error ?? "不可用"}
                              </p>
                            ) : node.exists ? (
                              <div className="space-y-0.5 text-muted-foreground">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-mono text-foreground">
                                    {formatShortEtag(node.etag)}
                                  </span>
                                  {node.etag ? (
                                    <CopyButton
                                      value={node.etag}
                                      size="sm"
                                      variant="ghost"
                                      copyLabel="复制 ETag"
                                      onCopy={(_val, ok) =>
                                        ok
                                          ? toast.success(
                                              `已复制 ${node.name} ETag`
                                            )
                                          : toast.error("复制失败")
                                      }
                                    />
                                  ) : null}
                                </div>
                                <p>
                                  {node.summary
                                    ? node.summary
                                    : formatBytes(node.size)}{" "}
                                  ·{" "}
                                  <span className="font-mono">
                                    {formatIsoDateTime(node.updatedAt)}
                                  </span>
                                </p>
                              </div>
                            ) : (
                              <p className="text-muted-foreground">
                                {item.key === "accounts"
                                  ? "尚无账号资产记录"
                                  : "尚未上传密文文件"}
                              </p>
                            )}

                            <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                              <Button
                                size="sm"
                                variant={isSource ? "default" : "outline"}
                                disabled={
                                  !eligibleSource || executeMutation.isPending
                                }
                                onClick={() =>
                                  handleSelectSource(item, node.id)
                                }
                              >
                                {isSource ? (
                                  <>
                                    <CheckCircle2 className="size-3.5" />
                                    当前源主机
                                  </>
                                ) : (
                                  "设为源主机"
                                )}
                              </Button>
                              {isRecommended ? (
                                <Badge variant="secondary">推荐源</Badge>
                              ) : null}
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    <Separator />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          源主机：
                          <strong className="text-foreground">
                            {source ? source.name : "未选择"}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          已选目标：
                          <strong className="text-foreground">
                            {selectedTargets.length}
                          </strong>{" "}
                          台
                          {selectedTargets.length > 0
                            ? `（覆盖 ${itemOverwriteCount} · 新增 ${itemCreateCount}）`
                            : ""}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            eligibleTargets.length === 0 ||
                            executeMutation.isPending
                          }
                          onClick={() =>
                            setSelectedTargetsByItem((prev) => ({
                              ...prev,
                              [item.key]: eligibleTargets.map((n) => n.id),
                            }))
                          }
                        >
                          全选待同步
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            selectedTargets.length === 0 ||
                            executeMutation.isPending
                          }
                          onClick={() =>
                            setSelectedTargetsByItem((prev) => ({
                              ...prev,
                              [item.key]: [],
                            }))
                          }
                        >
                          清空目标
                        </Button>
                        <Button
                          size="sm"
                          disabled={
                            !online ||
                            !source ||
                            selectedTargets.length === 0 ||
                            executeMutation.isPending
                          }
                          onClick={() => {
                            if (!source) return
                            setConfirmPayload({
                              itemKey: item.key,
                              itemLabel: item.label,
                              fileName: item.fileName,
                              sourceHost: source,
                              targets: selectedTargets,
                            })
                          }}
                        >
                          <Play className="size-3.5" />
                          {executeMutation.isPending
                            ? "同步中..."
                            : "同步选中主机"}
                        </Button>
                      </div>
                    </div>

                    {lastResult ? (
                      <div className="rounded-md border p-3 text-xs">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            最近一次同步结果（源：{lastResult.sourceHostName} ·{" "}
                            <span className="font-mono">
                              {formatShortEtag(lastResult.sourceEtag)}
                            </span>
                            ）
                          </span>
                          <Badge
                            variant={
                              lastResult.status === "succeeded"
                                ? "default"
                                : lastResult.status === "partial"
                                  ? "secondary"
                                  : "destructive"
                            }
                          >
                            {lastResult.status === "succeeded"
                              ? "全部成功"
                              : lastResult.status === "partial"
                                ? "部分成功"
                                : "同步失败"}
                          </Badge>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {lastResult.targets.map((target) => {
                            const meta = OUTCOME_META[target.outcome]
                            return (
                              <div
                                key={target.hostId}
                                className="flex flex-wrap items-center justify-between gap-2 border-t pt-1.5 first:border-t-0 first:pt-0"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium">
                                    {target.hostName}
                                  </span>
                                  <span className="ml-2 text-muted-foreground">
                                    {target.message}
                                  </span>
                                </div>
                                <Badge
                                  variant={meta.variant}
                                  className="shrink-0"
                                >
                                  {meta.label}
                                </Badge>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              )
            })
          ) : null}
        </div>
      </div>

      <AlertDialog
        open={confirmPayload !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmPayload(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              确认执行「{confirmPayload?.itemLabel}」跨主机同步？
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              {confirmPayload ? (
                <>
                  <span className="block">
                    源主机：<strong>{confirmPayload.sourceHost.name}</strong>（
                    {formatBytes(confirmPayload.sourceHost.size)} · ETag{" "}
                    <span className="font-mono">
                      {formatShortEtag(confirmPayload.sourceHost.etag)}
                    </span>
                    ）
                  </span>
                  <span className="block">
                    目标主机（{confirmPayload.targets.length} 台）：
                  </span>
                  <span className="flex flex-col gap-1 rounded-md border p-2 text-xs">
                    {confirmPayload.targets.map((target) => (
                      <span key={target.id} className="block">
                        • <strong>{target.name}</strong>：
                        {confirmPayload.itemKey === "host-config"
                          ? `覆盖主机配置（校验摘要 ${formatShortEtag(target.etag)}）`
                          : confirmPayload.itemKey === "accounts"
                            ? `按 SHA-256 摘要乐观锁覆盖账号资产并保留目标主机本地 Chrome 目录（期望摘要 ${formatShortEtag(target.etag)}）`
                            : target.exists
                              ? `覆盖旧版并保留 .bak（If-Match: ${formatShortEtag(target.etag)}）`
                              : "首次写入（If-Match: none）"}
                      </span>
                    ))}
                  </span>
                  {confirmPayload.itemKey === "password-vault" &&
                  overwriteCount > 0 ? (
                    <span className="block font-medium text-destructive">
                      提醒：密码库密文不会在 HostDeck
                      自动合并。日常多端同步请先在 Freewind Password App
                      内点「立即同步」，避免覆盖丢失另一台设备尚未同步的记录。
                    </span>
                  ) : null}
                  <span className="block">
                    服务端会再次核对源与每台目标的
                    ETag；确认后若任一主机文件发生变化，将拒绝覆盖该主机并返回冲突。
                  </span>
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={overwriteCount > 0 ? "destructive" : "default"}
              disabled={!online || executeMutation.isPending}
              onClick={() => void handleConfirmExecute()}
            >
              确认同步到 {confirmPayload?.targets.length ?? 0} 台主机
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
