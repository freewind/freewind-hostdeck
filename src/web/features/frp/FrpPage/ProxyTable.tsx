import { ConfirmSubmenu } from "@freewind-ui/components/pop-confirm"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@freewind-ui/primitives/tooltip"
import type { FrpProxy } from "@shared/api-contract"
import { formatTimestamp } from "@shared/format"
import type { FrpPageModel } from "@web/features/frp/useFrp"
import { cn } from "@web/lib/utils"
import { MoreHorizontal, Pencil, Radar, Trash2 } from "lucide-react"

type ProxyTableProps = {
  model: FrpPageModel
  onEdit: (proxy: FrpProxy) => void
  onDelete: (proxy: FrpProxy) => void
}

/** 隧道列表：查看、选中、探测、编辑、删除。 */
export const ProxyTable = (props: ProxyTableProps) => {
  const { model, onEdit, onDelete } = props

  if (model.visibleProxies.length === 0) {
    return (
      <Empty className="border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Radar />
          </EmptyMedia>
          <EmptyTitle>没有匹配的隧道</EmptyTitle>
          <EmptyDescription>
            调整搜索或类型筛选，或新增一条隧道。
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>隧道名</TableHead>
          <TableHead>类型</TableHead>
          <TableHead>本地目标</TableHead>
          <TableHead>远程端口</TableHead>
          <TableHead>连通性</TableHead>
          <TableHead className="w-full">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {model.visibleProxies.map((proxy) => {
          const probe = model.probes[proxy.name]
          const checking = model.checking.includes(proxy.name)
          return (
            <TableRow
              key={proxy.name}
              data-state={
                model.selectedName === proxy.name ? "selected" : undefined
              }
              className={cn(
                "cursor-pointer",
                model.selectedName === proxy.name && "bg-accent/60"
              )}
              onClick={() => model.select(proxy.name)}
            >
              <TableCell className="font-medium">{proxy.name}</TableCell>
              <TableCell>
                <Badge variant="outline">{proxy.type}</Badge>
              </TableCell>
              <TableCell className="font-mono text-xs">
                {proxy.localIP}:{proxy.localPort}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {proxy.remotePort}
              </TableCell>
              <TableCell>
                {checking ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Spinner aria-hidden />
                    探测中
                  </span>
                ) : probe ? (
                  <span className="flex items-center gap-1.5">
                    {/* 探测说明只在悬停/聚焦时看：触发元素只有 Badge，行内操作按钮不在里面。 */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Badge
                            className={cn(
                              "cursor-default",
                              probe.reachable &&
                                "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400"
                            )}
                            variant={
                              probe.reachable ? "secondary" : "destructive"
                            }
                          >
                            {probe.reachable ? "可达" : "不可达"}
                          </Badge>
                        }
                      />
                      <TooltipContent className="max-w-xs">
                        {probe.message}
                      </TooltipContent>
                    </Tooltip>
                    <span className="text-xs text-muted-foreground">
                      {probe.reachable
                        ? `${probe.latencyMs}ms · ${formatTimestamp(probe.checkedAt)}`
                        : formatTimestamp(probe.checkedAt)}
                    </span>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">未探测</span>
                )}
              </TableCell>
              <TableCell onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${proxy.name} 的操作`}
                      >
                        <MoreHorizontal />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem
                      disabled={model.saving}
                      onClick={() => onEdit(proxy)}
                    >
                      <Pencil />
                      编辑
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={model.probing}
                      onClick={() => void model.probe(proxy)}
                    >
                      <Radar />
                      探测连通
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <ConfirmSubmenu
                      actionLabel="删除"
                      variant="destructive"
                      disabled={model.saving}
                      onConfirm={() => onDelete(proxy)}
                    >
                      <Trash2 />
                      删除
                    </ConfirmSubmenu>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
