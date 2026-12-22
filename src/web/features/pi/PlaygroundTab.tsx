import { Button } from "@freewind-ui/primitives/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { fetchPiLabRuns } from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import { MessageSquare } from "lucide-react"

/** 抽屉目标：provider 与 model 都为空表示新开一次对话，带 runId 表示回看历史。 */
export type PlaygroundTarget = {
  provider: string
  model: string
  runId?: string
}

/**
 * Playground 分区只列历史对话，表单在右侧抽屉里复用同一套 LabTab。
 * 这样分区页与模型页点开的表单是同一个组件、同一份状态。
 */
export const PlaygroundTab = ({
  onOpen,
}: {
  onOpen: (target: PlaygroundTarget) => void
}) => {
  const history = useQuery({
    queryKey: ["pi", "lab"],
    queryFn: fetchPiLabRuns,
    retry: false,
  })
  const runs = (history.data ?? []).filter((item) => item.mode === "chat")
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-medium">Playground</h2>
        <Button size="sm" onClick={() => onOpen({ provider: "", model: "" })}>
          <MessageSquare />
          打开 Playground
        </Button>
        <p className="truncate text-xs text-muted-foreground">
          发送会产生真实 API 请求及费用；内容仅保留 24 小时
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <h3 className="mb-2 text-sm font-medium">历史对话</h3>
        {history.isLoading ? <p role="status">正在读取历史…</p> : null}
        {!history.isLoading && runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">还没有对话记录。</p>
        ) : null}
        {runs.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="whitespace-nowrap hover:bg-transparent">
                  <TableHead>Provider</TableHead>
                  <TableHead>模型</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>时间</TableHead>
                  {/* 最后一列吃掉剩余宽度，前面几列按内容自适应 */}
                  <TableHead className="w-full">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="whitespace-nowrap">
                      {item.providerId}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {item.modelId}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {item.status}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {new Date(item.updatedAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="w-full">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6"
                        onClick={() =>
                          onOpen({
                            provider: item.providerId,
                            model: item.modelId,
                            runId: item.id,
                          })
                        }
                      >
                        <MessageSquare />
                        打开
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </div>
    </div>
  )
}
