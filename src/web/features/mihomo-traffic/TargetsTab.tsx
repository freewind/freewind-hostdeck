import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import type { MihomoTrafficTargetsResponse } from "@shared/api-contract"
import {
  describeError,
  formatBytes,
  formatRelativeAge,
  formatTimestamp,
} from "@shared/format"
import { Badge } from "@web/components/ui/badge"
import { Alert, AlertDescription } from "@/registry-reui/bases/base/reui/alert"

type TargetsTabProps = {
  data: MihomoTrafficTargetsResponse | undefined
  isPending: boolean
  isError: boolean
  error: Error | null
  sortBy: string
  onSortChange: (sort: string) => void
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onSelectTarget: (target: string) => void
}

const SORT_LABELS: Record<string, string> = {
  total: "按总流量",
  download: "按下载量",
  upload: "按上传量",
  conns: "按连接数",
  recent: "按最近活跃",
}

export const TargetsTab = ({
  data,
  isPending,
  isError,
  error,
  sortBy,
  onSortChange,
  page,
  pageSize,
  onPageChange,
  onSelectTarget,
}: TargetsTabProps) => {
  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <Card size="sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="text-sm">按目标地址排行（{total}）</CardTitle>
          <CardDescription>
            点击任意目标域名或 IP 查看详细分时趋势与来源设备分布
          </CardDescription>
        </div>
        <Select
          value={sortBy}
          onValueChange={(val) => onSortChange(val ?? "total")}
        >
          <SelectTrigger className="w-36" aria-label="排序方式">
            <SelectValue>{SORT_LABELS[sortBy] ?? "按总流量"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="total">按总流量</SelectItem>
            <SelectItem value="download">按下载量</SelectItem>
            <SelectItem value="upload">按上传量</SelectItem>
            <SelectItem value="conns">按连接数</SelectItem>
            <SelectItem value="recent">按最近活跃</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              读取目标列表失败：{describeError(error)}
            </AlertDescription>
          </Alert>
        ) : !data || data.targets.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            当前筛选条件下暂无目标地址记录
          </p>
        ) : (
          <>
            {/* 手机端卡片列表 */}
            <div className="space-y-2 md:hidden">
              {data.targets.map((item) => (
                <button
                  key={item.target}
                  type="button"
                  onClick={() => onSelectTarget(item.target)}
                  className="block w-full rounded-lg border p-3 text-left transition-colors hover:bg-muted/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-all font-mono text-xs font-medium">
                      {item.target}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums">
                      {formatBytes(item.totalBytes)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    <span>↓{formatBytes(item.downloadBytes)}</span>
                    <span>↑{formatBytes(item.uploadBytes)}</span>
                    <span>· {item.connCount} 次</span>
                    <span>· {item.sourceCount} 台设备</span>
                  </div>
                  {item.providers.length > 0 || item.chains.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {item.providers.map((provider) => (
                        <Badge
                          key={`p:${provider}`}
                          variant="outline"
                          className="text-[10px]"
                        >
                          {provider}
                        </Badge>
                      ))}
                      {item.chains.map((ch) => (
                        <Badge
                          key={`c:${ch}`}
                          variant="secondary"
                          className="text-[10px]"
                        >
                          {ch}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </button>
              ))}
            </div>

            {/* 桌面端表格 */}
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>目标地址</TableHead>
                    <TableHead className="text-right">总流量</TableHead>
                    <TableHead className="text-right">下载</TableHead>
                    <TableHead className="text-right">上传</TableHead>
                    <TableHead className="text-right">连接数</TableHead>
                    <TableHead className="text-right">设备数</TableHead>
                    <TableHead>订阅 / 节点 / 规则</TableHead>
                    <TableHead className="text-right">最近活跃</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.targets.map((item) => (
                    <TableRow
                      key={item.target}
                      className="cursor-pointer"
                      onClick={() => onSelectTarget(item.target)}
                    >
                      <TableCell className="max-w-72 truncate font-mono text-xs font-medium">
                        {item.target}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatBytes(item.totalBytes)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {formatBytes(item.downloadBytes)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {formatBytes(item.uploadBytes)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.connCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.sourceCount}
                      </TableCell>
                      <TableCell className="max-w-72">
                        <div className="flex flex-wrap gap-1">
                          {item.providers.slice(0, 2).map((provider) => (
                            <Badge
                              key={`p:${provider}`}
                              variant="outline"
                              className="text-[11px]"
                            >
                              {provider}
                            </Badge>
                          ))}
                          {item.chains.slice(0, 2).map((ch) => (
                            <Badge
                              key={`c:${ch}`}
                              variant="secondary"
                              className="text-[11px]"
                            >
                              {ch}
                            </Badge>
                          ))}
                          {item.rules.slice(0, 1).map((rule) => (
                            <Badge
                              key={`r:${rule}`}
                              variant="outline"
                              className="text-[11px]"
                            >
                              {rule}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell
                        title={formatTimestamp(item.lastSeenAt)}
                        className="text-right text-xs text-muted-foreground tabular-nums"
                      >
                        {formatRelativeAge(item.lastSeenAt)}
                      </TableCell>
                    </TableRow>
                  ))}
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
