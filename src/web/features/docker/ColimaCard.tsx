import { PopConfirm } from "@freewind-ui/components/pop-confirm"
import { StatCard } from "@freewind-ui/components/stat-card"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Button } from "@freewind-ui/primitives/button"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import type { DockerColimaStatus } from "@shared/api-contract"
import { colimaStateOf, useDockerColima } from "@web/features/docker/useDocker"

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
  const colima = model.colima ?? props.colima
  const state = colimaStateOf(colima)
  const busy = model.action.busy

  return (
    <StatCard
      title="Colima"
      value={<span className={COLIMA_TONE[state]}>{STATE_LABELS[state]}</span>}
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
                登录后自动启动 Colima；搭配容器「除非手动停止 /
                总是重启」即可常驻。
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
        ) : state === "running" ? (
          <div className="flex flex-wrap gap-1.5">
            <PopConfirm
              title={confirmLabelOf("stop", props.runningContainers)}
              actionLabel="停止"
              variant="destructive"
              onConfirm={async () => {
                await model.action.run({ action: "stop" })
              }}
            >
              <Button variant="outline" className="px-3" disabled={busy}>
                停止
              </Button>
            </PopConfirm>
            <PopConfirm
              title={confirmLabelOf("restart", props.runningContainers)}
              actionLabel="重启"
              variant="destructive"
              onConfirm={async () => {
                await model.action.run({ action: "restart" })
              }}
            >
              <Button variant="outline" className="px-3" disabled={busy}>
                重启
              </Button>
            </PopConfirm>
          </div>
        ) : (
          <Button
            variant="outline"
            className="self-start px-3"
            disabled={busy}
            onClick={() => {
              // 启动不影响现有容器，不需要二次确认
              void model.action.run({ action: "start" })
            }}
          >
            启动
          </Button>
        )}
      </div>
    </StatCard>
  )
}
