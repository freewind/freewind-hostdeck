import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { RefreshCw } from "lucide-react"
import { useLinuxQqLogs } from "./queries"

export const LinuxQqLogsDialog = ({
  name,
  open,
  onOpenChange,
}: {
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const logsQuery = useLinuxQqLogs(name, open)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>容器日志 · {name}</DialogTitle>
          <DialogDescription>最近 150 行标准输出与错误输出</DialogDescription>
        </DialogHeader>

        {logsQuery.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <pre className="max-h-[55dvh] overflow-auto rounded-md border bg-subtle p-3 font-mono text-xs whitespace-pre-wrap break-all">
            {logsQuery.data?.logs || "（暂无日志输出）"}
          </pre>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            disabled={logsQuery.isFetching}
            onClick={() => void logsQuery.refetch()}
          >
            <RefreshCw
              className={`size-3.5 ${logsQuery.isFetching ? "animate-spin" : ""}`}
            />
            刷新
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
