import { CopyButton } from "@freewind-ui/components/copy-button"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Label } from "@freewind-ui/primitives/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { IosCommandExecution, IosDevice } from "@shared/api-contract"
import { History, Play, Terminal } from "lucide-react"
import { useState } from "react"
import { useIosCommandHistory, useRunIosCommand } from "./queries"

type TerminalTabProps = {
  device: IosDevice
}

const COMMAND_TEMPLATES = [
  {
    label: "系统概览",
    cmd: "sw_vers; uname -a; uptime; sysctl -n hw.machine hw.ncpu hw.memsize",
  },
  { label: "磁盘空间", cmd: "df -h" },
  { label: "内存状态", cmd: "vm_stat" },
  {
    label: "电池详情",
    cmd: 'ioreg -rn AppleARMPMUCharger -l | grep -E "Capacity|CycleCount|IsCharging|ExternalConnected|Voltage|BatteryData" | head -n 20',
  },
  { label: "APT 源状态", cmd: "apt-cache policy" },
  {
    label: "已装插件",
    cmd: "ls -la /var/jb/Library/MobileSubstrate/DynamicLibraries /Library/MobileSubstrate/DynamicLibraries 2>/dev/null || true",
  },
  { label: "TrustCache", cmd: "jbctl trustcache info" },
  {
    label: "设备标识",
    cmd: 'echo "UDID=$(uiduid 2>/dev/null)"; echo "ECID=$(ecidecid 2>/dev/null)"; mgask SerialNumber ModelNumber RegionInfo 2>/dev/null || true',
  },
]

export const TerminalTab = ({ device }: TerminalTabProps) => {
  const [command, setCommand] = useState("sw_vers && uptime")
  const [timeoutSec, setTimeoutSec] = useState("25")
  const [result, setResult] = useState<IosCommandExecution | null>(null)

  const historyQuery = useIosCommandHistory(device.id, true)
  const runMutation = useRunIosCommand(device.id)

  const sshLogin = device.sshAlias
    ? `ssh ${device.sshAlias}`
    : `ssh ${device.port !== 22 ? `-p ${device.port} ` : ""}${device.username}@${device.host}`

  const handleRun = async (cmdOverride?: string) => {
    const clean = (cmdOverride ?? command).trim()
    if (!clean || runMutation.isPending) return
    const res = await runMutation.mutateAsync({
      command: clean,
      timeoutSec: Number.parseInt(timeoutSec, 10) || 25,
    })
    setResult(res)
  }

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Terminal className="size-4" />
                SSH 命令执行（已自动注入越狱 PATH）
              </CardTitle>
              <CardDescription className="flex items-center gap-2 font-mono text-xs">
                <span>{sshLogin}</span>
                <CopyButton value={sshLogin} />
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="ios-cmd-timeout" className="text-xs">
                超时
              </Label>
              <Select
                value={timeoutSec}
                onValueChange={(v) => setTimeoutSec(v ?? "25")}
              >
                <SelectTrigger id="ios-cmd-timeout" className="w-[90px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10s</SelectItem>
                  <SelectItem value="25">25s</SelectItem>
                  <SelectItem value="60">60s</SelectItem>
                  <SelectItem value="120">120s</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {COMMAND_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.label}
                size="sm"
                variant="outline"
                onClick={() => setCommand(tpl.cmd)}
              >
                {tpl.label}
              </Button>
            ))}
          </div>

          <Textarea
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            rows={4}
            placeholder="输入要在 iOS 设备上执行的 shell 命令…"
            className="font-mono text-xs"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault()
                void handleRun()
              }
            }}
          />

          <div className="flex items-center gap-2">
            <Button
              disabled={runMutation.isPending || !command.trim()}
              onClick={() => void handleRun()}
            >
              <Play aria-hidden="true" />
              {runMutation.isPending ? "执行中…" : "执行命令"}
            </Button>
            <span className="text-xs text-muted-foreground">
              支持 Cmd/Ctrl + Enter 快速执行
            </span>
          </div>

          {result ? (
            <div className="space-y-2 border-t pt-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={
                    result.timedOut
                      ? "destructive"
                      : result.exitCode === 0
                        ? "secondary"
                        : "destructive"
                  }
                >
                  {result.timedOut
                    ? "超时（结果未知）"
                    : `exit ${result.exitCode ?? "?"}`}
                </Badge>
                <span className="text-muted-foreground">
                  耗时 {result.durationMs}ms
                </span>
                {result.truncated ? (
                  <Badge variant="outline">输出已截断</Badge>
                ) : null}
              </div>
              {result.stdout ? (
                <pre className="max-h-96 overflow-auto rounded-md bg-subtle p-3 font-mono text-xs whitespace-pre-wrap break-all">
                  {result.stdout}
                </pre>
              ) : null}
              {result.stderr ? (
                <pre className="max-h-48 overflow-auto rounded-md border border-destructive/40 bg-destructive/5 p-3 font-mono text-xs text-destructive whitespace-pre-wrap break-all">
                  {result.stderr}
                </pre>
              ) : null}
              {!result.stdout && !result.stderr ? (
                <p className="text-xs text-muted-foreground">（命令无输出）</p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 命令历史 */}
      <Card size="sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <History className="size-4" />
            最近命令历史
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {(historyQuery.data?.items ?? []).length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">暂无执行历史。</p>
          ) : (
            (historyQuery.data?.items ?? []).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left font-mono hover:underline"
                  onClick={() => setCommand(item.command)}
                >
                  {item.command}
                </button>
                <div className="flex shrink-0 items-center gap-2 text-muted-foreground">
                  <Badge
                    variant={
                      item.timedOut
                        ? "destructive"
                        : item.exitCode === 0
                          ? "outline"
                          : "destructive"
                    }
                    className="text-[10px]"
                  >
                    {item.timedOut ? "超时" : `exit ${item.exitCode ?? "?"}`}
                  </Badge>
                  <span className="font-mono">{item.durationMs}ms</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={runMutation.isPending}
                    onClick={() => {
                      setCommand(item.command)
                      void handleRun(item.command)
                    }}
                  >
                    重跑
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}
