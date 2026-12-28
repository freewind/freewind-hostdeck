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
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { StatusDot } from "@freewind-ui/primitives/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { Tabs, TabsList, TabsTrigger } from "@freewind-ui/primitives/tabs"
import type {
  GlobalDataSyncExecuteResult,
  GlobalDataSyncHostNode,
  GlobalDataSyncItem,
  GlobalDataSyncItemStatus,
  GlobalDataSyncTargetResult,
} from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import { VaultMergeDialog } from "@web/features/password-vault/VaultMergeDialog"
import {
  formatIsoDateTime,
  formatShortEtag,
} from "@web/features/password-vault/vault-file"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  CircleHelp,
  DownloadCloud,
  FileLock2,
  Info,
  KeyRound,
  Play,
  Rocket,
  Server,
  Users,
  XCircle,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { formatSampleTime } from "./components"
import { GlobalDeployPanel, summarizeDeployStatus } from "./GlobalDeployPanel"
import { useGlobalDataSync, useGlobalSelfDeploy } from "./queries"

const DEPLOY_TAB_KEY = "deploy"

const DATA_SYNC_TABS: readonly {
  key: GlobalDataSyncItem["key"]
  label: string
}[] = [
  { key: "password-vault", label: "密码库密文" },
  { key: "host-config", label: "主机配置信息" },
  { key: "downloads-index", label: "资源下载索引" },
  { key: "accounts", label: "账号资产管理" },
]

const ITEM_STATUS_META: Record<
  GlobalDataSyncItemStatus,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
    tone: "success" | "warning" | "destructive" | "neutral"
  }
