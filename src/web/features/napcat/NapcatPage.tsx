import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { describeError } from "@shared/format"
import { useIsFetching, useQueryClient } from "@tanstack/react-query"
import { Bot, Container } from "lucide-react"
import { useState } from "react"
import { NapcatInstanceColumn } from "./NapcatInstanceColumn"
import { napcatKeys, useNapcatInstances } from "./queries"

export const NapcatPage = ({
  instance,
  onOpenDocker,
}: {
  instance?: string
  onOpenDocker?: (container?: string) => void
}) => (
  <NapcatPageInner
    key={instance ?? "__default__"}
    instance={instance}
    onOpenDocker={onOpenDocker}
  />
)

const NapcatPageInner = ({
  instance,
  onOpenDocker,
}: {
  instance?: string
  onOpenDocker?: (container?: string) => void
}) => {
  const qc = useQueryClient()
  const instancesQuery = useNapcatInstances()
  const fetchingCount = useIsFetching({ queryKey: napcatKeys.all })

  const instances = instancesQuery.data?.instances ?? []
  const [selectedName, setSelectedName] = useState<string>(instance ?? "")

  const activeInstance =
    instances.find((item) => item.name === selectedName) ??
    instances.find(
      (item) => item.name === instancesQuery.data?.defaultInstance
    ) ??
    instances[0] ??
    null

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: napcatKeys.all })
  }

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">
        <Bot className="size-4 shrink-0" />
        <PageHeader title="QQ 机器人" />
        {instances.length > 0 && activeInstance ? (
          <Select
            value={activeInstance.name}
            onValueChange={(value) => {
              if (value) setSelectedName(value)
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="选择 QQ 机器人实例"
              className="max-w-[260px]"
            >
              <SelectValue>
                {activeInstance.displayName
                  ? `${activeInstance.displayName} (${activeInstance.name})`
                  : activeInstance.name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {instances.map((item) => (
                <SelectItem key={item.name} value={item.name}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">
                      {item.displayName || item.name}
                    </span>
                    {item.displayName ? (
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {item.name}
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <div className="ml-auto flex shrink-0 flex-wrap gap-2">
          {onOpenDocker ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenDocker(activeInstance?.name)}
            >
              <Container className="size-3.5" />
              管理容器
            </Button>
          ) : null}
          <RefreshButton
            onRefresh={() => void refreshAll()}
            loading={fetchingCount > 0}
            disabled={fetchingCount > 0}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 md:overflow-hidden">
        {instancesQuery.isPending ? (
          <Skeleton className="min-h-[420px] flex-1 md:h-full md:min-h-0" />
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
        ) : !activeInstance ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>暂无 NapCat 实例</EmptyTitle>
                <EmptyDescription>
                  请先在 Docker 页面创建并启动 QQ 机器人容器。
                </EmptyDescription>
              </EmptyHeader>
              {onOpenDocker ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenDocker()}
                >
                  <Container />去 Docker 创建实例
                </Button>
              ) : null}
            </Empty>
          </div>
        ) : (
          <NapcatInstanceColumn
            key={activeInstance.name}
            instance={activeInstance}
            layout="split"
            onOpenDocker={onOpenDocker}
          />
        )}
      </div>
    </main>
  )
}
