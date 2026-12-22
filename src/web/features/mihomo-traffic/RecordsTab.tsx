import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { MihomoTrafficRecordsResponse } from "@shared/api-contract"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { Badge } from "@web/components/ui/badge"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"

type RecordsTabProps = {
  data: MihomoTrafficRecordsResponse | undefined
  isPending: boolean
  isError: boolean
  error: Error | null
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onSelectTarget: (target: string) => void
}

export const RecordsTab = ({
  data,
  isPending,
  isError,
  error,
  page,
  pageSize,
  onPageChange,
  onSelectTarget,
}: RecordsTabProps) => {
  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-sm">小时级聚合明细（{total}）</CardTitle>
        <CardDescription>
          按「小时 + 来源设备 + 目标地址 + 端口 + 规则 + 订阅 +
          出站节点」粒度保存
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              读取明细记录失败：{describeError(error)}
            </AlertDescription>
          </Alert>
        ) : !data || data.records.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            当前筛选条件下暂无小时级记录
          </p>
        ) : (
          <>
            <div className="space-y-2 md:hidden">
              {data.records.map((rec) => {
                const key = `${rec.hourTs}:${rec.sourceIp}:${rec.target}:${rec.destPort}:${rec.network}:${rec.rule}:${rec.chain}:${rec.provider}`
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onSelectTarget(rec.target)}
                    className="block w-full rounded-lg border p-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-all font-mono text-xs font-medium">
                        {rec.target}
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums">
                        {formatBytes(rec.totalBytes)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                      <span>{formatTimestamp(rec.hourTs)}</span>
                      <span>· {rec.sourceIp}</span>
                      <span>
                        · {rec.network}:{rec.destPort}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {rec.provider ? (
                        <Badge variant="outline" className="text-[10px]">
                          {rec.provider}
                        </Badge>
                      ) : null}
                      <Badge variant="secondary" className="text-[10px]">
                        {rec.chain}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {rec.rule}
                      </Badge>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>小时桶</TableHead>
                    <TableHead>来源 IP</TableHead>
                    <TableHead>目标地址</TableHead>
                    <TableHead>协议/端口</TableHead>
                    <TableHead>订阅</TableHead>
                    <TableHead>出站节点</TableHead>
                    <TableHead>命中规则</TableHead>
                    <TableHead className="text-right">下载</TableHead>
                    <TableHead className="text-right">上传</TableHead>
                    <TableHead className="text-right">连接</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.records.map((rec) => {
                    const key = `${rec.hourTs}:${rec.sourceIp}:${rec.target}:${rec.destPort}:${rec.network}:${rec.rule}:${rec.chain}:${rec.provider}`
                    return (
                      <TableRow
                        key={key}
                        className="cursor-pointer"
                        onClick={() => onSelectTarget(rec.target)}
                      >
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {formatTimestamp(rec.hourTs)}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {rec.sourceIp}
                        </TableCell>
                        <TableCell className="max-w-64 truncate font-mono text-xs font-medium">
                          {rec.target}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {rec.network}:{rec.destPort}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px]">
                            {rec.provider || "—"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[11px]">
                            {rec.chain}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px]">
                            {rec.rule}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {formatBytes(rec.downloadBytes)}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {formatBytes(rec.uploadBytes)}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {rec.connCount}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            {totalPages > 1 ? (
              <div className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
                <span>
                  第 {page + 1} / {totalPages} 页
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => onPageChange(Math.max(0, page - 1))}
                  >
                    上一页
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page + 1 >= totalPages}
                    onClick={() => onPageChange(page + 1)}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