> = {
  synced: { label: "已同步", variant: "default", tone: "success" },
  partial: { label: "部分缺失", variant: "secondary", tone: "warning" },
  diverged: { label: "存在分叉", variant: "destructive", tone: "destructive" },
  empty: { label: "暂无数据", variant: "outline", tone: "neutral" },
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

const DIVERGED_HINT: Record<GlobalDataSyncItem["key"], string> = {
  "password-vault":
    "输入主密码即可在浏览器内存中解密并合并全部版本，主密码仅本次使用、不保存、不上传。",
  accounts:
    "各主机账号快照不一致且无法自动合并，请核对后手动选源与目标（目标主机本地 Chrome 目录配置会被保留）。",
  "host-config": "各主机配置不一致且无法自动合并，请核对后手动选源与目标。",
  "downloads-index":
    "各主机下载索引不一致且无法自动合并，请核对后手动选源与目标。",
}

const EMPTY_HINT: Record<GlobalDataSyncItem["key"], string> = {
  accounts: "请先在任意主机的「账号管理」页面录入或同步账号。",
  "password-vault": "请先在任意主机的对应功能页面上传数据。",
  "host-config": "请先在任意主机完成配置。",
  "downloads-index": "请先在任意主机添加下载索引。",
}

const ItemIcon = ({
  itemKey,
  className = "size-4 shrink-0",
}: {
  itemKey: GlobalDataSyncItem["key"]
  className?: string
}) => {
  switch (itemKey) {
    case "host-config":
      return <Server className={className} />
    case "downloads-index":
      return <DownloadCloud className={className} />
    case "accounts":
      return <Users className={className} />
    default:
      return <FileLock2 className={className} />
  }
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

const getNodeStateBadge = (
  node: GlobalDataSyncHostNode,
  source: GlobalDataSyncHostNode | null
): {
  label: string
  variant: "default" | "secondary" | "destructive" | "outline"
} => {
  if (!node.reachable) return { label: "不可达", variant: "outline" }
  if (!node.supported) return { label: "未支持", variant: "outline" }
  if (source?.id === node.id) return { label: "源主机", variant: "default" }
  if (source && node.etag === source.etag) {
    return { label: "一致", variant: "default" }
  }
  if (node.exists) {
    return {
      label: source ? "待覆盖" : "已存在",
      variant: source ? "destructive" : "secondary",
    }
  }
  return { label: source ? "缺失待补" : "缺失", variant: "secondary" }
}

export const GlobalDataSyncPage = () => {
  const { online } = usePwaStatus()
  const { dataSyncQuery, executeMutation, refresh } = useGlobalDataSync()
  const selfDeploy = useGlobalSelfDeploy()

  const [activeTabKey, setActiveTabKey] = useState<string>(DEPLOY_TAB_KEY)
  const [selectedSourceByItem, setSelectedSourceByItem] = useState<
    Record<string, string>
  >({})
  const [selectedTargetsByItem, setSelectedTargetsByItem] = useState<
    Record<string, string[]>
  >({})
  const [confirmPayload, setConfirmPayload] = useState<ConfirmPayload | null>(
    null
  )
  const [vaultMergeOpen, setVaultMergeOpen] = useState(false)
  const [lastResults, setLastResults] = useState<
    Record<string, GlobalDataSyncExecuteResult>
  >({})
  const [syncError, setSyncError] = useState<string | null>(null)

  const data = dataSyncQuery.data
  const items = data?.items ?? []
  const isDeployTab = activeTabKey === DEPLOY_TAB_KEY
  const activeItem = isDeployTab
    ? null
    : (items.find((item) => item.key === activeTabKey) ?? items[0] ?? null)

  const deployStatus = summarizeDeployStatus(
    selfDeploy.selfDeployQuery.data?.hosts ?? [],
    selfDeploy.isJobRunning
  )
  const sampledAt = isDeployTab
    ? selfDeploy.selfDeployQuery.data?.sampledAt
    : data?.sampledAt
  const isFetching = isDeployTab
    ? selfDeploy.selfDeployQuery.isFetching
    : dataSyncQuery.isFetching

  const handleRefresh = () => {
    if (isDeployTab) {
      selfDeploy.refresh()
    } else {
      refresh()
    }
  }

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

  const renderActiveItem = (item: GlobalDataSyncItem) => {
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
    const itemCreateCount = selectedTargets.length - itemOverwriteCount
    const lastResult = lastResults[item.key]

    return (
      <section key={item.key} className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ItemIcon itemKey={item.key} />
          <h2 className="text-base font-semibold">{item.label}</h2>
          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {item.fileName}
          </span>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`查看「${item.label}」同步说明`}
                >
                  <CircleHelp className="size-4" aria-hidden="true" />
                </Button>
              }
            />
            <PopoverContent align="start" className="w-80 text-xs">
              <PopoverHeader>
                <PopoverTitle>{item.label} · 同步说明</PopoverTitle>
              </PopoverHeader>
              <p className="leading-5 text-muted-foreground">
                {item.description}
              </p>
            </PopoverContent>
          </Popover>
        </div>

        {item.status === "diverged" ? (
          <Alert
            variant="destructive"
            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0">
                <AlertTitle>检测到多版本分叉</AlertTitle>
                <AlertDescription>{DIVERGED_HINT[item.key]}</AlertDescription>
              </div>
            </div>
            {item.key === "password-vault" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!online || executeMutation.isPending}
                onClick={() => setVaultMergeOpen(true)}
              >
                <KeyRound className="size-3.5" aria-hidden="true" />
                输入主密码合并
              </Button>
            ) : null}
          </Alert>
        ) : null}

        {item.status === "empty" ? (
          <Alert className="py-2.5">
            <Info className="size-4" />
            <AlertTitle>暂无可同步数据</AlertTitle>
            <AlertDescription>{EMPTY_HINT[item.key]}</AlertDescription>
          </Alert>
        ) : null}

        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>主机</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>摘要 / ETag</TableHead>
                  <TableHead className="text-right">大小 / 内容</TableHead>
                  <TableHead>更新时间</TableHead>
                  <TableHead className="text-right">① 源主机</TableHead>
                  <TableHead className="text-center">② 目标</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {item.hosts.map((node) => {
                  const isSource = source?.id === node.id
                  const isRecommended = item.recommendedSourceHostId === node.id
                  const eligibleSource = canBeSource(node)
                  const eligibleTarget = canBeTarget(node, source)
                  const checked = selectedTargetSet.has(node.id)
                  const unavailable = !node.reachable || !node.supported
                  const stateBadge = getNodeStateBadge(node, source)

                  return (
                    <TableRow
                      key={node.id}
                      data-selected={checked ? "true" : undefined}
                      className={
                        isSource
                          ? "bg-primary/5 hover:bg-primary/10"
                          : unavailable
                            ? "opacity-60"
                            : undefined
                      }
                    >
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium">{node.name}</span>
                          {node.isLocal ? (
                            <Badge variant="outline">本机</Badge>
                          ) : null}
                          {node.relayOrigin ? (
                            <Badge variant="outline">中转</Badge>
                          ) : null}
                          {isRecommended && !isSource ? (
                            <Badge variant="secondary">推荐</Badge>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="whitespace-nowrap">
                        <Badge variant={stateBadge.variant}>
                          {stateBadge.label}
                        </Badge>
                      </TableCell>

                      {unavailable ? (
                        <TableCell
                          colSpan={3}
                          className="text-xs text-muted-foreground"
                        >
                          {node.error ?? "不可用"}
                        </TableCell>
                      ) : (
                        <>
                          <TableCell className="whitespace-nowrap">
                            {node.exists && node.etag ? (
                              <div className="flex items-center gap-1">
                                <span
                                  className="font-mono text-xs"
                                  title={node.etag}
                                >
                                  {formatShortEtag(node.etag)}
                                </span>
                                <CopyButton
                                  value={node.etag}
                                  size="icon-sm"
                                  variant="ghost"
                                  copyLabel={`复制 ${node.name} ETag`}
                                  title={node.etag}
                                  onCopy={(_val, ok) =>
                                    ok
                                      ? toast.success(
                                          `已复制 ${node.name} ETag`
                                        )
                                      : toast.error("复制失败")
                                  }
                                />
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {item.key === "accounts"
                                  ? "无账号记录"
                                  : "尚未上传"}
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                            {node.exists ? (
                              node.summary ? (
                                node.summary
                              ) : (
                                formatBytes(node.size)
                              )
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                            {node.exists
                              ? formatIsoDateTime(node.updatedAt)
                              : "—"}
                          </TableCell>
                        </>
                      )}

                      <TableCell className="whitespace-nowrap text-right">
                        {eligibleSource ? (
                          <Button
                            size="sm"
                            variant={isSource ? "default" : "outline"}
                            disabled={executeMutation.isPending}
                            onClick={() => handleSelectSource(item, node.id)}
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
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="whitespace-nowrap text-center">
                        {eligibleTarget || (!source && !unavailable) ? (
                          <div className="inline-flex items-center justify-center">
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
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-3 py-2">
            <div className="text-xs text-muted-foreground">
              {!source ? (
                <span>① 请先在表中点击「设为源主机」</span>
              ) : selectedTargets.length === 0 ? (
                <span>
                  源：
                  <strong className="text-foreground">{source.name}</strong>
                  {eligibleTargets.length === 0
                    ? " · 其余可达主机已一致"
                    : " → ② 请勾选目标主机"}
                </span>
              ) : (
                <span>
                  源：
                  <strong className="text-foreground">{source.name}</strong>
                  {" → "}
                  目标：
                  <strong className="text-foreground">
                    {selectedTargets.length}
                  </strong>{" "}
                  台（覆盖 {itemOverwriteCount} · 新增 {itemCreateCount}）
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eligibleTargets.length > 0 ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={executeMutation.isPending}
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
                    variant="ghost"
                    disabled={
                      selectedTargets.length === 0 || executeMutation.isPending
                    }
                    onClick={() =>
                      setSelectedTargetsByItem((prev) => ({
                        ...prev,
                        [item.key]: [],
                      }))
                    }
                  >
                    清空
                  </Button>
                </>
              ) : null}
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
                {executeMutation.isPending ? "同步中..." : "同步选中主机"}
              </Button>
            </div>
          </div>
        </div>

        {lastResult ? (
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs">
              <span className="font-medium">
                最近同步结果 · 源：{lastResult.sourceHostName}（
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
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>目标主机</TableHead>
                    <TableHead>结果</TableHead>
                    <TableHead>说明</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lastResult.targets.map((target) => {
                    const meta = OUTCOME_META[target.outcome]
                    return (
                      <TableRow key={target.hostId}>
                        <TableCell className="whitespace-nowrap font-medium">
                          {target.hostName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {target.message}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}
      </section>
    )
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <ArrowLeftRight className="size-4 shrink-0" />
        <PageHeader
          title="数据同步"
          loading={
            isDeployTab
              ? selfDeploy.selfDeployQuery.isPending
              : dataSyncQuery.isPending
          }
        />
        {sampledAt ? (
          <Badge variant="outline" className="font-mono">
            {formatSampleTime(sampledAt)}
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            onRefresh={handleRefresh}
            loading={isFetching}
            disabled={isFetching}
          />
        </div>
      </header>
      <Separator />

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <div className="flex min-w-0 flex-col gap-3">
          <Tabs
            value={activeTabKey}
            onValueChange={(value) => setActiveTabKey(String(value))}
          >
            <div className="max-w-full overflow-x-auto">
              <TabsList aria-label="选择同步项">
                <TabsTrigger value={DEPLOY_TAB_KEY}>
                  <Rocket className="size-3.5 shrink-0" />
                  <span>程序部署</span>
                  <StatusDot
                    tone={deployStatus.tone}
                    pulse={selfDeploy.isJobRunning}
                    aria-label={deployStatus.label}
                  />
                </TabsTrigger>
                {DATA_SYNC_TABS.map((tab) => {
                  const loaded = items.find((item) => item.key === tab.key)
                  const meta = loaded ? ITEM_STATUS_META[loaded.status] : null
                  return (
                    <TabsTrigger key={tab.key} value={tab.key}>
                      <ItemIcon
                        itemKey={tab.key}
                        className="size-3.5 shrink-0"
                      />
                      <span>{loaded?.label ?? tab.label}</span>
                      <StatusDot
                        tone={meta ? meta.tone : "neutral"}
                        aria-label={meta ? meta.label : "加载中"}
                      />
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </div>
          </Tabs>

          {isDeployTab ? (
            <GlobalDeployPanel state={selfDeploy} />
          ) : (
            <>
              {!online ? (
                <Alert variant="destructive" className="py-2.5">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>当前处于离线状态</AlertTitle>
                  <AlertDescription>
                    离线时无法校验各主机 ETag 基线，已禁用同步执行。
                  </AlertDescription>
                </Alert>
              ) : null}

              {dataSyncQuery.error ? (
                <Alert variant="destructive" className="py-2.5">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>获取跨主机同步状态失败</AlertTitle>
                  <AlertDescription>
                    {dataSyncQuery.error.message}
                  </AlertDescription>
                </Alert>
              ) : null}

              {syncError ? (
                <Alert variant="destructive" className="py-2.5">
                  <XCircle className="size-4" />
                  <AlertTitle>同步已中止</AlertTitle>
                  <AlertDescription>{syncError}</AlertDescription>
                </Alert>
              ) : null}

              {dataSyncQuery.isPending ? (
                <Skeleton className="h-64 w-full" />
              ) : activeItem ? (
                renderActiveItem(activeItem)
              ) : null}
            </>
          )}
        </div>
      </div>

      <VaultMergeDialog
        open={vaultMergeOpen}
        onOpenChange={setVaultMergeOpen}
        hosts={items.find((item) => item.key === "password-vault")?.hosts ?? []}
        online={online}
        onMerged={refresh}
      />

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
