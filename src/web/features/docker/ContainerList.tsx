import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import { SplitButton } from "@freewind-ui/components/split-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import {
  Item,
  ItemActions,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@freewind-ui/primitives/item"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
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
import {
  DOCKER_RESTART_POLICIES,
  type DockerContainer,
  type DockerRestartPolicy,
} from "@shared/api-contract"
import { CommitContainerDialog } from "@web/features/docker/CommitContainerDialog"
import { ContainerLogsSheet } from "@web/features/docker/ContainerLogsSheet"
import { CreateContainerDialog } from "@web/features/docker/CreateContainerDialog"
import {
  type ContainerAction,
  containerActionLabels,
  containerStateLabels,
  type DangerAction,
  formatContainerPorts,
  formatContainerStartedAt,
  isAutoStartPolicy,
  RESTART_POLICY_DESCRIPTIONS,
  RESTART_POLICY_LABELS,
} from "@web/features/docker/labels"
import { useDockerImagesQuery } from "@web/features/docker/queries"
import {
  type ContainerActionInput,
  useDockerCommitContainer,
  useDockerContainers,
  useDockerCreateContainer,
} from "@web/features/docker/useDocker"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import {
  Check,
  File,
  PackagePlus,
  Play,
  Plus,
  RotateCw,
  Skull,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

const isHighlightedContainer = (
  container: DockerContainer,
  target: string | undefined
): boolean => {
  const normalized = target?.trim()
  if (!normalized) return false
  return (
    container.name === normalized ||
    container.id === normalized ||
    (normalized.length >= 6 && container.id.startsWith(normalized))
  )
}

export const ContainerList = ({
  profile,
  highlightTarget,
}: {
  profile?: string
  highlightTarget?: string
}) => {
  const model = useDockerContainers({ profile })
  const imagesQuery = useDockerImagesQuery(profile)
  const isDesktop = useIsDesktop()
  const [logsFor, setLogsFor] = useState<DockerContainer | null>(null)
  const [commitFor, setCommitFor] = useState<DockerContainer | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const highlightedRef = useRef<HTMLElement | null>(null)
  const lastScrolledTargetRef = useRef<string | null>(null)
  const create = useDockerCreateContainer({
    profile,
    onSubmitted: () => setCreateOpen(false),
  })
  const commit = useDockerCommitContainer({
    profile,
    onSubmitted: () => setCommitFor(null),
  })
  const submission = useDialogSubmit(
    () => model.cancelDanger(),
    model.action.busy
  )

  const normalizedHighlight = highlightTarget?.trim() || undefined
  const highlightedContainer = normalizedHighlight
    ? (model.containers.find((item) =>
        isHighlightedContainer(item, normalizedHighlight)
      ) ?? null)
    : null

  useEffect(() => {
    if (!normalizedHighlight || !highlightedContainer) return
    if (lastScrolledTargetRef.current === normalizedHighlight) return
    lastScrolledTargetRef.current = normalizedHighlight
    highlightedRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    })
  }, [normalizedHighlight, highlightedContainer])

  const runAction = (
    container: DockerContainer,
    action: ContainerAction,
    force?: boolean
  ): void => {
    const input: ContainerActionInput = {
      containerId: container.id,
      action,
      force,
    }
    void model.action.run(input)
  }

  const updatePolicy = (
    container: DockerContainer,
    restartPolicy: DockerRestartPolicy
  ): void => {
    if (container.restartPolicy === restartPolicy) return
    model.clearPolicyFailure()
    void model.restartPolicyAction.run({
      containerId: container.id,
      restartPolicy,
    })
  }

  const pending = model.pendingDanger
  const confirmDanger = (force?: boolean): void => {
    if (!pending) return
    void submission.submit(() =>
      model.action.run({
        containerId: pending.container.id,
        action: pending.action,
        // 强制删除是显式选择：只有这条路径才带 force，后端不替用户决定
        force,
      })
    )
  }

  if (model.isLoading) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">正在读取容器列表…</p>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">容器</h2>
        <p className="text-xs text-muted-foreground">
          共 {model.containers.length} 个；动作完成后列表会重新读取真实状态
        </p>
        <Button
          variant="outline"
          className="ml-auto shrink-0 px-3"
          onClick={() => {
            create.clearFailure()
            setCreateOpen(true)
          }}
          disabled={model.action.busy || create.action.busy}
        >
          <Plus aria-hidden="true" />
          新建容器
        </Button>
      </div>

      {model.error ? (
        <p className="text-sm text-destructive" role="alert">
          读取容器列表失败：{model.error}
        </p>
      ) : model.unavailableMessage ? (
        <Alert role="status">
          <AlertTitle>Docker 当前不可用</AlertTitle>
          <AlertDescription>{model.unavailableMessage}</AlertDescription>
        </Alert>
      ) : null}

      {model.policyFailure ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>修改重启策略失败</AlertTitle>
          <AlertDescription>{model.policyFailure}</AlertDescription>
        </Alert>
      ) : null}

      {model.containers.length === 0 ? (
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <File />
            </EmptyMedia>
            <EmptyTitle>没有容器</EmptyTitle>
            <EmptyDescription>
              新建容器或 docker run 之后会出现在这里。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isDesktop ? (
        <ContainerTable
          containers={model.containers}
          highlightedId={highlightedContainer?.id ?? null}
          highlightedRef={highlightedRef}
          busy={
            model.action.busy ||
            model.restartPolicyAction.busy ||
            commit.action.busy
          }
          onAction={runAction}
          onDanger={model.requestDanger}
          onLogs={setLogsFor}
          onCommit={(container) => {
            commit.clearFailure()
            setCommitFor(container)
          }}
          onUpdatePolicy={updatePolicy}
        />
      ) : (
        <ContainerCards
          containers={model.containers}
          highlightedId={highlightedContainer?.id ?? null}
          highlightedRef={highlightedRef}
          busy={
            model.action.busy ||
            model.restartPolicyAction.busy ||
            commit.action.busy
          }
          onAction={runAction}
          onDanger={model.requestDanger}
          onLogs={setLogsFor}
          onCommit={(container) => {
            commit.clearFailure()
            setCommitFor(container)
          }}
          onUpdatePolicy={updatePolicy}
        />
      )}

      <ContainerLogsSheet
        container={logsFor}
        profile={profile}
        onClose={() => setLogsFor(null)}
      />

      <CommitContainerDialog
        container={commitFor}
        busy={commit.action.busy}
        failure={commit.failure}
        onClose={() => {
          commit.clearFailure()
          setCommitFor(null)
        }}
        onSubmit={(body) => {
          void commit.action.run(body)
        }}
      />

      <CreateContainerDialog
        open={createOpen}
        onOpenChange={(open) => {
          if (open) setCreateOpen(true)
          else {
            create.clearFailure()
            setCreateOpen(false)
          }
        }}
        images={imagesQuery.data?.images ?? []}
        busy={create.action.busy}
        failure={create.failure}
        onSubmit={(body) => {
          void create.action.run(body)
        }}
      />

      <ConfirmMenu
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !submission.busy) model.cancelDanger()
        }}
        actionLabel={
          pending?.action === "kill"
            ? "立即终止"
            : pending?.container.state === "running"
              ? "强制删除"
              : "删除"
        }
        variant="destructive"
        busy={submission.busy}
        onConfirm={() =>
          confirmDanger(
            pending?.action !== "kill" && pending?.container.state === "running"
          )
        }
      />
    </section>
  )
}

