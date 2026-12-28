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
  AlertDialogTrigger,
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
import { Progress } from "@freewind-ui/primitives/progress"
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
import type {
  GlobalSelfDeployHost,
  SelfDeployTargetProgress,
  SelfDeployTargetStatus,
} from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { HostIcon } from "@web/components/custom/HostIcon"
import {
  CheckCircle2,
  CircleHelp,
  Hammer,
  Loader2,
  Rocket,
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

const missingSupervisorHint = (host: GlobalSelfDeployHost): string => {
  const platform = host.info?.platform
  if (platform === "darwin") return "无 launchd"
  if (platform === "linux") return "无 systemd"
  return "无进程守护"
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
            {percent}%
          </span>
        ) : null}
      </div>
      {progress.status === "uploading" && progress.totalBytes ? (
        <Progress value={percent} className="max-w-32" />
      ) : null}
      {progress.error ? (
        <span className="break-words text-xs text-destructive">
          {progress.error}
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
  const localRestarting =
    latestJob?.targets.some(
      (item) => item.isLocal && item.status === "restarting"
    ) ?? false

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Rocket className="size-4 shrink-0" aria-hidden="true" />
        <PageHeader title="程序部署" loading={selfDeployQuery.isLoading} />
        {data ? (
          <Badge variant="outline" className="font-mono">
            {onlineCount}/{hosts.length} 在线 ·{" "}
            {formatSampleTime(data.sampledAt)}
          </Badge>
        ) : null}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="查看程序部署说明"
              >
                <CircleHelp className="size-4" aria-hidden="true" />
              </Button>
            }
          />
          <PopoverContent align="start" className="w-80 text-xs">
            <PopoverHeader>
              <PopoverTitle>单文件跨主机部署说明</PopoverTitle>
            </PopoverHeader>
            <p className="leading-5 text-muted-foreground">
              从一台具备 <span className="font-mono">hostdeck.mjs</span>{" "}
              的源主机同步到其他单文件运行主机；文件经 SHA-256
              校验并原子替换后按需重启。源码运行的主机仅可作为源，不接受覆盖。
            </p>
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex flex-wrap gap-2">
          <RefreshButton
            loading={selfDeployQuery.isFetching}
            disabled={selfDeployQuery.isFetching}
            onRefresh={refresh}
          />
        </div>
      </header>
      <Separator />

      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4">
        <div className="flex min-w-0 flex-col gap-3">
          {localRestarting && latestJobQuery.isError ? (
            <Alert className="py-2.5">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <AlertTitle>本机正在重启</AlertTitle>
              <AlertDescription>
                已替换本机 hostdeck.mjs，正在等待服务重新上线…
              </AlertDescription>
            </Alert>
          ) : null}

          {selfDeployQuery.isError ? (
            <Alert variant="destructive" className="py-2.5">
              <TriangleAlert className="size-4" aria-hidden="true" />
              <AlertTitle>加载主机版本失败</AlertTitle>
              <AlertDescription>
                {selfDeployQuery.error instanceof Error
                  ? selfDeployQuery.error.message
                  : "请稍后重试"}
              </AlertDescription>
            </Alert>
          ) : null}

          {latestJob ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge variant={jobStatusMeta(latestJob.status).variant}>
                  {jobStatusMeta(latestJob.status).label}
                </Badge>
                <span className="truncate font-medium">
                  {latestJob.sourceHostName} → {latestJob.targets.length} 台主机
                </span>
                {latestJob.phase === "staging" ? (
                  <span className="text-muted-foreground">正在准备安装包…</span>
                ) : null}
                {latestJob.error ? (
                  <span className="text-destructive">{latestJob.error}</span>
                ) : null}
              </div>
              <span className="font-mono tabular-nums text-muted-foreground">
                {formatSampleTime(latestJob.updatedAt)}
              </span>
            </div>
          ) : null}

          {selfDeployQuery.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : hosts.length === 0 ? (
            <div className="rounded-lg border bg-card py-10 text-center text-sm text-muted-foreground">
              暂无已启用的主机
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>主机</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead>当前版本</TableHead>
                      <TableHead className="text-right">① 源主机</TableHead>
                      <TableHead className="text-center">② 目标</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {hosts.map((host) => {
                      const info = host.info
                      const isSource = effectiveSourceHostId === host.id
                      const canBeSource = Boolean(
                        host.reachable &&
                          host.supported &&
                          info?.bundleAvailable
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
                      const unavailable = !host.reachable || !host.supported
                      const bundleStaleVsRunning = Boolean(
                        info?.runtimeMode === "source" &&
                          info.bundleAvailable &&
                          info.bundleVersion &&
                          info.bundleVersion !== info.version
                      )
                      const hostTooltip = [
                        host.isLocal ? "本机" : host.hostAddress,
                        host.relayOrigin ? "经中转" : null,
                        info?.runtimeMode === "source"
                          ? "源码运行"
                          : info?.runtimeMode === "bundle"
                            ? "单文件运行"
                            : null,
                        info?.bundleSha256
                          ? `SHA-256: ${shortSha(info.bundleSha256)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")

                      return (
                        <TableRow
                          key={host.id}
                          data-selected={targetChecked ? "true" : undefined}
                          className={
                            isSource
                              ? "bg-primary/5 hover:bg-primary/10"
                              : unavailable
                                ? "opacity-60"
                                : undefined
                          }
                        >
                          <TableCell className="whitespace-nowrap">
                            <div
                              className="flex items-center gap-2"
                              title={hostTooltip || undefined}
                            >
                              <StatusDot
                                tone={
                                  host.reachable ? "success" : "destructive"
                                }
                              />
                              <HostIcon
                                icon={host.icon}
                                iconColor={host.iconColor}
                                isLocal={host.isLocal}
                              />
                              <span className="font-medium">{host.name}</span>
                              {host.isLocal ? (
                                <Badge variant="outline">本机</Badge>
                              ) : null}
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-nowrap">
                            {unavailable ? (
                              <Badge variant="outline">
                                {!host.reachable ? "不可达" : "未支持"}
                              </Badge>
                            ) : progress ? (
                              <TargetProgressView progress={progress} />
                            ) : isSource ? (
                              <div className="flex items-center gap-1.5">
                                <Badge variant="default">源主机</Badge>
                                {bundleStaleVsRunning ? (
                                  <Badge variant="secondary">
                                    包旧于运行版
                                  </Badge>
                                ) : null}
                              </div>
                            ) : sameAsSource ? (
                              <Badge variant="outline">已同步</Badge>
                            ) : info?.runtimeMode === "source" ? (
                              <Badge variant="outline">源码</Badge>
                            ) : selectedSource ? (
                              <div className="flex items-center gap-1.5">
                                <Badge variant="secondary">待更新</Badge>
                                {info?.runtimeMode === "bundle" &&
                                !info.managedBySupervisor ? (
                                  <span className="text-xs text-muted-foreground">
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

                          <TableCell className="whitespace-nowrap">
                            {unavailable ? (
                              <span className="text-xs text-muted-foreground">
                                {host.error ?? "不可用"}
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span
                                  className="font-mono text-xs font-medium"
                                  title={
                                    info?.bundleVersion &&
                                    info.bundleVersion !== host.version
                                      ? `安装包版本：${info.bundleVersion}`
                                      : undefined
                                  }
                                >
                                  {host.version ?? "—"}
                                </span>
                                {host.builtAt ? (
                                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                    {formatBuildTime(host.builtAt)}
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {info?.canBuildBundle ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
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
                                  {info.bundleAvailable ? "重建" : "构建"}
                                </Button>
                              ) : null}
                              {canBeSource ? (
                                <Button
                                  size="sm"
                                  variant={isSource ? "default" : "outline"}
                                  disabled={isJobRunning}
                                  onClick={() => handleSelectSource(host)}
                                  aria-label={`选择 ${host.name} 作为同步源`}
                                >
                                  {isSource ? (
                                    <>
                                      <CheckCircle2 className="size-3.5" />
                                      当前源
                                    </>
                                  ) : (
                                    "设为源"
                                  )}
                                </Button>
                              ) : !info?.canBuildBundle ? (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              ) : null}
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-nowrap text-center">
                            {canBeTarget ? (
                              <div className="inline-flex items-center justify-center">
                                <Checkbox
                                  aria-label={`选择 ${host.name} 作为同步目标`}
                                  checked={targetChecked}
                                  disabled={isJobRunning}
                                  onCheckedChange={(checked) =>
                                    handleToggleTarget(
                                      host.id,
                                      Boolean(checked)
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

              {/* 底部步骤化操作栏 */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-3 py-2">
                <div className="text-xs text-muted-foreground">
                  {!selectedSource ? (
                    <span>① 请先在表中点击「构建」或「设为源」</span>
                  ) : validTargetIds.length === 0 ? (
                    <span>
                      源：
                      <strong className="text-foreground">
                        {selectedSource.name}
                      </strong>
                      {eligibleTargets.length === 0
                        ? " · 暂无可更新目标"
                        : " → ② 请勾选目标主机"}
                    </span>
                  ) : (
                    <span>
                      源：
                      <strong className="text-foreground">
                        {selectedSource.name}
                      </strong>
                      {" → "}
                      已选{" "}
                      <strong className="text-foreground">
                        {validTargetIds.length}
                      </strong>{" "}
                      台目标
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {eligibleTargets.length > 0 ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isJobRunning}
                        onClick={handleSelectDiffTargets}
                      >
                        仅选待更新
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isJobRunning}
                        onClick={handleSelectAllTargets}
                      >
                        全选
                      </Button>
                    </>
                  ) : null}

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
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Rocket className="size-3.5" aria-hidden="true" />
                      )}
                      {restartAfterSync ? "同步并重启选中主机" : "同步选中主机"}
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          确认同步 hostdeck.mjs 到 {selectedTargets.length}{" "}
                          台主机？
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
                          ）。目标主机：
                          {selectedTargets.map((t) => t.name).join("、")}。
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
                          {syncMutation.isPending
                            ? "正在启动…"
                            : restartAfterSync
                              ? "开始同步并重启"
                              : "开始同步文件"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
