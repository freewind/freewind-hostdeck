import { SplitButton } from "@freewind-ui/components/split-button"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { DropdownMenuItem } from "@freewind-ui/primitives/dropdown-menu"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import type { DockerColimaStatus } from "@shared/api-contract"
import { colimaStateOf, useDockerColima } from "@web/features/docker/useDocker"
import { Play, RotateCw, Square } from "lucide-react"
import { useState } from "react"

const COLIMA_TONE: Record<ReturnType<typeof colimaStateOf>, string> = {
  running: "text-emerald-600",
  stopped: "text-amber-600",
  missing: "text-muted-foreground",
}

const STATE_LABELS: Record<ReturnType<typeof colimaStateOf>, string> = {
  running: "运行中",
  stopped: "未运行",
  missing: "未安装",
}

const confirmLabelOf = (action: "stop" | "restart", running: number): string =>
  action === "stop"
    ? `停止 Colima 并停止 ${running} 个容器`
    : `重启 Colima（会中断 ${running} 个容器）`

type ColimaCardProps = {
  /** 概览里的状态，用于首屏渲染；卡片自己的查询结果更新后会替换它。 */
  colima: DockerColimaStatus
  /** 正在运行的容器数：停止/重启的影响范围。 */
  runningContainers: number
}

/** Colima 卡片：状态 + 按状态给出的启动 / 停止 / 重启入口。 */
export const ColimaCard = (props: ColimaCardProps) => {
  const model = useDockerColima()
  const [confirmAction, setConfirmAction] = useState<"stop" | "restart" | null>(
    null
  )
  const colima = model.colima ?? props.colima
  const state = colimaStateOf(colima)
  const busy = model.action.busy

  return (
    <StatCard
      title="Colima"
      value={
        state === "missing" ? (
          <span className={COLIMA_TONE[state]}>{STATE_LABELS[state]}</span>
        ) : (
          <SplitButton
            size="sm"
            variant={state === "running" ? "default" : "secondary"}
            disabled={busy}
            menuClassName="w-max min-w-24"
            menuAriaLabel="切换 Colima 状态"
            menu={
              state === "running" ? (
                <>
                  <DropdownMenuItem onClick={() => setConfirmAction("restart")}>
                    <RotateCw />
                    重启
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setConfirmAction("stop")}
                  >
                    <Square />
                    停止
                  </DropdownMenuItem>
                </>
              ) : (
                <DropdownMenuItem
                  onClick={() => {
                    // 启动不影响现有容器，不需要二次确认
                    void model.action.run({ action: "start" })
                  }}
                >
                  <Play />
                  启动
                </DropdownMenuItem>
              )
            }
          >
            {STATE_LABELS[state]}
          </SplitButton>
        )
      }
      description={colima.status}
    >
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          {state === "missing"
            ? "未安装 colima，Docker 能力不可用"
            : `runtime ${colima.runtime ?? "—"} · 架构 ${colima.arch ?? "—"}`}
        </p>

        {colima.autoStart !== null ? (
          <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2">
            <div className="min-w-0">
              <Label htmlFor="colima-autostart" className="text-xs font-medium">
                开机自启（sh.brew.colima）
              </Label>
              <p className="text-[11px] text-muted-foreground">
                登录后自动启动 Colima；搭配容器「开机自启 / 总是自启」即可常驻。
              </p>
            </div>
            <Switch
              id="colima-autostart"
              checked={colima.autoStart}
              disabled={busy || model.autoStartBusy}
              onCheckedChange={(checked) => model.setAutoStart(checked)}
            />
          </div>
        ) : state === "missing" ? (
          <p className="text-xs text-muted-foreground">
            Linux 上请通过 systemd（docker.service）控制 Docker 开机自启。
          </p>
        ) : null}

        {model.failure ? (
          <Alert variant="destructive" role="alert">
            <AlertTitle>Colima 操作没有完成</AlertTitle>
            <AlertDescription>{model.failure}</AlertDescription>
          </Alert>
        ) : null}

        {state === "missing" ? (
          <p className="text-xs text-muted-foreground">
            未安装时不提供启动/停止操作，请先在系统里安装 Colima。
          </p>
        ) : null}
      </div>

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction
                ? confirmLabelOf(confirmAction, props.runningContainers)
                : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === "stop"
                ? "停止后，依赖 Colima 的容器和服务将暂时不可用。"
                : "重启期间，正在运行的容器连接会短暂中断。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmAction === "stop" ? "destructive" : "default"}
              onClick={() => {
                const action = confirmAction
                setConfirmAction(null)
                if (action) void model.action.run({ action })
              }}
            >
              {confirmAction === "stop" ? "确认停止" : "确认重启"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </StatCard>
  )
}
