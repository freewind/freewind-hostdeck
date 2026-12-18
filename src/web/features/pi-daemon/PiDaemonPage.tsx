import { ActionButton } from "@web/components/custom/ActionButton"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { Skeleton } from "@web/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@web/components/ui/toggle-group"
import { ConfirmActionDialog } from "@web/features/pi-daemon/ConfirmActionDialog"
import {
  filterProcesses,
  PROCESS_STATUS_FILTERS,
  type ProcessStatusFilter,
} from "@web/features/pi-daemon/display"
import { ProcessDetailDialog } from "@web/features/pi-daemon/ProcessDetailDialog"
import {
  ProcessCardList,
  ProcessTable,
} from "@web/features/pi-daemon/ProcessList"
import { ProcessLogSheet } from "@web/features/pi-daemon/ProcessLogSheet"
import {
  type PiDaemonModel,
  usePiDaemon,
} from "@web/features/pi-daemon/usePiDaemon"
import {
  type PiDaemonRealtimeState,
  usePiDaemonEvents,
} from "@web/features/pi-daemon/usePiDaemonEvents"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  FileText,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ServerOff,
  Square,
} from "lucide-react"
import { useMemo, useState } from "react"

type ServiceConfirm = "stop" | "restart"

/** Pi Daemon 管理页：daemon 运行态、launchd 服务控制、托管进程列表与详情操作。 */
export const PiDaemonPage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const model = usePiDaemon()
  const isDesktop = useIsDesktop()
  const { online } = usePwaStatus()
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<ProcessStatusFilter>("all")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [serviceConfirm, setServiceConfirm] = useState<ServiceConfirm | null>(
    null
  )
  const [logOpen, setLogOpen] = useState(false)

  useHistoryOverlay(selectedId !== null, () => setSelectedId(null))
  useHistoryOverlay(serviceConfirm !== null, () => setServiceConfirm(null))
  useHistoryOverlay(logOpen, () => setLogOpen(false))

  const filtered = useMemo(
    () => filterProcesses(model.processes, search, statusFilter),
    [model.processes, search, statusFilter]
  )
  const aliveCount = model.processes.filter((item) => item.alive).length
  const daemonOnline = model.status?.reachable === true
  const realtimeState = usePiDaemonEvents({
    enabled: daemonOnline,
    openProcessId: selectedId,
  })

  const confirmService = async (): Promise<void> => {
    if (serviceConfirm === null || model.serviceBusy) return
    const ok = await model.controlService(serviceConfirm)
    if (ok) setServiceConfirm(null)
  }

  const status = model.status
  const confirmedService = status?.service ?? null
  const managedCount = status?.health
    ? `${status.health.processCount} 个`
    : "数量未知"

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-col gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <PageHeader title="Pi Daemon" loading={model.statusLoading} />
          <InputGroup className="w-full md:ml-auto md:w-64">
            <InputGroupInput
              autoFocus={autoFocusSearch}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="搜索托管进程"
              placeholder="搜索 cwd、sessionId 或 id"
            />
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
          </InputGroup>
          <ToggleGroup
            value={[statusFilter]}
            onValueChange={(values: string[]) => {
              const next = values[0]
              if (next !== undefined) {
                setStatusFilter(next as ProcessStatusFilter)
              }
            }}
            variant="outline"
            size="sm"
          >
            {PROCESS_STATUS_FILTERS.map((item) => (
              <ToggleGroupItem key={item.key} value={item.key}>
                {item.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ActionButton
            variant="outline"
            size="sm"
            busy={model.refreshing}
            busyLabel="刷新中"
            onClick={model.refresh}
          >
            <RefreshCw aria-hidden="true" />
            刷新
          </ActionButton>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <ServiceOverview
          model={model}
          online={online}
          realtimeState={realtimeState}
          onRequest={setServiceConfirm}
          onOpenLog={() => setLogOpen(true)}
        />

        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium">托管进程</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {daemonOnline
                ? `共 ${model.processes.length} 个 · 运行中 ${aliveCount} 个`
                : "—"}
            </span>
          </div>

          {model.statusLoading ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : null}

          {!model.statusLoading && !model.statusError && !daemonOnline ? (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ServerOff />
                </EmptyMedia>
                <EmptyTitle>无法读取托管进程</EmptyTitle>
                <EmptyDescription>
                  {model.statusError ??
                    status?.error ??
                    "pi-daemon 当前不可达，服务恢复后会自动更新进程列表。"}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}

          {daemonOnline && model.processesLoading ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : null}

          {daemonOnline && model.processesError ? (
            <div className="flex flex-col gap-2">
              <Alert variant="destructive">
                <AlertTitle>读取托管进程失败</AlertTitle>
                <AlertDescription>{model.processesError}</AlertDescription>
              </Alert>
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                onClick={model.refresh}
              >
                <RefreshCw aria-hidden="true" />
                重新读取
              </Button>
            </div>
          ) : null}

          {daemonOnline &&
          !model.processesLoading &&
          !model.processesError &&
          model.processes.length === 0 ? (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ServerOff />
                </EmptyMedia>
                <EmptyTitle>没有托管进程</EmptyTitle>
                <EmptyDescription>
                  pi-daemon 当前没有托管中的 Pi 进程
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}

          {daemonOnline &&
          !model.processesLoading &&
          !model.processesError &&
          model.processes.length > 0 &&
          filtered.length === 0 ? (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyTitle>没有符合条件的进程</EmptyTitle>
                <EmptyDescription>
                  当前搜索词或状态筛选下没有匹配的托管进程
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}

          {daemonOnline &&
          !model.processesLoading &&
          !model.processesError &&
          filtered.length > 0 ? (
            isDesktop ? (
              <ProcessTable processes={filtered} onSelect={setSelectedId} />
            ) : (
              <ProcessCardList processes={filtered} onSelect={setSelectedId} />
            )
          ) : null}
        </section>
      </div>

      <ProcessDetailDialog
        processId={selectedId}
        onClose={() => setSelectedId(null)}
      />

      <ProcessLogSheet
        open={logOpen}
        label={status?.service.label ?? ""}
        onClose={() => setLogOpen(false)}
      />

      <ConfirmActionDialog
        open={serviceConfirm !== null}
        onOpenChange={(open) => {
          if (!open && !model.serviceBusy) setServiceConfirm(null)
        }}
        title={
          serviceConfirm === "stop"
            ? "停止 pi-daemon 服务？"
            : "重启 pi-daemon 服务？"
        }
        description={
          serviceConfirm === "stop" ? (
            <>
              将通过 launchd 停止服务{" "}
              <span className="font-mono">
                {confirmedService?.label ?? "com.freewind.pi-harness.daemon"}
              </span>
              。daemon 退出时会停止其托管的全部 Pi 进程（当前 {managedCount}
              ），正在执行的回合与任务会中断。
            </>
          ) : (
            <>
              将重启 launchd 服务{" "}
              <span className="font-mono">
                {confirmedService?.label ?? "com.freewind.pi-harness.daemon"}
              </span>
              ；当前 daemon 会退出并终止其托管的全部 Pi 进程（当前{" "}
              {managedCount}），重启完成前接口短暂不可用。
            </>
          )
        }
        confirmLabel={serviceConfirm === "stop" ? "停止服务" : "重启服务"}
        busyLabel={serviceConfirm === "stop" ? "正在停止…" : "正在重启…"}
        busy={model.serviceBusy}
        destructive
        onConfirm={() => void confirmService()}
      />
    </div>
  )
}

const ServiceOverview = (props: {
  model: PiDaemonModel
  online: boolean
  realtimeState: PiDaemonRealtimeState
  onRequest: (action: ServiceConfirm) => void
  onOpenLog: () => void
}) => {
  const { model, online } = props
  const status = model.status

  if (model.statusLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>pi-daemon 服务</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Skeleton className="h-6 w-48" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </CardContent>
      </Card>
    )
  }

  if (model.statusError || status === null) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读取 pi-daemon 状态失败</AlertTitle>
        <AlertDescription>
          {model.statusError ?? "未取得 pi-daemon 状态数据"}
        </AlertDescription>
      </Alert>
    )
  }

  const service = status.service
  const daemonOnline = status.reachable
  const serviceDisabled = !online || !service.plistExists || model.serviceBusy
  const serviceValue = service.running
    ? "运行中"
    : service.loaded
      ? "已加载未运行"
      : "未加载"

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>pi-daemon 服务</CardTitle>
          <Badge variant={daemonOnline ? "default" : "destructive"}>
            {daemonOnline ? "在线" : "离线"}
          </Badge>
          {daemonOnline ? (
            <Badge variant="outline" className="gap-1.5">
              <span
                aria-hidden="true"
                className={
                  props.realtimeState === "connected"
                    ? "size-1.5 rounded-full bg-emerald-500"
                    : "size-1.5 rounded-full bg-amber-500"
                }
              />
              {props.realtimeState === "connected" ? "实时" : "重连中"}
            </Badge>
          ) : null}
          <span className="font-mono text-xs break-all text-muted-foreground">
            {status.baseUrl}
          </span>
        </div>
        <CardAction>
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton variant="outline" size="sm" onClick={props.onOpenLog}>
              <FileText aria-hidden="true" />
              查看日志
            </ActionButton>
            {service.running ? (
              <>
                <ActionButton
                  variant="outline"
                  size="sm"
                  busy={model.serviceBusy}
                  busyLabel="重启中…"
                  disabled={serviceDisabled}
                  onClick={() => props.onRequest("restart")}
                >
                  <RotateCcw aria-hidden="true" />
                  重启服务
                </ActionButton>
                <ActionButton
                  variant="outline"
                  size="sm"
                  className="text-destructive"
                  busy={model.serviceBusy}
                  busyLabel="停止中…"
                  disabled={serviceDisabled}
                  onClick={() => props.onRequest("stop")}
                >
                  <Square aria-hidden="true" />
                  停止服务
                </ActionButton>
              </>
            ) : (
              <ActionButton
                variant="outline"
                size="sm"
                busy={model.serviceBusy}
                busyLabel="启动中…"
                disabled={serviceDisabled}
                onClick={() => void model.controlService("start")}
              >
                <Play aria-hidden="true" />
                启动服务
              </ActionButton>
            )}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Metric
            label="daemon PID"
            value={status.health ? String(status.health.pid) : "—"}
          />
          <Metric
            label="托管进程数"
            value={status.health ? String(status.health.processCount) : "—"}
          />
          <Metric
            label="监听端口"
            value={status.port > 0 ? String(status.port) : "—"}
            hint={status.baseUrl}
          />
          <Metric
            label="launchd 服务"
            value={serviceValue}
            hint={service.pid ? `PID ${service.pid}` : service.label}
          />
        </div>

        {!daemonOnline ? (
          <Alert variant="destructive">
            <AlertTitle>pi-daemon 离线</AlertTitle>
            <AlertDescription>
              {status.error ?? "无法连接 pi-daemon"}
            </AlertDescription>
          </Alert>
        ) : null}

        {!service.plistExists ? (
          <Alert>
            <AlertTitle>未找到 launchd plist</AlertTitle>
            <AlertDescription className="font-mono text-xs break-all">
              {service.plistPath}
            </AlertDescription>
          </Alert>
        ) : null}

        {service.lastExitCode !== null && service.lastExitCode !== 0 ? (
          <Alert variant="destructive">
            <AlertTitle>launchd 上次退出异常</AlertTitle>
            <AlertDescription>
              上次退出码 {service.lastExitCode}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}

const Metric = (props: { label: string; value: string; hint?: string }) => (
  <div className="flex min-w-0 flex-col gap-0.5 rounded-md border px-3 py-2">
    <span className="text-[0.6875rem] text-muted-foreground">
      {props.label}
    </span>
    <span className="truncate text-sm font-medium tabular-nums">
      {props.value}
    </span>
    {props.hint ? (
      <span className="truncate font-mono text-[0.6875rem] text-muted-foreground">
        {props.hint}
      </span>
    ) : null}
  </div>
)
