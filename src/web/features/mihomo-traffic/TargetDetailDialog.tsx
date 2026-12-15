import type { MihomoTrafficBreakdownItem } from "@shared/api-contract"
import {
  describeError,
  formatBytes,
  formatRelativeAge,
  formatTimestamp,
} from "@shared/format"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@web/components/ui/dialog"
import { Skeleton } from "@web/components/ui/skeleton"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"
import { useMihomoTrafficTargetDetail, usePurgeMihomoTraffic } from "./queries"

type TargetDetailDialogProps = {
  target: string | null
  from: string
  to: string
  onClose: () => void
}

const formatAxisTime = (ts: number, bucketSeconds: number): string => {
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  if (bucketSeconds >= 86400) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`
}

const BreakdownSection = ({
  title,
  items,
}: {
  title: string
  items: MihomoTrafficBreakdownItem[]
}) => (
  <div className="min-w-0 space-y-2 rounded-lg border p-3">
    <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
    {items.length === 0 ? (
      <p className="text-xs text-muted-foreground">暂无记录</p>
    ) : (
      <div className="space-y-1.5">
        {items.map((item) => (
          <div
            key={item.name}
            className="flex items-center justify-between gap-2 text-xs"
          >
            <span className="min-w-0 truncate font-mono">{item.name}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {formatBytes(item.totalBytes)} · {item.connCount} 次
            </span>
          </div>
        ))}
      </div>
    )}
  </div>
)

export const TargetDetailDialog = ({
  target,
  from,
  to,
  onClose,
}: TargetDetailDialogProps) => {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const detailQuery = useMihomoTrafficTargetDetail(
    target ? { target, from, to } : null
  )
  const purgeMutation = usePurgeMihomoTraffic()

  const handleDeleteTarget = async () => {
    if (!target) return
    try {
      const res = await purgeMutation.mutateAsync({ target })
      toast.success(`已删除「${target}」的 ${res.deletedRows} 条历史记录`)
      setConfirmDelete(false)
      onClose()
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const detail = detailQuery.data

  return (
    <>
      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <DialogContent
          className="max-h-[88dvh] w-[min(96vw,1040px)] overflow-y-auto"
          style={{ maxWidth: "min(96vw, 1040px)" }}
        >
          <DialogHeader>
            <DialogTitle className="break-all font-mono text-base">
              {target ?? ""}
            </DialogTitle>
            <DialogDescription>
              该目标地址在所选时间范围内的流量趋势与访问分布
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-52 w-full" />
            </div>
          ) : detailQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                读取目标明细失败：{describeError(detailQuery.error)}
              </AlertDescription>
            </Alert>
          ) : detail ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">
                    总流量 {formatBytes(detail.totalBytes)}
                  </Badge>
                  <Badge variant="outline">
                    下载 {formatBytes(detail.downloadBytes)}
                  </Badge>
                  <Badge variant="outline">
                    上传 {formatBytes(detail.uploadBytes)}
                  </Badge>
                  <Badge variant="outline">{detail.connCount} 次连接</Badge>
                  {detail.lastSeenAt > 0 ? (
                    <Badge
                      variant="outline"
                      title={formatTimestamp(detail.lastSeenAt)}
                    >
                      最近 {formatRelativeAge(detail.lastSeenAt)}
                    </Badge>
                  ) : null}
                </div>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={purgeMutation.isPending}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 aria-hidden="true" />
                  清除此地址记录
                </Button>
              </div>

              {detail.series.length > 0 ? (
                <div className="h-56 w-full rounded-lg border p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={detail.series}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis
                        dataKey="ts"
                        tickFormatter={(v) =>
                          formatAxisTime(Number(v), detail.bucketSeconds)
                        }
                        tick={{ fontSize: 11 }}
                        minTickGap={24}
                      />
                      <YAxis
                        tickFormatter={(v) => formatBytes(Number(v))}
                        tick={{ fontSize: 11 }}
                        width={64}
                      />
                      <Tooltip
                        labelFormatter={(v) =>
                          formatAxisTime(Number(v), detail.bucketSeconds)
                        }
                        formatter={(value, name) => [
                          formatBytes(Number(value ?? 0)),
                          name === "downloadBytes" ? "下载" : "上传",
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="downloadBytes"
                        stackId="1"
                        stroke="#2563eb"
                        fill="#3b82f6"
                        fillOpacity={0.25}
                      />
                      <Area
                        type="monotone"
                        dataKey="uploadBytes"
                        stackId="1"
                        stroke="#16a34a"
                        fill="#22c55e"
                        fillOpacity={0.25}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : null}

              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                <BreakdownSection title="所属订阅" items={detail.providers} />
                <BreakdownSection title="出站节点" items={detail.chains} />
                <BreakdownSection title="来源设备" items={detail.sources} />
                <BreakdownSection title="命中规则" items={detail.rules} />
                <BreakdownSection title="协议与端口" items={detail.ports} />
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清除该目标地址的历史流量记录？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除目标「{target}
              」在全部时间段内的聚合流量记录，此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purgeMutation.isPending}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={purgeMutation.isPending}
              onClick={handleDeleteTarget}
            >
              {purgeMutation.isPending ? "清理中…" : "确认清除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
