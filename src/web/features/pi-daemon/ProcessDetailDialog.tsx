import { CodeBlock } from "@freewind-ui/components/code-block"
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
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { PiDaemonProcessDetail } from "@shared/api-contract"
import { ApiRequestError } from "@shared/client-api"
import { describeError } from "@shared/format"
import { ConfirmActionDialog } from "@web/features/pi-daemon/ConfirmActionDialog"
import {
  EVENT_DISPLAY_LIMIT,
  formatStartedAt,
  formatUptime,
  prettyJson,
} from "@web/features/pi-daemon/display"
import { ProcessRpcPanel } from "@web/features/pi-daemon/ProcessRpcPanel"
import {
  useAbortPiDaemonProcessMutation,
  usePiDaemonProcessDetailQuery,
  useStopPiDaemonProcessMutation,
} from "@web/features/pi-daemon/queries"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { OctagonX, Square } from "lucide-react"
import { type ReactNode, useState } from "react"
import { toast } from "sonner"

type PendingProcessAction = "abort" | "stop"

type ProcessDetailDialogProps = {
  processId: string | null
  onClose: () => void
}

/** 选中进程的详情弹窗：基本信息、按需 RPC、最新状态、本回合事件与进程操作。 */
export const ProcessDetailDialog = ({
  processId,
  onClose,
}: ProcessDetailDialogProps) => (
  <Dialog
    open={processId !== null}
    onOpenChange={(open) => {
      if (!open) onClose()
    }}
  >
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-6xl!">
      {processId !== null ? (
        <ProcessDetailContent
          key={processId}
          processId={processId}
          onClose={onClose}
        />
      ) : null}
    </DialogContent>
  </Dialog>
)