const ContainerStateSplitButton = (props: {
  container: DockerContainer
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
}) => {
  const { container, busy, onAction, onDanger } = props
  const running = container.state === "running"
  return (
    <SplitButton
      size="sm"
      variant={running ? "default" : "secondary"}
      disabled={busy}
      menuClassName="w-max min-w-28"
      menuAriaLabel={`切换容器 ${container.name} 状态`}
      menu={
        running ? (
          <>
            <DropdownMenuItem onClick={() => onAction(container, "restart")}>
              <RotateCw />
              {containerActionLabels.restart}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onAction(container, "stop")}
            >
              <Square />
              {containerActionLabels.stop}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDanger(container, "kill")}
            >
              <Skull />
              {containerActionLabels.kill}
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem onClick={() => onAction(container, "start")}>
            <Play />
            {containerActionLabels.start}
          </DropdownMenuItem>
        )
      }
    >
      {containerStateLabels[container.state]}
    </SplitButton>
  )
}

const RestartPolicySplitButton = (props: {
  container: DockerContainer
  busy: boolean
  onUpdatePolicy: (
    container: DockerContainer,
    policy: DockerRestartPolicy
  ) => void
}) => {
  const { container, busy, onUpdatePolicy } = props
  return (
    <SplitButton
      size="sm"
      variant={
        isAutoStartPolicy(container.restartPolicy) ? "secondary" : "outline"
      }
      disabled={busy}
      menuAlign="start"
      menuClassName="w-64"
      menuAriaLabel={`设置容器 ${container.name} 的开机自启策略`}
      menu={DOCKER_RESTART_POLICIES.map((policy) => {
        const active = container.restartPolicy === policy
        return (
          <DropdownMenuItem
            key={policy}
            className="flex flex-col items-start gap-0.5 py-1.5"
            onClick={() => onUpdatePolicy(container, policy)}
          >
            <div className="flex w-full items-center gap-1.5">
              <span className="text-xs font-medium">
                {RESTART_POLICY_LABELS[policy]}
              </span>
              {active ? <Check className="ml-auto size-3.5" /> : null}
            </div>
            <span className="whitespace-normal text-[11px] font-normal text-muted-foreground">
              {RESTART_POLICY_DESCRIPTIONS[policy]}
            </span>
          </DropdownMenuItem>
        )
      })}
    >
      {RESTART_POLICY_LABELS[container.restartPolicy]}
    </SplitButton>
  )
}

