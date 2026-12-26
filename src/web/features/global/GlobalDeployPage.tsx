import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import { StatCard } from "@freewind-ui/components/stat-card"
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
  AlertDialogTrigger,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import { Checkbox } from "@freewind-ui/primitives/checkbox"
import { Progress } from "@freewind-ui/primitives/progress"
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
import type {
  GlobalSelfDeployHost,
  SelfDeployTargetProgress,
  SelfDeployTargetStatus,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { HostIcon } from "@web/components/custom/HostIcon"
import {
  CheckCircle2,
  CircleDot,
  Clock,
  Hammer,
  Loader2,
  PackageCheck,
  Rocket,
  Server,
  TriangleAlert,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import { formatSampleTime } from "./components"
import { useGlobalSelfDeploy } from "./queries"

const formatBuildTime = (ms: number | null | undefined): string => {
  if (!ms) return "—"
  return new Date(ms).toLocaleString("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const shortSha = (sha: string | null | undefined): string | null =>
  sha ? sha.slice(0, 8) : null

const getEffectiveBundleVersion = (host: GlobalSelfDeployHost): string | null =>
  host.info?.bundleVersion ?? host.version

const getEffectiveBundleBuiltAt = (host: GlobalSelfDeployHost): number | null =>
  host.info?.bundleBuiltAt ?? host.builtAt

const isSameAsSource = (
  host: GlobalSelfDeployHost,
  source: GlobalSelfDeployHost | null
): boolean => {
  if (!source?.info?.bundleAvailable) return false
  if (
    host.info?.bundleSha256 &&
    source.info.bundleSha256 &&
    host.info.bundleSha256 === source.info.bundleSha256
  ) {
    return true
  }
  const sourceVer = getEffectiveBundleVersion(source)
  if (sourceVer && host.version === sourceVer) {
    const sourceBuiltAt = getEffectiveBundleBuiltAt(source)
    if (
      sourceBuiltAt === null ||
      host.builtAt === null ||
      sourceBuiltAt === host.builtAt
    ) {
      return true
    }
  }
  return false
}

const restartMethodLabel = (host: GlobalSelfDeployHost): string => {
  switch (host.info?.restartMethod) {
    case "systemd-exit":
      return "systemd 自动拉起"
    case "launchd":
      return "launchd kickstart"
    case "process-exit":
      return "进程退出重启"
    default:
      return "不支持"
  }
}

const missingSupervisorHint = (host: GlobalSelfDeployHost): string => {
  const platform = host.info?.platform
  if (platform === "darwin") return "未检测到 launchd"
  if (platform === "linux") return "未检测到 systemd"
  return "未检测到进程守护"
}

const targetStatusMeta = (
  status: SelfDeployTargetStatus
): {
  label: string
  variant: "default" | "secondary" | "destructive" | "outline"
} => {
  switch (status) {
    case "pending":
      return { label: "等待中", variant: "outline" }
    case "downloading":
      return { label: "拉取中", variant: "secondary" }
    case "uploading":
      return { label: "传输中", variant: "secondary" }
    case "restarting":
      return { label: "重启中", variant: "secondary" }
    case "verifying":
      return { label: "校验上线", variant: "secondary" }
    case "succeeded":
      return { label: "已完成", variant: "default" }
    case "failed":
      return { label: "失败", variant: "destructive" }
    case "unknown":
      return { label: "结果未知", variant: "outline" }
  }
}

const jobStatusMeta = (
  status: "running" | "succeeded" | "partial" | "failed"
) => {
  switch (status) {
    case "running":
      return { label: "执行中", variant: "secondary" as const }
    case "succeeded":
      return { label: "全部成功", variant: "default" as const }
    case "partial":
      return { label: "部分完成", variant: "outline" as const }
    case "failed":
      return { label: "失败", variant: "destructive" as const }
  }
}

const TargetProgressView = ({
  progress,
}: {
  progress: SelfDeployTargetProgress
}) => {
  const meta = targetStatusMeta(progress.status)
  const percent =
    progress.totalBytes && progress.totalBytes > 0
      ? Math.min(
          100,
          Math.round((progress.bytesSent / progress.totalBytes) * 100)
        )
      : 0
  const busy =
    progress.status === "pending" ||
    progress.status === "downloading" ||
    progress.status === "uploading" ||
    progress.status === "restarting" ||
    progress.status === "verifying"

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={meta.variant} className="gap-1">
          {busy ? (
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
          ) : progress.status === "succeeded" ? (
            <CheckCircle2 className="size-3" aria-hidden="true" />
          ) : progress.status === "failed" ? (
            <XCircle className="size-3" aria-hidden="true" />
          ) : (
            <TriangleAlert className="size-3" aria-hidden="true" />
          )}
          {meta.label}
        </Badge>
        {progress.status === "uploading" && progress.totalBytes ? (
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {percent}% · {formatBytes(progress.bytesSent)} /{" "}
            {formatBytes(progress.totalBytes)}
          </span>
        ) : null}
      </div>
      {progress.status === "uploading" && progress.totalBytes ? (
        <Progress value={percent} className="max-w-44" />
      ) : null}
      {progress.error ? (
        <span className="break-words text-xs text-destructive">
          {progress.error}
        </span>
      ) : progress.message ? (
        <span className="break-words text-xs text-muted-foreground">
          {progress.message}
        </span>
      ) : null}
    </div>
  )
}

export const GlobalDeployPage = () => {
  const {
    selfDeployQuery,
    latestJobQuery,
    buildMutation,
    syncMutation,
    refresh,
    isJobRunning,
  } = useGlobalSelfDeploy()

  const data = selfDeployQuery.data
  const hosts = data?.hosts ?? []
  const latestJob = latestJobQuery.data?.job ?? null

  const [sourceHostId, setSourceHostId] = useState<string | null>(null)
  const [targetIdsOverride, setTargetIdsOverride] = useState<string[] | null>(
    null
  )
  const [restartAfterSync, setRestartAfterSync] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)

  // 自动选择最新且具备单文件包的节点作为默认源
  const eligibleSources = useMemo(
    () =>
      hosts.filter(
        (host) => host.reachable && host.supported && host.info?.bundleAvailable
      ),
    [hosts]
  )

  const selectedSource = useMemo(() => {
    if (eligibleSources.length === 0) return null
    if (sourceHostId) {
      const matched = eligibleSources.find((host) => host.id === sourceHostId)
      if (matched) return matched
    }
    return (
      [...eligibleSources].sort((a, b) => {
        const aTime = getEffectiveBundleBuiltAt(a) ?? a.info?.bundleMtimeMs ?? 0
        const bTime = getEffectiveBundleBuiltAt(b) ?? b.info?.bundleMtimeMs ?? 0
        return bTime - aTime
      })[0] ?? null
    )
  }, [eligibleSources, sourceHostId])

  const effectiveSourceHostId = selectedSource?.id ?? null

  const eligibleTargets = useMemo(
    () =>
      hosts.filter(
        (host) =>
          host.id !== effectiveSourceHostId &&
          host.reachable &&
          host.supported &&
          host.info?.canReceiveBundle
      ),
    [hosts, effectiveSourceHostId]
  )

  const validTargetIds = useMemo(() => {
    if (targetIdsOverride !== null) {
      return targetIdsOverride.filter((id) =>
        eligibleTargets.some((host) => host.id === id)
      )
    }
    return eligibleTargets
      .filter((host) => !isSameAsSource(host, selectedSource))
      .map((host) => host.id)
  }, [targetIdsOverride, eligibleTargets, selectedSource])

  const selectedTargets = useMemo(
    () => eligibleTargets.filter((host) => validTargetIds.includes(host.id)),
    [eligibleTargets, validTargetIds]
  )

  const progressByHostId = useMemo(() => {
    const map = new Map<string, SelfDeployTargetProgress>()
    if (latestJob) {
      for (const item of latestJob.targets) {
        map.set(item.hostId, item)
      }
    }
    return map
  }, [latestJob])

  const handleSelectSource = (host: GlobalSelfDeployHost) => {
    setSourceHostId(host.id)
    setTargetIdsOverride(null)
  }

  const handleToggleTarget = (hostId: string, checked: boolean) => {
    setTargetIdsOverride((prev) => {
      const base = prev ?? validTargetIds
      return checked
        ? base.includes(hostId)
          ? base
          : [...base, hostId]
        : base.filter((id) => id !== hostId)
    })
  }

  const handleSelectAllTargets = () => {
    setTargetIdsOverride(eligibleTargets.map((host) => host.id))
  }

  const handleSelectDiffTargets = () => {
    setTargetIdsOverride(
      eligibleTargets
        .filter((host) => !isSameAsSource(host, selectedSource))
        .map((host) => host.id)
    )
  }

  const handleConfirmSync = () => {
    if (!selectedSource || validTargetIds.length === 0) return
    syncMutation.mutate(
      {
        sourceHostId: selectedSource.id,
        targetHostIds: validTargetIds,
        restart: restartAfterSync,
      },
      {
        onSuccess: () => {
          setConfirmOpen(false)
        },
      }
    )
  }

  const onlineCount = hosts.filter((h) => h.reachable).length
  const bundleReadyCount = eligibleSources.length
  const updatableCount = hosts.filter(
    (h) => h.reachable && h.supported && h.info?.canReceiveBundle
  ).length
  const outOfSyncCount = selectedSource
    ? hosts.filter(
        (h) =>
          h.reachable &&
          h.id !== selectedSource.id &&
          !isSameAsSource(h, selectedSource)
      ).length
    : 0

  const localRestarting =
    latestJob?.targets.some(
      (item) => item.isLocal && item.status === "restarting"
    ) ?? false

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="程序部署"
        description={
          data
            ? `基于单文件 hostdeck.mjs 跨主机同步与重启 · 采样 ${formatSampleTime(data.sampledAt)}`
            : "基于单文件 hostdeck.mjs 跨主机同步与重启"
        }
        loading={selfDeployQuery.isLoading}
        actions={
          <RefreshButton
            loading={selfDeployQuery.isFetching}
            disabled={selfDeployQuery.isFetching}
            onRefresh={refresh}
          />
        }
      />

      {localRestarting && latestJobQuery.isError ? (
        <Alert>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <AlertTitle>本机正在重启</AlertTitle>
          <AlertDescription>
            已替换本机 hostdeck.mjs 并触发重启，页面正在等待服务重新上线…
          </AlertDescription>
        </Alert>
      ) : null}

      {selfDeployQuery.isError ? (
        <Alert variant="destructive">
          <TriangleAlert className="size-4" aria-hidden="true" />
          <AlertTitle>加载主机版本失败</AlertTitle>
          <AlertDescription>
            {selfDeployQuery.error instanceof Error
              ? selfDeployQuery.error.message
              : "请稍后重试"}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          title="在线主机"
          value={data ? `${onlineCount} / ${hosts.length}` : "—"}
          icon={<Server aria-hidden="true" />}
        />
        <StatCard
          title="可作同步源"
          value={data ? String(bundleReadyCount) : "—"}
          description="已存在 hostdeck.mjs"
          icon={<PackageCheck aria-hidden="true" />}
        />
        <StatCard
          title="支持在线更新"
          value={data ? String(updatableCount) : "—"}
          description="单文件运行且可写"
          icon={<Rocket aria-hidden="true" />}
        />
        <StatCard
          title="待同步主机"
          value={data && selectedSource ? String(outOfSyncCount) : "—"}
          description={
            selectedSource
              ? `相对 ${selectedSource.name}`
              : "请先选择具备单文件的源"
          }
          icon={<Clock aria-hidden="true" />}
        />
      </div>

      {/* 最近/当前任务摘要 */}
      {latestJob ? (
        <Card size="sm">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
              <Badge variant={jobStatusMeta(latestJob.status).variant}>
                {jobStatusMeta(latestJob.status).label}
              </Badge>
              <span className="font-medium">
                {latestJob.sourceHostName}
                {latestJob.sourceVersion
                  ? `（${latestJob.sourceVersion}）`
                  : ""}
              </span>
              <span className="text-muted-foreground">
                → {latestJob.targets.length} 台主机
              </span>
              {latestJob.bundleSha256 ? (
                <span className="font-mono text-xs text-muted-foreground">
                  SHA-256: {shortSha(latestJob.bundleSha256)}
                </span>
              ) : null}
              {latestJob.phase === "staging" ? (
                <span className="text-xs text-muted-foreground">
                  正在从源主机准备单文件包…
                </span>
              ) : null}
              {latestJob.error ? (
                <span className="text-xs text-destructive">
                  {latestJob.error}
                </span>
              ) : null}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">
              {formatSampleTime(latestJob.updatedAt)}
            </span>
          </CardContent>
        </Card>
      ) : null}

      {/* 操作栏 */}
      <div className="flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          {selectedSource ? (
            <>
              <span className="text-muted-foreground">源：</span>
              <Badge variant="secondary" className="font-medium">
                {selectedSource.name}
                {getEffectiveBundleVersion(selectedSource)
                  ? ` · ${getEffectiveBundleVersion(selectedSource)}`
                  : ""}
              </Badge>
              <span className="text-muted-foreground">
                → 已选 {validTargetIds.length} 台目标
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">
              暂无可用的 hostdeck.mjs 同步源（可在源码主机上点击「构建单文件」）
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={eligibleTargets.length === 0 || isJobRunning}
            onClick={handleSelectDiffTargets}
          >
            仅选版本不同
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={eligibleTargets.length === 0 || isJobRunning}
            onClick={handleSelectAllTargets}
          >
            全选可更新
          </Button>

          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger
              render={
                <Button
                  size="sm"
                  disabled={
                    !selectedSource ||
                    validTargetIds.length === 0 ||
                    isJobRunning ||
                    syncMutation.isPending
                  }
                />
              }
            >
              {isJobRunning ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Rocket className="size-4" aria-hidden="true" />
              )}
              {restartAfterSync ? "同步并重启选中主机" : "同步选中主机"}
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  确认同步 hostdeck.mjs 到 {selectedTargets.length} 台主机？
                </AlertDialogTitle>
                <AlertDialogDescription>
                  源主机：{selectedSource?.name}（
                  {selectedSource
                    ? (getEffectiveBundleVersion(selectedSource) ??
                      "未记录版本")
                    : "—"}
                  {selectedSource?.info?.bundleSha256
                    ? `，SHA-256 ${shortSha(selectedSource.info.bundleSha256)}`
                    : ""}
                  {selectedSource?.info?.bundleSize
                    ? `，${formatBytes(selectedSource.info.bundleSize)}`
                    : ""}
                  ）。目标主机：{selectedTargets.map((t) => t.name).join("、")}
                  。
                  {restartAfterSync
                    ? "文件通过 SHA-256 校验并原子替换后，目标主机将依次优雅退出并由进程守护拉起，期间连接会短暂中断。"
                    : "本次仅替换目标主机的 hostdeck.mjs 文件，不自动重启进程。"}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="flex items-center gap-2 py-2">
                <Checkbox
                  id="self-deploy-restart-toggle"
                  checked={restartAfterSync}
                  onCheckedChange={(checked) =>
                    setRestartAfterSync(Boolean(checked))
                  }
                />
                <label
                  htmlFor="self-deploy-restart-toggle"
                  className="cursor-pointer text-sm select-none"
                >
                  同步完成后自动重启目标主机
                </label>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>取消</AlertDialogCancel>
                <AlertDialogAction
                  disabled={syncMutation.isPending}
                  onClick={handleConfirmSync}
                >
                  {syncMutation.isPending ? "正在启动…" : null}
                  {!syncMutation.isPending
                    ? restartAfterSync
                      ? "开始同步并重启"
                      : "开始同步文件"
                    : null}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {/* 主机版本列表 */}
      {selfDeployQuery.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : hosts.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            暂无已启用的主机
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 手机端单列卡片 */}
          <div className="flex flex-col gap-3 md:hidden">
            {hosts.map((host) => {
              const info = host.info
              const isSource = effectiveSourceHostId === host.id
              const mobileCheckboxId = `self-deploy-target-mobile-${host.id}`
              const canBeSource = Boolean(
                host.reachable && host.supported && info?.bundleAvailable
              )
              const canBeTarget = Boolean(
                !isSource &&
                  host.reachable &&
                  host.supported &&
                  info?.canReceiveBundle
              )
              const targetChecked = validTargetIds.includes(host.id)
              const sameAsSource =
                selectedSource && !isSource
                  ? isSameAsSource(host, selectedSource)
                  : false
              const progress = progressByHostId.get(host.id)
              const bundleStaleVsRunning = Boolean(
                info?.runtimeMode === "source" &&
                  info.bundleAvailable &&
                  info.bundleVersion &&
                  info.bundleVersion !== info.version
              )

              return (
                <Card key={host.id} size="sm">
                  <CardContent className="flex flex-col gap-3 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <StatusDot
                          tone={host.reachable ? "success" : "destructive"}
                        />
                        <HostIcon
                          icon={host.icon}
                          iconColor={host.iconColor}
                          isLocal={host.isLocal}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">
                            {host.name}
                          </div>
                          <div className="truncate font-mono text-xs text-muted-foreground">
                            {host.isLocal ? "本机" : (host.hostAddress ?? "—")}
                          </div>
                        </div>
                      </div>
                      {sameAsSource ? (
                        <Badge variant="outline">与源一致</Badge>
                      ) : selectedSource && !isSource && host.reachable ? (
                        <Badge variant="secondary">版本不同</Badge>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="text-muted-foreground">运行版本</div>
                        <div className="font-mono font-medium">
                          {host.version ?? "—"}
                        </div>
                        <div className="text-muted-foreground">
                          {formatBuildTime(host.builtAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">单文件包</div>
                        {info?.bundleAvailable ? (
                          <>
                            <div className="font-mono">
                              {formatBytes(info.bundleSize ?? 0)} ·{" "}
                              {shortSha(info.bundleSha256) ?? "—"}
                            </div>
                            <div className="text-muted-foreground">
                              {info.bundleVersion ?? "未记录版本"}
                              {bundleStaleVsRunning ? "（旧于运行版）" : ""}
                            </div>
                          </>
                        ) : (
                          <div className="text-muted-foreground">
                            {host.error ?? "未构建 / 不可用"}
                          </div>
                        )}
                      </div>
                    </div>

                    {progress ? (
                      <TargetProgressView progress={progress} />
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant={isSource ? "default" : "outline"}
                        disabled={!canBeSource || isJobRunning}
                        onClick={() => handleSelectSource(host)}
                      >
                        <CircleDot className="size-3.5" aria-hidden="true" />
                        {isSource ? "当前源" : "设为源"}
                      </Button>

                      <label
                        htmlFor={mobileCheckboxId}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                          canBeTarget && !isJobRunning
                            ? "cursor-pointer"
                            : "cursor-not-allowed opacity-50"
                        }`}
                      >
                        <Checkbox
                          id={mobileCheckboxId}
                          checked={targetChecked}
                          disabled={!canBeTarget || isJobRunning}
                          onCheckedChange={(checked) =>
                            handleToggleTarget(host.id, Boolean(checked))
                          }
                        />
                        同步目标
                      </label>

                      {info?.canBuildBundle ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={buildMutation.isPending || isJobRunning}
                          onClick={() => buildMutation.mutate(host.id)}
                        >
                          {buildMutation.isPending &&
                          buildMutation.variables === host.id ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Hammer className="size-3.5" aria-hidden="true" />
                          )}
                          {info.bundleAvailable ? "重新构建" : "构建单文件"}
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* 桌面端表格 */}
          <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[100px]">作为源</TableHead>
                  <TableHead className="w-[90px]">同步目标</TableHead>
                  <TableHead>主机</TableHead>
                  <TableHead>运行版本 / 形态</TableHead>
                  <TableHead>单文件 hostdeck.mjs</TableHead>
                  <TableHead>重启方式</TableHead>
                  <TableHead className="min-w-[200px]">状态 / 操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {hosts.map((host) => {
                  const info = host.info
                  const isSource = effectiveSourceHostId === host.id
                  const canBeSource = Boolean(
                    host.reachable && host.supported && info?.bundleAvailable
                  )
                  const canBeTarget = Boolean(
                    !isSource &&
                      host.reachable &&
                      host.supported &&
                      info?.canReceiveBundle
                  )
                  const targetChecked = validTargetIds.includes(host.id)
                  const sameAsSource =
                    selectedSource && !isSource
                      ? isSameAsSource(host, selectedSource)
                      : false
                  const progress = progressByHostId.get(host.id)
                  const bundleStaleVsRunning = Boolean(
                    info?.runtimeMode === "source" &&
                      info.bundleAvailable &&
                      info.bundleVersion &&
                      info.bundleVersion !== info.version
                  )

                  return (
                    <TableRow key={host.id}>
                      <TableCell>
                        <Button
                          size="sm"
                          variant={isSource ? "default" : "outline"}
                          disabled={!canBeSource || isJobRunning}
                          onClick={() => handleSelectSource(host)}
                          aria-label={`选择 ${host.name} 作为同步源`}
                        >
                          {isSource ? "已选" : "设为源"}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Checkbox
                          aria-label={`选择 ${host.name} 作为同步目标`}
                          checked={targetChecked}
                          disabled={!canBeTarget || isJobRunning}
                          onCheckedChange={(checked) =>
                            handleToggleTarget(host.id, Boolean(checked))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-0 items-center gap-2">
                          <StatusDot
                            tone={host.reachable ? "success" : "destructive"}
                          />
                          <HostIcon
                            icon={host.icon}
                            iconColor={host.iconColor}
                            isLocal={host.isLocal}
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {host.name}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {host.isLocal
                                ? "本机"
                                : (host.hostAddress ?? "—")}
                              {host.relayOrigin ? " · 经中转" : ""}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-medium">
                              {host.version ?? "—"}
                            </span>
                            {info ? (
                              <Badge variant="outline">
                                {info.runtimeMode === "bundle"
                                  ? "单文件"
                                  : "源码"}
                              </Badge>
                            ) : null}
                            {sameAsSource ? (
                              <Badge variant="outline">与源一致</Badge>
                            ) : selectedSource &&
                              !isSource &&
                              host.reachable ? (
                              <Badge variant="secondary">版本不同</Badge>
                            ) : null}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {formatBuildTime(host.builtAt)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {info?.bundleAvailable ? (
                          <div className="flex flex-col gap-0.5 text-xs">
                            <div className="font-mono">
                              {formatBytes(info.bundleSize ?? 0)} ·{" "}
                              {shortSha(info.bundleSha256) ?? "—"}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                              <span>{info.bundleVersion ?? "未记录版本"}</span>
                              <span>
                                {formatBuildTime(
                                  info.bundleBuiltAt ?? info.bundleMtimeMs
                                )}
                              </span>
                              {bundleStaleVsRunning ? (
                                <Badge variant="secondary">旧于运行版</Badge>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {host.error ?? "未构建单文件包"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {info ? (
                          <div className="flex flex-col gap-0.5 text-xs">
                            <span>{restartMethodLabel(host)}</span>
                            {info.runtimeMode === "bundle" &&
                            !info.managedBySupervisor ? (
                              <span className="text-muted-foreground">
                                {missingSupervisorHint(host)}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1.5">
                          {progress ? (
                            <TargetProgressView progress={progress} />
                          ) : host.error ? (
                            <span className="break-words text-xs text-muted-foreground">
                              {host.error}
                            </span>
                          ) : info?.runtimeMode === "source" ? (
                            <span className="text-xs text-muted-foreground">
                              仅可作为源（不接受单文件覆盖）
                            </span>
                          ) : null}
                          {info?.canBuildBundle ? (
                            <div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={
                                  buildMutation.isPending || isJobRunning
                                }
                                onClick={() => buildMutation.mutate(host.id)}
                              >
                                {buildMutation.isPending &&
                                buildMutation.variables === host.id ? (
                                  <Loader2
                                    className="size-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Hammer
                                    className="size-3.5"
                                    aria-hidden="true"
                                  />
                                )}
                                {info.bundleAvailable
                                  ? "重新构建单文件"
                                  : "构建单文件"}
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  )
}
