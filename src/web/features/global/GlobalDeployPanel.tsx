import { SplitButton } from "@freewind-ui/components/split-button"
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
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Progress } from "@freewind-ui/primitives/progress"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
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
import { restartSelfSystemService } from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useMutation } from "@tanstack/react-query"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import {
  CheckCircle2,
  CircleHelp,
  Hammer,
  Loader2,
  Rocket,
  RotateCw,
  TriangleAlert,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { formatSampleTime } from "./components"
import type { useGlobalSelfDeploy } from "./queries"

const formatBuildTime = (
  ms: number | null | undefined,
  withSeconds = false
): string => {
  if (!ms) return "—"
  return new Date(ms).toLocaleString("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
  })
}

const shortSha = (sha: string | null | undefined): string | null =>
  sha ? sha.slice(0, 8) : null

export const isAndroidDeployHost = (host: GlobalSelfDeployHost): boolean =>
  host.info?.platform === "android"

const isElevatedAndroidHost = (host: GlobalSelfDeployHost): boolean =>
  Boolean(
    host.version?.endsWith("-android-root") ||
      host.version?.endsWith("-android-shizuku") ||
      host.version?.includes("+android-root") ||
      host.version?.includes("+android-shizuku")
  )

const getEffectiveBundleVersion = (host: GlobalSelfDeployHost): string | null =>
  host.info?.bundleVersion ?? host.version

const getEffectiveBundleBuiltAt = (host: GlobalSelfDeployHost): number | null =>
  host.info?.bundleBuiltAt ?? host.builtAt

const hasAnySourceArtifact = (host: GlobalSelfDeployHost): boolean =>
  Boolean(host.info?.bundleAvailable || host.info?.androidApkAvailable)

const canSourceDeployTo = (
  source: GlobalSelfDeployHost | null,
  target: GlobalSelfDeployHost
): boolean => {
  if (!source) return false
  if (isAndroidDeployHost(target)) {
    return Boolean(source.info?.androidApkAvailable)
  }
  return Boolean(source.info?.bundleAvailable)
}

