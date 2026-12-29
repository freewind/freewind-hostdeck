import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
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
import { ContainerLogsSheet } from "@web/features/docker/ContainerLogsSheet"
import { CreateContainerDialog } from "@web/features/docker/CreateContainerDialog"
import {
  type ContainerAction,
  containerActionBusyLabels,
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
  useDockerContainers,
  useDockerCreateContainer,
} from "@web/features/docker/useDocker"
import { useDialogSubmit } from "@web/hooks/use-dialog-submit"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { File, Plus, RotateCw, Trash2 } from "lucide-react"
import { useState } from "react"

/**
 * 一键可做的动作：运行中给停止/重启，非运行中给启动。
 * 终止（kill）与删除都要先二次确认，因此不在这个快捷列表里。
 */
const QUICK_ACTIONS: ContainerAction[] = ["start", "stop", "restart"]

const quickActionsFor = (container: DockerContainer): ContainerAction[] =>
  container.state === "running"
    ? QUICK_ACTIONS.filter((action) => action !== "start")
    : ["start"]

export const ContainerList = () => {
  const [policyFor, setPolicyFor] = useState<DockerContainer | null>(null)
  const model = useDockerContainers({
    onRestartPolicySubmitted: () => setPolicyFor(null),
  })
  const imagesQuery = useDockerImagesQuery()
  const isDesktop = useIsDesktop()
  const [logsFor, setLogsFor] = useState<DockerContainer | null>(null)
  const [selectedPolicy, setSelectedPolicy] =
    useState<DockerRestartPolicy>("unless-stopped")
  const [createOpen, setCreateOpen] = useState(false)
  const create = useDockerCreateContainer({
    onSubmitted: () => setCreateOpen(false),
  })
  const submission = useDialogSubmit(
    () => model.cancelDanger(),
    model.action.busy
  )

  const openPolicyDialog = (container: DockerContainer): void => {
    model.clearPolicyFailure()
    setSelectedPolicy(container.restartPolicy)
    setPolicyFor(container)
  }

  const saveRestartPolicy = (): void => {
    if (!policyFor) return
    void model.restartPolicyAction.run({
      containerId: policyFor.id,
      restartPolicy: selectedPolicy,
    })
  }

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
          busy={model.action.busy || model.restartPolicyAction.busy}
          onAction={runAction}
          onDanger={model.requestDanger}
          onLogs={setLogsFor}
          onEditPolicy={openPolicyDialog}
        />
      ) : (
        <ContainerCards
          containers={model.containers}
          busy={model.action.busy || model.restartPolicyAction.busy}
          onAction={runAction}
          onDanger={model.requestDanger}
          onLogs={setLogsFor}
          onEditPolicy={openPolicyDialog}
        />
      )}

      <ContainerLogsSheet
        container={logsFor}
        onClose={() => setLogsFor(null)}
      />

      <Dialog
        open={policyFor !== null}
        onOpenChange={(open) => {
          if (!open && !model.restartPolicyAction.busy) {
            model.clearPolicyFailure()
            setPolicyFor(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>自启与重启策略</DialogTitle>
            <DialogDescription>
              容器：{policyFor?.name ?? "—"}
              。设为「除非手动停止」或「总是重启」后，随 Docker/Colima
              启动自动拉起，不依赖 HostDeck。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            {DOCKER_RESTART_POLICIES.map((policy) => {
              const active = selectedPolicy === policy
              return (
                <button
                  key={policy}
                  type="button"
                  disabled={model.restartPolicyAction.busy}
                  onClick={() => setSelectedPolicy(policy)}
                  className={`flex flex-col gap-0.5 rounded-md border px-3 py-2 text-left transition-colors ${
                    active ? "border-primary bg-primary/5" : "hover:bg-muted/60"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">
                      {RESTART_POLICY_LABELS[policy]}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {policy}
                    </span>
                    {isAutoStartPolicy(policy) ? (
                      <Badge variant="secondary" className="ml-auto">
                        开机自启
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {RESTART_POLICY_DESCRIPTIONS[policy]}
                  </p>
                </button>
              )
            })}
          </div>

          {model.policyFailure ? (
            <Alert variant="destructive" role="alert">
              <AlertTitle>修改重启策略失败</AlertTitle>
              <AlertDescription>{model.policyFailure}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              disabled={model.restartPolicyAction.busy}
              onClick={() => {
                model.clearPolicyFailure()
                setPolicyFor(null)
              }}
            >
              取消
            </Button>
            <Button
              loading={model.restartPolicyAction.busy}
              loadingLabel="正在保存…"
              disabled={
                model.restartPolicyAction.busy ||
                policyFor?.restartPolicy === selectedPolicy
              }
              onClick={saveRestartPolicy}
            >
              保存策略
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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

const ContainerActions = (props: {
  container: DockerContainer
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onEditPolicy: (container: DockerContainer) => void
}) => (
  <div className="flex flex-wrap items-center gap-1.5">
    {quickActionsFor(props.container).map((action) => (
      <Button
        key={action}
        variant="outline"
        className="px-3"
        loading={props.busy}
        loadingLabel={containerActionBusyLabels[action]}
        onClick={() => props.onAction(props.container, action)}
      >
        {containerActionLabels[action]}
      </Button>
    ))}
    <Button
      variant="outline"
      className="px-3"
      aria-label={`设置容器 ${props.container.name} 的开机自启策略`}
      disabled={props.busy}
      onClick={() => props.onEditPolicy(props.container)}
    >
      <RotateCw aria-hidden="true" />
      自启
    </Button>
    {props.container.state === "running" ? (
      <Button
        variant="outline"
        className="px-3 text-destructive"
        disabled={props.busy}
        onClick={() => props.onDanger(props.container, "kill")}
      >
        {containerActionLabels.kill}
      </Button>
    ) : null}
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

const ContainerStateBadge = ({ container }: { container: DockerContainer }) => (
  <Badge variant={container.state === "running" ? "default" : "outline"}>
    {containerStateLabels[container.state]}
  </Badge>
)

const RestartPolicyBadge = ({ policy }: { policy: DockerRestartPolicy }) => (
  <Badge variant={isAutoStartPolicy(policy) ? "secondary" : "outline"}>
    {RESTART_POLICY_LABELS[policy]}
  </Badge>
)

/** 手机默认视图：单列卡片，信息与动作都在列表里。 */
const ContainerCards = (props: {
  containers: DockerContainer[]
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onEditPolicy: (container: DockerContainer) => void
}) => (
  <ItemGroup className="min-w-0">
    {props.containers.map((container) => (
      <Item
        key={container.id}
        variant="outline"
        className="min-w-0 overflow-hidden flex-col items-stretch gap-2"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <ContainerSummary container={container} />
            <ContainerStateBadge container={container} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>自启策略</span>
            <RestartPolicyBadge policy={container.restartPolicy} />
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
            onAction={props.onAction}
            onDanger={props.onDanger}
            onLogs={props.onLogs}
            onEditPolicy={props.onEditPolicy}
          />
        </ItemActions>
      </Item>
    ))}
  </ItemGroup>
)

/** md 及以上：表格能一次看更多列。 */
const ContainerTable = (props: {
  containers: DockerContainer[]
  busy: boolean
  onAction: (container: DockerContainer, action: ContainerAction) => void
  onDanger: (container: DockerContainer, action: DangerAction) => void
  onLogs: (container: DockerContainer) => void
  onEditPolicy: (container: DockerContainer) => void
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
        {props.containers.map((container) => (
          <TableRow key={container.id}>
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
              <ContainerStateBadge container={container} />
            </TableCell>
            <TableCell className="w-[1%] whitespace-nowrap">
              <RestartPolicyBadge policy={container.restartPolicy} />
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
                  onAction={props.onAction}
                  onDanger={props.onDanger}
                  onLogs={props.onLogs}
                  onEditPolicy={props.onEditPolicy}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </div>
)
