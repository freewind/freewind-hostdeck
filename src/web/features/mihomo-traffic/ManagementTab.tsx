import type { MihomoTrafficStatus } from "@shared/api-contract"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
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
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import { Switch } from "@web/components/ui/switch"
import {
  Database,
  HardDriveDownload,
  Pause,
  Play,
  Save,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  useFlushMihomoTraffic,
  usePurgeMihomoTraffic,
  useUpdateMihomoTrafficServiceUrl,
  useUpdateMihomoTrafficSettings,
} from "./queries"

type ManagementTabProps = {
  status: MihomoTrafficStatus | undefined
}

type PendingPurge = { kind: "older"; days: number } | { kind: "all" }

export const ManagementTab = ({ status }: ManagementTabProps) => {
  const health = status?.health
  const [urlDraft, setUrlDraft] = useState<string | null>(null)
  const [retentionDraft, setRetentionDraft] = useState<string | null>(null)
  const [purgeDays, setPurgeDays] = useState("30")
  const [pendingPurge, setPendingPurge] = useState<PendingPurge | null>(null)

  const updateUrl = useUpdateMihomoTrafficServiceUrl()
  const updateSettings = useUpdateMihomoTrafficSettings()
  const flushMutation = useFlushMihomoTraffic()
  const purgeMutation = usePurgeMihomoTraffic()

  const effectiveUrl = urlDraft ?? status?.serviceUrl ?? "http://127.0.0.1:9091"
  const effectiveRetention =
    retentionDraft ?? String(health?.retentionDays ?? 90)

  const handleSaveUrl = async () => {
    try {
      const res = await updateUrl.mutateAsync(effectiveUrl.trim())
      setUrlDraft(null)
      if (res.reachable) {
        toast.success(`已连接流量服务：${res.serviceUrl}`)
      } else {
        toast.warning(res.error ?? "已保存服务地址，但当前不可达")
      }
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleTogglePaused = async (paused: boolean) => {
    try {
      await updateSettings.mutateAsync({ paused })
      toast.success(paused ? "已暂停流量采集" : "已恢复流量采集")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveRetention = async () => {
    const days = Number.parseInt(effectiveRetention.trim(), 10)
    if (Number.isNaN(days) || days < 0 || days > 3650) {
      toast.error("保留天数需为 0～3650 之间的整数（0 表示永久保留）")
      return
    }
    try {
      await updateSettings.mutateAsync({ retentionDays: days })
      setRetentionDraft(null)
      toast.success(
        days === 0 ? "已设置为永久保留历史记录" : `已设置保留最近 ${days} 天`
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleFlush = async () => {
    try {
      await flushMutation.mutateAsync()
      toast.success("已将内存采集增量刷入 SQLite")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const executePurge = async () => {
    if (!pendingPurge) return
    try {
      const res =
        pendingPurge.kind === "all"
          ? await purgeMutation.mutateAsync({ all: true, vacuum: true })
          : await purgeMutation.mutateAsync({
              olderThanDays: pendingPurge.days,
              vacuum: true,
            })
      toast.success(
        `已清理 ${res.deletedRows} 条记录，当前库大小 ${formatBytes(res.dbSizeBytes)}`
      )
      setPendingPurge(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm">连接与服务状态</CardTitle>
          <CardDescription>
            指向运行在软路由或本机的 freewind-mihomo-traffic 服务
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="mihomo-traffic-service-url">服务地址</Label>
            <div className="flex gap-2">
              <Input
                id="mihomo-traffic-service-url"
                placeholder="http://192.168.1.2:9091"
                value={effectiveUrl}
                onChange={(e) => setUrlDraft(e.target.value)}
              />
              <Button
                size="sm"
                onClick={handleSaveUrl}
                disabled={updateUrl.isPending}
              >
                <Save aria-hidden="true" />
                {updateUrl.isPending ? "保存中…" : "保存"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              本机部署在路由器时填{" "}
              <span className="font-mono">http://127.0.0.1:9091</span>
              ；Mac 远程查看可填{" "}
              <span className="font-mono">http://192.168.1.2:9091</span>
            </p>
          </div>

          {health ? (
            <div className="grid gap-2 rounded-lg border p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-muted-foreground">上游 Mihomo：</span>
                <span className="font-mono">{health.mihomoUrl}</span>
              </div>
              <div>
                <span className="text-muted-foreground">内核版本：</span>
                <span>{health.mihomoVersion || "未知"}</span>
              </div>
              <div>
                <span className="text-muted-foreground">活动连接：</span>
                <span>{health.activeConnections} 条</span>
              </div>
              <div>
                <span className="text-muted-foreground">采样周期：</span>
                <span>{health.pollIntervalMs} ms</span>
              </div>
              <div>
                <span className="text-muted-foreground">最近采样：</span>
                <span>
                  {health.lastPollAt > 0
                    ? formatTimestamp(health.lastPollAt)
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">最近落盘：</span>
                <span>
                  {health.lastFlushAt > 0
                    ? formatTimestamp(health.lastFlushAt)
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">数据库占用：</span>
                <span>{formatBytes(health.dbSizeBytes)}</span>
              </div>
              <div>
                <span className="text-muted-foreground">服务运行时长：</span>
                <span>{Math.floor(health.uptimeSeconds / 60)} 分钟</span>
              </div>
              {health.lastError ? (
                <div className="col-span-full text-destructive">
                  最近错误：{health.lastError}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm">采集控制与存储管理</CardTitle>
          <CardDescription>
            控制采集启停、自动保留周期以及手工清理历史数据
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-medium">
                {health?.paused ? (
                  <Pause className="size-4 text-amber-600" aria-hidden="true" />
                ) : (
                  <Play
                    className="size-4 text-emerald-600"
                    aria-hidden="true"
                  />
                )}
                <span>后台流量采集</span>
                <Badge variant={health?.paused ? "secondary" : "outline"}>
                  {health?.paused ? "已暂停" : "采集中"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                暂停后不再拉取 Mihomo
                连接并清空当前基线，恢复后仅从新流量开始累计
              </p>
            </div>
            <Switch
              aria-label="切换流量采集"
              disabled={!status?.reachable || updateSettings.isPending}
              checked={!health?.paused}
              onCheckedChange={(checked) => handleTogglePaused(!checked)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mihomo-traffic-retention">
              自动保留天数（0 表示永久保留）
            </Label>
            <div className="flex gap-2">
              <Input
                id="mihomo-traffic-retention"
                type="number"
                min={0}
                max={3650}
                disabled={!status?.reachable}
                value={effectiveRetention}
                onChange={(e) => setRetentionDraft(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!status?.reachable || updateSettings.isPending}
                onClick={handleSaveRetention}
              >
                <Save aria-hidden="true" />
                保存
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!status?.reachable || flushMutation.isPending}
              onClick={handleFlush}
            >
              <HardDriveDownload aria-hidden="true" />
              {flushMutation.isPending ? "刷盘中…" : "立即落盘"}
            </Button>
          </div>

          <div className="space-y-2 rounded-lg border border-destructive/30 p-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Database
                className="size-4 text-destructive"
                aria-hidden="true"
              />
              <span>历史数据清理</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="清理多少天前的数据"
                type="number"
                min={0}
                max={3650}
                className="w-24"
                disabled={!status?.reachable}
                value={purgeDays}
                onChange={(e) => setPurgeDays(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!status?.reachable || purgeMutation.isPending}
                onClick={() => {
                  const days = Number.parseInt(purgeDays, 10)
                  if (Number.isNaN(days) || days < 0) {
                    toast.error("请输入有效的天数")
                    return
                  }
                  setPendingPurge({ kind: "older", days })
                }}
              >
                清理 N 天前记录
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={!status?.reachable || purgeMutation.isPending}
                onClick={() => setPendingPurge({ kind: "all" })}
              >
                <Trash2 aria-hidden="true" />
                清空全部历史
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(pendingPurge)}
        onOpenChange={(open) => {
          if (!open) setPendingPurge(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingPurge?.kind === "all"
                ? "确认清空全部历史流量记录？"
                : `确认清理 ${pendingPurge?.days ?? 0} 天前的历史记录？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingPurge?.kind === "all"
                ? "将删除 traffic_hourly 与全局对照表中的全部历史统计并执行 VACUUM 压缩，此操作不可撤销。"
                : `将永久删除 ${pendingPurge?.days ?? 0} 天以前的小时级聚合记录与全局对照记录并回收空间，此操作不可撤销。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purgeMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={purgeMutation.isPending}
              onClick={executePurge}
            >
              {purgeMutation.isPending ? "清理中…" : "确认清理"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