export const isSameAsDeploySource = (
  host: GlobalSelfDeployHost,
  source: GlobalSelfDeployHost | null
): boolean => {
  if (!source) return false

  if (isAndroidDeployHost(host)) {
    if (!source.info?.androidApkAvailable) return false
    const apkVer = source.info.androidApkVersion
    const apkBuiltAt = source.info.androidApkBuiltAt
    const versionMatches =
      !apkVer ||
      host.version === apkVer ||
      Boolean(host.version?.startsWith(`${apkVer}-`)) ||
      Boolean(host.version?.startsWith(`${apkVer}+`))
    const builtAtMatches =
      apkBuiltAt === null ||
      host.builtAt === null ||
      host.builtAt === apkBuiltAt
    return Boolean(versionMatches && builtAtMatches && (apkVer || apkBuiltAt))
  }

  if (!source.info?.bundleAvailable) return false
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

export type SourceBundleRelation = "fresh" | "stale" | "newer_unrestarted"

export const getSourceBundleRelation = (
  host: GlobalSelfDeployHost | null
): SourceBundleRelation => {
  const info = host?.info
  if (info?.runtimeMode !== "source" || !info.bundleAvailable) {
    return "fresh"
  }
  if (info.bundleBuiltAt !== null && info.builtAt !== null) {
    if (info.bundleBuiltAt < info.builtAt) {
      return "stale"
    }
    if (
      info.bundleBuiltAt > info.builtAt ||
      (info.bundleVersion &&
        info.version &&
        info.bundleVersion !== info.version)
    ) {
      return "newer_unrestarted"
    }
    return "fresh"
  }
  if (
    info.bundleVersion &&
    info.version &&
    info.bundleVersion !== info.version
  ) {
    return "stale"
  }
  return "fresh"
}

export const isSourceBundleStale = (
  host: GlobalSelfDeployHost | null
): boolean => getSourceBundleRelation(host) === "stale"

export const canSelectLocalSourceAsTarget = (
  host: GlobalSelfDeployHost,
  source: GlobalSelfDeployHost | null
): boolean =>
  Boolean(
    source &&
      host.id === source.id &&
      host.isLocal &&
      host.reachable &&
      host.supported &&
      host.info?.runtimeMode === "source" &&
      host.info.bundleAvailable &&
      host.info.managedBySupervisor &&
      getSourceBundleRelation(host) === "newer_unrestarted"
  )

const isRunningSameAsSourceRunning = (
  host: GlobalSelfDeployHost,
  source: GlobalSelfDeployHost
): boolean => {
  if (!source.version || !host.version) return false
  if (host.version !== source.version) return false
  if (host.builtAt !== null && source.builtAt !== null) {
    return host.builtAt === source.builtAt
  }
  return true
}

type TargetVersionRelation = "synced" | "behind" | "ahead" | "different"

const compareTargetToSource = (
  host: GlobalSelfDeployHost,
  source: GlobalSelfDeployHost
): TargetVersionRelation => {
  if (isSameAsDeploySource(host, source)) return "synced"

  const android = isAndroidDeployHost(host)
  // 当源主机安装包旧于自身运行版时，目标主机仅按自身与源主机的运行版本对比，不把「待重编源」细节摊到每行
  const compareToSourceRunning = !android && isSourceBundleStale(source)
  if (compareToSourceRunning && isRunningSameAsSourceRunning(host, source)) {
    return "synced"
  }

  const sourceBuiltAt = android
    ? (source.info?.androidApkBuiltAt ?? null)
    : compareToSourceRunning
      ? source.builtAt
      : getEffectiveBundleBuiltAt(source)
  if (host.builtAt !== null && sourceBuiltAt !== null) {
    if (host.builtAt < sourceBuiltAt) return "behind"
    if (host.builtAt > sourceBuiltAt) return "ahead"
  }
  return "different"
}

const shouldAutoSelectRelation = (
  relation: TargetVersionRelation,
  sourceStale: boolean
): boolean =>
  !sourceStale && (relation === "behind" || relation === "different")

/** 计算程序部署 Tab 顶部圆点语义状态。 */
export const summarizeDeployStatus = (
  hosts: readonly GlobalSelfDeployHost[],
  isJobRunning: boolean
): {
  tone: "success" | "warning" | "destructive" | "neutral" | "primary"
  label: string
} => {
  if (isJobRunning) return { tone: "primary", label: "部署中" }
  if (hosts.length === 0) return { tone: "neutral", label: "暂无主机" }
  const sources = hosts.filter(
    (h) => h.reachable && h.supported && hasAnySourceArtifact(h)
  )
  const latestSource =
    [...sources].sort((a, b) => {
      const aTime =
        getEffectiveBundleBuiltAt(a) ??
        a.info?.bundleMtimeMs ??
        a.info?.androidApkBuiltAt ??
        0
      const bTime =
        getEffectiveBundleBuiltAt(b) ??
        b.info?.bundleMtimeMs ??
        b.info?.androidApkBuiltAt ??
        0
      return bTime - aTime
    })[0] ?? null
  if (!latestSource) return { tone: "neutral", label: "无可用源" }
  if (isSourceBundleStale(latestSource)) {
    return { tone: "warning", label: "安装包已过期" }
  }
  if (getSourceBundleRelation(latestSource) === "newer_unrestarted") {
    return { tone: "warning", label: "待重启生效" }
  }
  const hasLagging = hosts.some(
    (host) =>
      host.id !== latestSource.id &&
      host.reachable &&
      host.supported &&
      host.info?.canReceiveBundle &&
      canSourceDeployTo(latestSource, host) &&
      shouldAutoSelectRelation(compareTargetToSource(host, latestSource), false)
  )
  return hasLagging
    ? { tone: "warning", label: "有主机落后" }
    : { tone: "success", label: "已同步" }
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

type GlobalDeployPanelProps = {
  state: ReturnType<typeof useGlobalSelfDeploy>
}

export const GlobalDeployPanel = ({ state }: GlobalDeployPanelProps) => {
  const {
    selfDeployQuery,
    latestJobQuery,
    buildMutation,
    syncMutation,
    isJobRunning,
  } = state

  const data = selfDeployQuery.data
  const hosts = data?.hosts ?? []
  const latestJob = latestJobQuery.data?.job ?? null

  const [sourceHostId, setSourceHostId] = useState<string | null>(null)
  const [targetIdsOverride, setTargetIdsOverride] = useState<string[] | null>(
    null
  )
  const [restartAfterSync, setRestartAfterSync] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [restartConfirmHost, setRestartConfirmHost] =
    useState<GlobalSelfDeployHost | null>(null)

  const restartSourceMutation = useMutation({
    mutationFn: (host: GlobalSelfDeployHost) =>
      restartSelfSystemService(host.isLocal ? LOCAL_HOST_ID : host.id),
    onSuccess: (res) => {
      setRestartConfirmHost(null)
      toast.success(res.message || "已触发重启，请稍后刷新查看新版本")
      window.setTimeout(() => {
        void selfDeployQuery.refetch()
      }, 2_500)
    },
    onError: (err) => {
      toast.error(describeError(err))
    },
  })

  const eligibleSources = useMemo(
    () =>
      hosts.filter(
        (host) => host.reachable && host.supported && hasAnySourceArtifact(host)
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
        const aTime =
          getEffectiveBundleBuiltAt(a) ??
          a.info?.bundleMtimeMs ??
          a.info?.androidApkBuiltAt ??
          0
        const bTime =
          getEffectiveBundleBuiltAt(b) ??
          b.info?.bundleMtimeMs ??
          b.info?.androidApkBuiltAt ??
          0
        return bTime - aTime
      })[0] ?? null
    )
  }, [eligibleSources, sourceHostId])

  const effectiveSourceHostId = selectedSource?.id ?? null

  const eligibleTargets = useMemo(
    () =>
      hosts.filter(
        (host) =>
          canSelectLocalSourceAsTarget(host, selectedSource) ||
          (host.id !== effectiveSourceHostId &&
            host.reachable &&
            host.supported &&
            host.info?.canReceiveBundle &&
            canSourceDeployTo(selectedSource, host))
      ),
    [hosts, effectiveSourceHostId, selectedSource]
  )

  const selectedSourceStale =
    getSourceBundleRelation(selectedSource) === "stale"

  const validTargetIds = useMemo(() => {
    if (targetIdsOverride !== null) {
      return targetIdsOverride.filter((id) =>
        eligibleTargets.some((host) => host.id === id)
      )
    }
    if (!selectedSource) return []
    return eligibleTargets
      .filter(
        (host) =>
          canSelectLocalSourceAsTarget(host, selectedSource) ||
          shouldAutoSelectRelation(
            compareTargetToSource(host, selectedSource),
            !isAndroidDeployHost(host) && selectedSourceStale
          )
      )
      .map((host) => host.id)
  }, [targetIdsOverride, eligibleTargets, selectedSource, selectedSourceStale])

  const selectedTargets = useMemo(
    () => eligibleTargets.filter((host) => validTargetIds.includes(host.id)),
    [eligibleTargets, validTargetIds]
  )

  const selectedIncludesLocalSource = Boolean(
    selectedSource &&
      selectedTargets.some((host) => host.id === selectedSource.id)
  )
  const selectedRemoteTargets = selectedTargets.filter(
    (host) => host.id !== effectiveSourceHostId
  )
  const selectedSingleCount = selectedRemoteTargets.filter(
    (h) => !isAndroidDeployHost(h)
  ).length
  const selectedAndroidCount =
    selectedRemoteTargets.length - selectedSingleCount

  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null)

  const showJobBanner = Boolean(
    latestJob &&
      (latestJob.status === "running" ||
        (latestJob.status !== "succeeded" &&
          latestJob.jobId !== dismissedJobId))
  )

  const progressByHostId = useMemo(() => {
    const map = new Map<string, SelfDeployTargetProgress>()
    if (latestJob && latestJob.jobId !== dismissedJobId) {
      const hostById = new Map(hosts.map((host) => [host.id, host]))
      const sampledAt = data?.sampledAt ?? null
      for (const item of latestJob.targets) {
        if (
          latestJob.status === "running" ||
          item.status === "failed" ||
          item.status === "unknown"
        ) {
          map.set(item.hostId, item)
          continue
        }
        // 任务刚完成但 selfDeployQuery 尚未刷新到完成时刻时，若缓存行仍停留在旧版本，继续保留「已完成」避免闪回「落后于源」
        if (
          item.status === "succeeded" &&
          (item.verifiedVersion !== null || item.verifiedBuiltAt !== null)
        ) {
          const doneAt = item.finishedAt ?? latestJob.updatedAt
          const host = hostById.get(item.hostId)
          const cacheStale = sampledAt === null || sampledAt < doneAt
          const hostMismatch =
            !host ||
            (item.verifiedVersion !== null &&
              host.version !== item.verifiedVersion) ||
            (item.verifiedBuiltAt !== null &&
              host.builtAt !== item.verifiedBuiltAt)
          if (cacheStale && hostMismatch) {
            map.set(item.hostId, item)
          }
        }
      }
    }
    return map
  }, [latestJob, dismissedJobId, hosts, data?.sampledAt])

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
    if (!selectedSource) return
    setTargetIdsOverride(
      eligibleTargets
        .filter((host) => {
          if (canSelectLocalSourceAsTarget(host, selectedSource)) return true
          const relation = compareTargetToSource(host, selectedSource)
          return relation === "behind" || relation === "different"
        })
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
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Rocket className="size-4 shrink-0" aria-hidden="true" />
        <h2 className="text-base font-semibold">程序部署</h2>
        {data ? (
          <Badge variant="outline" className="font-mono">
            {onlineCount}/{hosts.length} 在线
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
              <PopoverTitle>两种部署模式</PopoverTitle>
            </PopoverHeader>
            <div className="space-y-2 leading-5 text-muted-foreground">
              <p>
                <strong className="text-foreground">单文件模式：</strong>
                已有 <span className="font-mono">hostdeck.mjs</span>{" "}
                的节点，可直接作为源同步到其他单文件节点。
              </p>
              <p>
                <strong className="text-foreground">源码编译模式：</strong>
                含源代码的节点可编译服务端单文件与 Android APK（需本机
                Gradle），然后一次同步部署到所有目标主机（Android 需 Root 或
                Shizuku 静默更新）。
              </p>
            </div>
          </PopoverContent>
        </Popover>
      </div>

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

      {showJobBanner && latestJob ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-surface px-3 py-2 text-xs">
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
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-muted-foreground">
              {formatSampleTime(latestJob.updatedAt)}
            </span>
            {latestJob.status !== "running" ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDismissedJobId(latestJob.jobId)}
              >
                收起
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {selectedSource && selectedSourceStale && selectedSource.info ? (
        <Alert className="flex flex-wrap items-center justify-between gap-2 border-warning/40 bg-warning/10 py-2.5">
          <div className="flex min-w-0 items-start gap-2">
            <TriangleAlert
              className="mt-0.5 size-4 shrink-0 text-warning"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <AlertTitle>安装包已过期</AlertTitle>
              <AlertDescription>
                {selectedSource.name} 的单文件包（
                {selectedSource.info.bundleVersion ?? "旧版本"}
                ）旧于当前运行版（{selectedSource.version ?? "—"}
                ），请先重新编译再同步，避免覆盖成旧版。
              </AlertDescription>
            </div>
          </div>
          {selectedSource.info.canBuildBundle ? (
            <Button
              size="sm"
              variant="outline"
              disabled={buildMutation.isPending || isJobRunning}
              onClick={() =>
                buildMutation.mutate({
                  hostId: selectedSource.id,
                  target: "single",
                })
              }
            >
              {buildMutation.isPending &&
              buildMutation.variables?.hostId === selectedSource.id ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Hammer className="size-3.5" aria-hidden="true" />
              )}
              重新编译
            </Button>
          ) : null}
        </Alert>
      ) : null}

      {selfDeployQuery.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : hosts.length === 0 ? (
        <div className="rounded-lg border bg-surface py-10 text-center text-sm text-muted-foreground">
          暂无已启用的主机
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-surface">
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
                  const android = isAndroidDeployHost(host)
                  const isSource = effectiveSourceHostId === host.id
                  const canBuildSingle = Boolean(info?.canBuildBundle)
                  const canBuildAndroid = Boolean(info?.canBuildAndroid)
                  const canBuildAny = canBuildSingle || canBuildAndroid
                  const isBuildingThis =
                    buildMutation.isPending &&
                    buildMutation.variables?.hostId === host.id
                  const canBeSource = Boolean(
                    host.reachable &&
                      host.supported &&
                      hasAnySourceArtifact(host)
                  )
                  const sourceHasArtifact = canSourceDeployTo(
                    selectedSource,
                    host
                  )
                  const isLocalSourceTarget = canSelectLocalSourceAsTarget(
                    host,
                    selectedSource
                  )
                  const canBeTarget = Boolean(
                    isLocalSourceTarget ||
                      (!isSource &&
                        host.reachable &&
                        host.supported &&
                        info?.canReceiveBundle &&
                        sourceHasArtifact)
                  )
                  const targetChecked = validTargetIds.includes(host.id)
                  const relation =
                    selectedSource && !isSource
                      ? compareTargetToSource(host, selectedSource)
                      : null
                  const progress = progressByHostId.get(host.id)
                  const unavailable = !host.reachable || !host.supported
                  const bundleRelation = getSourceBundleRelation(host)
                  const showRestartPrimary =
                    isSource &&
                    bundleRelation === "newer_unrestarted" &&
                    Boolean(info?.managedBySupervisor)
                  const isRestartingThis =
                    restartSourceMutation.isPending &&
                    restartSourceMutation.variables?.id === host.id
                  const hostTooltip = [
                    host.isLocal ? "本机" : host.hostAddress,
                    host.relayOrigin ? "经中转" : null,
                    info?.bundleSha256
                      ? `单文件 SHA-256: ${shortSha(info.bundleSha256)}`
                      : null,
                    info?.androidApkSha256
                      ? `APK SHA-256: ${shortSha(info.androidApkSha256)}`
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
                          <HostDisplay
                            hostId={host.id}
                            name={host.name}
                            icon={host.icon}
                            iconColor={host.iconColor}
                            isLocal={host.isLocal}
                            offline={!host.reachable}
                            className="inline-flex min-w-0 items-center gap-2"
                            nameClassName="font-medium"
                          />
                          {host.isLocal ? (
                            <Badge variant="outline">本机</Badge>
                          ) : null}
                          {android ? (
                            <Badge variant="outline">Android</Badge>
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
                            {bundleRelation === "stale" ? (
                              <Badge variant="warning">包已过期</Badge>
                            ) : bundleRelation === "newer_unrestarted" ? (
                              <Badge variant="warning">待重启</Badge>
                            ) : null}
                          </div>
                        ) : android && !info?.canReceiveBundle ? (
                          <span className="text-xs text-muted-foreground">
                            {isElevatedAndroidHost(host)
                              ? "需先更新 APK"
                              : "需 Root/Shizuku"}
                          </span>
                        ) : selectedSource && !sourceHasArtifact ? (
                          <span className="text-xs text-muted-foreground">
                            {android ? "源无 APK" : "源无单文件"}
                          </span>
                        ) : relation === "synced" ? (
                          <Badge variant="success">已同步</Badge>
                        ) : relation === "behind" ? (
                          <div className="flex items-center gap-1.5">
                            <Badge variant="warning">落后于源</Badge>
                            {!android &&
                            info?.runtimeMode === "bundle" &&
                            !info.managedBySupervisor ? (
                              <span className="text-xs text-muted-foreground">
                                {missingSupervisorHint(host)}
                              </span>
                            ) : null}
                          </div>
                        ) : relation === "ahead" ? (
                          <Badge variant="info">高于源</Badge>
                        ) : relation === "different" ? (
                          <Badge variant="warning">版本不同</Badge>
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
                                info?.bundleAvailable &&
                                info.runtimeMode === "source" &&
                                (info.bundleVersion !== host.version ||
                                  (info.bundleBuiltAt !== null &&
                                    info.bundleBuiltAt !== host.builtAt))
                                  ? `安装包：${info.bundleVersion ?? "—"}${
                                      info.bundleBuiltAt
                                        ? ` · ${formatBuildTime(info.bundleBuiltAt, true)}`
                                        : ""
                                    }`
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
                          {showRestartPrimary ? (
                            <SplitButton
                              size="sm"
                              variant="outline"
                              disabled={
                                restartSourceMutation.isPending ||
                                buildMutation.isPending ||
                                isJobRunning
                              }
                              menuAriaLabel="选择编译目标"
                              onClick={() => setRestartConfirmHost(host)}
                              menu={
                                <>
                                  {canBuildSingle && canBuildAndroid ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "all",
                                        })
                                      }
                                    >
                                      编译全部（服务端 + Android）
                                    </DropdownMenuItem>
                                  ) : null}
                                  {canBuildSingle ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "single",
                                        })
                                      }
                                    >
                                      {info?.bundleAvailable
                                        ? "重建服务端单文件"
                                        : "编译服务端单文件"}
                                    </DropdownMenuItem>
                                  ) : null}
                                  {canBuildAndroid ? (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "android",
                                        })
                                      }
                                    >
                                      {info?.androidApkAvailable
                                        ? "重建 Android APK"
                                        : "编译 Android APK"}
                                    </DropdownMenuItem>
                                  ) : null}
                                </>
                              }
                            >
                              {isRestartingThis ? (
                                <Loader2
                                  className="size-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <RotateCw
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              重启生效
                            </SplitButton>
                          ) : canBuildAny ? (
                            canBuildSingle && canBuildAndroid ? (
                              <SplitButton
                                size="sm"
                                variant="ghost"
                                disabled={
                                  buildMutation.isPending || isJobRunning
                                }
                                menuAriaLabel="选择编译目标"
                                onClick={() =>
                                  buildMutation.mutate({
                                    hostId: host.id,
                                    target: "single",
                                  })
                                }
                                menu={
                                  <>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "single",
                                        })
                                      }
                                    >
                                      {info?.bundleAvailable
                                        ? "重建服务端单文件"
                                        : "编译服务端单文件"}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "android",
                                        })
                                      }
                                    >
                                      {info?.androidApkAvailable
                                        ? "重建 Android APK"
                                        : "编译 Android APK"}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        buildMutation.mutate({
                                          hostId: host.id,
                                          target: "all",
                                        })
                                      }
                                    >
                                      编译全部（服务端 + Android）
                                    </DropdownMenuItem>
                                  </>
                                }
                              >
                                {isBuildingThis ? (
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
                                编译
                              </SplitButton>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={
                                  buildMutation.isPending || isJobRunning
                                }
                                onClick={() =>
                                  buildMutation.mutate({
                                    hostId: host.id,
                                    target: canBuildAndroid
                                      ? "android"
                                      : "single",
                                  })
                                }
                              >
                                {isBuildingThis ? (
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
                                {canBuildAndroid
                                  ? info?.androidApkAvailable
                                    ? "重建 APK"
                                    : "编译 APK"
                                  : info?.bundleAvailable
                                    ? "重建"
                                    : "构建"}
                              </Button>
                            )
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
                          ) : !canBuildAny ? (
                            <span className="text-xs text-muted-foreground">
                              —
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="whitespace-nowrap text-center">
                        {canBeTarget ? (
                          <div
                            className="inline-flex items-center justify-center"
                            title={
                              isLocalSourceTarget
                                ? "远程主机完成后最后重启本机"
                                : undefined
                            }
                          >
                            <Checkbox
                              aria-label={`选择 ${host.name} 作为同步目标`}
                              checked={targetChecked}
                              disabled={isJobRunning}
                              onCheckedChange={(checked) =>
                                handleToggleTarget(host.id, Boolean(checked))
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-subtle/20 px-3 py-2">
            <div className="text-xs text-muted-foreground">
              {!selectedSource ? (
                <span>① 请先在表中点击「编译」或「设为源」</span>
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
              ) : selectedIncludesLocalSource &&
                selectedRemoteTargets.length === 0 ? (
                <span>
                  源：
                  <strong className="text-foreground">
                    {selectedSource.name}
                  </strong>
                  {" → "}仅重启本机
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
                  台
                  {selectedSingleCount > 0 && selectedAndroidCount > 0
                    ? selectedIncludesLocalSource
                      ? `（服务端 ${selectedSingleCount} · Android ${selectedAndroidCount} · 含本机最后重启）`
                      : `（服务端 ${selectedSingleCount} · Android ${selectedAndroidCount}）`
                    : selectedIncludesLocalSource
                      ? "（含本机最后重启）"
                      : ""}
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
                    仅选落后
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
                      确认部署到 {selectedTargets.length} 台主机？
                    </AlertDialogTitle>
                    <AlertDialogDescription className="space-y-1.5">
                      <span className="block">
                        源主机：
                        <strong>{selectedSource?.name}</strong>
                      </span>
                      {(selectedSingleCount > 0 ||
                        selectedIncludesLocalSource) &&
                      selectedSource?.info ? (
                        <span className="block">
                          服务端包：
                          {getEffectiveBundleVersion(selectedSource) ??
                            "未记录版本"}
                          {selectedSource.info.bundleSha256
                            ? ` · SHA-256 ${shortSha(selectedSource.info.bundleSha256)}`
                            : ""}
                          {selectedSource.info.bundleSize
                            ? ` · ${formatBytes(selectedSource.info.bundleSize)}`
                            : ""}
                        </span>
                      ) : null}
                      {selectedAndroidCount > 0 && selectedSource?.info ? (
                        <span className="block">
                          Android APK：
                          {selectedSource.info.androidApkVersion ??
                            "未记录版本"}
                          {selectedSource.info.androidApkSha256
                            ? ` · SHA-256 ${shortSha(selectedSource.info.androidApkSha256)}`
                            : ""}
                          {selectedSource.info.androidApkSize
                            ? ` · ${formatBytes(selectedSource.info.androidApkSize)}`
                            : ""}
                        </span>
                      ) : null}
                      {selectedIncludesLocalSource &&
                      selectedRemoteTargets.length > 0 ? (
                        <span className="block">
                          执行顺序：先部署远程主机（
                          {selectedRemoteTargets.map((t) => t.name).join("、")}
                          ），完成后再重启本机 {selectedSource?.name}。
                        </span>
                      ) : selectedIncludesLocalSource ? (
                        <span className="block">
                          目标主机：仅本机 {selectedSource?.name}
                          （直接加载已编译的单文件包并重启）。
                        </span>
                      ) : (
                        <span className="block">
                          目标主机：
                          {selectedTargets.map((t) => t.name).join("、")}。
                        </span>
                      )}
                      <span className="block">
                        {restartAfterSync
                          ? "文件校验替换后将自动重启目标主机（不会重新编译，期间连接短暂中断）。"
                          : "服务端节点本次仅替换文件不重启，本机也不会重启；Android 静默覆盖安装后会自动重启。"}
                      </span>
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
                      同步完成后自动重启服务端目标主机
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
                          ? "开始部署并重启"
                          : "开始部署"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </div>
      )}

      <AlertDialog
        open={Boolean(restartConfirmHost)}
        onOpenChange={(open) => {
          if (!open && !restartSourceMutation.isPending) {
            setRestartConfirmHost(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              重启 {restartConfirmHost?.name}？
            </AlertDialogTitle>
            <AlertDialogDescription>
              将直接重启 HostDeck 服务并加载已编译的单文件包（
              {restartConfirmHost?.info?.bundleVersion ?? "新版本"}
              {restartConfirmHost?.info?.bundleVersion ===
                restartConfirmHost?.version &&
              restartConfirmHost?.info?.bundleBuiltAt
                ? ` · ${formatBuildTime(restartConfirmHost.info.bundleBuiltAt, true)}`
                : ""}
              ），不会重新编译，页面会短暂断开几秒。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={!restartConfirmHost || restartSourceMutation.isPending}
              onClick={() => {
                if (restartConfirmHost) {
                  restartSourceMutation.mutate(restartConfirmHost)
                }
              }}
            >
              重启服务
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