const ContainerActions = (props: {
  container: DockerContainer
  busy: boolean
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onCommit: (container: DockerContainer) => void
}) => (
  <div className="flex flex-wrap items-center gap-1.5">
    <Button
      variant="outline"
      size="sm"
      disabled={props.busy}
      aria-label={`为容器 ${props.container.name} 生成镜像`}
      onClick={() => props.onCommit(props.container)}
    >
      <PackagePlus aria-hidden="true" />
      生成镜像
    </Button>
    <Button
      variant="ghost"
      size="icon-md"
      className="size-11"
      aria-label={`查看容器 ${props.container.name} 的日志`}
      disabled={props.busy}
      onClick={() => props.onLogs(props.container)}
    >
      <File aria-hidden="true" />
    </Button>
    <Button
      variant="ghost"
      size="icon-md"
      className="size-11 text-destructive"
      aria-label={`删除容器 ${props.container.name}`}
      disabled={props.busy}
      onClick={() => props.onDanger(props.container, "remove")}
    >
      <Trash2 aria-hidden="true" />
    </Button>
  </div>
)

const ContainerSummary = ({ container }: { container: DockerContainer }) => (
  <div className="flex min-w-0 flex-1 flex-col">
    <ItemTitle className="min-w-0 truncate">{container.name}</ItemTitle>
    <ItemDescription className="min-w-0 truncate">
      {container.image} ·{" "}
      {container.status || containerStateLabels[container.state]}
    </ItemDescription>
  </div>
)