const ProcessDetailContent = (props: {
  processId: string
  onClose: () => void
}) => {
  const detailQuery = usePiDaemonProcessDetailQuery(props.processId, true)
  const abortMutation = useAbortPiDaemonProcessMutation()
  const stopMutation = useStopPiDaemonProcessMutation()
  const [pendingAction, setPendingAction] =
    useState<PendingProcessAction | null>(null)

  const actionBusy = abortMutation.isPending || stopMutation.isPending
  useHistoryOverlay(pendingAction !== null, () => {
    if (!actionBusy) setPendingAction(null)
  })

  const detail = detailQuery.data ?? null
  const process = detail?.process ?? null

  const runPendingAction = (): void => {
    if (!process || pendingAction === null || actionBusy) return
    if (pendingAction === "abort") {
      abortMutation.mutate(process.id, {
        onSuccess: (result) => {
          setPendingAction(null)
          toast.success(result.message)
        },
        onError: () => setPendingAction(null),
      })
      return
    }
    stopMutation.mutate(process.id, {
      onSuccess: (result) => {
        setPendingAction(null)
        toast.success(result.message)
        props.onClose()
      },
      onError: () => setPendingAction(null),
    })
  }

  const notFound =
    detailQuery.isError &&
    detailQuery.error instanceof ApiRequestError &&
    detailQuery.error.status === 404

  return (
    <>
      <DialogHeader className="gap-2 text-left">
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle className="break-all">Pi 进程详情</DialogTitle>
            <DialogDescription className="font-mono text-[0.6875rem] break-all">
              {props.processId}
            </DialogDescription>
          </div>
          {process ? (
            <Badge
              className="ml-auto shrink-0"
              variant={process.alive ? "default" : "secondary"}
            >
              {process.alive ? "运行中" : "已退出"}
            </Badge>
          ) : null}
        </div>
      </DialogHeader>

      {detailQuery.isLoading ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">正在读取进程详情…</p>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : null}

      {detailQuery.isError ? (
        <div className="flex flex-col gap-3">
          <Alert variant="destructive">
            <AlertTitle>
              {notFound ? "进程已不存在" : "读取进程详情失败"}
            </AlertTitle>
            <AlertDescription>
              {notFound
                ? "该进程已不在 pi-daemon 托管列表中，可能已退出或被停止。"
                : describeError(detailQuery.error)}
            </AlertDescription>
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void detailQuery.refetch()}
            >
              重新读取
            </Button>
            <Button variant="ghost" size="sm" onClick={props.onClose}>
              关闭
            </Button>
          </div>
        </div>
      ) : null}

      {detail && process ? (
        <div className="flex flex-col gap-4">
          <section className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={abortMutation.isPending}
              loadingLabel="中止中…"
              disabled={!process.alive || stopMutation.isPending}
              onClick={() => setPendingAction("abort")}
            >
              <OctagonX aria-hidden="true" />
              中止当前回合
            </Button>
            <Button
              variant="destructive"
              size="sm"
              loading={stopMutation.isPending}
              loadingLabel="停止中…"
              disabled={!process.alive || abortMutation.isPending}
              onClick={() => setPendingAction("stop")}
            >
              <Square aria-hidden="true" />
              停止进程
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={props.onClose}
            >
              关闭
            </Button>
          </section>

          {abortMutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>中止请求失败</AlertTitle>
              <AlertDescription>
                {describeError(abortMutation.error)}
              </AlertDescription>
            </Alert>
          ) : null}

          {stopMutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>停止进程失败</AlertTitle>
              <AlertDescription>
                {describeError(stopMutation.error)}
              </AlertDescription>
            </Alert>
          ) : null}

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">基本信息</h3>
            <div className="flex flex-col gap-1.5">
              <DetailField label="进程 ID">
                <MonoValue>{process.id}</MonoValue>
              </DetailField>
              <DetailField label="PID">{process.pid ?? "—"}</DetailField>
              <DetailField label="工作目录">
                <MonoValue breakAll>{process.cwd}</MonoValue>
              </DetailField>
              <DetailField label="Session ID">
                <MonoValue breakAll>{process.sessionId || "—"}</MonoValue>
              </DetailField>
              <DetailField label="Session 文件">
                <MonoValue breakAll>{process.sessionFile || "—"}</MonoValue>
              </DetailField>
              <DetailField label="Bridge 端口">
                {process.bridgePort ?? "—"}
              </DetailField>
              <DetailField label="启动时间">
                {formatStartedAt(process.startedAt)}
                <span className="text-muted-foreground">
                  {" "}
                  · 已运行 {formatUptime(process.startedAt)}
                </span>
              </DetailField>
              <DetailField label="事件序号">seq {process.seq}</DetailField>
              <DetailField label="退出原因">
                {process.exitReason ?? "—"}
              </DetailField>
            </div>
          </section>

          <Separator />

          <ProcessRpcPanel process={process} />

          <Separator />

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              最新状态（{detail.latestStatuses.length}）
            </h3>
            {detail.latestStatuses.length === 0 ? (
              <p className="text-xs text-muted-foreground">暂无状态事件</p>
            ) : (
              <div className="flex flex-col gap-2">
                {detail.latestStatuses.map((status) => {
                  const key =
                    typeof status.statusKey === "string" &&
                    status.statusKey !== ""
                      ? status.statusKey
                      : prettyJson(status)
                  return (
                    <CodeBlock
                      key={key}
                      lang="json"
                      code={
                        typeof status === "string" ? status : prettyJson(status)
                      }
                      className="max-h-56 overflow-auto"
                    />
                  )
                })}
              </div>
            )}
          </section>

          <Separator />

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              本回合事件（共 {detail.turnEvents.length} 条）
            </h3>
            <TurnEvents detail={detail} />
          </section>
        </div>
      ) : null}

      {pendingAction !== null && process ? (
        <ConfirmActionDialog
          open
          onOpenChange={(open) => {
            if (!open && !actionBusy) setPendingAction(null)
          }}
          title={pendingAction === "abort" ? "中止当前回合？" : "停止进程？"}
          description={
            pendingAction === "abort" ? (
              <>
                将向进程 <span className="font-mono">{process.id}</span>（PID{" "}
                {process.pid ?? "—"}）发送 abort，仅中止当前正在执行的回合，
                进程本身继续运行。
              </>
            ) : (
              <>
                将终止进程 <span className="font-mono">{process.id}</span>（PID{" "}
                {process.pid ?? "—"}，目录{" "}
                <span className="font-mono break-all">{process.cwd}</span>
                ）。正在执行的任务会中断，未保存的会话内容可能丢失。
              </>
            )
          }
          confirmLabel={pendingAction === "abort" ? "中止回合" : "停止进程"}
          busyLabel={pendingAction === "abort" ? "正在中止…" : "正在停止…"}
          busy={actionBusy}
          destructive
          onConfirm={runPendingAction}
        />
      ) : null}
    </>
  )
}

const TurnEvents = (props: { detail: PiDaemonProcessDetail }) => {
  const { turnEvents } = props.detail
  if (turnEvents.length === 0) {
    return <p className="text-xs text-muted-foreground">暂无回合事件</p>
  }
  const shown = turnEvents.slice(-EVENT_DISPLAY_LIMIT)
  return (
    <div className="flex flex-col gap-2">
      {turnEvents.length > shown.length ? (
        <p className="text-xs text-muted-foreground">
          仅显示最近 {shown.length} 条，共 {turnEvents.length} 条
        </p>
      ) : null}
      {shown.map((item) => {
        const type =
          typeof item.event.type === "string" ? item.event.type : "event"
        return (
          <div key={item.seq} className="flex flex-col gap-1">
            <span className="font-mono text-[0.6875rem] text-muted-foreground">
              seq {item.seq} · {type}
            </span>
            <CodeBlock
              lang="json"
              code={
                typeof item.event === "string"
                  ? item.event
                  : prettyJson(item.event)
              }
              className="max-h-56 overflow-auto"
            />
          </div>
        )
      })}
    </div>
  )
}

const DetailField = (props: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 gap-3 text-xs">
    <span className="w-20 shrink-0 text-muted-foreground">{props.label}</span>
    <span className="min-w-0 flex-1 break-all">{props.children}</span>
  </div>
)

const MonoValue = (props: { children: ReactNode; breakAll?: boolean }) => (
  <span
    className={
      props.breakAll
        ? "font-mono text-[0.6875rem] break-all"
        : "font-mono text-[0.6875rem]"
    }
  >
    {props.children}
  </span>
)
