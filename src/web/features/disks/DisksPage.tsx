import type { DiskActionBody, ManagedDiskVolume } from "@shared/api-contract"
import { formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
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
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Eject,
  HardDrive,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  Unplug,
} from "lucide-react"
import { useState } from "react"
import { useDisks } from "./queries"

const ACTION_META: Record<
  DiskActionBody["action"],
  { title: string; confirm: string; verb: string }
> = {
  mount: { title: "挂载卷", confirm: "确认挂载", verb: "挂载" },
  unmount: { title: "卸载卷", confirm: "确认卸载", verb: "卸载" },
  eject: { title: "推出卷", confirm: "确认推出", verb: "推出" },
}

const CapacityBar = ({ volume }: { volume: ManagedDiskVolume }) => {
  const percent = volume.capacityPercent ?? 0
  return (
    <div className="flex flex-col gap-1">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={
            percent >= 90
              ? "h-full rounded-full bg-red-500"
              : percent >= 75
                ? "h-full rounded-full bg-amber-500"
                : "h-full rounded-full bg-emerald-500"
          }
          style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
        />
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>
          已用{" "}
          {volume.usedBytes === null ? "未知" : formatBytes(volume.usedBytes)}
          {volume.totalBytes !== null
            ? ` / ${formatBytes(volume.totalBytes)}`
            : ""}
        </span>
        <span>
          {volume.capacityPercent !== null
            ? `${volume.capacityPercent}%`
            : "容量未知"}
          {volume.availableBytes !== null
            ? ` · 可用 ${formatBytes(volume.availableBytes)}`
            : ""}
        </span>
      </div>
    </div>
  )
}

export const DisksPage = () => {
  const { query, action, refresh } = useDisks()
  const [pending, setPending] = useState<{
    action: DiskActionBody["action"]
    volume: ManagedDiskVolume
  } | null>(null)

  const askAction = (
    actionName: DiskActionBody["action"],
    volume: ManagedDiskVolume
  ) => {
    setPending({ action: actionName, volume })
  }

  const confirmAction = () => {
    if (!pending) return
    action.mutate({ action: pending.action, id: pending.volume.id })
    setPending(null)
  }

  const data = query.data
  const volumes = data?.volumes ?? []
  const devices = data?.devices ?? []
  const pendingMeta = pending ? ACTION_META[pending.action] : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <PageHeader title="磁盘管理" loading={query.isLoading} />
          <div className="ml-auto flex items-center gap-2">
            {data ? (
              <Badge variant="secondary">
                {data.platform === "darwin"
                  ? "macOS"
                  : data.platform === "linux"
                    ? "Linux"
                    : data.platform}
              </Badge>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={refresh}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={query.isFetching ? "animate-spin" : undefined}
              />
              刷新
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>卷 {volumes.length} 个</span>
          <span>块设备 {devices.length} 个</span>
          <span>
            未挂载卷 {volumes.filter((item) => !item.mountPoint).length} 个
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {query.isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => `skeleton-${index}`).map(
              (key) => (
                <Skeleton key={key} className="h-44 w-full" />
              )
            )}
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>读取磁盘信息失败</AlertTitle>
            <AlertDescription>
              <div className="flex flex-wrap items-center gap-2">
                <span>{query.error.message}</span>
                <Button size="sm" variant="outline" onClick={refresh}>
                  重试
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {data?.note ? (
              <Alert>
                <TriangleAlert />
                <AlertTitle>提示</AlertTitle>
                <AlertDescription>{data.note}</AlertDescription>
              </Alert>
            ) : null}

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium">卷与挂载点</h2>
                <span className="text-xs text-muted-foreground">
                  卸载/推出会中断正在读写该卷的程序
                </span>
              </div>
              {volumes.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>没有找到可管理的卷</EmptyTitle>
                    <EmptyDescription>
                      当前系统没有返回磁盘卷信息，或仅存在虚拟文件系统。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {volumes.map((volume) => (
                    <Card key={volume.id} className="min-w-0">
                      <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <CardTitle className="break-all text-base">
                              {volume.name}
                            </CardTitle>
                            <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
                              {volume.device}
                              {volume.mountPoint
                                ? ` → ${volume.mountPoint}`
                                : " · 未挂载"}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {volume.mountPoint ? (
                              <Badge variant="secondary">已挂载</Badge>
                            ) : (
                              <Badge variant="outline">未挂载</Badge>
                            )}
                            {volume.removable ? (
                              <Badge variant="outline">可移动</Badge>
                            ) : null}
                            {volume.internal === false ? (
                              <Badge variant="outline">外置</Badge>
                            ) : null}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>文件系统：{volume.fileSystem ?? "未知"}</span>
                          {volume.totalBytes !== null ? (
                            <span>
                              总容量：{formatBytes(volume.totalBytes)}
                            </span>
                          ) : null}
                        </div>
                        {volume.mountPoint ? (
                          <CapacityBar volume={volume} />
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          {volume.canMount ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={action.isPending}
                              onClick={() => askAction("mount", volume)}
                            >
                              <RotateCcw />
                              挂载
                            </Button>
                          ) : null}
                          {volume.canUnmount ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={action.isPending}
                              onClick={() => askAction("unmount", volume)}
                            >
                              <Unplug />
                              卸载
                            </Button>
                          ) : null}
                          {volume.canEject ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={action.isPending}
                              onClick={() => askAction("eject", volume)}
                            >
                              <Eject />
                              推出
                            </Button>
                          ) : null}
                          {!volume.canMount &&
                          !volume.canUnmount &&
                          !volume.canEject ? (
                            <span className="self-center text-xs text-muted-foreground">
                              {volume.mountPoint === "/"
                                ? "系统根卷，仅查看"
                                : "当前无可用操作"}
                            </span>
                          ) : null}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">块设备</h2>
              {devices.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  未读取到块设备列表。
                </p>
              ) : (
                <Card className="min-w-0">
                  <CardContent className="divide-y p-0">
                    {devices.map((device) => (
                      <div
                        key={device.id}
                        className="flex flex-col gap-1 px-4 py-2.5 md:flex-row md:items-center md:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-sm">
                              {device.device}
                            </span>
                            {device.type ? (
                              <Badge variant="outline">{device.type}</Badge>
                            ) : null}
                            {device.removable ? (
                              <Badge variant="outline">可移动</Badge>
                            ) : null}
                          </div>
                          <div className="break-all text-xs text-muted-foreground">
                            {[
                              device.name,
                              device.model,
                              device.label ? `卷标 ${device.label}` : null,
                              device.fileSystem ?? null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {device.sizeBytes !== null
                              ? formatBytes(device.sizeBytes)
                              : "容量未知"}
                          </span>
                          {device.mountPoints.length > 0 ? (
                            <span className="break-all">
                              挂载于 {device.mountPoints.join("、")}
                            </span>
                          ) : (
                            <span>未挂载</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
          </>
        )}
      </div>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingMeta?.title}：{pending?.volume.name}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.action === "mount"
                ? `将挂载设备 ${pending?.volume.device}。挂载后该卷内容可在文件系统中访问。`
                : pending?.action === "unmount"
                  ? `将卸载 ${pending?.volume.mountPoint}。正在使用该卷的程序可能报错，未保存的数据可能丢失。`
                  : `将推出设备 ${pending?.volume.device}。请确保没有程序正在读写该卷。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button
              variant={pending?.action === "mount" ? "default" : "destructive"}
              disabled={action.isPending}
              onClick={confirmAction}
            >
              {action.isPending ? "执行中…" : (pendingMeta?.confirm ?? "确认")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
