import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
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
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Switch } from "@freewind-ui/primitives/switch"
import { Textarea } from "@freewind-ui/primitives/textarea"
import { ToggleGroup, ToggleGroupItem } from "@freewind-ui/primitives/toggle"
import type { CreateScheduleJobBody, ScheduleJob } from "@shared/client-api"
import {
  CRON_PRESETS,
  computeNextRuns,
  describeScheduleZh,
  INTERVAL_PRESETS,
  parseCronExpression,
} from "@shared/schedule"
import { AlertCircle, CalendarClock } from "lucide-react"
import { type FormEvent, useMemo, useState } from "react"

type JobFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialJob: ScheduleJob | null
  submitting: boolean
  errorMessage: string | null
  onSubmit: (body: CreateScheduleJobBody) => Promise<void>
}

const formatLocalTime = (ms: number): string =>
  new Date(ms).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })

export const JobFormDialog = ({
  open,
  onOpenChange,
  initialJob,
  submitting,
  errorMessage,
  onSubmit,
}: JobFormDialogProps) => {
  const [name, setName] = useState(initialJob?.name ?? "")
  const [description, setDescription] = useState(initialJob?.description ?? "")
  const [triggerType, setTriggerType] = useState<"cron" | "interval">(
    initialJob?.triggerType ?? "cron"
  )
  const [cronExpr, setCronExpr] = useState(initialJob?.cronExpr ?? "0 9 * * *")
  const [intervalSeconds, setIntervalSeconds] = useState(
    String(initialJob?.intervalSeconds ?? 300)
  )
  const [command, setCommand] = useState(initialJob?.command ?? "")
  const [workingDirectory, setWorkingDirectory] = useState(
    initialJob?.workingDirectory ?? ""
  )
  const [timeoutSeconds, setTimeoutSeconds] = useState(
    String(initialJob?.timeoutSeconds ?? 300)
  )
  const [allowOverlap, setAllowOverlap] = useState(
    initialJob?.allowOverlap ?? false
  )
  const [enabled, setEnabled] = useState(initialJob?.enabled ?? true)
  const [localError, setLocalError] = useState<string | null>(null)

  const preview = useMemo(() => {
    if (triggerType === "cron") {
      const parsed = parseCronExpression(cronExpr)
      if (!parsed.ok) {
        return { valid: false, label: "", error: parsed.error, nextRuns: [] }
      }
      const nextRuns = computeNextRuns(
        { triggerType: "cron", cronExpr: parsed.cron.raw },
        5
      )
      return {
        valid: true,
        label: describeScheduleZh({
          triggerType: "cron",
          cronExpr: parsed.cron.raw,
        }),
        error: null,
        nextRuns,
      }
    }
    const sec = Number(intervalSeconds)
    if (!Number.isInteger(sec) || sec < 10) {
      return {
        valid: false,
        label: "",
        error: "固定间隔秒数必须是不小于 10 的整数",
        nextRuns: [],
      }
    }
    return {
      valid: true,
      label: describeScheduleZh({
        triggerType: "interval",
        intervalSeconds: sec,
      }),
      error: null,
      nextRuns: computeNextRuns(
        { triggerType: "interval", intervalSeconds: sec },
        5
      ),
    }
  }, [triggerType, cronExpr, intervalSeconds])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setLocalError(null)
    if (!name.trim()) {
      setLocalError("请填写任务名称")
      return
    }
    if (!command.trim()) {
      setLocalError("请填写要执行的命令")
      return
    }
    if (!preview.valid) {
      setLocalError(preview.error ?? "触发规则无效")
      return
    }
    const timeout = Number(timeoutSeconds)
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 86_400) {
      setLocalError("超时秒数需在 1 到 86400 之间")
      return
    }

    await onSubmit({
      name: name.trim(),
      description: description.trim(),
      enabled,
      triggerType,
      cronExpr: triggerType === "cron" ? cronExpr.trim() : null,
      intervalSeconds:
        triggerType === "interval" ? Number(intervalSeconds) : null,
      command: command.trim(),
      workingDirectory: workingDirectory.trim(),
      timeoutSeconds: timeout,
      allowOverlap,
    })
  }

  const displayedError = localError ?? errorMessage

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {initialJob ? "编辑内置定时任务" : "新建内置定时任务"}
          </DialogTitle>
          <DialogDescription>
            由 HostDeck 常驻服务调度执行，支持记录每次运行状态与输出日志。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="schedule-name">任务名称</Label>
            <Input
              id="schedule-name"
              placeholder="例如：每日备份配置"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="schedule-desc">说明（可选）</Label>
            <Input
              id="schedule-desc"
              placeholder="简单记录这个任务的用途"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>触发方式</Label>
              <ToggleGroup
                value={[triggerType]}
                onValueChange={(next) => {
                  const picked = next[0]
                  if (picked === "cron" || picked === "interval") {
                    setTriggerType(picked)
                  }
                }}
                variant="outline"
                size="sm"
              >
                <ToggleGroupItem value="cron">Cron 表达式</ToggleGroupItem>
                <ToggleGroupItem value="interval">固定间隔</ToggleGroupItem>
              </ToggleGroup>
            </div>

            {triggerType === "cron" ? (
              <div className="space-y-2">
                <Input
                  aria-label="Cron 表达式"
                  className="font-mono"
                  placeholder="分 时 日 月 星期，例如 0 9 * * *"
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  {CRON_PRESETS.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      size="sm"
                      variant={
                        cronExpr.trim() === preset.cronExpr
                          ? "default"
                          : "outline"
                      }
                      onClick={() => setCronExpr(preset.cronExpr)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label="间隔秒数"
                    type="number"
                    min={10}
                    step={1}
                    className="font-mono"
                    value={intervalSeconds}
                    onChange={(e) => setIntervalSeconds(e.target.value)}
                  />
                  <span className="shrink-0 text-xs text-muted-foreground">
                    秒（至少 10 秒）
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {INTERVAL_PRESETS.map((preset) => (
                    <Button
                      key={preset.id}
                      type="button"
                      size="sm"
                      variant={
                        Number(intervalSeconds) === preset.intervalSeconds
                          ? "default"
                          : "outline"
                      }
                      onClick={() =>
                        setIntervalSeconds(String(preset.intervalSeconds))
                      }
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {preview.valid ? (
              <div className="space-y-1.5 rounded-md bg-muted/60 p-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <CalendarClock className="size-3.5" aria-hidden="true" />
                  <span>{preview.label}</span>
                </div>
                {preview.nextRuns.length > 0 ? (
                  <div className="space-y-0.5 text-muted-foreground">
                    <div>未来 5 次预计执行：</div>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {preview.nextRuns.map((ts) => (
                        <Badge
                          key={ts}
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          {formatLocalTime(ts)}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{preview.error}</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="schedule-command">执行命令（/bin/sh -c）</Label>
            <Textarea
              id="schedule-command"
              rows={3}
              className="font-mono text-xs"
              placeholder="例如：echo hello && date"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="schedule-cwd">工作目录（可选）</Label>
              <Input
                id="schedule-cwd"
                className="font-mono text-xs"
                placeholder="默认用户主目录"
                value={workingDirectory}
                onChange={(e) => setWorkingDirectory(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="schedule-timeout">超时秒数</Label>
              <Input
                id="schedule-timeout"
                type="number"
                min={1}
                max={86400}
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <Switch
                id="schedule-enabled"
                checked={enabled}
                onCheckedChange={setEnabled}
              />
              <Label htmlFor="schedule-enabled">保存后立即启用</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="schedule-overlap"
                checked={allowOverlap}
                onCheckedChange={setAllowOverlap}
              />
              <Label htmlFor="schedule-overlap">允许并发重叠</Label>
            </div>
          </div>

          {displayedError ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{displayedError}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              取消
            </Button>
            <Button type="submit" disabled={submitting || !preview.valid}>
              {submitting ? "保存中…" : initialJob ? "保存修改" : "创建任务"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
