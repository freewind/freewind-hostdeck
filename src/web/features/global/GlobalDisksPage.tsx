import type { FeatureKey } from "@shared/features"
import { formatBytes } from "@shared/format"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import { ArrowUpRight, HardDrive, TriangleAlert } from "lucide-react"
import { DiskBar, formatSampleTime } from "./components"
import { useGlobalOverview } from "./queries"

export const GlobalDisksPage = ({
  onOpenHostFeature,
}: {
  onOpenHostFeature: (hostId: string, feature: FeatureKey) => void
}) => {
  const { overviewQuery, refresh } = useGlobalOverview()
  const data = overviewQuery.data

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="size-4" />
          <PageHeader title="硬盘空间" loading={overviewQuery.isLoading} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {data ? (
              <span className="text-xs text-muted-foreground">
                采样于 {formatSampleTime(data.sampledAt)}
              </span>
            ) : null}
            <RefreshButton
              onRefresh={refresh}
              refreshing={overviewQuery.isFetching}
              disabled={overviewQuery.isFetching}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          汇总全部可达主机的挂载卷，按使用率从高到低排列（≥{" "}
          {data?.diskWarnPercent ?? 80}% 警告，≥{" "}
          {data?.diskCriticalPercent ?? 90}% 严重）。
        </p>
      </header>

      <div className="space-y-4 overflow-y-auto p-4">
        {overviewQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>加载硬盘空间失败</AlertTitle>
            <AlertDescription>
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "请检查控制端服务状态后重试"}
            </AlertDescription>
          </Alert>
        ) : null}

        {overviewQuery.isLoading ? <Skeleton className="h-64 w-full" /> : null}

        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>已用空间（汇总）</CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {formatBytes(data.summary.usedDiskBytes)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  注意：同一网络共享盘挂载在多台主机时会被分别统计
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>剩余空间（汇总）</CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {formatBytes(data.summary.freeDiskBytes)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  总容量 {formatBytes(data.summary.totalDiskBytes)}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>最高使用率</CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">
                    {data.summary.maxDiskUsedPercent !== null
                      ? `${data.summary.maxDiskUsedPercent.toFixed(1)}%`
                      : "—"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  共 {data.disks.length} 个挂载卷
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  跨主机挂载卷排行（{data.disks.length}）
                </CardTitle>
                <CardDescription>
                  点击「去清理」可直接切到对应主机的空间清理页面。
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.disks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    暂无可达主机的磁盘挂载数据。
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>主机</TableHead>
                          <TableHead>挂载点 / 卷</TableHead>
                          <TableHead>使用率</TableHead>
                          <TableHead className="whitespace-nowrap">
                            已用 / 总容量
                          </TableHead>
                          <TableHead className="whitespace-nowrap">
                            剩余
                          </TableHead>
                          <TableHead className="text-right">操作</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.disks.map((disk) => (
                          <TableRow key={`${disk.hostId}:${disk.mount}`}>
                            <TableCell className="font-medium whitespace-nowrap">
                              {disk.hostName}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col">
                                <span className="font-mono text-xs">
                                  {disk.mount}
                                </span>
                                {disk.name && disk.name !== disk.mount ? (
                                  <span className="text-xs text-muted-foreground">
                                    {disk.name}
                                  </span>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <DiskBar
                                percent={disk.usedPercent}
                                level={disk.level}
                              />
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {formatBytes(disk.usedBytes)} /{" "}
                              {formatBytes(disk.totalBytes)}
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {formatBytes(disk.freeBytes)}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  onOpenHostFeature(disk.hostId, "cleanup")
                                }
                              >
                                去清理
                                <ArrowUpRight className="size-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  )
}
