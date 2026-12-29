import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError } from "@shared/format"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { Bot, Container } from "lucide-react"
import { NapcatInstanceColumn } from "./NapcatInstanceColumn"
import { napcatKeys, useNapcatInstances } from "./queries"

export const NapcatPage = ({
  instance,
  onOpenDocker,
}: {
  instance?: string
  onOpenDocker?: () => void
}) => {
  const qc = useQueryClient()
  const instancesQuery = useNapcatInstances()
  const fetchingCount = useIsFetching({ queryKey: napcatKeys.all })

  const instances = instancesQuery.data?.instances ?? []

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: napcatKeys.all })
  }

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">
        <Bot className="size-4 shrink-0" />
        <PageHeader title="QQ 机器人" />
        {instancesQuery.data ? (
          <Badge variant="outline">{instances.length} 个实例</Badge>
        ) : null}
        <div className="ml-auto flex shrink-0 flex-wrap gap-2">
          <RefreshButton
            onRefresh={() => void refreshAll()}
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 md:overflow-x-auto md:overflow-y-hidden">
        {instancesQuery.isPending ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 md:flex-row">
            <Skeleton className="min-h-[420px] flex-1 md:h-full md:min-h-0" />
            <Skeleton className="hidden min-h-0 flex-1 md:block md:h-full" />
          </div>
        ) : instancesQuery.error ? (
          <Alert variant="destructive">
            <AlertTitle>读取 NapCat 实例列表失败</AlertTitle>
            <AlertDescription className="flex flex-col gap-2 text-xs">
              <p>{describeError(instancesQuery.error)}</p>
              <div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void instancesQuery.refetch()}
                >
                  重试
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : instances.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>暂无 NapCat 实例</EmptyTitle>
                <EmptyDescription>
                  请先在 Docker 页面创建并启动 QQ 机器人容器。
                </EmptyDescription>
              </EmptyHeader>
              {onOpenDocker ? (
                <Button size="sm" variant="outline" onClick={onOpenDocker}>
                  <Container />去 Docker 创建实例
                </Button>
              ) : null}
            </Empty>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-3 md:h-full md:min-h-0 md:flex-1 md:flex-row">
            {instances.map((item) => (
              <NapcatInstanceColumn
                key={item.name}
                instance={item}
                focused={Boolean(instance && item.name === instance)}
                onOpenDocker={onOpenDocker}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  )
}