/** 手机默认视图：单列卡片，信息与动作都在列表里。 */
const ContainerCards = (props: {
  containers: DockerContainer[]
  highlightedId: string | null
  highlightedRef: { current: HTMLElement | null }
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onCommit: (container: DockerContainer) => void
  onUpdatePolicy: (
    container: DockerContainer,
    policy: DockerRestartPolicy
  ) => void
}) => (
  <ItemGroup className="min-w-0">
    {props.containers.map((container) => {
      const highlighted = props.highlightedId === container.id
      return (
        <Item
          key={container.id}
          ref={
            highlighted
              ? (node: HTMLDivElement | null) => {
                  props.highlightedRef.current = node
                }
              : undefined
          }
          variant="outline"
          data-highlighted={highlighted ? "true" : undefined}
          className={
            highlighted
              ? "min-w-0 flex-col items-stretch gap-2 overflow-hidden border-primary bg-primary/10 ring-1 ring-primary/40"
              : "min-w-0 flex-col items-stretch gap-2 overflow-hidden"
          }
        >
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2">
              <ContainerSummary container={container} />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <ContainerStateSplitButton
                container={container}
                busy={props.busy}
                onAction={props.onAction}
                onDanger={props.onDanger}
              />
              <RestartPolicySplitButton
                container={container}
                busy={props.busy}
                onUpdatePolicy={props.onUpdatePolicy}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              端口 {formatContainerPorts(container.ports)}
            </p>
            <p className="text-xs text-muted-foreground">
              启动于 {formatContainerStartedAt(container)}
            </p>
          </div>
          <ItemActions className="flex-wrap">
            <ContainerActions
              container={container}
              busy={props.busy}
              onDanger={props.onDanger}
              onLogs={props.onLogs}
              onCommit={props.onCommit}
            />
          </ItemActions>
        </Item>
      )
    })}
  </ItemGroup>
)

/** md 及以上：表格能一次看更多列。 */
const ContainerTable = (props: {
  containers: DockerContainer[]
  highlightedId: string | null
  highlightedRef: { current: HTMLElement | null }
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onCommit: (container: DockerContainer) => void
  onUpdatePolicy: (
    container: DockerContainer,
    policy: DockerRestartPolicy
  ) => void
}) => (
  <div className="min-w-0 overflow-x-auto">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>名称</TableHead>
          <TableHead>镜像</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">状态</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">自启策略</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">端口</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap">启动时间</TableHead>
          <TableHead className="w-[1%] whitespace-nowrap text-right">
            操作
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.containers.map((container) => {
          const highlighted = props.highlightedId === container.id
          return (
            <TableRow
              key={container.id}
              ref={
                highlighted
                  ? (node: HTMLTableRowElement | null) => {
                      props.highlightedRef.current = node
                    }
                  : undefined
              }
              data-highlighted={highlighted ? "true" : undefined}
              className={
                highlighted
                  ? "bg-primary/10 ring-1 ring-inset ring-primary/40 hover:bg-primary/15"
                  : undefined
              }
            >
              <TableCell className="max-w-0">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span className="block truncate">{container.name}</span>
                    }
                  />
                  <TooltipContent className="max-w-lg break-all">
                    {container.name}
                  </TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell className="max-w-0">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span className="block truncate">{container.image}</span>
                    }
                  />
                  <TooltipContent className="max-w-lg break-all">
                    {container.image}
                  </TooltipContent>
                </Tooltip>
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                <ContainerStateSplitButton
                  container={container}
                  busy={props.busy}
                  onAction={props.onAction}
                  onDanger={props.onDanger}
                />
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                <RestartPolicySplitButton
                  container={container}
                  busy={props.busy}
                  onUpdatePolicy={props.onUpdatePolicy}
                />
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                {formatContainerPorts(container.ports)}
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap text-xs text-muted-foreground">
                {formatContainerStartedAt(container)}
              </TableCell>
              <TableCell className="w-[1%] whitespace-nowrap">
                {/* 操作按钮不换行：列宽按整排按钮计算，避免被挤成一列。 */}
                <div className="flex min-w-max justify-end">
                  <ContainerActions
                    container={container}
                    busy={props.busy}
                    onDanger={props.onDanger}
                    onLogs={props.onLogs}
                    onCommit={props.onCommit}
                  />
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  </div>
)
